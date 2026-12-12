export type TTSMode = 'standard' | 'voice_design' | 'controllable_clone' | 'ultimate_clone';

export type OutputFormat = 'wav' | 'mp3' | 'flac';

export type ActiveTab = 'workbench' | 'voices' | 'history' | 'docs';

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
}

export interface BuiltinVoice {
  id: string;
  name: string;
  type: 'preset';
  category: string;
  description: string;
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
}

export interface VoicesResponse {
  builtin: BuiltinVoice[];
  custom: CustomVoice[];
  openai_aliases: OpenAIVoiceAlias[];
}

export interface HistoryItem {
  id: string;
  mode: string;
  text: string;
  control_instruction: string;
  voice_id: string;
  voice_name: string;
  prompt_text: string;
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
  mode: TTSMode;
  text: string;
  controlInstruction: string;
  voiceId: string;
  promptText: string;
  cfgValue: number;
  inferenceTimesteps: number;
  seed: string;
  randomSeed: boolean;
  format: OutputFormat;
  normalize: boolean;
  denoise: boolean;
  streaming: boolean;
}
