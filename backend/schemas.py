"""Pydantic request/response schemas for VoxCPM Studio API."""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field


class OpenAISpeechRequest(BaseModel):
    model: str = Field(default="voxcpm2", description="Model identifier, e.g. voxcpm2 or tts-1")
    input: str = Field(..., min_length=1, description="Text to synthesize")
    voice: str = Field(
        default="alloy",
        description="Built-in preset ID, OpenAI voice alias (alloy/nova/...), or custom voice_id",
    )
    response_format: Literal["wav", "mp3", "flac", "pcm"] = Field(
        default="mp3", description="Output audio format"
    )
    speed: float = Field(default=1.0, ge=0.25, le=4.0, description="Playback speed multiplier")

    # Optional VoxCPM2 extensions
    instruct: Optional[str] = Field(default=None, description="Optional VoxCPM2 style/voice instruction")
    control: Optional[str] = Field(default=None, description="Alias for instruct")
    cfg_value: float = Field(default=2.0, ge=0.5, le=5.0)
    inference_timesteps: int = Field(default=10, ge=1, le=50)
    seed: Optional[int] = Field(default=None)
    normalize: bool = Field(default=False)
    denoise: bool = Field(default=False)
    stream: bool = Field(default=False, description="Stream audio chunks (wav/pcm)")


class TTSGenerateJSONRequest(BaseModel):
    mode: Literal["standard", "voice_design", "controllable_clone", "ultimate_clone"] = Field(
        default="standard"
    )
    text: str = Field(..., min_length=1)
    control_instruction: Optional[str] = Field(default="")
    instruct: Optional[str] = Field(default=None, description="Alias for control_instruction")
    voice_id: Optional[str] = Field(default=None)
    prompt_text: Optional[str] = Field(default="")
    cfg_value: float = Field(default=2.0, ge=0.5, le=5.0)
    inference_timesteps: int = Field(default=10, ge=1, le=50)
    normalize: bool = Field(default=False)
    denoise: bool = Field(default=False)
    seed: Optional[int] = Field(default=None)
    format: Literal["wav", "mp3", "flac", "pcm"] = Field(default="wav")
