import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AudioWaveform,
  ChevronDown,
  ChevronUp,
  Cpu,
  FileAudio,
  Globe,
  Loader2,
  Lock,
  Power,
  Radio,
  Search,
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
  loadEngine,
  streamSpeech,
  transcribeAudio,
} from '../api';
import type {
  BuiltinVoice,
  CustomVoice,
  EngineId,
  HistoryItem,
  OmniVoiceOptionsResponse,
  OutputFormat,
  SystemStatus,
  TTSMode,
  WorkbenchDraft,
} from '../types';
import { AudioRecorder } from './AudioRecorder';
import { WaveformPlayer, type PlayerAudioMeta } from './WaveformPlayer';

interface WorkbenchTabProps {
  status: SystemStatus | null;
  omniOptions: OmniVoiceOptionsResponse | null;
  builtinVoices: BuiltinVoice[];
  customVoices: CustomVoice[];
  draft: WorkbenchDraft;
  setDraft: React.Dispatch<React.SetStateAction<WorkbenchDraft>>;
  onStatusUpdated: () => void;
  onHistoryUpdated: () => void;
  onVoicesUpdated: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const VOXCPM_MODE_OPTIONS: {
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

const OMNIVOICE_MODE_OPTIONS: {
  id: TTSMode;
  label: string;
  desc: string;
  badge: string;
}[] = [
  {
    id: 'standard',
    label: '自动音色',
    desc: '无需参考音频或属性，自动匹配自然音色，支持 600+ 语种',
    badge: 'Auto Voice',
  },
  {
    id: 'voice_design',
    label: '音色设计',
    desc: '自由组合性别、年龄、音调、耳语、10种英文口音与12种中文方言',
    badge: '结构化属性',
  },
  {
    id: 'voice_clone',
    label: '声音克隆',
    desc: '3~10 秒参考音频零样本克隆（支持自动 ASR 识别参考文本）',
    badge: '零样本克隆',
  },
];

const VOXCPM_QUICK_EXAMPLES: {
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

const OMNIVOICE_QUICK_EXAMPLES: {
  label: string;
  mode: TTSMode;
  text: string;
  instruct?: string;
  attrs?: Record<string, string>;
  language?: string;
}[] = [
  {
    label: '非语言笑声',
    mode: 'voice_design',
    instruct: '女，青年，中音调',
    attrs: { gender: 'female', age: 'young adult', pitch: 'moderate pitch' },
    language: 'zh',
    text: '[laughter] 没想到在本地电脑上也能同时驱动 VoxCPM2 和 OmniVoice 两大语音模型，太方便了！',
  },
  {
    label: '四川方言',
    mode: 'voice_design',
    instruct: '女，青年，高音调，四川话',
    attrs: { gender: 'female', age: 'young adult', pitch: 'high pitch', dialect: '四川话' },
    language: 'zh',
    text: '走嘛，今天晚上切吃老火锅，毛肚鸭肠全点起，巴适得板！',
  },
  {
    label: '东北话',
    mode: 'voice_design',
    instruct: '男，中年，中音调，东北话',
    attrs: { gender: 'male', age: 'middle-aged', pitch: 'moderate pitch', dialect: '东北话' },
    language: 'zh',
    text: '哎呀妈呀，老铁你可算来了！外头这么冷，赶紧进屋整点热乎的唠唠嗑！',
  },
  {
    label: '多音字纠偏',
    mode: 'standard',
    language: 'zh',
    text: '这批货物打ZHE2出售后他严重SHE2本了，再也经不起ZHE1腾了。',
  },
  {
    label: '英式耳语',
    mode: 'voice_design',
    instruct: 'female, young adult, british accent, whisper',
    attrs: { gender: 'female', age: 'young adult', accent: 'british accent', style: 'whisper' },
    language: 'en',
    text: 'Listen closely. OmniVoice supports over six hundred languages with fast diffusion generation.',
  },
  {
    label: 'Français',
    mode: 'standard',
    language: 'fr',
    text: 'Bonjour et bienvenue dans notre studio local de synthèse vocale multilingue.',
  },
  {
    label: '한국어',
    mode: 'standard',
    language: 'ko',
    text: '안녕하세요! 로컬 환경에서 실행되는 옴니보이스 다국어 음성 합성 스튜디오입니다.',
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

function buildOmniInstructFromAttrs(attrs: Record<string, string>): string {
  const orderedKeys = ['gender', 'age', 'pitch', 'style', 'accent', 'dialect'];
  const vals = orderedKeys.map((k) => attrs[k]).filter((v) => Boolean(v && v.trim()));
  return vals.join(', ');
}

export const WorkbenchTab: React.FC<WorkbenchTabProps> = ({
  status,
  omniOptions,
  builtinVoices,
  customVoices,
  draft,
  setDraft,
  onStatusUpdated,
  onHistoryUpdated,
  onVoicesUpdated,
  onNotify,
}) => {
  const [refSource, setRefSource] = useState<'library' | 'upload' | 'mic'>('library');
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [uploadedPreviewUrl, setUploadedPreviewUrl] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(true);
  const [langSearch, setLangSearch] = useState('');
  const [loadingEngineId, setLoadingEngineId] = useState<EngineId | null>(null);

  const [generating, setGenerating] = useState(false);
  const [streamStatusText, setStreamStatusText] = useState<string | null>(null);
  const [asrLoading, setAsrLoading] = useState(false);
  const [resultAudio, setResultAudio] = useState<PlayerAudioMeta | null>(null);
  const [lastHistoryItem, setLastHistoryItem] = useState<HistoryItem | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isOmni = draft.engine === 'omnivoice';
  const voxStatus = status?.engines?.voxcpm2;
  const omniStatus = status?.engines?.omnivoice;
  const activeEngineStatus = isOmni ? omniStatus : voxStatus;

  const needsReference = isOmni
    ? draft.mode === 'voice_clone'
    : draft.mode === 'controllable_clone' || draft.mode === 'ultimate_clone';

  const showControlBox = isOmni
    ? draft.mode === 'voice_design' || draft.mode === 'voice_clone'
    : draft.mode === 'voice_design' || draft.mode === 'controllable_clone';

  const selectedCustomVoice = useMemo(
    () => customVoices.find((v) => v.id === draft.voiceId) || null,
    [customVoices, draft.voiceId],
  );

  const filteredAllLanguages = useMemo(() => {
    const all = omniOptions?.all_languages || [];
    const q = langSearch.trim().toLowerCase();
    if (!q) return [];
    return all
      .filter((l) => l.name.toLowerCase().includes(q) || l.code.toLowerCase().includes(q))
      .slice(0, 40);
  }, [omniOptions, langSearch]);

  const handleSwitchEngine = (nextEngine: EngineId) => {
    if (nextEngine === draft.engine) return;
    setDraft((prev) => {
      let nextMode = prev.mode;
      if (nextEngine === 'omnivoice') {
        if (nextMode === 'controllable_clone' || nextMode === 'ultimate_clone') {
          nextMode = 'voice_clone';
        }
      } else {
        if (nextMode === 'voice_clone') {
          nextMode = prev.promptText.trim() ? 'ultimate_clone' : 'controllable_clone';
        }
      }
      return {
        ...prev,
        engine: nextEngine,
        mode: nextMode,
        streaming: nextEngine === 'omnivoice' ? false : prev.streaming,
      };
    });
  };

  const handleLoadEngineClick = async (engineId: EngineId, e: React.MouseEvent) => {
    e.stopPropagation();
    setLoadingEngineId(engineId);
    try {
      await loadEngine(engineId);
      onStatusUpdated();
      onNotify(`${engineId === 'omnivoice' ? 'OmniVoice' : 'VoxCPM2'} 引擎加载完成`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '加载引擎失败', 'error');
    } finally {
      setLoadingEngineId(null);
    }
  };

  const handleOmniAttrChange = (categoryKey: string, value: string) => {
    setDraft((prev) => {
      const nextAttrs = { ...prev.omniAttrs };
      if (!value) {
        delete nextAttrs[categoryKey];
      } else {
        nextAttrs[categoryKey] = value;
        // Accent and dialect are mutually exclusive in OmniVoice
        if (categoryKey === 'accent') delete nextAttrs.dialect;
        if (categoryKey === 'dialect') delete nextAttrs.accent;
      }
      return {
        ...prev,
        omniAttrs: nextAttrs,
        omniInstruct: buildOmniInstructFromAttrs(nextAttrs),
      };
    });
  };

  const handleInsertNonVerbal = (tag: string) => {
    setDraft((prev) => ({
      ...prev,
      text: prev.text ? `${prev.text.trimEnd()} ${tag} ` : `${tag} `,
    }));
  };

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
    fd.append('engine', draft.engine);
    fd.append('mode', draft.mode);
    fd.append('text', draft.text.trim());
    fd.append('cfg_value', String(draft.cfgValue));
    fd.append('inference_timesteps', String(isOmni ? draft.omniSteps : draft.inferenceTimesteps));
    fd.append('normalize', String(draft.normalize));
    fd.append(
      'denoise',
      String(isOmni ? draft.omniDenoise : draft.denoise && Boolean(voxStatus?.denoiser_available)),
    );
    fd.append('format', draft.format);

    if (isOmni) {
      if (draft.language) fd.append('language', draft.language);
      fd.append('speed', String(draft.speed));
      if (draft.durationTarget.trim() !== '') {
        fd.append('duration', draft.durationTarget.trim());
      }
      fd.append('preprocess_prompt', String(draft.preprocessPrompt));
      fd.append('postprocess_output', String(draft.postprocessOutput));
    }

    if (!draft.randomSeed && draft.seed.trim() !== '') {
      fd.append('seed', draft.seed.trim());
    }

    const activeControl = isOmni ? draft.omniInstruct : draft.controlInstruction;
    if (showControlBox && activeControl.trim()) {
      fd.append('control_instruction', activeControl.trim());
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

    if ((draft.mode === 'ultimate_clone' || draft.mode === 'voice_clone') && draft.promptText.trim()) {
      fd.append('prompt_text', draft.promptText.trim());
    }
    return fd;
  };

  const handleGenerate = async () => {
    if (!draft.text.trim()) {
      onNotify('请输入要合成的目标文本', 'error');
      return;
    }
    if (draft.mode === 'voice_design') {
      const ctrl = isOmni ? draft.omniInstruct.trim() : draft.controlInstruction.trim();
      if (!ctrl && !draft.voiceId) {
        onNotify(
          isOmni ? 'OmniVoice 音色设计请选择至少一项音色属性' : '音色设计模式请输入自然语言音色描述或选择内置预设',
          'error',
        );
        return;
      }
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
    if (!isOmni && draft.mode === 'ultimate_clone' && !draft.promptText.trim()) {
      onNotify('极致克隆模式需要提供参考音频对应的文本（或点击 ASR 自动识别）', 'error');
      return;
    }

    setGenerating(true);
    setStreamStatusText(null);
    try {
      const fd = buildFormData();
      if (!isOmni && draft.streaming) {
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
          label: `VoxCPM2 流式合成 (${streamRes.chunkCount} 个分块)`,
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
        const engineLabel = item.engine === 'omnivoice' ? 'OmniVoice' : 'VoxCPM2';
        setResultAudio({
          id: item.id,
          audioUrl: item.audio_url,
          format: item.format,
          duration: item.duration,
          inferenceTime: item.inference_time,
          rtf: item.rtf,
          sampleRate: item.sample_rate,
          seed: item.seed,
          label: `${engineLabel} · ${item.voice_name || item.mode} · ${item.format.toUpperCase()}`,
        });
        if (item.seed != null) {
          setDraft((prev) => ({ ...prev, seed: String(item.seed) }));
        }
        onHistoryUpdated();
        onNotify(
          `${engineLabel} 合成成功：时长 ${item.duration.toFixed(2)}s，推理 ${item.inference_time.toFixed(2)}s (RTF ${item.rtf.toFixed(3)})`,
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
      fd.append(
        'description',
        (isOmni ? draft.omniInstruct : draft.controlInstruction).trim() || '由语音工作台合成结果保存',
      );
      fd.append('prompt_text', draft.text.trim());
      fd.append('tags', isOmni ? 'OmniVoice生成' : 'VoxCPM2生成');
      await createVoice(fd);
      onVoicesUpdated();
      onNotify(`已将音频保存为自定义音色「${name.trim()}」`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '保存音色失败', 'error');
    }
  };

  const handleReuseSeed = () => {
    const targetSeed = resultAudio?.seed ?? lastHistoryItem?.seed;
    if (targetSeed != null) {
      setDraft((prev) => ({
        ...prev,
        seed: String(targetSeed),
        randomSeed: false,
      }));
      onNotify(`已锁定随机种子 Seed=${targetSeed}`, 'info');
    }
  };

  const modeOptions = isOmni ? OMNIVOICE_MODE_OPTIONS : VOXCPM_MODE_OPTIONS;
  const canGenerate = Boolean(
    activeEngineStatus?.model_ready || activeEngineStatus?.local_weights_available,
  );

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left Column: Synthesis Controls */}
      <div className="space-y-5 lg:col-span-7">
        {/* Engine Selector */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
              <Cpu className="h-4 w-4 text-indigo-600" />
              选择语音合成引擎
            </h2>
            <span className="text-xs text-slate-400">双引擎共享音色库、ASR 与历史记录</span>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {/* VoxCPM2 Card */}
            <div
              role="button"
              tabIndex={0}
              onClick={() => handleSwitchEngine('voxcpm2')}
              onKeyDown={(e) => e.key === 'Enter' && handleSwitchEngine('voxcpm2')}
              className={`cursor-pointer rounded-xl border p-3 transition ${
                !isOmni
                  ? 'border-indigo-500 bg-indigo-50/60 ring-1 ring-indigo-500/30'
                  : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className={`text-sm font-bold ${!isOmni ? 'text-indigo-700' : 'text-slate-800'}`}>
                    VoxCPM2
                  </span>
                  <span className="rounded bg-indigo-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700">
                    48kHz
                  </span>
                </div>
                {voxStatus?.model_ready ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    {voxStatus.device.toUpperCase()} 就绪
                  </span>
                ) : voxStatus?.status === 'loading' || loadingEngineId === 'voxcpm2' ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-600">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    加载中
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={(e) => handleLoadEngineClick('voxcpm2', e)}
                    className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-50"
                  >
                    <Power className="h-3 w-3" />
                    加载
                  </button>
                )}
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
                OpenBMB · 自由自然语言音色设计 · 可控/极致克隆 · 低延迟分块流式输出
              </p>
            </div>

            {/* OmniVoice Card */}
            <div
              role="button"
              tabIndex={0}
              onClick={() => handleSwitchEngine('omnivoice')}
              onKeyDown={(e) => e.key === 'Enter' && handleSwitchEngine('omnivoice')}
              className={`cursor-pointer rounded-xl border p-3 transition ${
                isOmni
                  ? 'border-teal-500 bg-teal-50/60 ring-1 ring-teal-500/30'
                  : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className={`text-sm font-bold ${isOmni ? 'text-teal-700' : 'text-slate-800'}`}>
                    OmniVoice
                  </span>
                  <span className="rounded bg-teal-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-teal-700">
                    24kHz · 600+语种
                  </span>
                </div>
                {omniStatus?.model_ready ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-semibold text-teal-800">
                    <span className="h-1.5 w-1.5 rounded-full bg-teal-500" />
                    {omniStatus.device.toUpperCase()} 就绪
                  </span>
                ) : omniStatus?.status === 'loading' || loadingEngineId === 'omnivoice' ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-600">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    加载中
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={(e) => handleLoadEngineClick('omnivoice', e)}
                    className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-teal-700 hover:bg-teal-50"
                  >
                    <Power className="h-3 w-3" />
                    加载
                  </button>
                )}
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
                k2-fsa · 扩散语言模型 · 600+语种 · 12种中文方言/10种英文口音 · 非语言标签
              </p>
            </div>
          </div>
        </div>

        {/* Mode Switcher */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-800">选择合成模式</h2>
            <span className="text-xs text-slate-400">
              {isOmni ? 'OmniVoice 扩散模型三大模式' : 'VoxCPM2 全能力覆盖'}
            </span>
          </div>
          <div className={`grid grid-cols-2 gap-2.5 ${isOmni ? 'sm:grid-cols-3' : 'sm:grid-cols-4'}`}>
            {modeOptions.map((m) => {
              const active = draft.mode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setDraft((prev) => ({ ...prev, mode: m.id }))}
                  className={`flex flex-col items-start rounded-xl border p-3 text-left transition ${
                    active
                      ? isOmni
                        ? 'border-teal-500 bg-teal-50/70 ring-1 ring-teal-500/30'
                        : 'border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500/30'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <span
                    className={`text-sm font-semibold ${
                      active ? (isOmni ? 'text-teal-700' : 'text-indigo-700') : 'text-slate-800'
                    }`}
                  >
                    {m.label}
                  </span>
                  <span
                    className={`mt-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-medium ${
                      active
                        ? isOmni
                          ? 'bg-teal-100 text-teal-700'
                          : 'bg-indigo-100 text-indigo-700'
                        : 'bg-slate-100 text-slate-500'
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
            <div className="flex items-center gap-2">
              {isOmni && draft.language && (
                <span className="rounded bg-teal-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-teal-700">
                  语种: {draft.language}
                </span>
              )}
              <span className="font-mono text-xs text-slate-400">{draft.text.length} 字符</span>
            </div>
          </div>
          <textarea
            id="tts-text"
            rows={4}
            value={draft.text}
            onChange={(e) => setDraft((prev) => ({ ...prev, text: e.target.value }))}
            placeholder={
              isOmni
                ? '输入任意 600+ 语种文本；支持插入 [laughter] / [sigh] 等非语言标签，以及中文拼音纠偏（如 ZHE2）或英文音素（如 [B EY1 S]）...'
                : '请输入需要合成的中文、英文、日语或方言文本...'
            }
            className="w-full resize-y rounded-lg border border-slate-200 bg-slate-50/50 p-3 text-sm leading-relaxed text-slate-800 placeholder-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />

          {/* OmniVoice Non-Verbal Tag Quick Insert */}
          {isOmni && omniOptions && omniOptions.nonverbal_tags.length > 0 && (
            <div className="mt-2.5 rounded-lg border border-teal-100 bg-teal-50/40 p-2.5">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[11px] font-semibold text-teal-800">
                  非语言表情标签（点击插入文本）
                </span>
                <span className="text-[10px] text-teal-600">也支持中文拼音声调如 ZHE2、英文音素如 [B EY1 S]</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {omniOptions.nonverbal_tags.map((item) => (
                  <button
                    key={item.tag}
                    type="button"
                    onClick={() => handleInsertNonVerbal(item.tag)}
                    className="rounded-md border border-teal-200 bg-white px-2 py-0.5 text-[11px] text-teal-700 transition hover:bg-teal-100"
                    title={`插入 ${item.tag}`}
                  >
                    <span className="font-mono">{item.tag}</span>{' '}
                    <span className="text-slate-500">{item.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Quick Examples */}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-slate-400">一键示例：</span>
            {isOmni
              ? OMNIVOICE_QUICK_EXAMPLES.map((ex) => (
                  <button
                    key={ex.label}
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        mode: ex.mode,
                        text: ex.text,
                        omniInstruct: ex.instruct ?? prev.omniInstruct,
                        omniAttrs: ex.attrs ?? {},
                        language: ex.language ?? '',
                      }))
                    }
                    className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-600 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700"
                  >
                    {ex.label}
                  </button>
                ))
              : VOXCPM_QUICK_EXAMPLES.map((ex) => (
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

        {/* OmniVoice Language Selector (600+ Languages) */}
        {isOmni && (
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="omni-lang" className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                <Globe className="h-4 w-4 text-teal-600" />
                目标语种（支持 600+ 语言，默认自动识别）
              </label>
              <span className="text-xs text-slate-400">
                共 {omniOptions?.all_languages?.length || 646} 种语言
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <select
                id="omni-lang"
                value={draft.language}
                onChange={(e) => setDraft((prev) => ({ ...prev, language: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
              >
                {(omniOptions?.common_languages || [{ code: '', name: 'Auto', label: '自动识别 (Auto)' }]).map(
                  (l) => (
                    <option key={l.code || 'auto'} value={l.code}>
                      {l.label}
                    </option>
                  ),
                )}
                {draft.language &&
                  !(omniOptions?.common_languages || []).some((l) => l.code === draft.language) && (
                    <option value={draft.language}>已选语言: {draft.language}</option>
                  )}
              </select>

              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={langSearch}
                  onChange={(e) => setLangSearch(e.target.value)}
                  placeholder="搜索全部 600+ 语种（如 swahili / yue / el）..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50/60 py-2 pl-8 pr-3 text-xs text-slate-800 focus:border-teal-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/20"
                />
              </div>
            </div>

            {filteredAllLanguages.length > 0 && (
              <div className="mt-2 flex max-h-28 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-slate-100 bg-slate-50 p-2">
                {filteredAllLanguages.map((lang) => (
                  <button
                    key={`${lang.code}-${lang.name}`}
                    type="button"
                    onClick={() => {
                      setDraft((prev) => ({ ...prev, language: lang.code }));
                      setLangSearch('');
                    }}
                    className={`rounded-md px-2 py-0.5 text-[11px] transition ${
                      draft.language === lang.code
                        ? 'bg-teal-600 text-white'
                        : 'border border-slate-200 bg-white text-slate-700 hover:border-teal-300 hover:text-teal-700'
                    }`}
                  >
                    {lang.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Control Instruction / Voice Design Box */}
        {showControlBox && (
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-2 flex items-center justify-between">
              <label htmlFor="control-input" className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                <Sparkles className={`h-4 w-4 ${isOmni ? 'text-teal-500' : 'text-indigo-500'}`} />
                {isOmni
                  ? draft.mode === 'voice_design'
                    ? 'OmniVoice 结构化音色属性（按类目组合）'
                    : '音色属性微调（克隆模式可选）'
                  : draft.mode === 'voice_design'
                    ? '音色设计描述（中英文自然语言）'
                    : '情绪与风格控制指令（可选）'}
              </label>
              {(isOmni ? draft.omniInstruct : draft.controlInstruction) && (
                <button
                  type="button"
                  onClick={() =>
                    setDraft((prev) =>
                      isOmni
                        ? { ...prev, omniInstruct: '', omniAttrs: {} }
                        : { ...prev, controlInstruction: '' },
                    )
                  }
                  className="text-xs text-slate-400 hover:text-slate-600"
                >
                  清空
                </button>
              )}
            </div>

            {isOmni ? (
              <div className="space-y-3">
                {/* 6-Category Structured Dropdown Pickers */}
                {omniOptions && (
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    {omniOptions.categories.map((cat) => (
                      <div key={cat.key}>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">
                          {cat.label}
                        </label>
                        <select
                          value={draft.omniAttrs[cat.key] || ''}
                          onChange={(e) => handleOmniAttrChange(cat.key, e.target.value)}
                          title={cat.hint || ''}
                          className="w-full rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1.5 text-xs text-slate-800 focus:border-teal-500 focus:bg-white focus:outline-none"
                        >
                          <option value="">自动 (Auto)</option>
                          {cat.options.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                )}

                <div>
                  <label htmlFor="control-input" className="mb-1 block text-[11px] text-slate-500">
                    最终属性指令（逗号分隔，支持中英文标准属性名）
                  </label>
                  <input
                    id="control-input"
                    type="text"
                    value={draft.omniInstruct}
                    onChange={(e) => setDraft((prev) => ({ ...prev, omniInstruct: e.target.value }))}
                    placeholder="例如：女，青年，高音调，四川话  或  female, young adult, british accent"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50/50 px-3 py-2 font-mono text-xs text-slate-800 placeholder-slate-400 focus:border-teal-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/20"
                  />
                </div>

                {/* Preset Chips for OmniVoice */}
                {draft.mode === 'voice_design' && (
                  <div className="flex flex-wrap gap-1.5">
                    {builtinVoices
                      .filter((v) => Boolean(v.omnivoice_instruct))
                      .map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              omniInstruct: v.omnivoice_instruct || '',
                              omniAttrs: {},
                              voiceId: v.id,
                              language: v.omnivoice_language || prev.language,
                            }))
                          }
                          className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-600 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700"
                          title={v.omnivoice_instruct}
                        >
                          {v.name}
                        </button>
                      ))}
                  </div>
                )}
              </div>
            ) : (
              <>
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
              </>
            )}
          </div>
        )}

        {/* Reference Audio Section (Clone Modes) */}
        {needsReference && (
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                <FileAudio className={`h-4 w-4 ${isOmni ? 'text-teal-500' : 'text-indigo-500'}`} />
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
                  （推荐 3~10 秒清晰人声，支持 WAV / MP3 / FLAC / M4A / WebM）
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

            {/* Prompt Text for VoxCPM2 Ultimate Clone OR OmniVoice Clone */}
            {(draft.mode === 'ultimate_clone' || draft.mode === 'voice_clone') && (
              <div className="mt-4 border-t border-slate-100 pt-3">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label htmlFor="prompt-text" className="text-xs font-semibold text-slate-700">
                    {isOmni
                      ? '参考音频对应文本（可选，留空将自动调用本地 ASR 识别）'
                      : '参考音频对应文本（极致克隆必填）'}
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
                  placeholder={
                    isOmni
                      ? '输入参考音频所说内容（建议填写以加速并提升克隆准确度；留空时后端会自动调用 SenseVoice ASR 转写）...'
                      : '输入参考音频中所说的话（极致克隆将同时传入 prompt_wav + reference_wav 并禁用风格指令）...'
                  }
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
              {isOmni ? 'OmniVoice 扩散推理与语速参数' : '高级推理参数与流式控制'}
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
                    <span className="font-medium text-slate-700">
                      {isOmni ? 'CFG 引导强度 (guidance_scale)' : 'CFG 引导强度'}
                    </span>
                    <span className="font-mono font-semibold text-indigo-600">{draft.cfgValue.toFixed(1)}</span>
                  </div>
                  <input
                    type="range"
                    min={isOmni ? 0.0 : 1.0}
                    max={isOmni ? 4.0 : 3.5}
                    step={0.1}
                    value={draft.cfgValue}
                    onChange={(e) => setDraft((prev) => ({ ...prev, cfgValue: Number(e.target.value) }))}
                    className="w-full"
                  />
                  <p className="mt-0.5 text-[11px] text-slate-400">越高越贴合描述/音色，推荐 1.8 ~ 2.4</p>
                </div>

                {/* Timesteps / num_step */}
                <div>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">
                      {isOmni ? '扩散推理步数 (num_step)' : 'LocDiT 推理步数'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {isOmni && (
                        <>
                          <button
                            type="button"
                            onClick={() => setDraft((prev) => ({ ...prev, omniSteps: 16 }))}
                            className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600 hover:bg-teal-100 hover:text-teal-700"
                          >
                            16 极速
                          </button>
                          <button
                            type="button"
                            onClick={() => setDraft((prev) => ({ ...prev, omniSteps: 32 }))}
                            className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600 hover:bg-teal-100 hover:text-teal-700"
                          >
                            32 标准
                          </button>
                        </>
                      )}
                      <span className="font-mono font-semibold text-indigo-600">
                        {isOmni ? draft.omniSteps : draft.inferenceTimesteps}
                      </span>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={isOmni ? 64 : 30}
                    step={1}
                    value={isOmni ? draft.omniSteps : draft.inferenceTimesteps}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setDraft((prev) =>
                        isOmni ? { ...prev, omniSteps: val } : { ...prev, inferenceTimesteps: val },
                      );
                    }}
                    className="w-full"
                  />
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {isOmni ? '默认 32 步音质最佳，16 步速度翻倍' : '默认 10 步兼顾质量与速度，步数越多越细腻'}
                  </p>
                </div>
              </div>

              {/* OmniVoice Speed & Duration Controls */}
              {isOmni && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="font-medium text-slate-700">原生语速倍率 (speed)</span>
                      <span className="font-mono font-semibold text-teal-600">{draft.speed.toFixed(2)}x</span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={1.8}
                      step={0.05}
                      disabled={draft.durationTarget.trim() !== ''}
                      value={draft.speed}
                      onChange={(e) => setDraft((prev) => ({ ...prev, speed: Number(e.target.value) }))}
                      className="w-full disabled:opacity-40"
                    />
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      &gt;1.0 更快，&lt;1.0 更慢（若指定固定时长则自动忽略语速）
                    </p>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      固定输出时长 duration（可选，单位秒）
                    </label>
                    <input
                      type="number"
                      min={0.5}
                      max={120}
                      step={0.5}
                      value={draft.durationTarget}
                      onChange={(e) => setDraft((prev) => ({ ...prev, durationTarget: e.target.value }))}
                      placeholder="留空则按文本与语速自动估算"
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-slate-800"
                    />
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      精确控时（如需严格匹配时长，建议关闭下方静音裁剪）
                    </p>
                  </div>
                </div>
              )}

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
                        disabled={!isOmni && draft.streaming}
                        onClick={() => setDraft((prev) => ({ ...prev, format: fmt }))}
                        className={`rounded-lg border py-1.5 text-xs font-semibold uppercase transition ${
                          draft.format === fmt && (isOmni || !draft.streaming)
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
              {isOmni ? (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2">
                    <div>
                      <div className="text-xs font-medium text-slate-800">文本规范化</div>
                      <div className="text-[10px] text-slate-400">数字/日期转读法</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={draft.normalize}
                      onChange={(e) => setDraft((prev) => ({ ...prev, normalize: e.target.checked }))}
                      className="h-4 w-4 rounded accent-teal-600"
                    />
                  </label>

                  <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2">
                    <div>
                      <div className="text-xs font-medium text-slate-800">内置降噪</div>
                      <div className="text-[10px] text-slate-400">&lt;|denoise|&gt;</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={draft.omniDenoise}
                      onChange={(e) => setDraft((prev) => ({ ...prev, omniDenoise: e.target.checked }))}
                      className="h-4 w-4 rounded accent-teal-600"
                    />
                  </label>

                  <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2">
                    <div>
                      <div className="text-xs font-medium text-slate-800">提示预处理</div>
                      <div className="text-[10px] text-slate-400">参考去静音</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={draft.preprocessPrompt}
                      onChange={(e) => setDraft((prev) => ({ ...prev, preprocessPrompt: e.target.checked }))}
                      className="h-4 w-4 rounded accent-teal-600"
                    />
                  </label>

                  <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2">
                    <div>
                      <div className="text-xs font-medium text-slate-800">输出后处理</div>
                      <div className="text-[10px] text-slate-400">裁剪长静音</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={draft.postprocessOutput}
                      onChange={(e) => setDraft((prev) => ({ ...prev, postprocessOutput: e.target.checked }))}
                      className="h-4 w-4 rounded accent-teal-600"
                    />
                  </label>
                </div>
              ) : (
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
                      voxStatus?.denoiser_available
                        ? 'cursor-pointer border-slate-200 bg-slate-50/70'
                        : 'cursor-not-allowed border-amber-200 bg-amber-50/60 opacity-80'
                    }`}
                    title={voxStatus?.denoiser_status || ''}
                  >
                    <div>
                      <div className="text-xs font-medium text-slate-800">参考音频降噪</div>
                      <div className="text-[11px] text-slate-400">
                        {voxStatus?.denoiser_available ? 'ZipEnhancer 可用' : '当前已降级关闭'}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      disabled={!voxStatus?.denoiser_available}
                      checked={draft.denoise && Boolean(voxStatus?.denoiser_available)}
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
              )}
            </div>
          )}
        </div>

        {/* Submit Button */}
        <button
          type="button"
          disabled={generating || !canGenerate}
          onClick={handleGenerate}
          className={`flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3.5 text-sm font-semibold text-white shadow-sm transition disabled:cursor-not-allowed disabled:bg-slate-300 ${
            isOmni ? 'bg-teal-600 hover:bg-teal-700' : 'bg-indigo-600 hover:bg-indigo-700'
          }`}
        >
          {generating ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              {!isOmni && draft.streaming
                ? '正在流式合成语音...'
                : `正在使用 ${isOmni ? 'OmniVoice' : 'VoxCPM2'} 推理合成...`}
            </>
          ) : (
            <>
              <AudioWaveform className="h-4 w-4" />
              {!isOmni && draft.streaming
                ? '开始流式语音合成 (VoxCPM2)'
                : `开始语音合成 (${isOmni ? 'OmniVoice' : 'VoxCPM2'})`}
            </>
          )}
        </button>
      </div>

      {/* Right Column: Live Output & Diagnostics */}
      <div className="space-y-5 lg:col-span-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-800">音频试听与波形分析</h2>
            <span
              className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium ${
                isOmni ? 'bg-teal-50 text-teal-700' : 'bg-indigo-50 text-indigo-700'
              }`}
            >
              {activeEngineStatus
                ? `${activeEngineStatus.label} · ${activeEngineStatus.device.toUpperCase()} · ${activeEngineStatus.sample_rate / 1000}kHz`
                : '连接中'}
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
              <div
                className={`flex h-12 w-12 items-center justify-center rounded-full ${
                  isOmni ? 'bg-teal-50 text-teal-600' : 'bg-indigo-50 text-indigo-500'
                }`}
              >
                <AudioWaveform className="h-6 w-6" />
              </div>
              <p className="mt-3 text-sm font-medium text-slate-700">等待生成音频</p>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-500">
                选择 VoxCPM2 或 OmniVoice 引擎并点击「开始语音合成」，生成后将展示波形可视化、音频时长、推理耗时与 RTF 实时率指标。
              </p>
            </div>
          )}
        </div>

        {/* Mode Tips & Hardware Card */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            {isOmni ? 'OmniVoice 使用提示' : 'VoxCPM2 使用提示'}
          </h3>

          {isOmni ? (
            <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-slate-600">
              <li>
                <strong className="text-slate-800">600+ 语种零样本合成：</strong>
                默认「自动识别」即可自动判断语种；指定具体语种（如 <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px]">zh / yue / en / ja / fr</code>）可获得更稳定发音。
              </li>
              <li>
                <strong className="text-slate-800">结构化音色设计：</strong>
                通过性别、年龄、音调、耳语、英文口音、中文方言 6 个维度自由组合（英文口音仅作用于英文，中文方言仅作用于中文）。
              </li>
              <li>
                <strong className="text-slate-800">声音克隆缓存加速：</strong>
                后端自动缓存 <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px]">VoiceClonePrompt</code>，同一参考音色多次合成无需重复编码；参考文本留空时自动复用本地 SenseVoice ASR 转写。
              </li>
              <li>
                <strong className="text-slate-800">非语言与多音字：</strong>
                支持行内插入 <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px]">[laughter]</code>、<code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px]">[sigh]</code> 及大写拼音声调（如 <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px]">ZHE2</code>）。
              </li>
            </ul>
          ) : (
            <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-slate-600">
              <li>
                <strong className="text-slate-800">音色设计：</strong>
                自动按 VoxCPM2 规范将自然语言描述封装为 <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px]">(描述)文本</code>，支持自由组合情绪、年龄、方言与风格。
              </li>
              <li>
                <strong className="text-slate-800">可控克隆 vs 极致克隆：</strong>
                可控克隆可自由叠加情绪/语速指令；极致克隆通过参考音频 + 对应文本续写，完整复刻细微语气，禁用风格指令。
              </li>
              <li>
                <strong className="text-slate-800">双引擎 MPS 并发保护：</strong>
                VoxCPM2 与 OmniVoice 共享统一串行推理队列，避免并发请求触发 Apple Silicon MPS 显存冲突。
              </li>
            </ul>
          )}

          {!isOmni && voxStatus && !voxStatus.denoiser_available && (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <div className="font-medium">ZipEnhancer 参考音频降噪当前未启用</div>
                <div className="mt-0.5 text-[11px] text-amber-700">{voxStatus.denoiser_status}</div>
              </div>
            </div>
          )}

          {isOmni && omniStatus && !omniStatus.model_ready && (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-teal-200 bg-teal-50 p-2.5 text-xs text-teal-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" />
              <div>
                <div className="font-medium">
                  {omniStatus.local_weights_available
                    ? 'OmniVoice 本地权重已就绪（未加载到内存）'
                    : '未检测到本地 OmniVoice 权重'}
                </div>
                <div className="mt-0.5 text-[11px] text-teal-700">
                  {omniStatus.local_weights_available
                    ? '点击上方引擎卡片的「加载」按钮，或直接点击合成按钮自动按需加载。'
                    : '请运行 .venv/bin/python scripts/download_model.py --model omnivoice 下载权重。'}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
