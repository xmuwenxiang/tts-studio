#!/usr/bin/env python3
"""Download VoxCPM2, OmniVoice (and optional ZipEnhancer denoiser) weights to local models/ directory."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent


def download_voxcpm2(target_dir: Path, source: str = "auto") -> Path:
    target_dir.mkdir(parents=True, exist_ok=True)
    if (target_dir / "config.json").exists() and (
        (target_dir / "model.safetensors").exists() or (target_dir / "pytorch_model.bin").exists()
    ):
        print(f"[download_model] VoxCPM2 already exists at {target_dir}, skipping.")
        return target_dir

    sources = ["modelscope", "huggingface"] if source == "auto" else [source]
    last_err: Exception | None = None

    for src in sources:
        try:
            if src == "modelscope":
                print(f"[download_model] Downloading OpenBMB/VoxCPM2 from ModelScope -> {target_dir}")
                from modelscope.hub.snapshot_download import snapshot_download as ms_download

                ms_download("OpenBMB/VoxCPM2", local_dir=str(target_dir))
                return target_dir
            elif src == "huggingface":
                print(f"[download_model] Downloading openbmb/VoxCPM2 from HuggingFace -> {target_dir}")
                from huggingface_hub import snapshot_download as hf_download

                hf_download("openbmb/VoxCPM2", local_dir=str(target_dir))
                return target_dir
        except Exception as exc:
            last_err = exc
            print(f"[download_model] Failed via {src}: {exc}", file=sys.stderr)

    raise RuntimeError(f"Failed to download VoxCPM2 from {sources}: {last_err}")


def download_omnivoice(target_dir: Path, source: str = "auto") -> Path:
    target_dir.mkdir(parents=True, exist_ok=True)
    has_weights = (target_dir / "config.json").exists() and (
        (target_dir / "model.safetensors").exists()
        or (target_dir / "model.safetensors.index.json").exists()
        or (target_dir / "pytorch_model.bin").exists()
    )
    if has_weights:
        print(f"[download_model] OmniVoice already exists at {target_dir}, skipping.")
    else:
        sources = ["modelscope", "huggingface"] if source == "auto" else [source]
        last_err: Exception | None = None
        downloaded = False

        for src in sources:
            try:
                if src == "modelscope":
                    print(f"[download_model] Downloading k2-fsa/OmniVoice from ModelScope -> {target_dir}")
                    from modelscope.hub.snapshot_download import snapshot_download as ms_download

                    ms_download("k2-fsa/OmniVoice", local_dir=str(target_dir))
                    downloaded = True
                    break
                elif src == "huggingface":
                    print(f"[download_model] Downloading k2-fsa/OmniVoice from HuggingFace -> {target_dir}")
                    from huggingface_hub import snapshot_download as hf_download

                    hf_download("k2-fsa/OmniVoice", local_dir=str(target_dir))
                    downloaded = True
                    break
            except Exception as exc:
                last_err = exc
                print(f"[download_model] OmniVoice download failed via {src}: {exc}", file=sys.stderr)

        if not downloaded:
            raise RuntimeError(f"Failed to download OmniVoice from {sources}: {last_err}")

    # Ensure audio_tokenizer exists locally inside target_dir/audio_tokenizer for offline loading
    audio_tok_dir = target_dir / "audio_tokenizer"
    if not (audio_tok_dir.is_dir() and (audio_tok_dir / "config.json").exists()):
        audio_tok_dir.mkdir(parents=True, exist_ok=True)
        sources = ["modelscope", "huggingface"] if source == "auto" else [source]
        tok_err: Exception | None = None
        for src in sources:
            try:
                if src == "modelscope":
                    print(
                        f"[download_model] Downloading bosonai/higgs-audio-v2-tokenizer from ModelScope -> {audio_tok_dir}"
                    )
                    from modelscope.hub.snapshot_download import snapshot_download as ms_download

                    ms_download("bosonai/higgs-audio-v2-tokenizer", local_dir=str(audio_tok_dir))
                    return target_dir
                elif src == "huggingface":
                    print(
                        f"[download_model] Downloading bosonai/higgs-audio-v2-tokenizer from HuggingFace -> {audio_tok_dir}"
                    )
                    from huggingface_hub import snapshot_download as hf_download

                    hf_download("bosonai/higgs-audio-v2-tokenizer", local_dir=str(audio_tok_dir))
                    return target_dir
            except Exception as exc:
                tok_err = exc
                print(f"[download_model] audio_tokenizer download failed via {src}: {exc}", file=sys.stderr)
        print(
            f"[download_model] Warning: audio_tokenizer download failed ({tok_err}); OmniVoice may fetch it on first load.",
            file=sys.stderr,
        )

    return target_dir


def download_zipenhancer(target_dir: Path) -> Path:
    target_dir.mkdir(parents=True, exist_ok=True)
    if any(target_dir.iterdir()):
        print(f"[download_model] ZipEnhancer already exists at {target_dir}, skipping.")
        return target_dir
    print(
        f"[download_model] Downloading iic/speech_zipenhancer_ans_multiloss_16k_base from ModelScope -> {target_dir}"
    )
    from modelscope.hub.snapshot_download import snapshot_download as ms_download

    ms_download("iic/speech_zipenhancer_ans_multiloss_16k_base", local_dir=str(target_dir))
    return target_dir


def main() -> None:
    parser = argparse.ArgumentParser(description="Download VoxCPM2 and OmniVoice model weights locally.")
    parser.add_argument(
        "--model",
        choices=["all", "voxcpm2", "omnivoice"],
        default="voxcpm2",
        help="Which TTS model(s) to download (default: voxcpm2).",
    )
    parser.add_argument(
        "--model-dir",
        type=Path,
        default=PROJECT_ROOT / "models" / "VoxCPM2",
        help="Target directory for VoxCPM2 weights.",
    )
    parser.add_argument(
        "--omnivoice-dir",
        type=Path,
        default=PROJECT_ROOT / "models" / "OmniVoice",
        help="Target directory for OmniVoice weights.",
    )
    parser.add_argument(
        "--source",
        choices=["auto", "modelscope", "huggingface"],
        default="auto",
        help="Download mirror preference (default: auto -> ModelScope first, then HuggingFace).",
    )
    parser.add_argument(
        "--with-denoiser",
        action="store_true",
        help="Also download ZipEnhancer denoiser model locally.",
    )
    parser.add_argument(
        "--denoiser-dir",
        type=Path,
        default=PROJECT_ROOT / "models" / "speech_zipenhancer_ans_multiloss_16k_base",
        help="Target directory for ZipEnhancer weights.",
    )
    args = parser.parse_args()

    if args.model in {"all", "voxcpm2"}:
        download_voxcpm2(args.model_dir, source=args.source)
    if args.model in {"all", "omnivoice"}:
        download_omnivoice(args.omnivoice_dir, source=args.source)
    if args.with_denoiser:
        try:
            download_zipenhancer(args.denoiser_dir)
        except Exception as exc:
            print(f"[download_model] Warning: denoiser download failed (non-fatal): {exc}", file=sys.stderr)
    print("[download_model] Done.")


if __name__ == "__main__":
    main()
