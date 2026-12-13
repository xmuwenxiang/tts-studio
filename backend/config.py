"""Configuration management for VoxCPM & OmniVoice Studio."""

from __future__ import annotations

import os
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent


def _env_bool(name: str, default: bool) -> bool:
    raw = os.environ.get(name)
    if raw is None or raw.strip() == "":
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


class Settings:
    HOST: str = os.environ.get("HOST", "0.0.0.0")
    PORT: int = int(os.environ.get("PORT", "8000"))

    # VoxCPM2 settings
    VOXCPM_MODEL_PATH: str = os.environ.get(
        "VOXCPM_MODEL_PATH", str(PROJECT_ROOT / "models" / "VoxCPM2")
    )
    VOXCPM_DEVICE: str = os.environ.get("VOXCPM_DEVICE", "auto")
    VOXCPM_PRELOAD: bool = _env_bool("VOXCPM_PRELOAD", True)
    VOXCPM_LOAD_DENOISER: bool = _env_bool("VOXCPM_LOAD_DENOISER", True)
    VOXCPM_ZIPENHANCER_PATH: str = os.environ.get(
        "VOXCPM_ZIPENHANCER_PATH",
        str(PROJECT_ROOT / "models" / "speech_zipenhancer_ans_multiloss_16k_base"),
    )

    # OmniVoice settings
    OMNIVOICE_MODEL_PATH: str = os.environ.get(
        "OMNIVOICE_MODEL_PATH", str(PROJECT_ROOT / "models" / "OmniVoice")
    )
    OMNIVOICE_DEVICE: str = os.environ.get("OMNIVOICE_DEVICE", os.environ.get("VOXCPM_DEVICE", "auto"))
    OMNIVOICE_DTYPE: str = os.environ.get("OMNIVOICE_DTYPE", "auto")
    OMNIVOICE_PRELOAD: bool = _env_bool("OMNIVOICE_PRELOAD", True)

    # Shared API & ASR settings
    VOXCPM_API_KEY: str = os.environ.get("VOXCPM_API_KEY", "").strip()
    VOXCPM_ENABLE_ASR: bool = _env_bool("VOXCPM_ENABLE_ASR", True)
    VOXCPM_ASR_MODEL: str = os.environ.get("VOXCPM_ASR_MODEL", "iic/SenseVoiceSmall")

    # Storage paths
    DATA_DIR: Path = Path(os.environ.get("VOXCPM_DATA_DIR", str(PROJECT_ROOT / "data")))
    VOICES_DIR: Path = DATA_DIR / "voices"
    OUTPUTS_DIR: Path = DATA_DIR / "outputs"
    TMP_DIR: Path = DATA_DIR / "tmp"
    DB_PATH: Path = DATA_DIR / "studio.db"

    FRONTEND_DIST_DIR: Path = PROJECT_ROOT / "frontend" / "dist"

    @classmethod
    def ensure_dirs(cls) -> None:
        cls.DATA_DIR.mkdir(parents=True, exist_ok=True)
        cls.VOICES_DIR.mkdir(parents=True, exist_ok=True)
        cls.OUTPUTS_DIR.mkdir(parents=True, exist_ok=True)
        cls.TMP_DIR.mkdir(parents=True, exist_ok=True)


settings = Settings()
settings.ensure_dirs()
