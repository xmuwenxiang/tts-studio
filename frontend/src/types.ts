export type EngineId = 'voxcpm2' | 'omnivoice';

export type TTSMode =
  | 'standard'
  | 'voice_design'
  | 'controllable_clone'
  | 'ultimate_clone'
  | 'voice_clone';

export type OutputFormat = 'wav' | 'mp3' | 'flac';

export type ActiveTab = 'workbench' | 'voices' | 'history' | 'docs';

export interface EngineStatus {
  id: EngineId;
  label: string;
  description: string;
  status: 'unloaded' | 'loading' | 'ready' | 'error';
  model_ready: boolean;
  local_weights_available: boolean;
  model_path: string;
  architecture: string;
  device: string;
  dtype: string;
  sample_rate: number;
  load_time_seconds: number | null;
  supports_streaming: boolean;
  denoiser_available: boolean;
  denoiser_status: string;
  total_generations: number;
  error: string | null;
}

export interface SystemStatus {
  status: 'unloaded' | 'loading' | 'ready' | 'error';
  model_ready: boolean;
  model_path: string;
  architecture: string;
  device: string;
  dtype: string;
  sample_rate: number;
  load_time_seconds: number | null;
  is_inferencing: boolean;
  active_engine: EngineId | null;
  queue_size: number;
  total_generations: number;
  denoiser_available: boolean;
  denoiser_status: string;
  asr_available: boolean;
  asr_loaded: boolean;
  asr_status: string;
  auth_enabled: boolean;
  torch_version: string;
  mps_available: boolean;
  error: string | null;
  engines: {
    voxcpm2: EngineStatus;
    omnivoice: EngineStatus;
  };
}

export interface BuiltinVoice {
  id: string;
  name: string;
  type: 'preset';
  category: string;
  description: string;
  omnivoice_instruct?: string;
  omnivoice_language?: string;
  tags: string[];
  sample_text: string;
}

export interface CustomVoice {
  id: string;
  name: string;
  type: 'custom';
  description: string;
  prompt_text: string;
  tags: string[];
  audio_filename: string;
  audio_url: string;
  duration: number;
  sample_rate: number;
  created_at: string;
}

export interface OpenAIVoiceAlias {
  id: string;
  description: string;
  omnivoice_instruct?: string;
}

export interface VoicesResponse {
  builtin: BuiltinVoice[];
  custom: CustomVoice[];
  openai_aliases: OpenAIVoiceAlias[];
}

export interface OmniVoiceAttributeOption {
  value: string;
  zh: string;
  label: string;
}

export interface OmniVoiceAttributeCategory {
  key: string;
  label: string;
  en_label: string;
  hint?: string;
  options: OmniVoiceAttributeOption[];
}

export interface OmniVoiceLanguageItem {
  code: string;
  name: string;
  label: string;
}

export interface OmniVoiceNonVerbalTag {
  tag: string;
  label: string;
}

export interface OmniVoiceOptionsResponse {
  categories: OmniVoiceAttributeCategory[];
  nonverbal_tags: OmniVoiceNonVerbalTag[];
  common_languages: OmniVoiceLanguageItem[];
  all_languages: OmniVoiceLanguageItem[];
}

export interface HistoryItem {
  id: string;
  engine: EngineId;
  mode: string;
  text: string;
  control_instruction: string;
  voice_id: string;
  voice_name: string;
  prompt_text: string;
  language: string;
  speed: number;
  cfg_value: number;
  inference_timesteps: number;
  normalize: boolean;
  denoise: boolean;
  seed: number | null;
  format: string;
  audio_filename: string;
  audio_url: string;
  duration: number;
  sample_rate: number;
  inference_time: number;
  rtf: number;
  created_at: string;
}

export interface HistoryResponse {
  total: number;
  items: HistoryItem[];
}

export interface WorkbenchDraft {
  engine: EngineId;
  mode: TTSMode;
  text: string;
  controlInstruction: string;
  omniInstruct: string;
  omniAttrs: Record<string, string>;
  language: string;
  speed: number;
  durationTarget: string;
  preprocessPrompt: boolean;
  postprocessOutput: boolean;
  voiceId: string;
  promptText: string;
  cfgValue: number;
  inferenceTimesteps: number;
  omniSteps: number;
  seed: string;
  randomSeed: boolean;
  format: OutputFormat;
  normalize: boolean;
  denoise: boolean;
  omniDenoise: boolean;
  streaming: boolean;
}
