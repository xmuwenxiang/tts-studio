"""VoxCPM2 inference engine with thread-safe MPS serialization, streaming, and lazy ASR."""

from __future__ import annotations

import asyncio
import logging
import os
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from typing import Any, AsyncIterator, Dict, Optional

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


@dataclass
class GenerationResult:
    wav: np.ndarray
    sample_rate: int
    duration: float
    inference_time: float
    rtf: float
    seed: Optional[int]


class VoxCPMEngine:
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

        self.denoiser_available: bool = False
        self.denoiser_status: str = "未初始化"

        self.asr_model = None
        self.asr_loaded: bool = False
        self.asr_status: str = "按需懒加载（未加载）" if settings.VOXCPM_ENABLE_ASR else "已禁用"
        self._asr_lock = threading.Lock()

        # Single-thread executor + asyncio lock to serialize MPS inference safely
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="voxcpm-infer")
        self._asr_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="voxcpm-asr")
        self._async_lock = asyncio.Lock()
        self._queue_count: int = 0
        self._is_inferencing: bool = False
        self._total_generations: int = 0
        self._state_lock = threading.Lock()

    def _resolve_zipenhancer_path(self) -> Optional[str]:
        local_dir = Path(settings.VOXCPM_ZIPENHANCER_PATH)
        if local_dir.is_dir() and any(local_dir.iterdir()):
            return str(local_dir)
        return "iic/speech_zipenhancer_ans_multiloss_16k_base"

    def load_sync(self) -> None:
        """Load VoxCPM2 model synchronously inside the inference worker thread."""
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

            # First load core TTS model without denoiser so denoiser issues never block startup
            instance = voxcpm.VoxCPM.from_pretrained(
                hf_model_id=model_path,
                load_denoiser=False,
                local_files_only=is_local,
                optimize=optimize,
                device=resolved_device,
            )

            # Optional denoiser initialization with graceful fallback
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

    async def load(self) -> None:
        loop = asyncio.get_running_loop()
        await loop.run_in_executor(self._executor, self.load_sync)

    def _mps_sync_and_cleanup(self) -> None:
        if self.device == "mps" and hasattr(torch, "mps"):
            try:
                torch.mps.synchronize()
            except Exception:
                pass

    def _run_generate_sync(
        self,
        *,
        final_text: str,
        reference_wav_path: Optional[str],
        prompt_wav_path: Optional[str],
        prompt_text: Optional[str],
        cfg_value: float,
        inference_timesteps: int,
        normalize: bool,
        denoise: bool,
        seed: Optional[int],
    ) -> GenerationResult:
        if self.model is None or self.status != "ready":
            raise RuntimeError("VoxCPM2 模型尚未就绪")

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
        self._mps_sync_and_cleanup()
        inference_time = time.perf_counter() - t0

        wav_np = np.asarray(wav, dtype=np.float32).reshape(-1)
        sr = int(self.sample_rate)
        duration = float(len(wav_np)) / float(sr) if sr > 0 else 0.0
        rtf = inference_time / duration if duration > 0 else 0.0
        actual_seed = getattr(self.model.tts_model, "last_successful_seed", seed)

        return GenerationResult(
            wav=wav_np,
            sample_rate=sr,
            duration=duration,
            inference_time=inference_time,
            rtf=rtf,
            seed=int(actual_seed) if actual_seed is not None else seed,
        )

    async def generate(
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
        if self.status != "ready" or self.model is None:
            raise RuntimeError(f"模型当前状态为 {self.status}，请稍候重试")

        final_text = compose_voxcpm2_text(text, control_instruction)

        with self._state_lock:
            self._queue_count += 1
        try:
            async with self._async_lock:
                with self._state_lock:
                    self._is_inferencing = True
                try:
                    loop = asyncio.get_running_loop()
                    result = await loop.run_in_executor(
                        self._executor,
                        lambda: self._run_generate_sync(
                            final_text=final_text,
                            reference_wav_path=reference_wav_path,
                            prompt_wav_path=prompt_wav_path,
                            prompt_text=prompt_text,
                            cfg_value=cfg_value,
                            inference_timesteps=inference_timesteps,
                            normalize=normalize,
                            denoise=denoise,
                            seed=seed,
                        ),
                    )
                    with self._state_lock:
                        self._total_generations += 1
                    return result
                finally:
                    with self._state_lock:
                        self._is_inferencing = False
        finally:
            with self._state_lock:
                self._queue_count = max(0, self._queue_count - 1)

    async def generate_streaming(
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
    ) -> AsyncIterator[np.ndarray]:
        """Stream float32 waveform chunks from model.generate_streaming safely off the event loop."""
        if self.status != "ready" or self.model is None:
            raise RuntimeError(f"模型当前状态为 {self.status}，请稍候重试")

        final_text = compose_voxcpm2_text(text, control_instruction)
        effective_denoise = bool(denoise and self.denoiser_available)
        loop = asyncio.get_running_loop()
        chunk_queue: asyncio.Queue[Any] = asyncio.Queue(maxsize=32)
        cancel_event = threading.Event()
        sentinel = object()

        def _producer() -> None:
            gen = None
            try:
                gen = self.model.generate_streaming(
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
                for chunk in gen:
                    if cancel_event.is_set():
                        break
                    arr = np.asarray(chunk, dtype=np.float32).reshape(-1)
                    fut = asyncio.run_coroutine_threadsafe(chunk_queue.put(arr), loop)
                    fut.result()
                self._mps_sync_and_cleanup()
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
                worker_future = loop.run_in_executor(self._executor, _producer)
                try:
                    while True:
                        item = await chunk_queue.get()
                        if item is sentinel:
                            break
                        if isinstance(item, Exception):
                            raise item
                        yield item
                    with self._state_lock:
                        self._total_generations += 1
                finally:
                    cancel_event.set()
                    # Drain queue so producer cannot block on put()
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
        finally:
            with self._state_lock:
                self._queue_count = max(0, self._queue_count - 1)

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

    def get_status(self) -> Dict[str, Any]:
        with self._state_lock:
            is_inferencing = self._is_inferencing
            queue_size = self._queue_count
            total_generations = self._total_generations

        mps_available = bool(hasattr(torch.backends, "mps") and torch.backends.mps.is_available())
        return {
            "status": self.status,
            "model_ready": self.status == "ready",
            "model_path": self.model_path,
            "architecture": self.architecture,
            "device": self.device,
            "dtype": self.dtype,
            "sample_rate": self.sample_rate,
            "load_time_seconds": self.load_time_seconds,
            "is_inferencing": is_inferencing,
            "queue_size": queue_size,
            "total_generations": total_generations,
            "denoiser_available": self.denoiser_available,
            "denoiser_status": self.denoiser_status,
            "asr_available": settings.VOXCPM_ENABLE_ASR,
            "asr_loaded": self.asr_loaded,
            "asr_status": self.asr_status,
            "auth_enabled": bool(settings.VOXCPM_API_KEY),
            "torch_version": torch.__version__,
            "mps_available": mps_available,
            "error": self.error,
        }

    def shutdown(self) -> None:
        self._executor.shutdown(wait=False, cancel_futures=True)
        self._asr_executor.shutdown(wait=False, cancel_futures=True)


engine = VoxCPMEngine()
