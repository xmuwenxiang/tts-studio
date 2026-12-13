#!/usr/bin/env python3
"""End-to-end verification script against a live dual-engine VoxCPM2 + OmniVoice Studio server."""

from __future__ import annotations

import io
import json
import sys
import time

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
    assert data[:4] == b"RIFF" and data[8:12] == b"WAVE", "Invalid WAV header in stream"
    sr = int.from_bytes(data[24:28], "little")
    pcm = np.frombuffer(data[44:], dtype="<i2").astype(np.float32) / 32768.0
    dur = len(pcm) / float(sr) if sr > 0 else 0.0
    rms = float(np.sqrt(np.mean(pcm ** 2))) if len(pcm) > 0 else 0.0
    return {"sample_rate": sr, "duration": round(dur, 3), "rms": round(rms, 5), "bytes": len(data)}


def main() -> None:
    base = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000"
    results: dict = {"base_url": base, "checks": {}}

    with httpx.Client(base_url=base, timeout=300.0) as client:
        # 1. Health & Dual-Engine System Status
        r_health = client.get("/api/health")
        r_health.raise_for_status()
        health = r_health.json()
        assert health["model_ready"] is True, f"Model not ready: {health}"

        r_status = client.get("/api/system/status")
        r_status.raise_for_status()
        status = r_status.json()
        vox_st = status["engines"]["voxcpm2"]
        omni_st = status["engines"]["omnivoice"]
        assert vox_st["model_ready"] is True, f"VoxCPM2 not ready: {vox_st}"
        assert omni_st["model_ready"] is True, f"OmniVoice not ready: {omni_st}"
        results["checks"]["health"] = health
        print(
            f"[1/8] Dual-Engine Status OK | "
            f"VoxCPM2({vox_st['device']}/{vox_st['dtype']}/{vox_st['sample_rate']}Hz/{vox_st['load_time_seconds']}s) | "
            f"OmniVoice({omni_st['device']}/{omni_st['dtype']}/{omni_st['sample_rate']}Hz/{omni_st['load_time_seconds']}s)"
        )

        # 2. /v1/models + /api/engines/omnivoice/options
        r_models = client.get("/v1/models")
        r_models.raise_for_status()
        model_ids = [m["id"] for m in r_models.json()["data"]]
        assert "voxcpm2" in model_ids and "omnivoice" in model_ids

        r_opts = client.get("/api/engines/omnivoice/options")
        r_opts.raise_for_status()
        opts = r_opts.json()
        assert len(opts["categories"]) == 6
        assert len(opts["all_languages"]) > 600
        results["checks"]["v1_models"] = model_ids
        results["checks"]["omnivoice_lang_count"] = len(opts["all_languages"])
        print(f"[2/8] Models & OmniVoice Options OK | models={model_ids} | langs={len(opts['all_languages'])}")

        # 3. VoxCPM2 Voice Design
        r_vd = client.post(
            "/api/tts/generate",
            json={
                "engine": "voxcpm2",
                "mode": "voice_design",
                "text": "欢迎来到双引擎语音工作室，今天为你呈现清晰温暖的播报音色。",
                "control_instruction": "年轻女性，声音温柔清澈，语速适中，吐字清晰自然",
                "cfg_value": 2.0,
                "inference_timesteps": 10,
                "seed": 202,
                "format": "wav",
            },
        )
        r_vd.raise_for_status()
        vd_meta = r_vd.json()
        assert vd_meta["engine"] == "voxcpm2"
        vd_wav = client.get(vd_meta["audio_url"]).content
        vd_info = inspect_wav_bytes(vd_wav)
        assert vd_info["sample_rate"] == 48000 and vd_info["duration"] > 0.5 and vd_info["rms"] > 0.005
        results["checks"]["voxcpm2_voice_design"] = {**vd_meta, "wav_check": vd_info}
        print(f"[3/8] VoxCPM2 Voice Design OK | dur={vd_info['duration']}s infer={vd_meta['inference_time']}s rtf={vd_meta['rtf']} rms={vd_info['rms']}")

        # 4. OmniVoice Standard + Voice Design (Dialect & Non-Verbal)
        r_omni_vd = client.post(
            "/api/tts/generate",
            json={
                "engine": "omnivoice",
                "mode": "voice_design",
                "text": "[laughter] 走嘛，今天晚上切吃火锅，巴适得板！",
                "control_instruction": "女，青年，高音调，四川话",
                "language": "zh",
                "speed": 1.0,
                "cfg_value": 2.0,
                "num_step": 16,
                "seed": 303,
                "format": "wav",
            },
        )
        r_omni_vd.raise_for_status()
        omni_vd_meta = r_omni_vd.json()
        assert omni_vd_meta["engine"] == "omnivoice"
        omni_vd_wav = client.get(omni_vd_meta["audio_url"]).content
        omni_vd_info = inspect_wav_bytes(omni_vd_wav)
        assert omni_vd_info["sample_rate"] == 24000 and omni_vd_info["duration"] > 0.5 and omni_vd_info["rms"] > 0.005
        results["checks"]["omnivoice_voice_design"] = {**omni_vd_meta, "wav_check": omni_vd_info}
        print(f"[4/8] OmniVoice Voice Design OK | dur={omni_vd_info['duration']}s infer={omni_vd_meta['inference_time']}s rtf={omni_vd_meta['rtf']} rms={omni_vd_info['rms']}")

        # 5. Shared Custom Voice -> Clone with BOTH VoxCPM2 & OmniVoice
        r_vcreate = client.post(
            "/api/voices",
            data={
                "name": "双引擎测试克隆音色",
                "description": "端到端自动验证创建的参考音色",
                "prompt_text": "欢迎来到双引擎语音工作室，今天为你呈现清晰温暖的播报音色。",
                "tags": "测试,双引擎",
            },
            files={"file": ("ref_sample.wav", vd_wav, "audio/wav")},
        )
        r_vcreate.raise_for_status()
        created_voice = r_vcreate.json()
        voice_id = created_voice["id"]

        r_omni_clone = client.post(
            "/api/tts/generate",
            json={
                "engine": "omnivoice",
                "mode": "voice_clone",
                "voice_id": voice_id,
                "text": "你好，现在正在测试 OmniVoice 零样本声音克隆效果。",
                "language": "zh",
                "num_step": 16,
                "seed": 404,
                "format": "wav",
            },
        )
        r_omni_clone.raise_for_status()
        omni_clone_meta = r_omni_clone.json()
        omni_clone_wav = client.get(omni_clone_meta["audio_url"]).content
        omni_clone_info = inspect_wav_bytes(omni_clone_wav)
        assert omni_clone_info["sample_rate"] == 24000 and omni_clone_info["duration"] > 0.5 and omni_clone_info["rms"] > 0.005
        results["checks"]["omnivoice_voice_clone"] = {**omni_clone_meta, "wav_check": omni_clone_info}
        print(f"[5/8] OmniVoice Voice Clone OK | dur={omni_clone_info['duration']}s infer={omni_clone_meta['inference_time']}s rtf={omni_clone_meta['rtf']} rms={omni_clone_info['rms']}")

        # 6. VoxCPM2 Streaming
        t0 = time.perf_counter()
        ttfb = None
        chunks = []
        with client.stream(
            "POST",
            "/api/tts/stream",
            json={
                "engine": "voxcpm2",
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
        stream_info = inspect_streaming_wav_bytes(b"".join(chunks))
        assert len(chunks) >= 2 and stream_info["sample_rate"] == 48000 and stream_info["rms"] > 0.005
        results["checks"]["voxcpm2_stream"] = {"chunks": len(chunks), "ttfb": round(ttfb or 0.0, 3), **stream_info}
        print(f"[6/8] VoxCPM2 Streaming OK | chunks={len(chunks)} ttfb={ttfb:.2f}s dur={stream_info['duration']}s")

        # 7. OpenAI /v1/audio/speech routing for BOTH voxcpm2 and omnivoice
        r_oai_omni = client.post(
            "/v1/audio/speech",
            json={
                "model": "omnivoice",
                "voice": "fable",
                "input": "Hello from OmniVoice via OpenAI compatible speech API.",
                "response_format": "wav",
                "language": "en",
                "num_step": 16,
                "seed": 505,
            },
        )
        r_oai_omni.raise_for_status()
        assert r_oai_omni.headers.get("X-Engine") == "omnivoice"
        oai_omni_info = inspect_wav_bytes(r_oai_omni.content)
        assert oai_omni_info["sample_rate"] == 24000 and oai_omni_info["duration"] > 0.5 and oai_omni_info["rms"] > 0.005

        r_oai_vox = client.post(
            "/v1/audio/speech",
            json={
                "model": "voxcpm2",
                "voice": "nova",
                "input": "Hello from VoxCPM2 via OpenAI compatible speech API.",
                "response_format": "mp3",
                "seed": 606,
            },
        )
        r_oai_vox.raise_for_status()
        assert r_oai_vox.headers.get("X-Engine") == "voxcpm2"
        assert len(r_oai_vox.content) > 2000
        results["checks"]["openai_omnivoice"] = oai_omni_info
        results["checks"]["openai_voxcpm2_mp3_bytes"] = len(r_oai_vox.content)
        print(f"[7/8] OpenAI /v1/audio/speech Dual-Engine Routing OK | OmniVoice dur={oai_omni_info['duration']}s rms={oai_omni_info['rms']} | VoxCPM2 mp3={len(r_oai_vox.content)}B")

        # 8. History engine filter + cleanup
        r_hist_omni = client.get("/api/history?engine=omnivoice&limit=10")
        r_hist_omni.raise_for_status()
        hist_omni = r_hist_omni.json()
        assert hist_omni["total"] >= 2
        assert all(it["engine"] == "omnivoice" for it in hist_omni["items"])

        # Cleanup test records & voice
        for item_id in (vd_meta["id"], omni_vd_meta["id"], omni_clone_meta["id"]):
            client.delete(f"/api/history/{item_id}").raise_for_status()
        client.delete(f"/api/voices/{voice_id}").raise_for_status()
        print(f"[8/8] History Engine Filter & Cleanup OK | omnivoice_history_count={hist_omni['total']}")

    print("\n=== ALL DUAL-ENGINE E2E CHECKS PASSED ===")
    print(json.dumps(results, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
