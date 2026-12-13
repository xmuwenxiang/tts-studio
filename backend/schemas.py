"""Pydantic request/response schemas for VoxCPM & OmniVoice Studio API."""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field


EngineId = Literal["voxcpm2", "omnivoice"]
TTSMode = Literal[
    "standard",
    "voice_design",
    "controllable_clone",
    "ultimate_clone",
    "voice_clone",
]


class OpenAISpeechRequest(BaseModel):
    model: str = Field(
        default="voxcpm2",
        description="Model identifier: voxcpm2, omnivoice, k2-fsa/OmniVoice, OpenBMB/VoxCPM2, tts-1, tts-1-hd",
    )
    input: str = Field(..., min_length=1, description="Text to synthesize")
    voice: str = Field(
        default="alloy",
        description="Built-in preset ID, OpenAI voice alias (alloy/nova/...), or custom voice_id",
    )
    response_format: Literal["wav", "mp3", "flac", "pcm"] = Field(
        default="mp3", description="Output audio format"
    )
    speed: float = Field(default=1.0, ge=0.25, le=4.0, description="Playback / speaking speed multiplier")

    # Optional VoxCPM2 / OmniVoice extensions
    instruct: Optional[str] = Field(default=None, description="Optional style/voice instruction")
    control: Optional[str] = Field(default=None, description="Alias for instruct")
    cfg_value: float = Field(default=2.0, ge=0.0, le=5.0)
    guidance_scale: Optional[float] = Field(default=None, ge=0.0, le=5.0, description="OmniVoice alias for cfg_value")
    inference_timesteps: Optional[int] = Field(default=None, ge=1, le=64)
    num_step: Optional[int] = Field(default=None, ge=1, le=64, description="OmniVoice alias for inference_timesteps")
    language: Optional[str] = Field(default=None, description="OmniVoice optional language code or name (e.g. zh, en, ja)")
    duration: Optional[float] = Field(default=None, gt=0.0, le=120.0, description="OmniVoice fixed output duration in seconds")
    t_shift: float = Field(default=0.1, gt=0.0, le=5.0, description="OmniVoice diffusion time-step shift")
    preprocess_prompt: bool = Field(default=True, description="OmniVoice reference prompt preprocessing")
    postprocess_output: bool = Field(default=True, description="OmniVoice output silence removal post-processing")
    seed: Optional[int] = Field(default=None)
    normalize: bool = Field(default=False)
    denoise: Optional[bool] = Field(default=None)
    stream: bool = Field(default=False, description="Stream audio chunks (wav/pcm)")


class TTSGenerateJSONRequest(BaseModel):
    engine: EngineId = Field(default="voxcpm2", description="Inference engine: voxcpm2 or omnivoice")
    mode: TTSMode = Field(default="standard")
    text: str = Field(..., min_length=1)
    control_instruction: Optional[str] = Field(default="")
    instruct: Optional[str] = Field(default=None, description="Alias for control_instruction")
    voice_id: Optional[str] = Field(default=None)
    prompt_text: Optional[str] = Field(default="")
    cfg_value: float = Field(default=2.0, ge=0.0, le=5.0)
    inference_timesteps: Optional[int] = Field(default=None, ge=1, le=64)
    num_step: Optional[int] = Field(default=None, ge=1, le=64, description="Alias for inference_timesteps")
    language: Optional[str] = Field(default=None, description="OmniVoice language code/name (empty = Auto)")
    speed: float = Field(default=1.0, ge=0.5, le=2.0, description="OmniVoice native speaking speed factor")
    duration: Optional[float] = Field(default=None, gt=0.0, le=120.0, description="OmniVoice fixed duration in seconds")
    t_shift: float = Field(default=0.1, gt=0.0, le=5.0)
    preprocess_prompt: bool = Field(default=True)
    postprocess_output: bool = Field(default=True)
    normalize: bool = Field(default=False)
    denoise: Optional[bool] = Field(default=None)
    seed: Optional[int] = Field(default=None)
    format: Literal["wav", "mp3", "flac", "pcm"] = Field(default="wav")
