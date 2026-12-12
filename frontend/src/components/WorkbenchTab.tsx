import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AudioWaveform,
  ChevronDown,
  ChevronUp,
  FileAudio,
  Loader2,
  Lock,
  Radio,
  Shuffle,
  Sliders,
  Sparkles,
  Upload,
  Volume2,
  Wand2,
} from 'lucide-react';
import {
  createVoice,
  generateSpeech,
  streamSpeech,
  transcribeAudio,
} from '../api';
import type {
  BuiltinVoice,
  CustomVoice,
  HistoryItem,
  OutputFormat,
  SystemStatus,
  TTSMode,
  WorkbenchDraft,
} from '../types';
import { AudioRecorder } from './AudioRecorder';
import { WaveformPlayer, type PlayerAudioMeta } from './WaveformPlayer';

interface WorkbenchTabProps {
  status: SystemStatus | null;
  builtinVoices: BuiltinVoice[];
  customVoices: CustomVoice[];
  draft: WorkbenchDraft;
  setDraft: React.Dispatch<React.SetStateAction<WorkbenchDraft>>;
  onHistoryUpdated: () => void;
  onVoicesUpdated: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const MODE_OPTIONS: {
  id: TTSMode;
  label: string;
  desc: string;
  badge: string;
}[] = [
  {
    id: 'standard',
    label: '标准合成',
    desc: '直接输入文本，快速生成高保真 48kHz 自然语音',
    badge: '零配置',
  },
  {
    id: 'voice_design',
    label: '音色设计',
    desc: '用中英文自然语言描述性别、年龄、情绪、方言，从零捏造声音',
    badge: '自然语言',
  },
  {
    id: 'controllable_clone',
    label: '可控克隆',
    desc: '保留参考音频音色，同时叠加情绪、语速与风格控制指令',
    badge: '音色+风格',
  },
  {
    id: 'ultimate_clone',
    label: '极致克隆',
    desc: '提供参考音频与对应文本，以续写模式还原细微气息与韵律',
    badge: '高保真还原',
  },
];

const QUICK_TEXT_EXAMPLES: {
  label: string;
  mode: TTSMode;
  text: string;
  control?: string;
}[] = [
  {
    label: '中文标准',
    mode: 'standard',
    text: '欢迎来到 VoxCPM2 本地语音合成工作台。这套服务完全运行在你的本地苹果芯片上，支持 48kHz 高保真语音生成与低延迟流式播放。',
  },
  {
    label: '深宫太后',
    mode: 'voice_design',
    control: '中老年女性，声音低沉有力，语速缓慢而深思熟虑，自带威严与压迫感',
    text: '哀家在这深宫待了四十年，什么风浪没见过？你以为这点小事能瞒得过哀家？',
  },
  {
    label: 'English 播音',
    mode: 'voice_design',
    control: 'Warm, articulate English male narrator with calm studio pacing and crisp clarity',
    text: 'VoxCPM2 brings studio-grade multilingual speech synthesis directly to your local machine, with natural prosody and expressive control.',
  },
  {
    label: '日本語',
    mode: 'voice_design',
    control: '優しい声の若い日本人女性、丁寧で落ち着いた話し方',
    text: 'こんにちは。ローカル環境で動作する音声合成スタジオへようこそ。自然な日本語の発音をお楽しみください。',
  },
  {
    label: '粤语港风',
    mode: 'voice_design',
    control: '粤语，中年男性，语气随和接地气',
    text: '伙計，唔該一個A餐，凍奶茶少甜，仲有加多份菠蘿油，多謝晒！',
  },
  {
    label: '四川话',
    mode: 'voice_design',
    control: '四川话，年轻女性，热情爽朗，语速轻快',
    text: '走嘛，今天晚上切吃老火锅，毛肚鸭肠黄喉全点起，巴适得板！',
  },
];

const QUICK_STYLE_TAGS = [
  '年轻女性，温柔甜美，语速适中',
  '沉稳磁性男声，低沉温暖，适合旁白',
  '活泼开朗，兴奋激动的语气，语速偏快',
  '轻声细语，充满安抚感与亲密感',
  '暴躁中年男声，充满无奈与吐槽感',
  'Warm young female, gentle and expressive',
  'Deep resonant male voice, cinematic narrator',
];

export const WorkbenchTab: React.FC<WorkbenchTabProps> = ({
  status,
  builtinVoices,
  customVoices,
  draft,
  setDraft,
  onHistoryUpdated,
  onVoicesUpdated,
  onNotify,
}) => {
  const [refSource, setRefSource] = useState<'library' | 'upload' | 'mic'>('library');
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [uploadedPreviewUrl, setUploadedPreviewUrl] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(true);

  const [generating, setGenerating] = useState(false);
  const [streamStatusText, setStreamStatusText] = useState<string | null>(null);
  const [asrLoading, setAsrLoading] = useState(false);
  const [resultAudio, setResultAudio] = useState<PlayerAudioMeta | null>(null);
  const [lastHistoryItem, setLastHistoryItem] = useState<HistoryItem | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const needsReference = draft.mode === 'controllable_clone' || draft.mode === 'ultimate_clone';
  const showControlBox = draft.mode === 'voice_design' || draft.mode === 'controllable_clone';

  const selectedCustomVoice = useMemo(
    () => customVoices.find((v) => v.id === draft.voiceId) || null,
    [customVoices, draft.voiceId],
  );

  const handleFileSelected = (file: File) => {
    setUploadedFile(file);
    if (uploadedPreviewUrl) URL.revokeObjectURL(uploadedPreviewUrl);
    setUploadedPreviewUrl(URL.createObjectURL(file));
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      setRefSource('upload');
      handleFileSelected(file);
    }
  };

  const handleSelectCustomVoice = (voiceId: string) => {
    const found = customVoices.find((v) => v.id === voiceId);
    setDraft((prev) => ({
      ...prev,
      voiceId,
      promptText: found?.prompt_text || prev.promptText,
    }));
  };

  const handleAutoTranscribe = async () => {
    setAsrLoading(true);
    try {
      let res: { text: string; elapsed_seconds: number };
      if ((refSource === 'upload' || refSource === 'mic') && uploadedFile) {
        res = await transcribeAudio({ file: uploadedFile });
      } else if (refSource === 'library' && draft.voiceId) {
        res = await transcribeAudio({ voiceId: draft.voiceId });
      } else {
        onNotify('请先选择音色库音频、上传文件或完成录音', 'error');
        return;
      }
      setDraft((prev) => ({ ...prev, promptText: res.text }));
      onNotify(`ASR 识别完成（耗时 ${res.elapsed_seconds}s）`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'ASR 识别失败', 'error');
    } finally {
      setAsrLoading(false);
    }
  };

  const buildFormData = (): FormData => {
    const fd = new FormData();
    fd.append('mode', draft.mode);
    fd.append('text', draft.text.trim());
    fd.append('cfg_value', String(draft.cfgValue));
    fd.append('inference_timesteps', String(draft.inferenceTimesteps));
    fd.append('normalize', String(draft.normalize));
    fd.append('denoise', String(draft.denoise && Boolean(status?.denoiser_available)));
    fd.append('format', draft.format);

    if (!draft.randomSeed && draft.seed.trim() !== '') {
      fd.append('seed', draft.seed.trim());
    }

    if (showControlBox && draft.controlInstruction.trim()) {
      fd.append('control_instruction', draft.controlInstruction.trim());
    }

    if (needsReference) {
      if (refSource === 'library') {
        if (draft.voiceId) fd.append('voice_id', draft.voiceId);
      } else if (uploadedFile) {
        fd.append('reference_audio', uploadedFile);
      }
    } else if (draft.mode === 'voice_design' && draft.voiceId) {
      fd.append('voice_id', draft.voiceId);
    }

    if (draft.mode === 'ultimate_clone' && draft.promptText.trim()) {
      fd.append('prompt_text', draft.promptText.trim());
    }
    return fd;
  };

  const handleGenerate = async () => {
    if (!draft.text.trim()) {
      onNotify('请输入要合成的目标文本', 'error');
      return;
    }
    if (draft.mode === 'voice_design' && !draft.controlInstruction.trim() && !draft.voiceId) {
      onNotify('音色设计模式请输入自然语言音色描述或选择内置预设', 'error');
      return;
    }
    if (needsReference) {
      const hasRef =
        (refSource === 'library' && Boolean(draft.voiceId)) ||
        ((refSource === 'upload' || refSource === 'mic') && Boolean(uploadedFile));
      if (!hasRef) {
        onNotify('克隆模式需要选择音色库音频、上传文件或使用麦克风录音', 'error');
        return;
      }
    }
    if (draft.mode === 'ultimate_clone' && !draft.promptText.trim()) {
      onNotify('极致克隆模式需要提供参考音频对应的文本（或点击 ASR 自动识别）', 'error');
      return;
    }

    setGenerating(true);
    setStreamStatusText(null);
    try {
      const fd = buildFormData();
      if (draft.streaming) {
        setStreamStatusText('正在连接流式推理接口，等待首包音频...');
        const streamRes = await streamSpeech(fd, {
          onFirstChunk: (ttfb) => {
            setStreamStatusText(`首包到达！TTFB ${ttfb.toFixed(2)}s，正在持续接收音频块...`);
          },
          onChunk: (_bytes, totalBytes, sr) => {
            const sec = totalBytes / (sr * 2);
            setStreamStatusText(`流式接收中：已生成 ${sec.toFixed(2)}s 音频...`);
          },
        });
        setResultAudio({
          audioUrl: streamRes.audioUrl,
          format: 'wav',
          duration: streamRes.duration,
          inferenceTime: streamRes.inferenceTime,
          rtf: streamRes.rtf,
          sampleRate: streamRes.sampleRate,
          ttfb: streamRes.ttfb,
          isStream: true,
          label: `流式合成完成 (${streamRes.chunkCount} 个音频分块)`,
        });
        setLastHistoryItem(null);
        setStreamStatusText(null);
        onNotify(
          `流式合成完成：时长 ${streamRes.duration.toFixed(2)}s，TTFB ${streamRes.ttfb.toFixed(2)}s`,
          'success',
        );
      } else {
        const item = await generateSpeech(fd);
        setLastHistoryItem(item);
        setResultAudio({
          id: item.id,
          audioUrl: item.audio_url,
          format: item.format,
          duration: item.duration,
          inferenceTime: item.inference_time,
          rtf: item.rtf,
          sampleRate: item.sample_rate,
          seed: item.seed,
          label: `${item.voice_name || item.mode} · ${item.format.toUpperCase()}`,
        });
        if (item.seed != null) {
          setDraft((prev) => ({ ...prev, seed: String(item.seed) }));
        }
        onHistoryUpdated();
        onNotify(
          `合成成功：时长 ${item.duration.toFixed(2)}s，推理 ${item.inference_time.toFixed(2)}s (RTF ${item.rtf.toFixed(3)})`,
          'success',
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '语音合成失败', 'error');
    } finally {
      setGenerating(false);
      setStreamStatusText(null);
    }
  };

  const handleSaveResultAsVoice = async (audio: PlayerAudioMeta) => {
    const defaultName = `合成音色_${new Date().toLocaleTimeString('zh-CN', { hour12: false }).replace(/:/g, '')}`;
    const name = window.prompt('请输入要保存到音色库的名称：', defaultName);
    if (!name || !name.trim()) return;

    try {
      const res = await fetch(audio.audioUrl);
      const blob = await res.blob();
      const file = new File([blob], `${name.trim()}.${audio.format}`, {
        type: blob.type || 'audio/wav',
      });
      const fd = new FormData();
      fd.append('file', file);
      fd.append('name', name.trim());
      fd.append('description', draft.controlInstruction.trim() || '由语音工作台合成结果保存');
      fd.append('prompt_text', draft.text.trim());
      fd.append('tags', '工作台生成');
      await createVoice(fd);
      onVoicesUpdated();
      onNotify(`已将音频保存为自定义音色「${name.trim()}」`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '保存音色失败', 'error');
    }
  };

  const handleReuseSeed = () => {
    if (resultAudio?.seed != null) {
      setDraft((prev) => ({
        ...prev,
        seed: String(resultAudio.seed),
        randomSeed: false,
      }));
      onNotify(`已锁定随机种子 Seed=${resultAudio.seed}`, 'info');
    } else if (lastHistoryItem?.seed != null) {
      setDraft((prev) => ({
        ...prev,
        seed: String(lastHistoryItem.seed),
        randomSeed: false,
      }));
      onNotify(`已锁定随机种子 Seed=${lastHistoryItem.seed}`, 'info');
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left Column: Synthesis Controls */}
      <div className="space-y-5 lg:col-span-7">
        {/* Mode Switcher */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-800">选择合成模式</h2>
            <span className="text-xs text-slate-400">VoxCPM2 全能力覆盖</span>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {MODE_OPTIONS.map((m) => {
              const active = draft.mode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setDraft((prev) => ({ ...prev, mode: m.id }))}
                  className={`flex flex-col items-start rounded-xl border p-3 text-left transition ${
                    active
                      ? 'border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500/30'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-1">
                    <span className={`text-sm font-semibold ${active ? 'text-indigo-700' : 'text-slate-800'}`}>
                      {m.label}
                    </span>
                  </div>
                  <span
                    className={`mt-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-medium ${
                      active ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {m.badge}
                  </span>
                  <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-slate-500">{m.desc}</p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Target Text Area */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="tts-text" className="text-sm font-semibold text-slate-800">
              目标合成文本
            </label>
            <span className="font-mono text-xs text-slate-400">{draft.text.length} 字符</span>
          </div>
          <textarea
            id="tts-text"
            rows={4}
            value={draft.text}
            onChange={(e) => setDraft((prev) => ({ ...prev, text: e.target.value }))}
            placeholder="请输入需要合成的中文、英文、日语或方言文本..."
            className="w-full resize-y rounded-lg border border-slate-200 bg-slate-50/50 p-3 text-sm leading-relaxed text-slate-800 placeholder-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />

          {/* Multilingual & Dialect Quick Examples */}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-slate-400">一键示例：</span>
            {QUICK_TEXT_EXAMPLES.map((ex) => (
              <button
                key={ex.label}
                type="button"
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    mode: ex.mode,
                    text: ex.text,
                    controlInstruction: ex.control ?? prev.controlInstruction,
                  }))
                }
                className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-600 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
              >
                {ex.label}
              </button>
            ))}
          </div>
        </div>

        {/* Control Instruction / Voice Design Box */}
        {showControlBox && (
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-2 flex items-center justify-between">
              <label htmlFor="control-input" className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                <Sparkles className="h-4 w-4 text-indigo-500" />
                {draft.mode === 'voice_design'
                  ? '音色设计描述（中英文自然语言）'
                  : '情绪与风格控制指令（可选）'}
              </label>
              {draft.controlInstruction && (
                <button
                  type="button"
                  onClick={() => setDraft((prev) => ({ ...prev, controlInstruction: '' }))}
                  className="text-xs text-slate-400 hover:text-slate-600"
                >
                  清空
                </button>
              )}
            </div>
            <input
              id="control-input"
              type="text"
              value={draft.controlInstruction}
              onChange={(e) => setDraft((prev) => ({ ...prev, controlInstruction: e.target.value }))}
              placeholder={
                draft.mode === 'voice_design'
                  ? '例如：年轻女性，声音温柔清澈，语速适中，带有微笑感 / A warm young woman'
                  : '例如：语速加快，兴奋激动的语气 / 轻声细语，充满故事感（留空则保持原风格）'
              }
              className="w-full rounded-lg border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm text-slate-800 placeholder-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {(draft.mode === 'voice_design'
                ? builtinVoices.map((v) => ({ label: v.name, desc: v.description, id: v.id }))
                : QUICK_STYLE_TAGS.map((t) => ({ label: t.slice(0, 14), desc: t, id: '' }))
              ).map((tag, idx) => (
                <button
                  key={`${tag.label}-${idx}`}
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      controlInstruction: tag.desc,
                      voiceId: tag.id || prev.voiceId,
                    }))
                  }
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-600 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
                  title={tag.desc}
                >
                  {tag.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Reference Audio Section (Clone Modes) */}
        {needsReference && (
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                <FileAudio className="h-4 w-4 text-indigo-500" />
                参考音频来源
              </div>
              <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs">
                {[
                  { id: 'library', label: '从音色库选择' },
                  { id: 'upload', label: '上传本地音频' },
                  { id: 'mic', label: '麦克风录音' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setRefSource(tab.id as 'library' | 'upload' | 'mic')}
                    className={`rounded-md px-2.5 py-1 font-medium transition ${
                      refSource === tab.id
                        ? 'bg-white text-indigo-700 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {refSource === 'library' && (
              <div className="space-y-2.5">
                {customVoices.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">
                    音色库暂无自定义克隆音色。请前往「音色库」上传，或直接切换到「上传本地音频 / 麦克风录音」。
                  </div>
                ) : (
                  <>
                    <select
                      value={draft.voiceId}
                      onChange={(e) => handleSelectCustomVoice(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    >
                      <option value="">-- 请选择一个自定义克隆音色 --</option>
                      {customVoices.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} ({v.duration.toFixed(1)}s{v.prompt_text ? ' · 含文本' : ''})
                        </option>
                      ))}
                    </select>
                    {selectedCustomVoice && (
                      <div className="flex items-center gap-3 rounded-lg bg-slate-50 p-2.5">
                        <Volume2 className="h-4 w-4 shrink-0 text-indigo-500" />
                        <audio src={selectedCustomVoice.audio_url} controls className="h-8 flex-1" />
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {refSource === 'upload' && (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={handleDrop}
                className={`rounded-lg border-2 border-dashed p-4 text-center transition ${
                  dragOver ? 'border-indigo-400 bg-indigo-50/50' : 'border-slate-200 bg-slate-50/60'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFileSelected(f);
                  }}
                />
                <Upload className="mx-auto h-6 w-6 text-slate-400" />
                <p className="mt-1.5 text-xs text-slate-600">
                  拖拽音频到此处，或{' '}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="font-medium text-indigo-600 hover:underline"
                  >
                    点击选择文件
                  </button>
                  （支持 WAV / MP3 / FLAC / M4A / WebM）
                </p>
                {uploadedFile && (
                  <div className="mt-3 flex flex-col items-center gap-2 rounded-lg border border-slate-200 bg-white p-2.5">
                    <span className="text-xs font-medium text-slate-700">{uploadedFile.name}</span>
                    {uploadedPreviewUrl && <audio src={uploadedPreviewUrl} controls className="h-8 w-full" />}
                  </div>
                )}
              </div>
            )}

            {refSource === 'mic' && <AudioRecorder onRecorded={handleFileSelected} />}

            {/* Prompt Text for Ultimate Clone */}
            {draft.mode === 'ultimate_clone' && (
              <div className="mt-4 border-t border-slate-100 pt-3">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label htmlFor="prompt-text" className="text-xs font-semibold text-slate-700">
                    参考音频对应文本（极致克隆必填）
                  </label>
                  {status?.asr_available && (
                    <button
                      type="button"
                      disabled={asrLoading}
                      onClick={handleAutoTranscribe}
                      className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50"
                    >
                      {asrLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
                      ASR 自动识别
                    </button>
                  )}
                </div>
                <textarea
                  id="prompt-text"
                  rows={2}
                  value={draft.promptText}
                  onChange={(e) => setDraft((prev) => ({ ...prev, promptText: e.target.value }))}
                  placeholder="输入参考音频中所说的话（极致克隆将同时传入 prompt_wav + reference_wav 并禁用风格指令）..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50/50 p-2.5 text-sm text-slate-800 placeholder-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
            )}
          </div>
        )}

        {/* Advanced Parameters Panel */}
        <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-3 text-left"
          >
            <span className="flex items-center gap-2 text-sm font-semibold text-slate-800">
              <Sliders className="h-4 w-4 text-slate-500" />
              高级推理参数与流式控制
            </span>
            {showAdvanced ? (
              <ChevronUp className="h-4 w-4 text-slate-400" />
            ) : (
              <ChevronDown className="h-4 w-4 text-slate-400" />
            )}
          </button>

          {showAdvanced && (
            <div className="space-y-4 border-t border-slate-100 p-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {/* CFG */}
                <div>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="font-medium text-slate-700">CFG 引导强度</span>
                    <span className="font-mono font-semibold text-indigo-600">{draft.cfgValue.toFixed(1)}</span>
                  </div>
                  <input
                    type="range"
                    min={1.0}
                    max={3.5}
                    step={0.1}
                    value={draft.cfgValue}
                    onChange={(e) => setDraft((prev) => ({ ...prev, cfgValue: Number(e.target.value) }))}
                    className="w-full"
                  />
                  <p className="mt-0.5 text-[11px] text-slate-400">越高越贴合描述/音色，推荐 1.8 ~ 2.4</p>
                </div>

                {/* Timesteps */}
                <div>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="font-medium text-slate-700">LocDiT 推理步数</span>
                    <span className="font-mono font-semibold text-indigo-600">{draft.inferenceTimesteps}</span>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={30}
                    step={1}
                    value={draft.inferenceTimesteps}
                    onChange={(e) => setDraft((prev) => ({ ...prev, inferenceTimesteps: Number(e.target.value) }))}
                    className="w-full"
                  />
                  <p className="mt-0.5 text-[11px] text-slate-400">默认 10 步兼顾质量与速度，步数越多越细腻</p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {/* Seed */}
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">随机种子 Seed</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      disabled={draft.randomSeed}
                      value={draft.seed}
                      onChange={(e) => setDraft((prev) => ({ ...prev, seed: e.target.value }))}
                      placeholder="自动随机"
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-slate-800 disabled:bg-slate-100 disabled:text-slate-400"
                    />
                    <button
                      type="button"
                      onClick={() => setDraft((prev) => ({ ...prev, randomSeed: !prev.randomSeed }))}
                      className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                        draft.randomSeed
                          ? 'border-slate-200 bg-slate-50 text-slate-600'
                          : 'border-indigo-200 bg-indigo-50 text-indigo-700'
                      }`}
                    >
                      {draft.randomSeed ? <Shuffle className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                      {draft.randomSeed ? '随机' : '锁定'}
                    </button>
                  </div>
                </div>

                {/* Output Format */}
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">输出格式</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['wav', 'mp3', 'flac'] as OutputFormat[]).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        disabled={draft.streaming}
                        onClick={() => setDraft((prev) => ({ ...prev, format: fmt }))}
                        className={`rounded-lg border py-1.5 text-xs font-semibold uppercase transition ${
                          draft.format === fmt && !draft.streaming
                            ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-50'
                        }`}
                      >
                        {fmt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Toggles */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2">
                  <div>
                    <div className="text-xs font-medium text-slate-800">文本规范化</div>
                    <div className="text-[11px] text-slate-400">wetext 数字/日期</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={draft.normalize}
                    onChange={(e) => setDraft((prev) => ({ ...prev, normalize: e.target.checked }))}
                    className="h-4 w-4 rounded accent-indigo-600"
                  />
                </label>

                <label
                  className={`flex items-center justify-between rounded-lg border px-3 py-2 ${
                    status?.denoiser_available
                      ? 'cursor-pointer border-slate-200 bg-slate-50/70'
                      : 'cursor-not-allowed border-amber-200 bg-amber-50/60 opacity-80'
                  }`}
                  title={status?.denoiser_status || ''}
                >
                  <div>
                    <div className="text-xs font-medium text-slate-800">参考音频降噪</div>
                    <div className="text-[11px] text-slate-400">
                      {status?.denoiser_available ? 'ZipEnhancer 可用' : '当前已降级关闭'}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    disabled={!status?.denoiser_available}
                    checked={draft.denoise && Boolean(status?.denoiser_available)}
                    onChange={(e) => setDraft((prev) => ({ ...prev, denoise: e.target.checked }))}
                    className="h-4 w-4 rounded accent-indigo-600"
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2">
                  <div>
                    <div className="flex items-center gap-1 text-xs font-medium text-slate-800">
                      <Radio className="h-3.5 w-3.5 text-indigo-500" />
                      流式生成
                    </div>
                    <div className="text-[11px] text-slate-400">低首包延迟分块</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={draft.streaming}
                    onChange={(e) => setDraft((prev) => ({ ...prev, streaming: e.target.checked }))}
                    className="h-4 w-4 rounded accent-indigo-600"
                  />
                </label>
              </div>
            </div>
          )}
        </div>

        {/* Submit Button */}
        <button
          type="button"
          disabled={generating || !status?.model_ready}
          onClick={handleGenerate}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          {generating ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              {draft.streaming ? '正在流式合成语音...' : '正在 Apple Silicon 上推理合成...'}
            </>
          ) : (
            <>
              <AudioWaveform className="h-4 w-4" />
              {draft.streaming ? '开始流式语音合成' : '开始语音合成'}
            </>
          )}
        </button>
      </div>

      {/* Right Column: Live Output & Diagnostics */}
      <div className="space-y-5 lg:col-span-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-800">音频试听与波形分析</h2>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600">
              {status ? `${status.device.toUpperCase()} · ${status.sample_rate / 1000}kHz` : '连接中'}
            </span>
          </div>

          {streamStatusText && (
            <div className="mb-3 flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-700">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
              <span>{streamStatusText}</span>
            </div>
          )}

          {resultAudio ? (
            <WaveformPlayer
              audio={resultAudio}
              onSaveAsVoice={handleSaveResultAsVoice}
              onReuseParams={resultAudio.seed != null ? handleReuseSeed : undefined}
            />
          ) : (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-6 py-14 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-indigo-50 text-indigo-500">
                <AudioWaveform className="h-6 w-6" />
              </div>
              <p className="mt-3 text-sm font-medium text-slate-700">等待生成音频</p>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-500">
                在左侧输入文本并点击「开始语音合成」，生成后将展示波形可视化、音频时长、推理耗时与 RTF 实时率指标。
              </p>
            </div>
          )}
        </div>

        {/* Mode Tips & Hardware Card */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">使用提示与引擎状态</h3>
          <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-slate-600">
            <li>
              <strong className="text-slate-800">音色设计：</strong>
              自动按 VoxCPM2 规范将描述封装为 <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px]">(描述)文本</code>，支持中英文、情绪、年龄、方言组合。
            </li>
            <li>
              <strong className="text-slate-800">可控克隆 vs 极致克隆：</strong>
              可控克隆可自由叠加情绪/语速指令；极致克隆通过参考音频 + 对应文本续写，完整复刻细微语气，禁用风格指令。
            </li>
            <li>
              <strong className="text-slate-800">MPS 并发保护：</strong>
              后端采用独立推理线程 + 异步锁串行调度，避免并发请求触发 Apple MPS 显存冲突。
            </li>
          </ul>

          {status && !status.denoiser_available && (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <div className="font-medium">参考音频降噪模块当前已降级关闭</div>
                <div className="mt-0.5 text-[11px] text-amber-700">{status.denoiser_status}</div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
