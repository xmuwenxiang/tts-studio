import type {
  CustomVoice,
  EngineId,
  EngineStatus,
  HistoryItem,
  HistoryResponse,
  OmniVoiceOptionsResponse,
  SystemStatus,
  VoicesResponse,
} from './types';

let _apiKey = localStorage.getItem('voxcpm_api_key') || '';

export function getApiKey(): string {
  return _apiKey;
}

export function setApiKey(key: string): void {
  _apiKey = key.trim();
  if (_apiKey) {
    localStorage.setItem('voxcpm_api_key', _apiKey);
  } else {
    localStorage.removeItem('voxcpm_api_key');
  }
}

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra || {}) };
  if (_apiKey) {
    headers['Authorization'] = `Bearer ${_apiKey}`;
  }
  return headers;
}

async function parseError(res: Response): Promise<string> {
  try {
    const data = await res.json();
    if (typeof data?.detail === 'string') return data.detail;
    if (Array.isArray(data?.detail)) {
      return data.detail.map((d: { msg?: string }) => d.msg || JSON.stringify(d)).join('; ');
    }
    return JSON.stringify(data);
  } catch {
    return `${res.status} ${res.statusText}`;
  }
}

export async function fetchSystemStatus(): Promise<SystemStatus> {
  const res = await fetch('/api/system/status', { headers: authHeaders() });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function fetchOmniVoiceOptions(): Promise<OmniVoiceOptionsResponse> {
  const res = await fetch('/api/engines/omnivoice/options', { headers: authHeaders() });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function loadEngine(engineId: EngineId): Promise<EngineStatus> {
  const res = await fetch(`/api/engines/${encodeURIComponent(engineId)}/load`, {
    method: 'POST',
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function unloadEngine(engineId: EngineId): Promise<EngineStatus> {
  const res = await fetch(`/api/engines/${encodeURIComponent(engineId)}/unload`, {
    method: 'POST',
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function fetchVoices(): Promise<VoicesResponse> {
  const res = await fetch('/api/voices', { headers: authHeaders() });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function createVoice(formData: FormData): Promise<CustomVoice> {
  const res = await fetch('/api/voices', {
    method: 'POST',
    headers: authHeaders(),
    body: formData,
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function deleteVoice(voiceId: string): Promise<void> {
  const res = await fetch(`/api/voices/${encodeURIComponent(voiceId)}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export async function fetchHistory(params: {
  limit?: number;
  offset?: number;
  engine?: string;
  mode?: string;
  search?: string;
}): Promise<HistoryResponse> {
  const sp = new URLSearchParams();
  if (params.limit != null) sp.set('limit', String(params.limit));
  if (params.offset != null) sp.set('offset', String(params.offset));
  if (params.engine && params.engine !== 'all') sp.set('engine', params.engine);
  if (params.mode && params.mode !== 'all') sp.set('mode', params.mode);
  if (params.search && params.search.trim()) sp.set('search', params.search.trim());

  const res = await fetch(`/api/history?${sp.toString()}`, { headers: authHeaders() });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function deleteHistory(itemId: string): Promise<void> {
  const res = await fetch(`/api/history/${encodeURIComponent(itemId)}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export async function generateSpeech(formData: FormData): Promise<HistoryItem> {
  const res = await fetch('/api/tts/generate', {
    method: 'POST',
    headers: authHeaders(),
    body: formData,
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export interface StreamCallbacks {
  onFirstChunk?: (ttfbSeconds: number) => void;
  onChunk?: (pcmBytes: Uint8Array, totalPcmBytes: number, sampleRate: number) => void;
}

export interface StreamSpeechResult {
  wavBlob: Blob;
  audioUrl: string;
  duration: number;
  sampleRate: number;
  inferenceTime: number;
  ttfb: number;
  rtf: number;
  chunkCount: number;
}

function buildWavFromPcm16(pcmChunks: Uint8Array[], sampleRate: number): Blob {
  let totalDataBytes = 0;
  for (const c of pcmChunks) totalDataBytes += c.byteLength;

  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + totalDataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, totalDataBytes, true);

  return new Blob([header, ...(pcmChunks as BlobPart[])], { type: 'audio/wav' });
}

export async function streamSpeech(
  formData: FormData,
  callbacks?: StreamCallbacks,
): Promise<StreamSpeechResult> {
  formData.set('format', 'pcm');
  const t0 = performance.now();
  const res = await fetch('/api/tts/stream', {
    method: 'POST',
    headers: authHeaders(),
    body: formData,
  });
  if (!res.ok) throw new Error(await parseError(res));
  if (!res.body) throw new Error('浏览器不支持流式响应读取');

  const sampleRate = Number(res.headers.get('X-Sample-Rate') || '48000');
  const reader = res.body.getReader();
  const pcmChunks: Uint8Array[] = [];
  let totalBytes = 0;
  let chunkCount = 0;
  let ttfb = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.byteLength > 0) {
      chunkCount += 1;
      if (chunkCount === 1) {
        ttfb = (performance.now() - t0) / 1000;
        callbacks?.onFirstChunk?.(ttfb);
      }
      pcmChunks.push(value);
      totalBytes += value.byteLength;
      callbacks?.onChunk?.(value, totalBytes, sampleRate);
    }
  }

  const inferenceTime = (performance.now() - t0) / 1000;
  const duration = totalBytes / (sampleRate * 2);
  const rtf = duration > 0 ? inferenceTime / duration : 0;
  const wavBlob = buildWavFromPcm16(pcmChunks, sampleRate);
  const audioUrl = URL.createObjectURL(wavBlob);

  return {
    wavBlob,
    audioUrl,
    duration,
    sampleRate,
    inferenceTime,
    ttfb,
    rtf,
    chunkCount,
  };
}

export async function transcribeAudio(payload: {
  file?: File;
  voiceId?: string;
}): Promise<{ text: string; elapsed_seconds: number }> {
  const fd = new FormData();
  if (payload.file) fd.append('file', payload.file);
  if (payload.voiceId) fd.append('voice_id', payload.voiceId);
  const res = await fetch('/api/asr/transcribe', {
    method: 'POST',
    headers: authHeaders(),
    body: fd,
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}
