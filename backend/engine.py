"""Multi-engine inference manager for VoxCPM2 & OmniVoice with MPS serialization, streaming, and lazy ASR."""

from __future__ import annotations

import asyncio
import gc
import logging
import os
import random
import re
import threading
import time
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from typing import Any, AsyncIterator, Dict, Optional, Tuple

import numpy as np
import torch

from .config import settings

logger = logging.getLogger("voxcpm_studio.engine")


def _clean_control_instruction(control: Optional[str]) -> str:
    if not control:
        return ""
    # Upstream VoxCPM2 strips parentheses so "(control)text" stays unambiguous.
    return re.sub(r"[()（）]", "", control.strip()).strip()


def compose_voxcpm2_text(text: str, control_instruction: Optional[str] = None) -> str:
    clean_text = (text or "").strip()
    if not clean_text:
        raise ValueError("合成文本不能为空")
    clean_control = _clean_control_instruction(control_instruction)
    return f"({clean_control}){clean_text}" if clean_control else clean_text


def _resolve_device(preferred: str) -> str:
    pref = (preferred or "auto").strip().lower()
    if pref and pref != "auto":
        if pref.startswith("cuda") and not torch.cuda.is_available():
            logger.warning("Requested device '%s' unavailable, falling back to auto.", pref)
        elif pref == "mps" and not (hasattr(torch.backends, "mps") and torch.backends.mps.is_available()):
            logger.warning("Requested device 'mps' unavailable, falling back to cpu.")
            return "cpu"
        else:
            return pref
    if torch.cuda.is_available():
        return "cuda"
    if hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def _resolve_omnivoice_dtype(device: str, preferred: str) -> torch.dtype:
    pref = (preferred or "auto").strip().lower()
    if pref == "float32" or pref == "fp32":
        return torch.float32
    if pref == "float16" or pref == "fp16":
        return torch.float16
    if pref == "bfloat16" or pref == "bf16":
        return torch.bfloat16
    # auto: float16 on CUDA/MPS, float32 on CPU
    if device.startswith(("cuda", "mps", "xpu")):
        return torch.float16
    return torch.float32


def _sync_device(device: str) -> None:
    if device == "mps" and hasattr(torch, "mps"):
        try:
            torch.mps.synchronize()
        except Exception:
            pass
    elif device.startswith("cuda") and torch.cuda.is_available():
        try:
            torch.cuda.synchronize()
        except Exception:
            pass


def _empty_device_cache(device: str) -> None:
    gc.collect()
    if device == "mps" and hasattr(torch, "mps") and hasattr(torch.mps, "empty_cache"):
        try:
            torch.mps.empty_cache()
        except Exception:
            pass
    elif device.startswith("cuda") and torch.cuda.is_available():
        try:
            torch.cuda.empty_cache()
        except Exception:
            pass


@dataclass
class GenerationResult:
    wav: np.ndarray
    sample_rate: int
    duration: float
    inference_time: float
    rtf: float
    seed: Optional[int]
    engine: str = "voxcpm2"
    resolved_prompt_text: Optional[str] = None


class VoxCPMBackend:
    """Encapsulates OpenBMB/VoxCPM2 model lifecycle and inference."""

    engine_id = "voxcpm2"
    label = "VoxCPM2"
    description = "OpenBMB 48kHz 语音大模型 · 自然语言音色设计 · 可控/极致克隆 · 低延迟流式"

    def __init__(self) -> None:
        self.model = None
        self.status: str = "unloaded"  # unloaded | loading | ready | error
        self.error: Optional[str] = None
        self.load_time_seconds: Optional[float] = None

        self.model_path: str = settings.VOXCPM_MODEL_PATH
        self.device: str = settings.VOXCPM_DEVICE
        self.dtype: str = "unknown"
        self.architecture: str = "voxcpm2"
        self.sample_rate: int = 48000
        self.supports_streaming: bool = True

        self.denoiser_available: bool = False
        self.denoiser_status: str = "未初始化"
        self.total_generations: int = 0

    def _resolve_zipenhancer_path(self) -> Optional[str]:
        local_dir = Path(settings.VOXCPM_ZIPENHANCER_PATH)
        if local_dir.is_dir() and any(local_dir.iterdir()):
            return str(local_dir)
        return "iic/speech_zipenhancer_ans_multiloss_16k_base"

    def has_local_weights(self) -> bool:
        p = Path(self.model_path)
        return p.is_dir() and (p / "config.json").exists()

    def load_sync(self) -> None:
        if self.status == "ready" and self.model is not None:
            return
        os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
        self.status = "loading"
        self.error = None
        t0 = time.perf_counter()

        try:
            import voxcpm
            from voxcpm.model.utils import resolve_runtime_device

            resolved_device = resolve_runtime_device(settings.VOXCPM_DEVICE, "cuda")
            optimize = resolved_device.startswith("cuda")

            model_path = settings.VOXCPM_MODEL_PATH
            is_local = os.path.isdir(model_path)
            logger.info(
                "Loading VoxCPM2 from %s (local=%s, device=%s, optimize=%s)",
                model_path,
                is_local,
                resolved_device,
                optimize,
            )

            instance = voxcpm.VoxCPM.from_pretrained(
                hf_model_id=model_path,
                load_denoiser=False,
                local_files_only=is_local,
                optimize=optimize,
                device=resolved_device,
            )

            if settings.VOXCPM_LOAD_DENOISER:
                try:
                    from voxcpm.zipenhancer import ZipEnhancer

                    zip_path = self._resolve_zipenhancer_path()
                    logger.info("Initializing ZipEnhancer denoiser from %s ...", zip_path)
                    instance.denoiser = ZipEnhancer(zip_path)
                    self.denoiser_available = True
                    self.denoiser_status = "已就绪 (ZipEnhancer)"
                except Exception as den_exc:
                    logger.warning("ZipEnhancer denoiser unavailable, degrading gracefully: %s", den_exc)
                    instance.denoiser = None
                    self.denoiser_available = False
                    self.denoiser_status = f"已降级关闭 ({type(den_exc).__name__}: {str(den_exc)[:120]})"
            else:
                self.denoiser_available = False
                self.denoiser_status = "配置已关闭 (VOXCPM_LOAD_DENOISER=false)"

            self.model = instance
            self.device = str(getattr(instance.tts_model, "device", resolved_device))
            self.dtype = str(getattr(instance.tts_model.config, "dtype", "float32"))
            self.sample_rate = int(getattr(instance.tts_model, "sample_rate", 48000))
            self.load_time_seconds = round(time.perf_counter() - t0, 3)
            self.status = "ready"

            logger.info(
                "VoxCPM2 ready in %.2fs | device=%s | dtype=%s | sample_rate=%d | denoiser=%s",
                self.load_time_seconds,
                self.device,
                self.dtype,
                self.sample_rate,
                self.denoiser_available,
            )
        except Exception as exc:
            self.status = "error"
            self.error = str(exc)
            logger.exception("Failed to load VoxCPM2 model: %s", exc)
            raise

    def unload_sync(self) -> None:
        dev = self.device
        self.model = None
        self.status = "unloaded"
        self.error = None
        self.denoiser_available = False
        self.denoiser_status = "未加载"
        _empty_device_cache(dev)
        logger.info("VoxCPM2 unloaded.")

    def generate_sync(
        self,
        *,
        text: str,
        control_instruction: Optional[str] = None,
        reference_wav_path: Optional[str] = None,
        prompt_wav_path: Optional[str] = None,
        prompt_text: Optional[str] = None,
        cfg_value: float = 2.0,
        inference_timesteps: int = 10,
        normalize: bool = False,
        denoise: bool = False,
        seed: Optional[int] = None,
    ) -> GenerationResult:
        if self.model is None or self.status != "ready":
            raise RuntimeError("VoxCPM2 模型尚未就绪")

        final_text = compose_voxcpm2_text(text, control_instruction)
        effective_denoise = bool(denoise and self.denoiser_available)
        t0 = time.perf_counter()
        wav = self.model.generate(
            text=final_text,
            prompt_wav_path=prompt_wav_path,
            prompt_text=prompt_text,
            reference_wav_path=reference_wav_path,
            cfg_value=float(cfg_value),
            inference_timesteps=int(inference_timesteps),
            normalize=bool(normalize),
            denoise=effective_denoise,
            seed=seed,
        )
        _sync_device(self.device)
        inference_time = time.perf_counter() - t0

        wav_np = np.asarray(wav, dtype=np.float32).reshape(-1)
        sr = int(self.sample_rate)
        duration = float(len(wav_np)) / float(sr) if sr > 0 else 0.0
        rtf = inference_time / duration if duration > 0 else 0.0
        actual_seed = getattr(self.model.tts_model, "last_successful_seed", seed)
        self.total_generations += 1

        return GenerationResult(
            wav=wav_np,
            sample_rate=sr,
            duration=duration,
            inference_time=inference_time,
            rtf=rtf,
            seed=int(actual_seed) if actual_seed is not None else seed,
            engine=self.engine_id,
            resolved_prompt_text=prompt_text,
        )

    def get_status(self) -> Dict[str, Any]:
        return {
            "id": self.engine_id,
            "label": self.label,
            "description": self.description,
            "status": self.status,
            "model_ready": self.status == "ready",
            "local_weights_available": self.has_local_weights(),
            "model_path": self.model_path,
            "architecture": self.architecture,
            "device": self.device,
            "dtype": self.dtype,
            "sample_rate": self.sample_rate,
            "load_time_seconds": self.load_time_seconds,
            "supports_streaming": self.supports_streaming,
            "denoiser_available": self.denoiser_available,
            "denoiser_status": self.denoiser_status,
            "total_generations": self.total_generations,
            "error": self.error,
        }


class OmniVoiceBackend:
    """Encapsulates k2-fsa/OmniVoice diffusion language model TTS lifecycle and inference."""

    engine_id = "omnivoice"
    label = "OmniVoice"
    description = "k2-fsa 24kHz 扩散语音模型 · 600+ 语种 · 结构化音色设计 · 非语言标签与多音字控制"

    def __init__(self) -> None:
        self.model = None
        self.status: str = "unloaded"  # unloaded | loading | ready | error
        self.error: Optional[str] = None
        self.load_time_seconds: Optional[float] = None

        self.model_path: str = settings.OMNIVOICE_MODEL_PATH
        self.device: str = settings.OMNIVOICE_DEVICE
        self.dtype: str = settings.OMNIVOICE_DTYPE
        self.architecture: str = "omnivoice"
        self.sample_rate: int = 24000
        self.supports_streaming: bool = False
        self.total_generations: int = 0

        # Small LRU cache of VoiceClonePrompt objects keyed by (path, mtime, ref_text, preprocess_prompt)
        self._prompt_cache: "OrderedDict[Tuple[str, float, str, bool], Any]" = OrderedDict()
        self._prompt_cache_max = 16
        self._wetext_zh = None
        self._wetext_en = None

    def has_local_weights(self) -> bool:
        p = Path(self.model_path)
        return p.is_dir() and (p / "config.json").exists() and (
            (p / "model.safetensors").exists()
            or (p / "model.safetensors.index.json").exists()
            or (p / "pytorch_model.bin").exists()
        )

    def load_sync(self) -> None:
        if self.status == "ready" and self.model is not None:
            return
        os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
        self.status = "loading"
        self.error = None
        t0 = time.perf_counter()

        try:
            from omnivoice import OmniVoice

            resolved_device = _resolve_device(settings.OMNIVOICE_DEVICE)
            resolved_dtype = _resolve_omnivoice_dtype(resolved_device, settings.OMNIVOICE_DTYPE)
            model_path = settings.OMNIVOICE_MODEL_PATH

            logger.info(
                "Loading OmniVoice from %s (device=%s, dtype=%s)",
                model_path,
                resolved_device,
                resolved_dtype,
            )

            # Use load_asr=False so OmniVoice does not download Whisper; we share Studio FunASR
            instance = OmniVoice.from_pretrained(
                model_path,
                device_map=resolved_device,
                dtype=resolved_dtype,
                load_asr=False,
            )

            self.model = instance
            self.device = str(getattr(instance, "device", resolved_device))
            self.dtype = str(resolved_dtype).replace("torch.", "")
            self.sample_rate = int(getattr(instance, "sampling_rate", 24000) or 24000)
            self.load_time_seconds = round(time.perf_counter() - t0, 3)
            self.status = "ready"

            logger.info(
                "OmniVoice ready in %.2fs | device=%s | dtype=%s | sample_rate=%d",
                self.load_time_seconds,
                self.device,
                self.dtype,
                self.sample_rate,
            )
        except Exception as exc:
            self.status = "error"
            self.error = str(exc)
            logger.exception("Failed to load OmniVoice model: %s", exc)
            raise

    def unload_sync(self) -> None:
        dev = self.device
        self.model = None
        self._prompt_cache.clear()
        self.status = "unloaded"
        self.error = None
        _empty_device_cache(dev)
        logger.info("OmniVoice unloaded.")

    def _normalize_text_safe(self, text: str, language: Optional[str]) -> str:
        """Normalize text while protecting OmniVoice inline tags ([laughter], CMU phonemes, pinyin)."""
        from omnivoice.utils.text import _apply_with_protection, _resolve_lang_code

        try:
            from omnivoice.utils.text import normalize_text as omni_norm

            return omni_norm(text, language)
        except ImportError:
            # Fallback to wetext (already installed in this studio) on macOS Apple Silicon
            try:
                from wetext import Normalizer

                code = _resolve_lang_code(language, text)
                if code == "zh":
                    if self._wetext_zh is None:
                        self._wetext_zh = Normalizer(lang="zh", operator="tn")
                    return _apply_with_protection(text, self._wetext_zh.normalize, protect_pinyin=True)
                if code == "en":
                    if self._wetext_en is None:
                        self._wetext_en = Normalizer(lang="en", operator="tn")
                    return _apply_with_protection(text, self._wetext_en.normalize, protect_pinyin=False)
            except Exception as exc:
                logger.warning("OmniVoice wetext fallback normalization skipped: %s", exc)
            return text

    def _get_or_create_prompt(
        self,
        ref_audio_path: str,
        ref_text: str,
        preprocess_prompt: bool,
    ) -> Any:
        try:
            mtime = os.path.getmtime(ref_audio_path)
        except OSError:
            mtime = 0.0
        key = (ref_audio_path, mtime, ref_text, bool(preprocess_prompt))
        cached = self._prompt_cache.get(key)
        if cached is not None:
            self._prompt_cache.move_to_end(key)
            return cached

        prompt = self.model.create_voice_clone_prompt(
            ref_audio=ref_audio_path,
            ref_text=ref_text,
            preprocess_prompt=bool(preprocess_prompt),
        )
        self._prompt_cache[key] = prompt
        if len(self._prompt_cache) > self._prompt_cache_max:
            self._prompt_cache.popitem(last=False)
        return prompt

    def generate_sync(
        self,
        *,
        text: str,
        control_instruction: Optional[str] = None,
        reference_wav_path: Optional[str] = None,
        prompt_text: Optional[str] = None,
        language: Optional[str] = None,
        speed: Optional[float] = 1.0,
        duration: Optional[float] = None,
        cfg_value: float = 2.0,
        inference_timesteps: int = 32,
        t_shift: float = 0.1,
        normalize: bool = False,
        denoise: bool = True,
        preprocess_prompt: bool = True,
        postprocess_output: bool = True,
        seed: Optional[int] = None,
        auto_asr_fn=None,
    ) -> GenerationResult:
        if self.model is None or self.status != "ready":
            raise RuntimeError("OmniVoice 模型尚未就绪")

        from omnivoice import OmniVoiceGenerationConfig

        clean_text = (text or "").strip()
        if not clean_text:
            raise ValueError("合成文本不能为空")

        resolved_lang = (language or "").strip() or None
        if resolved_lang and resolved_lang.lower() in {"auto", "none"}:
            resolved_lang = None

        if normalize:
            clean_text = self._normalize_text_safe(clean_text, resolved_lang)

        effective_seed = int(seed) if seed is not None else random.randint(1, 2**31 - 1)
        random.seed(effective_seed)
        np.random.seed(effective_seed % (2**32))
        torch.manual_seed(effective_seed)
        if self.device.startswith("cuda") and torch.cuda.is_available():
            torch.cuda.manual_seed_all(effective_seed)
        elif self.device == "mps" and hasattr(torch, "mps") and hasattr(torch.mps, "manual_seed"):
            try:
                torch.mps.manual_seed(effective_seed)
            except Exception:
                pass

        resolved_prompt_text = (prompt_text or "").strip() or None
        voice_clone_prompt = None
        if reference_wav_path:
            if not resolved_prompt_text:
                if auto_asr_fn is not None:
                    logger.info("OmniVoice cloning without ref_text: running Studio ASR on %s", reference_wav_path)
                    resolved_prompt_text = auto_asr_fn(reference_wav_path)
                if not resolved_prompt_text:
                    raise ValueError(
                        "OmniVoice 声音克隆需要参考音频文本（ref_text / prompt_text），请手动填写或启用 ASR 自动识别。"
                    )
            voice_clone_prompt = self._get_or_create_prompt(
                reference_wav_path,
                resolved_prompt_text,
                preprocess_prompt=bool(preprocess_prompt),
            )

        gen_config = OmniVoiceGenerationConfig(
            num_step=int(inference_timesteps),
            guidance_scale=float(cfg_value),
            t_shift=float(t_shift),
            denoise=bool(denoise),
            preprocess_prompt=bool(preprocess_prompt),
            postprocess_output=bool(postprocess_output),
        )

        kw: Dict[str, Any] = {
            "text": clean_text,
            "language": resolved_lang,
            "generation_config": gen_config,
            "normalize_text": False,  # handled above with macOS wetext fallback
        }
        if voice_clone_prompt is not None:
            kw["voice_clone_prompt"] = voice_clone_prompt
        if control_instruction and control_instruction.strip():
            kw["instruct"] = control_instruction.strip()
        if duration is not None and float(duration) > 0:
            kw["duration"] = float(duration)
        elif speed is not None and abs(float(speed) - 1.0) > 1e-3:
            kw["speed"] = float(speed)

        t0 = time.perf_counter()
        audios = self.model.generate(**kw)
        _sync_device(self.device)
        inference_time = time.perf_counter() - t0

        wav_np = np.asarray(audios[0], dtype=np.float32).reshape(-1)
        sr = int(self.sample_rate)
        duration_sec = float(len(wav_np)) / float(sr) if sr > 0 else 0.0
        rtf = inference_time / duration_sec if duration_sec > 0 else 0.0
        self.total_generations += 1

        return GenerationResult(
            wav=wav_np,
            sample_rate=sr,
            duration=duration_sec,
            inference_time=inference_time,
            rtf=rtf,
            seed=effective_seed,
            engine=self.engine_id,
            resolved_prompt_text=resolved_prompt_text,
        )

    def get_status(self) -> Dict[str, Any]:
        return {
            "id": self.engine_id,
            "label": self.label,
            "description": self.description,
            "status": self.status,
            "model_ready": self.status == "ready",
            "local_weights_available": self.has_local_weights(),
            "model_path": self.model_path,
            "architecture": self.architecture,
            "device": self.device,
            "dtype": self.dtype,
            "sample_rate": self.sample_rate,
            "load_time_seconds": self.load_time_seconds,
            "supports_streaming": self.supports_streaming,
            "denoiser_available": True,
            "denoiser_status": "模型内置 (<|denoise|> 令牌)",
            "total_generations": self.total_generations,
            "error": self.error,
        }


class StudioEngineManager:
    """Unified multi-engine coordinator with shared MPS-safe serialization and lazy FunASR."""

    def __init__(self) -> None:
        self.voxcpm2 = VoxCPMBackend()
        self.omnivoice = OmniVoiceBackend()
        self._backends: Dict[str, Any] = {
            "voxcpm2": self.voxcpm2,
            "omnivoice": self.omnivoice,
        }

        self.asr_model = None
        self.asr_loaded: bool = False
        self.asr_status: str = "按需懒加载（未加载）" if settings.VOXCPM_ENABLE_ASR else "已禁用"
        self._asr_lock = threading.Lock()

        # Single-thread executor + asyncio lock to serialize MPS inference safely across ALL engines
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="studio-infer")
        self._asr_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="studio-asr")
        self._async_lock = asyncio.Lock()
        self._queue_count: int = 0
        self._is_inferencing: bool = False
        self._active_engine: Optional[str] = None
        self._state_lock = threading.Lock()

    # ---------- Backward-compatible properties (reflect VoxCPM2 default) ----------

    @property
    def status(self) -> str:
        if self.voxcpm2.status == "ready":
            return "ready"
        if self.omnivoice.status == "ready":
            return "ready"
        if self.voxcpm2.status == "loading" or self.omnivoice.status == "loading":
            return "loading"
        return self.voxcpm2.status

    @property
    def sample_rate(self) -> int:
        return self.voxcpm2.sample_rate

    @property
    def denoiser_available(self) -> bool:
        return self.voxcpm2.denoiser_available

    def get_backend(self, engine_id: str):
        key = (engine_id or "voxcpm2").strip().lower()
        if key not in self._backends:
            raise ValueError(f"不支持的引擎: {engine_id}（可选: voxcpm2, omnivoice）")
        return self._backends[key]

    def get_sample_rate(self, engine_id: str = "voxcpm2") -> int:
        return int(self.get_backend(engine_id).sample_rate)

    def is_engine_ready(self, engine_id: str = "voxcpm2") -> bool:
        return self.get_backend(engine_id).status == "ready"

    # ---------- Lifecycle ----------

    async def load(self) -> None:
        """Preload configured engines at server startup without letting one failure block the other."""
        loop = asyncio.get_running_loop()

        if settings.VOXCPM_PRELOAD:
            try:
                async with self._async_lock:
                    await loop.run_in_executor(self._executor, self.voxcpm2.load_sync)
            except Exception as exc:
                logger.error("VoxCPM2 startup preload failed: %s", exc)

        if settings.OMNIVOICE_PRELOAD and self.omnivoice.has_local_weights():
            try:
                async with self._async_lock:
                    await loop.run_in_executor(self._executor, self.omnivoice.load_sync)
            except Exception as exc:
                logger.error("OmniVoice startup preload failed (non-fatal): %s", exc)
        elif settings.OMNIVOICE_PRELOAD:
            logger.info(
                "OmniVoice weights not found locally at %s; skipping startup preload (available on demand).",
                self.omnivoice.model_path,
            )

    async def load_engine(self, engine_id: str) -> Dict[str, Any]:
        backend = self.get_backend(engine_id)
        if backend.status == "ready" and backend.model is not None:
            return backend.get_status()
        loop = asyncio.get_running_loop()
        async with self._async_lock:
            await loop.run_in_executor(self._executor, backend.load_sync)
        return backend.get_status()

    async def unload_engine(self, engine_id: str) -> Dict[str, Any]:
        backend = self.get_backend(engine_id)
        loop = asyncio.get_running_loop()
        async with self._async_lock:
            await loop.run_in_executor(self._executor, backend.unload_sync)
        return backend.get_status()

    # ---------- Generation ----------

    async def generate(
        self,
        *,
        engine_id: str = "voxcpm2",
        text: str,
        control_instruction: Optional[str] = None,
        reference_wav_path: Optional[str] = None,
        prompt_wav_path: Optional[str] = None,
        prompt_text: Optional[str] = None,
        cfg_value: float = 2.0,
        inference_timesteps: Optional[int] = None,
        normalize: bool = False,
        denoise: Optional[bool] = None,
        seed: Optional[int] = None,
        # OmniVoice-specific parameters
        language: Optional[str] = None,
        speed: Optional[float] = 1.0,
        duration: Optional[float] = None,
        t_shift: float = 0.1,
        preprocess_prompt: bool = True,
        postprocess_output: bool = True,
    ) -> GenerationResult:
        backend = self.get_backend(engine_id)
        if backend.status != "ready" or backend.model is None:
            # Auto-load on demand if local weights exist
            if backend.has_local_weights() and backend.status in {"unloaded", "error"}:
                logger.info("Auto-loading engine '%s' on first synthesis request...", backend.engine_id)
                await self.load_engine(backend.engine_id)
            else:
                raise RuntimeError(f"引擎 {backend.label} 当前状态为 {backend.status}，请先加载模型权重")

        with self._state_lock:
            self._queue_count += 1
        try:
            async with self._async_lock:
                with self._state_lock:
                    self._is_inferencing = True
                    self._active_engine = backend.engine_id
                try:
                    loop = asyncio.get_running_loop()
                    if backend.engine_id == "omnivoice":
                        steps = int(inference_timesteps) if inference_timesteps is not None else 32
                        eff_denoise = True if denoise is None else bool(denoise)
                        auto_asr = self._transcribe_sync if settings.VOXCPM_ENABLE_ASR else None
                        result = await loop.run_in_executor(
                            self._executor,
                            lambda: self.omnivoice.generate_sync(
                                text=text,
                                control_instruction=control_instruction,
                                reference_wav_path=reference_wav_path,
                                prompt_text=prompt_text,
                                language=language,
                                speed=speed,
                                duration=duration,
                                cfg_value=cfg_value,
                                inference_timesteps=steps,
                                t_shift=t_shift,
                                normalize=normalize,
                                denoise=eff_denoise,
                                preprocess_prompt=preprocess_prompt,
                                postprocess_output=postprocess_output,
                                seed=seed,
                                auto_asr_fn=auto_asr,
                            ),
                        )
                    else:
                        steps = int(inference_timesteps) if inference_timesteps is not None else 10
                        eff_denoise = False if denoise is None else bool(denoise)
                        result = await loop.run_in_executor(
                            self._executor,
                            lambda: self.voxcpm2.generate_sync(
                                text=text,
                                control_instruction=control_instruction,
                                reference_wav_path=reference_wav_path,
                                prompt_wav_path=prompt_wav_path,
                                prompt_text=prompt_text,
                                cfg_value=cfg_value,
                                inference_timesteps=steps,
                                normalize=normalize,
                                denoise=eff_denoise,
                                seed=seed,
                            ),
                        )
                    return result
                finally:
                    with self._state_lock:
                        self._is_inferencing = False
                        self._active_engine = None
        finally:
            with self._state_lock:
                self._queue_count = max(0, self._queue_count - 1)

    async def generate_streaming(
        self,
        *,
        engine_id: str = "voxcpm2",
        text: str,
        control_instruction: Optional[str] = None,
        reference_wav_path: Optional[str] = None,
        prompt_wav_path: Optional[str] = None,
        prompt_text: Optional[str] = None,
        cfg_value: float = 2.0,
        inference_timesteps: Optional[int] = None,
        normalize: bool = False,
        denoise: Optional[bool] = None,
        seed: Optional[int] = None,
        language: Optional[str] = None,
        speed: Optional[float] = 1.0,
        duration: Optional[float] = None,
        t_shift: float = 0.1,
        preprocess_prompt: bool = True,
        postprocess_output: bool = True,
    ) -> AsyncIterator[np.ndarray]:
        """Stream float32 waveform chunks. Native streaming for VoxCPM2; chunked delivery for OmniVoice."""
        backend = self.get_backend(engine_id)

        if backend.engine_id == "omnivoice":
            # OmniVoice is a non-autoregressive diffusion LM; generate then yield chunked segments.
            res = await self.generate(
                engine_id="omnivoice",
                text=text,
                control_instruction=control_instruction,
                reference_wav_path=reference_wav_path,
                prompt_text=prompt_text,
                cfg_value=cfg_value,
                inference_timesteps=inference_timesteps,
                normalize=normalize,
                denoise=denoise,
                seed=seed,
                language=language,
                speed=speed,
                duration=duration,
                t_shift=t_shift,
                preprocess_prompt=preprocess_prompt,
                postprocess_output=postprocess_output,
            )
            chunk_samples = max(4800, res.sample_rate // 4)
            wav = res.wav
            for start in range(0, len(wav), chunk_samples):
                yield wav[start : start + chunk_samples]
            return

        # VoxCPM2 native low-latency streaming
        if self.voxcpm2.status != "ready" or self.voxcpm2.model is None:
            if self.voxcpm2.has_local_weights() and self.voxcpm2.status in {"unloaded", "error"}:
                await self.load_engine("voxcpm2")
            else:
                raise RuntimeError(f"VoxCPM2 当前状态为 {self.voxcpm2.status}，请稍候重试")

        final_text = compose_voxcpm2_text(text, control_instruction)
        eff_denoise = bool((False if denoise is None else denoise) and self.voxcpm2.denoiser_available)
        steps = int(inference_timesteps) if inference_timesteps is not None else 10
        loop = asyncio.get_running_loop()
        chunk_queue: asyncio.Queue[Any] = asyncio.Queue(maxsize=32)
        cancel_event = threading.Event()
        sentinel = object()

        def _producer() -> None:
            gen = None
            try:
                gen = self.voxcpm2.model.generate_streaming(
                    text=final_text,
                    prompt_wav_path=prompt_wav_path,
                    prompt_text=prompt_text,
                    reference_wav_path=reference_wav_path,
                    cfg_value=float(cfg_value),
                    inference_timesteps=steps,
                    normalize=bool(normalize),
                    denoise=eff_denoise,
                    seed=seed,
                )
                for chunk in gen:
                    if cancel_event.is_set():
                        break
                    arr = np.asarray(chunk, dtype=np.float32).reshape(-1)
                    fut = asyncio.run_coroutine_threadsafe(chunk_queue.put(arr), loop)
                    fut.result()
                _sync_device(self.voxcpm2.device)
            except Exception as exc:
                asyncio.run_coroutine_threadsafe(chunk_queue.put(exc), loop).result()
            finally:
                if gen is not None:
                    try:
                        gen.close()
                    except Exception:
                        pass
                asyncio.run_coroutine_threadsafe(chunk_queue.put(sentinel), loop).result()

        with self._state_lock:
            self._queue_count += 1
        try:
            async with self._async_lock:
                with self._state_lock:
                    self._is_inferencing = True
                    self._active_engine = "voxcpm2"
                worker_future = loop.run_in_executor(self._executor, _producer)
                try:
                    while True:
                        item = await chunk_queue.get()
                        if item is sentinel:
                            break
                        if isinstance(item, Exception):
                            raise item
                        yield item
                    self.voxcpm2.total_generations += 1
                finally:
                    cancel_event.set()
                    while not chunk_queue.empty():
                        try:
                            chunk_queue.get_nowait()
                        except asyncio.QueueEmpty:
                            break
                    try:
                        await worker_future
                    except Exception:
                        pass
                    with self._state_lock:
                        self._is_inferencing = False
                        self._active_engine = None
        finally:
            with self._state_lock:
                self._queue_count = max(0, self._queue_count - 1)

    # ---------- Shared Lazy FunASR ----------

    def _transcribe_sync(self, audio_path: str) -> str:
        if not settings.VOXCPM_ENABLE_ASR:
            raise RuntimeError("ASR 自动识别已通过配置禁用")
        with self._asr_lock:
            if self.asr_model is None:
                logger.info("Lazy-loading FunASR model: %s (cpu)", settings.VOXCPM_ASR_MODEL)
                from funasr import AutoModel

                self.asr_model = AutoModel(
                    model=settings.VOXCPM_ASR_MODEL,
                    disable_update=True,
                    device="cpu",
                )
                self.asr_loaded = True
                self.asr_status = f"已加载 ({settings.VOXCPM_ASR_MODEL} / cpu)"
            res = self.asr_model.generate(
                input=audio_path,
                language="auto",
                use_itn=True,
            )
            if not res or not isinstance(res, list):
                return ""
            raw_text = str(res[0].get("text", ""))
            return raw_text.split("|>")[-1].strip()

    async def transcribe(self, audio_path: str) -> str:
        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(self._asr_executor, self._transcribe_sync, audio_path)

    # ---------- Status ----------

    def get_status(self) -> Dict[str, Any]:
        with self._state_lock:
            is_inferencing = self._is_inferencing
            active_engine = self._active_engine
            queue_size = self._queue_count

        vox_st = self.voxcpm2.get_status()
        omni_st = self.omnivoice.get_status()
        total_generations = self.voxcpm2.total_generations + self.omnivoice.total_generations
        mps_available = bool(hasattr(torch.backends, "mps") and torch.backends.mps.is_available())

        # Keep top-level fields backward-compatible with original VoxCPM Studio schema
        primary = vox_st if vox_st["model_ready"] or not omni_st["model_ready"] else omni_st
        return {
            "status": "ready" if (vox_st["model_ready"] or omni_st["model_ready"]) else primary["status"],
            "model_ready": bool(vox_st["model_ready"] or omni_st["model_ready"]),
            "model_path": vox_st["model_path"],
            "architecture": primary["architecture"],
            "device": primary["device"],
            "dtype": primary["dtype"],
            "sample_rate": primary["sample_rate"],
            "load_time_seconds": primary["load_time_seconds"],
            "is_inferencing": is_inferencing,
            "active_engine": active_engine,
            "queue_size": queue_size,
            "total_generations": total_generations,
            "denoiser_available": vox_st["denoiser_available"],
            "denoiser_status": vox_st["denoiser_status"],
            "asr_available": settings.VOXCPM_ENABLE_ASR,
            "asr_loaded": self.asr_loaded,
            "asr_status": self.asr_status,
            "auth_enabled": bool(settings.VOXCPM_API_KEY),
            "torch_version": torch.__version__,
            "mps_available": mps_available,
            "error": primary["error"],
            "engines": {
                "voxcpm2": vox_st,
                "omnivoice": omni_st,
            },
        }

    def shutdown(self) -> None:
        self._executor.shutdown(wait=False, cancel_futures=True)
        self._asr_executor.shutdown(wait=False, cancel_futures=True)


engine = StudioEngineManager()
