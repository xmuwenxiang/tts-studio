"""FastAPI application for VoxCPM Studio (OpenAI-compatible + Native REST/Streaming + Web UI)."""

from __future__ import annotations

import json
import logging
import os
import secrets
import sys
import tempfile
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, AsyncIterator, Dict, List, Optional, Tuple

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles

from .audio_utils import (
    encode_audio_bytes,
    float32_to_pcm16_bytes,
    get_mime_type,
    make_streaming_wav_header,
    save_upload_as_clean_wav,
)
from .config import settings
from .database import db
from .engine import engine
from .presets import BUILTIN_VOICES, OPENAI_VOICE_ALIASES, get_builtin_voice
from .schemas import OpenAISpeechRequest, TTSGenerateJSONRequest

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
    handlers=[logging.StreamHandler(sys.stdout)],
)
logger = logging.getLogger("voxcpm_studio.api")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings.ensure_dirs()
    logger.info("Starting VoxCPM Studio server ...")
    await engine.load()
    yield
    logger.info("Shutting down VoxCPM Studio server ...")
    engine.shutdown()


app = FastAPI(
    title="VoxCPM Studio API",
    description="OpenBMB/VoxCPM2 本地语音合成工作台与 OpenAI 兼容 API 服务",
    version="1.0.0",
    lifespan=lifespan,
    docs_url="/docs",
    redoc_url="/redoc",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------- Optional Bearer Auth ----------


def verify_api_key(authorization: Optional[str] = Header(default=None)) -> None:
    expected = settings.VOXCPM_API_KEY
    if not expected:
        return
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or invalid Authorization Bearer token")
    token = authorization[len("Bearer ") :].strip()
    if not secrets.compare_digest(token, expected):
        raise HTTPException(status_code=401, detail="Invalid API key")


# ---------- Helpers ----------


def _parse_bool(value: Any, default: bool = False) -> bool:
    if value is None:
        return default
    if isinstance(value, bool):
        return value
    s = str(value).strip().lower()
    if s in {"1", "true", "yes", "on"}:
        return True
    if s in {"0", "false", "no", "off", ""}:
        return False
    return default


def _parse_optional_int(value: Any) -> Optional[int]:
    if value is None or str(value).strip() == "":
        return None
    try:
        return int(value)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"无效的整数参数: {value}") from exc


def _parse_tags(raw_tags: Optional[str]) -> List[str]:
    if not raw_tags or not raw_tags.strip():
        return []
    raw = raw_tags.strip()
    if raw.startswith("["):
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, list):
                return [str(t).strip() for t in parsed if str(t).strip()]
        except json.JSONDecodeError:
            pass
    return [t.strip() for t in raw.replace("，", ",").split(",") if t.strip()]


async def _parse_tts_request(
    request: Request,
) -> Tuple[Dict[str, Any], Optional[Path]]:
    """Parse either application/json or multipart/form-data TTS request.

    Returns (params_dict, optional_temp_wav_path_to_cleanup).
    """
    content_type = (request.headers.get("content-type") or "").lower()
    temp_wav_path: Optional[Path] = None

    if "multipart/form-data" in content_type:
        form = await request.form()
        mode = str(form.get("mode") or "standard").strip()
        text = str(form.get("text") or "").strip()
        control_instruction = str(
            form.get("control_instruction") or form.get("instruct") or ""
        ).strip()
        voice_id = str(form.get("voice_id") or "").strip() or None
        prompt_text = str(form.get("prompt_text") or "").strip()
        cfg_value = float(form.get("cfg_value") or 2.0)
        inference_timesteps = int(form.get("inference_timesteps") or 10)
        normalize = _parse_bool(form.get("normalize"), False)
        denoise = _parse_bool(form.get("denoise"), False)
        seed = _parse_optional_int(form.get("seed"))
        fmt = str(form.get("format") or "wav").strip().lower()

        upload = form.get("reference_audio") or form.get("prompt_audio") or form.get("file")
        if upload is not None and hasattr(upload, "read"):
            raw_bytes = await upload.read()
            if raw_bytes:
                tmp_id = uuid.uuid4().hex
                temp_wav_path = settings.TMP_DIR / f"ref_{tmp_id}.wav"
                save_upload_as_clean_wav(
                    raw_bytes,
                    getattr(upload, "filename", "upload.wav") or "upload.wav",
                    temp_wav_path,
                )

        params = {
            "mode": mode,
            "text": text,
            "control_instruction": control_instruction,
            "voice_id": voice_id,
            "prompt_text": prompt_text,
            "cfg_value": cfg_value,
            "inference_timesteps": inference_timesteps,
            "normalize": normalize,
            "denoise": denoise,
            "seed": seed,
            "format": fmt,
        }
        return params, temp_wav_path

    # Default: JSON body
    try:
        payload = await request.json()
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"无法解析请求体: {exc}") from exc

    parsed = TTSGenerateJSONRequest.model_validate(payload)
    control = parsed.control_instruction or parsed.instruct or ""
    params = {
        "mode": parsed.mode,
        "text": parsed.text.strip(),
        "control_instruction": control.strip(),
        "voice_id": parsed.voice_id.strip() if parsed.voice_id else None,
        "prompt_text": (parsed.prompt_text or "").strip(),
        "cfg_value": parsed.cfg_value,
        "inference_timesteps": parsed.inference_timesteps,
        "normalize": parsed.normalize,
        "denoise": parsed.denoise,
        "seed": parsed.seed,
        "format": parsed.format.lower(),
    }
    return params, None


def _resolve_generation_inputs(
    params: Dict[str, Any],
    uploaded_wav_path: Optional[Path],
) -> Dict[str, Any]:
    """Validate and resolve mode-specific VoxCPM2 inference inputs."""
    mode = params["mode"]
    text = params["text"]
    if not text:
        raise HTTPException(status_code=400, detail="合成文本不能为空")

    if mode not in {"standard", "voice_design", "controllable_clone", "ultimate_clone"}:
        raise HTTPException(status_code=400, detail=f"不支持的合成模式: {mode}")

    voice_id = params.get("voice_id")
    control_instruction = params.get("control_instruction", "")
    prompt_text = params.get("prompt_text", "")

    voice_name = ""
    reference_wav_path: Optional[str] = None
    prompt_wav_path: Optional[str] = None
    effective_prompt_text: Optional[str] = None
    effective_control: Optional[str] = None

    custom_voice = db.get_voice(voice_id) if voice_id else None
    builtin_voice = get_builtin_voice(voice_id) if (voice_id and not custom_voice) else None

    if uploaded_wav_path is not None:
        reference_wav_path = str(uploaded_wav_path)
        voice_name = "临时上传音频"
    elif custom_voice is not None:
        wav_file = settings.VOICES_DIR / custom_voice["audio_filename"]
        if not wav_file.exists():
            raise HTTPException(status_code=404, detail=f"音色音频文件丢失: {voice_id}")
        reference_wav_path = str(wav_file)
        voice_name = custom_voice["name"]
        if not prompt_text and custom_voice.get("prompt_text"):
            prompt_text = custom_voice["prompt_text"]
    elif builtin_voice is not None:
        voice_name = builtin_voice["name"]
    elif voice_id and voice_id in OPENAI_VOICE_ALIASES:
        voice_name = f"OpenAI ({voice_id})"

    if mode == "standard":
        effective_control = None
        reference_wav_path = None
        prompt_wav_path = None
        effective_prompt_text = None
        voice_name = voice_name or "默认标准音色"

    elif mode == "voice_design":
        if not control_instruction:
            if builtin_voice:
                control_instruction = builtin_voice["description"]
            elif voice_id and voice_id in OPENAI_VOICE_ALIASES:
                control_instruction = OPENAI_VOICE_ALIASES[voice_id]
        if not control_instruction:
            raise HTTPException(status_code=400, detail="音色设计模式需要提供音色描述 (control_instruction) 或选择内置音色预设")
        effective_control = control_instruction
        reference_wav_path = None
        prompt_wav_path = None
        effective_prompt_text = None
        voice_name = voice_name or "自定义音色设计"

    elif mode == "controllable_clone":
        if not reference_wav_path:
            raise HTTPException(status_code=400, detail="可控声音克隆模式需要上传参考音频或选择自定义音色")
        effective_control = control_instruction or None
        prompt_wav_path = None
        effective_prompt_text = None

    elif mode == "ultimate_clone":
        if not reference_wav_path:
            raise HTTPException(status_code=400, detail="极致克隆模式需要上传参考音频或选择自定义音色")
        if not prompt_text:
            raise HTTPException(status_code=400, detail="极致克隆模式需要提供参考音频文本 (prompt_text)")
        # Per VoxCPM2 official best practice: pass both prompt_wav_path+prompt_text AND reference_wav_path
        prompt_wav_path = reference_wav_path
        effective_prompt_text = prompt_text
        # Ultimate clone disables control_instruction per official VoxCPM2 spec
        effective_control = None

    return {
        "mode": mode,
        "text": text,
        "voice_id": voice_id or "",
        "voice_name": voice_name,
        "control_instruction": effective_control or "",
        "prompt_text": effective_prompt_text or "",
        "reference_wav_path": reference_wav_path,
        "prompt_wav_path": prompt_wav_path,
        "effective_control": effective_control,
        "effective_prompt_text": effective_prompt_text,
    }


def _cleanup_file(path: Optional[Path]) -> None:
    if path is not None:
        try:
            path.unlink(missing_ok=True)
        except OSError:
            pass


# ---------- System & Health Endpoints ----------


@app.get("/api/health", tags=["System"])
async def health_check() -> Dict[str, Any]:
    st = engine.get_status()
    return {
        "status": "ok" if st["model_ready"] else st["status"],
        "model_ready": st["model_ready"],
        "device": st["device"],
        "sample_rate": st["sample_rate"],
    }


@app.get("/api/system/status", tags=["System"], dependencies=[Depends(verify_api_key)])
async def system_status() -> Dict[str, Any]:
    return engine.get_status()


# ---------- OpenAI Compatible Endpoints ----------


@app.get("/v1/models", tags=["OpenAI Compatible"], dependencies=[Depends(verify_api_key)])
async def openai_list_models() -> Dict[str, Any]:
    created = int(time.time())
    st = engine.get_status()
    return {
        "object": "list",
        "data": [
            {
                "id": "voxcpm2",
                "object": "model",
                "created": created,
                "owned_by": "OpenBMB",
                "metadata": {
                    "architecture": st["architecture"],
                    "device": st["device"],
                    "sample_rate": st["sample_rate"],
                    "ready": st["model_ready"],
                },
            },
            {
                "id": "OpenBMB/VoxCPM2",
                "object": "model",
                "created": created,
                "owned_by": "OpenBMB",
            },
            {
                "id": "tts-1",
                "object": "model",
                "created": created,
                "owned_by": "voxcpm-studio-alias",
            },
            {
                "id": "tts-1-hd",
                "object": "model",
                "created": created,
                "owned_by": "voxcpm-studio-alias",
            },
        ],
    }


@app.post("/v1/audio/speech", tags=["OpenAI Compatible"], dependencies=[Depends(verify_api_key)])
async def openai_audio_speech(req: OpenAISpeechRequest):
    if engine.status != "ready":
        raise HTTPException(status_code=503, detail=f"Model not ready (status={engine.status})")

    text = req.input.strip()
    if not text:
        raise HTTPException(status_code=400, detail="input must be a non-empty string")

    instruct = (req.instruct or req.control or "").strip()
    voice_key = (req.voice or "alloy").strip()

    reference_wav_path: Optional[str] = None
    prompt_wav_path: Optional[str] = None
    prompt_text: Optional[str] = None
    effective_control: Optional[str] = None

    custom_voice = db.get_voice(voice_key)
    builtin_voice = get_builtin_voice(voice_key) if not custom_voice else None

    if custom_voice is not None:
        wav_file = settings.VOICES_DIR / custom_voice["audio_filename"]
        if not wav_file.exists():
            raise HTTPException(status_code=404, detail=f"Custom voice audio missing: {voice_key}")
        reference_wav_path = str(wav_file)
        if instruct:
            # Controllable clone with style instruction
            effective_control = instruct
        elif custom_voice.get("prompt_text"):
            # Ultimate clone using stored transcript
            prompt_wav_path = reference_wav_path
            prompt_text = custom_voice["prompt_text"]
    elif builtin_voice is not None:
        desc = builtin_voice["description"]
        effective_control = f"{desc}，{instruct}" if instruct else desc
    elif voice_key.lower() in OPENAI_VOICE_ALIASES:
        desc = OPENAI_VOICE_ALIASES[voice_key.lower()]
        effective_control = f"{desc}. {instruct}" if instruct else desc
    elif voice_key.lower() in {"default", "standard", ""}:
        effective_control = instruct or None
    else:
        # Allow passing a natural language voice description directly as `voice`
        effective_control = f"{voice_key}, {instruct}" if instruct else voice_key

    if req.stream:
        stream_fmt = "pcm" if req.response_format == "pcm" else "wav"

        async def _audio_stream() -> AsyncIterator[bytes]:
            if stream_fmt == "wav":
                yield make_streaming_wav_header(sample_rate=engine.sample_rate)
            async for chunk in engine.generate_streaming(
                text=text,
                control_instruction=effective_control,
                reference_wav_path=reference_wav_path,
                prompt_wav_path=prompt_wav_path,
                prompt_text=prompt_text,
                cfg_value=req.cfg_value,
                inference_timesteps=req.inference_timesteps,
                normalize=req.normalize,
                denoise=req.denoise,
                seed=req.seed,
            ):
                yield float32_to_pcm16_bytes(chunk)

        return StreamingResponse(
            _audio_stream(),
            media_type=get_mime_type(stream_fmt),
            headers={
                "X-Sample-Rate": str(engine.sample_rate),
                "X-Audio-Channels": "1",
                "X-Audio-Format": stream_fmt,
            },
        )

    result = await engine.generate(
        text=text,
        control_instruction=effective_control,
        reference_wav_path=reference_wav_path,
        prompt_wav_path=prompt_wav_path,
        prompt_text=prompt_text,
        cfg_value=req.cfg_value,
        inference_timesteps=req.inference_timesteps,
        normalize=req.normalize,
        denoise=req.denoise,
        seed=req.seed,
    )

    audio_bytes = encode_audio_bytes(
        result.wav,
        result.sample_rate,
        fmt=req.response_format,
        speed=req.speed,
    )
    return Response(
        content=audio_bytes,
        media_type=get_mime_type(req.response_format),
        headers={
            "Content-Disposition": f'inline; filename="speech.{req.response_format}"',
            "X-Sample-Rate": str(result.sample_rate),
            "X-Audio-Duration": f"{result.duration:.3f}",
            "X-Inference-Time": f"{result.inference_time:.3f}",
            "X-RTF": f"{result.rtf:.4f}",
            "X-Seed": str(result.seed or ""),
        },
    )


# ---------- Native VoxCPM TTS & Streaming Endpoints ----------


@app.post("/api/tts/generate", tags=["TTS"], dependencies=[Depends(verify_api_key)])
async def tts_generate(request: Request) -> Dict[str, Any]:
    if engine.status != "ready":
        raise HTTPException(status_code=503, detail=f"模型尚未就绪 (当前状态: {engine.status})")

    params, temp_wav_path = await _parse_tts_request(request)
    try:
        resolved = _resolve_generation_inputs(params, temp_wav_path)
        fmt = params["format"]
        if fmt not in {"wav", "mp3", "flac"}:
            raise HTTPException(status_code=400, detail="输出格式仅支持 wav / mp3 / flac")

        result = await engine.generate(
            text=resolved["text"],
            control_instruction=resolved["effective_control"],
            reference_wav_path=resolved["reference_wav_path"],
            prompt_wav_path=resolved["prompt_wav_path"],
            prompt_text=resolved["effective_prompt_text"],
            cfg_value=params["cfg_value"],
            inference_timesteps=params["inference_timesteps"],
            normalize=params["normalize"],
            denoise=params["denoise"],
            seed=params["seed"],
        )

        audio_bytes = encode_audio_bytes(result.wav, result.sample_rate, fmt=fmt)
        item_id = uuid.uuid4().hex[:16]
        audio_filename = f"{item_id}.{fmt}"
        out_path = settings.OUTPUTS_DIR / audio_filename
        out_path.write_bytes(audio_bytes)

        record = db.create_history(
            item_id=item_id,
            mode=resolved["mode"],
            text=resolved["text"],
            control_instruction=resolved["control_instruction"],
            voice_id=resolved["voice_id"],
            voice_name=resolved["voice_name"],
            prompt_text=resolved["prompt_text"],
            cfg_value=params["cfg_value"],
            inference_timesteps=params["inference_timesteps"],
            normalize=params["normalize"],
            denoise=bool(params["denoise"] and engine.denoiser_available),
            seed=result.seed,
            fmt=fmt,
            audio_filename=audio_filename,
            duration=result.duration,
            sample_rate=result.sample_rate,
            inference_time=result.inference_time,
            rtf=result.rtf,
        )
        return record
    finally:
        _cleanup_file(temp_wav_path)


@app.post("/api/tts/stream", tags=["TTS"], dependencies=[Depends(verify_api_key)])
async def tts_stream(request: Request):
    if engine.status != "ready":
        raise HTTPException(status_code=503, detail=f"模型尚未就绪 (当前状态: {engine.status})")

    params, temp_wav_path = await _parse_tts_request(request)
    try:
        resolved = _resolve_generation_inputs(params, temp_wav_path)
    except Exception:
        _cleanup_file(temp_wav_path)
        raise

    stream_fmt = "pcm" if params["format"] == "pcm" else "wav"

    async def _chunk_iterator() -> AsyncIterator[bytes]:
        try:
            if stream_fmt == "wav":
                yield make_streaming_wav_header(sample_rate=engine.sample_rate)
            async for chunk in engine.generate_streaming(
                text=resolved["text"],
                control_instruction=resolved["effective_control"],
                reference_wav_path=resolved["reference_wav_path"],
                prompt_wav_path=resolved["prompt_wav_path"],
                prompt_text=resolved["effective_prompt_text"],
                cfg_value=params["cfg_value"],
                inference_timesteps=params["inference_timesteps"],
                normalize=params["normalize"],
                denoise=params["denoise"],
                seed=params["seed"],
            ):
                yield float32_to_pcm16_bytes(chunk)
        finally:
            _cleanup_file(temp_wav_path)

    return StreamingResponse(
        _chunk_iterator(),
        media_type=get_mime_type(stream_fmt),
        headers={
            "X-Sample-Rate": str(engine.sample_rate),
            "X-Audio-Channels": "1",
            "X-Audio-Format": stream_fmt,
            "Cache-Control": "no-cache",
        },
    )


# ---------- Voice Library CRUD ----------


@app.get("/api/voices", tags=["Voices"], dependencies=[Depends(verify_api_key)])
async def list_voices() -> Dict[str, Any]:
    custom_voices = db.list_voices()
    return {
        "builtin": BUILTIN_VOICES,
        "custom": custom_voices,
        "openai_aliases": [
            {"id": k, "description": v} for k, v in OPENAI_VOICE_ALIASES.items()
        ],
        "voices": [*custom_voices, *BUILTIN_VOICES],
    }


@app.post("/api/voices", tags=["Voices"], dependencies=[Depends(verify_api_key)])
async def create_voice(
    file: UploadFile = File(...),
    name: str = Form(...),
    description: str = Form(default=""),
    prompt_text: str = Form(default=""),
    tags: str = Form(default=""),
) -> Dict[str, Any]:
    clean_name = name.strip()
    if not clean_name:
        raise HTTPException(status_code=400, detail="音色名称不能为空")

    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="上传的参考音频文件为空")

    voice_id = f"voice-{uuid.uuid4().hex[:12]}"
    audio_filename = f"{voice_id}.wav"
    dst_path = settings.VOICES_DIR / audio_filename

    try:
        duration, sample_rate = save_upload_as_clean_wav(
            raw_bytes,
            file.filename or "reference.wav",
            dst_path,
        )
    except Exception as exc:
        _cleanup_file(dst_path)
        raise HTTPException(status_code=400, detail=f"音频解码失败: {exc}") from exc

    if duration < 0.3:
        _cleanup_file(dst_path)
        raise HTTPException(status_code=400, detail="参考音频时长过短（至少需要 0.3 秒）")

    voice = db.create_voice(
        voice_id=voice_id,
        name=clean_name,
        description=description.strip(),
        prompt_text=prompt_text.strip(),
        tags=_parse_tags(tags),
        audio_filename=audio_filename,
        duration=duration,
        sample_rate=sample_rate,
    )
    return voice


@app.get("/api/voices/{voice_id}/audio", tags=["Voices"])
async def get_voice_audio(voice_id: str):
    voice = db.get_voice(voice_id)
    if not voice:
        raise HTTPException(status_code=404, detail="音色不存在")
    file_path = settings.VOICES_DIR / voice["audio_filename"]
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="音色音频文件不存在")
    return FileResponse(
        path=str(file_path),
        media_type="audio/wav",
        filename=f"{voice['name']}.wav",
    )


@app.delete("/api/voices/{voice_id}", tags=["Voices"], dependencies=[Depends(verify_api_key)])
async def delete_voice(voice_id: str) -> Dict[str, Any]:
    if get_builtin_voice(voice_id):
        raise HTTPException(status_code=400, detail="内置预设音色不可删除")
    deleted = db.delete_voice(voice_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="音色不存在")
    _cleanup_file(settings.VOICES_DIR / deleted["audio_filename"])
    return {"deleted": True, "id": voice_id}


# ---------- Generation History CRUD ----------


@app.get("/api/history", tags=["History"], dependencies=[Depends(verify_api_key)])
async def list_history(
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    mode: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    return db.list_history(limit=limit, offset=offset, mode=mode, search=search)


@app.get("/api/history/{item_id}/audio", tags=["History"])
async def get_history_audio(item_id: str):
    item = db.get_history(item_id)
    if not item:
        raise HTTPException(status_code=404, detail="历史记录不存在")
    file_path = settings.OUTPUTS_DIR / item["audio_filename"]
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="音频文件不存在")
    return FileResponse(
        path=str(file_path),
        media_type=get_mime_type(item["format"]),
        filename=f"voxcpm_{item_id}.{item['format']}",
    )


@app.delete("/api/history/{item_id}", tags=["History"], dependencies=[Depends(verify_api_key)])
async def delete_history(item_id: str) -> Dict[str, Any]:
    deleted = db.delete_history(item_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="历史记录不存在")
    _cleanup_file(settings.OUTPUTS_DIR / deleted["audio_filename"])
    return {"deleted": True, "id": item_id}


# ---------- Optional Lazy ASR Endpoint ----------


@app.post("/api/asr/transcribe", tags=["ASR"], dependencies=[Depends(verify_api_key)])
async def asr_transcribe(
    file: Optional[UploadFile] = File(default=None),
    voice_id: Optional[str] = Form(default=None),
) -> Dict[str, Any]:
    temp_wav: Optional[Path] = None
    target_path: Optional[Path] = None

    try:
        if file is not None:
            raw_bytes = await file.read()
            if not raw_bytes:
                raise HTTPException(status_code=400, detail="音频文件为空")
            temp_wav = settings.TMP_DIR / f"asr_{uuid.uuid4().hex}.wav"
            save_upload_as_clean_wav(raw_bytes, file.filename or "audio.wav", temp_wav)
            target_path = temp_wav
        elif voice_id:
            voice = db.get_voice(voice_id)
            if not voice:
                raise HTTPException(status_code=404, detail="音色不存在")
            target_path = settings.VOICES_DIR / voice["audio_filename"]
            if not target_path.exists():
                raise HTTPException(status_code=404, detail="音色音频文件不存在")
        else:
            raise HTTPException(status_code=400, detail="请上传音频文件或提供 voice_id")

        t0 = time.perf_counter()
        text = await engine.transcribe(str(target_path))
        elapsed = round(time.perf_counter() - t0, 3)
        return {"text": text, "elapsed_seconds": elapsed}
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("ASR transcription failed: %s", exc)
        raise HTTPException(status_code=500, detail=f"ASR 识别失败: {exc}") from exc
    finally:
        _cleanup_file(temp_wav)


# ---------- Static Frontend Hosting (Single-Port Ready) ----------

if settings.FRONTEND_DIST_DIR.is_dir():
    assets_dir = settings.FRONTEND_DIST_DIR / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="frontend-assets")


@app.get("/{full_path:path}", include_in_schema=False)
async def serve_spa(full_path: str):
    # Do not swallow API / OpenAI / OpenAPI paths
    if full_path.startswith(("api/", "v1/", "docs", "redoc", "openapi.json")):
        return JSONResponse(status_code=404, content={"detail": "Not Found"})

    dist_dir = settings.FRONTEND_DIST_DIR
    if not dist_dir.is_dir():
        return JSONResponse(
            status_code=200,
            content={
                "message": "VoxCPM Studio API is running. Frontend has not been built yet (run npm run build in frontend/).",
                "docs": "/docs",
            },
        )

    candidate = (dist_dir / full_path).resolve()
    if full_path and candidate.is_file() and str(candidate).startswith(str(dist_dir.resolve())):
        return FileResponse(str(candidate))

    index_html = dist_dir / "index.html"
    if index_html.is_file():
        return FileResponse(str(index_html))

    return JSONResponse(status_code=404, content={"detail": "index.html not found"})
