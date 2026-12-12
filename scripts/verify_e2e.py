#!/usr/bin/env python3
"""End-to-end verification script against a live VoxCPM Studio server with real VoxCPM2 weights."""

from __future__ import annotations

import io
import json
import sys
import time
import wave
from pathlib import Path

import httpx
import numpy as np
import soundfile as sf


def inspect_wav_bytes(data: bytes) -> dict:
    arr, sr = sf.read(io.BytesIO(data), dtype="float32", always_2d=False)
    if arr.ndim > 1:
        arr = arr.mean(axis=1)
    dur = len(arr) / float(sr) if sr > 0 else 0.0
    rms = float(np.sqrt(np.mean(arr ** 2))) if len(arr) > 0 else 0.0
    peak = float(np.max(np.abs(arr))) if len(arr) > 0 else 0.0
    return {"sample_rate": int(sr), "duration": round(dur, 3), "rms": round(rms, 5), "peak": round(peak, 5)}


def inspect_streaming_wav_bytes(data: bytes) -> dict:
    # Streaming WAV header has 0xFFFFFFFF sizes; parse 44-byte header + raw PCM16 body
    assert data[:4] == b"RIFF" and data[8:12] == b"WAVE", "Invalid WAV header in stream"
    sr = int.from_bytes(data[24:28], "little")
    pcm = np.frombuffer(data[44:], dtype="<i2").astype(np.float32) / 32768.0
    dur = len(pcm) / float(sr) if sr > 0 else 0.0
    rms = float(np.sqrt(np.mean(pcm ** 2))) if len(pcm) > 0 else 0.0
    return {"sample_rate": sr, "duration": round(dur, 3), "rms": round(rms, 5), "bytes": len(data)}


def main() -> None:
    base = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000"
    results: dict = {"base_url": base, "checks": {}}

    with httpx.Client(base_url=base, timeout=180.0) as client:
        # 1. Health & System Status
        r_health = client.get("/api/health")
        r_health.raise_for_status()
        health = r_health.json()
        assert health["model_ready"] is True, f"Model not ready: {health}"

        r_status = client.get("/api/system/status")
        r_status.raise_for_status()
        status = r_status.json()
        assert status["sample_rate"] == 48000
        results["checks"]["health"] = health
        results["checks"]["status"] = status
        print(f"[1/7] Health & Status OK | device={status['device']} dtype={status['dtype']} sr={status['sample_rate']} load={status['load_time_seconds']}s denoiser={status['denoiser_available']}")

        # 2. /v1/models
        r_models = client.get("/v1/models")
        r_models.raise_for_status()
        models_json = r_models.json()
        assert models_json["object"] == "list" and len(models_json["data"]) >= 1
        results["checks"]["v1_models"] = [m["id"] for m in models_json["data"]]
        print(f"[2/7] /v1/models OK | models={results['checks']['v1_models']}")

        # 3. /api/tts/generate - Standard mode
        r_std = client.post(
            "/api/tts/generate",
            json={
                "mode": "standard",
                "text": "你好，这是 VoxCPM2 标准合成模式的端到端实测。",
                "cfg_value": 2.0,
                "inference_timesteps": 10,
                "seed": 101,
                "format": "wav",
            },
        )
        r_std.raise_for_status()
        std_meta = r_std.json()
        std_wav = client.get(std_meta["audio_url"]).content
        std_info = inspect_wav_bytes(std_wav)
        assert std_info["sample_rate"] == 48000
        assert std_info["duration"] > 0.5
        assert std_info["rms"] > 0.005, f"Silent audio detected: {std_info}"
        results["checks"]["tts_standard"] = {**std_meta, "wav_check": std_info}
        print(f"[3/7] Standard TTS OK | dur={std_info['duration']}s infer={std_meta['inference_time']}s rtf={std_meta['rtf']} rms={std_info['rms']}")

        # 4. /api/tts/generate - Voice Design mode
        r_vd = client.post(
            "/api/tts/generate",
            json={
                "mode": "voice_design",
                "text": "欢迎来到语音工作室，今天为你呈现清晰温暖的播报音色。",
                "control_instruction": "年轻女性，声音温柔清澈，语速适中，吐字清晰自然",
                "cfg_value": 2.0,
                "inference_timesteps": 10,
                "seed": 202,
                "format": "wav",
            },
        )
        r_vd.raise_for_status()
        vd_meta = r_vd.json()
        vd_wav = client.get(vd_meta["audio_url"]).content
        vd_info = inspect_wav_bytes(vd_wav)
        assert vd_info["sample_rate"] == 48000
        assert vd_info["duration"] > 0.5
        assert vd_info["rms"] > 0.005
        results["checks"]["tts_voice_design"] = {**vd_meta, "wav_check": vd_info}
        print(f"[4/7] Voice Design TTS OK | dur={vd_info['duration']}s infer={vd_meta['inference_time']}s rtf={vd_meta['rtf']} rms={vd_info['rms']}")

        # 5. Voices CRUD + Controllable Clone + Ultimate Clone
        # Upload the generated voice_design wav as a custom voice in Voice Library
        r_vcreate = client.post(
            "/api/voices",
            data={
                "name": "测试克隆音色",
                "description": "端到端自动验证创建的参考音色",
                "prompt_text": "欢迎来到语音工作室，今天为你呈现清晰温暖的播报音色。",
                "tags": "测试,女声,中文",
            },
            files={"file": ("ref_sample.wav", vd_wav, "audio/wav")},
        )
        r_vcreate.raise_for_status()
        created_voice = r_vcreate.json()
        voice_id = created_voice["id"]

        r_vlist = client.get("/api/voices")
        r_vlist.raise_for_status()
        vlist = r_vlist.json()
        assert any(v["id"] == voice_id for v in vlist["custom"])
        assert len(vlist["builtin"]) >= 5

        r_vaudio = client.get(created_voice["audio_url"])
        r_vaudio.raise_for_status()
        assert len(r_vaudio.content) > 1000

        # Controllable Clone using the saved voice_id
        r_cc = client.post(
            "/api/tts/generate",
            json={
                "mode": "controllable_clone",
                "voice_id": voice_id,
                "control_instruction": "语气欢快活泼，语速稍快",
                "text": "太棒了！现在正在测试可控声音克隆模式。",
                "cfg_value": 2.0,
                "inference_timesteps": 10,
                "denoise": status["denoiser_available"],
                "seed": 303,
                "format": "wav",
            },
        )
        r_cc.raise_for_status()
        cc_meta = r_cc.json()
        cc_wav = client.get(cc_meta["audio_url"]).content
        cc_info = inspect_wav_bytes(cc_wav)
        assert cc_info["sample_rate"] == 48000 and cc_info["duration"] > 0.5 and cc_info["rms"] > 0.005

        # Ultimate Clone using the saved voice_id + stored prompt_text
        r_uc = client.post(
            "/api/tts/generate",
            json={
                "mode": "ultimate_clone",
                "voice_id": voice_id,
                "prompt_text": created_voice["prompt_text"],
                "text": "极致克隆模式会连同参考音频的语气细节一起自然延续下来。",
                "cfg_value": 2.0,
                "inference_timesteps": 10,
                "seed": 404,
                "format": "wav",
            },
        )
        r_uc.raise_for_status()
        uc_meta = r_uc.json()
        uc_wav = client.get(uc_meta["audio_url"]).content
        uc_info = inspect_wav_bytes(uc_wav)
        assert uc_info["sample_rate"] == 48000 and uc_info["duration"] > 0.5 and uc_info["rms"] > 0.005

        results["checks"]["voice_create"] = created_voice
        results["checks"]["tts_controllable_clone"] = {**cc_meta, "wav_check": cc_info}
        results["checks"]["tts_ultimate_clone"] = {**uc_meta, "wav_check": uc_info}
        print(f"[5/7] Voices + Clone Modes OK | CC rtf={cc_meta['rtf']} rms={cc_info['rms']} | UC rtf={uc_meta['rtf']} rms={uc_info['rms']}")

        # 6. /api/tts/stream (chunked streaming WAV)
        t0 = time.perf_counter()
        ttfb = None
        chunks = []
        with client.stream(
            "POST",
            "/api/tts/stream",
            json={
                "mode": "standard",
                "text": "流式音频输出测试，验证低延迟分块传输。",
                "inference_timesteps": 10,
                "format": "wav",
            },
        ) as r_stream:
            r_stream.raise_for_status()
            for chunk in r_stream.iter_bytes():
                if chunk:
                    if ttfb is None:
                        ttfb = time.perf_counter() - t0
                    chunks.append(chunk)
        stream_total_time = time.perf_counter() - t0
        stream_bytes = b"".join(chunks)
        stream_info = inspect_streaming_wav_bytes(stream_bytes)
        assert len(chunks) >= 2, f"Expected multiple chunks, got {len(chunks)}"
        assert stream_info["sample_rate"] == 48000 and stream_info["duration"] > 0.5 and stream_info["rms"] > 0.005
        results["checks"]["tts_stream"] = {
            "chunks": len(chunks),
            "ttfb": round(ttfb or 0.0, 3),
            "total_time": round(stream_total_time, 3),
            **stream_info,
        }
        print(f"[6/7] Streaming TTS OK | chunks={len(chunks)} ttfb={ttfb:.2f}s total={stream_total_time:.2f}s dur={stream_info['duration']}s rms={stream_info['rms']}")

        # 7. OpenAI /v1/audio/speech (wav + mp3 + custom voice_id) & History/Voices DELETE CRUD
        r_oai = client.post(
            "/v1/audio/speech",
            json={
                "model": "voxcpm2",
                "voice": "nova",
                "input": "Hello from local VoxCPM2 OpenAI compatible endpoint.",
                "response_format": "wav",
                "speed": 1.0,
                "seed": 505,
            },
        )
        r_oai.raise_for_status()
        oai_info = inspect_wav_bytes(r_oai.content)
        assert oai_info["sample_rate"] == 48000 and oai_info["duration"] > 0.5 and oai_info["rms"] > 0.005

        r_oai_mp3 = client.post(
            "/v1/audio/speech",
            json={
                "model": "voxcpm2",
                "voice": voice_id,
                "input": "这是通过自定义音色和 MP3 格式返回的兼容接口测试。",
                "response_format": "mp3",
                "speed": 1.05,
            },
        )
        r_oai_mp3.raise_for_status()
        assert len(r_oai_mp3.content) > 2000

        # History list + delete one test item
        r_hist = client.get("/api/history?limit=20")
        r_hist.raise_for_status()
        hist_data = r_hist.json()
        assert hist_data["total"] >= 4
        del_hist = client.delete(f"/api/history/{std_meta['id']}")
        del_hist.raise_for_status()
        assert del_hist.json()["deleted"] is True

        # Delete created test voice
        # Wait: keep 1 custom voice only if desired, or test DELETE and re-check
        del_voice = client.delete(f"/api/voices/{voice_id}")
        del_voice.raise_for_status()
        assert del_voice.json()["deleted"] is True

        results["checks"]["openai_speech_wav"] = {
            **oai_info,
            "inference_time": r_oai.headers.get("X-Inference-Time"),
            "rtf": r_oai.headers.get("X-RTF"),
        }
        results["checks"]["openai_speech_mp3_bytes"] = len(r_oai_mp3.content)
        results["checks"]["history_total_before_delete"] = hist_data["total"]
        results["checks"]["crud_delete_verified"] = True
        print(f"[7/7] OpenAI /v1/audio/speech + CRUD OK | wav dur={oai_info['duration']}s rms={oai_info['rms']} | mp3={len(r_oai_mp3.content)}B")

    print("\n=== ALL E2E CHECKS PASSED ===")
    print(json.dumps(results, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
