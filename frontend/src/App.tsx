import React, { useCallback, useEffect, useState } from 'react';
import {
  AudioWaveform,
  BookOpen,
  History,
  KeyRound,
  Library,
  Mic2,
  RefreshCw,
} from 'lucide-react';
import {
  fetchHistory,
  fetchOmniVoiceOptions,
  fetchSystemStatus,
  fetchVoices,
  getApiKey,
  setApiKey,
} from './api';
import { ApiDocsTab } from './components/ApiDocsTab';
import { HistoryTab } from './components/HistoryTab';
import { VoicesTab } from './components/VoicesTab';
import { WorkbenchTab } from './components/WorkbenchTab';
import type {
  ActiveTab,
  BuiltinVoice,
  CustomVoice,
  EngineId,
  HistoryItem,
  OmniVoiceOptionsResponse,
  OpenAIVoiceAlias,
  OutputFormat,
  SystemStatus,
  TTSMode,
  WorkbenchDraft,
} from './types';

interface ToastMessage {
  id: number;
  text: string;
  type: 'success' | 'error' | 'info';
}

const DEFAULT_DRAFT: WorkbenchDraft = {
  engine: 'voxcpm2',
  mode: 'voice_design',
  text: '欢迎来到本地语音合成工作台。你可以自由切换 VoxCPM2 与 OmniVoice 双引擎，体验音色设计、声音克隆与多语种合成。',
  controlInstruction: '年轻女性，声音温柔清澈，语速适中，吐字清晰自然，富有亲和力',
  omniInstruct: '女，青年，中音调',
  omniAttrs: { gender: 'female', age: 'young adult', pitch: 'moderate pitch' },
  language: '',
  speed: 1.0,
  durationTarget: '',
  preprocessPrompt: true,
  postprocessOutput: true,
  voiceId: 'preset-gentle-female',
  promptText: '',
  cfgValue: 2.0,
  inferenceTimesteps: 10,
  omniSteps: 32,
  seed: '',
  randomSeed: true,
  format: 'wav',
  normalize: false,
  denoise: false,
  omniDenoise: true,
  streaming: false,
};

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('workbench');
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [omniOptions, setOmniOptions] = useState<OmniVoiceOptionsResponse | null>(null);
  const [builtinVoices, setBuiltinVoices] = useState<BuiltinVoice[]>([]);
  const [customVoices, setCustomVoices] = useState<CustomVoice[]>([]);
  const [openaiAliases, setOpenaiAliases] = useState<OpenAIVoiceAlias[]>([]);
  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [draft, setDraft] = useState<WorkbenchDraft>(DEFAULT_DRAFT);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [showKeyModal, setShowKeyModal] = useState(false);
  const [keyInput, setKeyInput] = useState(getApiKey());

  const notify = useCallback((text: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-3), { id, text, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const loadStatus = useCallback(async () => {
    try {
      const s = await fetchSystemStatus();
      setStatus(s);
    } catch {
      // Keep previous status silently during polling
    }
  }, []);

  const loadOmniOptions = useCallback(async () => {
    try {
      const opts = await fetchOmniVoiceOptions();
      setOmniOptions(opts);
    } catch {
      // Non-fatal
    }
  }, []);

  const loadVoices = useCallback(async () => {
    try {
      const res = await fetchVoices();
      setBuiltinVoices(res.builtin || []);
      setCustomVoices(res.custom || []);
      setOpenaiAliases(res.openai_aliases || []);
    } catch (err) {
      notify(err instanceof Error ? err.message : '加载音色库失败', 'error');
    }
  }, [notify]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const res = await fetchHistory({ limit: 100 });
      setHistoryItems(res.items || []);
      setHistoryTotal(res.total || 0);
    } catch (err) {
      notify(err instanceof Error ? err.message : '加载历史记录失败', 'error');
    } finally {
      setHistoryLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    loadStatus();
    loadOmniOptions();
    loadVoices();
    loadHistory();
    const timer = window.setInterval(loadStatus, 5000);
    return () => window.clearInterval(timer);
  }, [loadStatus, loadOmniOptions, loadVoices, loadHistory]);

  const handleUseCustomVoice = (
    voice: CustomVoice,
    mode: 'controllable_clone' | 'ultimate_clone' | 'voice_clone',
    targetEngine?: EngineId,
  ) => {
    const resolvedEngine: EngineId = targetEngine || (mode === 'voice_clone' ? 'omnivoice' : 'voxcpm2');
    setDraft((prev) => ({
      ...prev,
      engine: resolvedEngine,
      mode,
      voiceId: voice.id,
      promptText: voice.prompt_text || prev.promptText,
      controlInstruction: mode === 'controllable_clone' ? '' : prev.controlInstruction,
      omniInstruct: mode === 'voice_clone' ? '' : prev.omniInstruct,
      omniAttrs: mode === 'voice_clone' ? {} : prev.omniAttrs,
    }));
    setActiveTab('workbench');
    notify(
      `已载入自定义音色「${voice.name}」到 ${resolvedEngine === 'omnivoice' ? 'OmniVoice' : 'VoxCPM2'} 工作台`,
      'success',
    );
  };

  const handleUseBuiltinVoice = (preset: BuiltinVoice, targetEngine?: EngineId) => {
    setDraft((prev) => {
      const eng = targetEngine || prev.engine;
      return {
        ...prev,
        engine: eng,
        mode: 'voice_design',
        voiceId: preset.id,
        controlInstruction: preset.description,
        omniInstruct: preset.omnivoice_instruct || prev.omniInstruct,
        omniAttrs: {},
        language: eng === 'omnivoice' ? preset.omnivoice_language || '' : prev.language,
        text: preset.sample_text || prev.text,
      };
    });
    setActiveTab('workbench');
    notify(`已应用预设音色「${preset.name}」`, 'success');
  };

  const handleRefillHistory = (item: HistoryItem) => {
    const eng: EngineId = item.engine === 'omnivoice' ? 'omnivoice' : 'voxcpm2';
    const validModes: TTSMode[] = [
      'standard',
      'voice_design',
      'controllable_clone',
      'ultimate_clone',
      'voice_clone',
    ];
    let mode = validModes.includes(item.mode as TTSMode) ? (item.mode as TTSMode) : 'standard';
    if (eng === 'omnivoice' && (mode === 'controllable_clone' || mode === 'ultimate_clone')) {
      mode = 'voice_clone';
    }
    const validFormats: OutputFormat[] = ['wav', 'mp3', 'flac'];
    const format = validFormats.includes(item.format as OutputFormat) ? (item.format as OutputFormat) : 'wav';

    setDraft((prev) => ({
      ...prev,
      engine: eng,
      mode,
      text: item.text,
      controlInstruction: eng === 'voxcpm2' ? item.control_instruction || '' : prev.controlInstruction,
      omniInstruct: eng === 'omnivoice' ? item.control_instruction || '' : prev.omniInstruct,
      omniAttrs: {},
      language: item.language || '',
      speed: item.speed || 1.0,
      voiceId: item.voice_id || '',
      promptText: item.prompt_text || '',
      cfgValue: item.cfg_value,
      inferenceTimesteps: eng === 'voxcpm2' ? item.inference_timesteps : prev.inferenceTimesteps,
      omniSteps: eng === 'omnivoice' ? item.inference_timesteps : prev.omniSteps,
      normalize: item.normalize,
      denoise: eng === 'voxcpm2' ? item.denoise : prev.denoise,
      omniDenoise: eng === 'omnivoice' ? item.denoise : prev.omniDenoise,
      seed: item.seed != null ? String(item.seed) : '',
      randomSeed: item.seed == null,
      format,
    }));
    setActiveTab('workbench');
    notify(`已将 ${eng === 'omnivoice' ? 'OmniVoice' : 'VoxCPM2'} 历史记录参数回填到工作台`, 'info');
  };

  const handleSaveApiKey = () => {
    setApiKey(keyInput);
    setShowKeyModal(false);
    loadStatus();
    loadOmniOptions();
    loadVoices();
    loadHistory();
    notify('API Key 设置已更新', 'success');
  };

  const voxStatus = status?.engines?.voxcpm2;
  const omniStatus = status?.engines?.omnivoice;

  const navItems: { id: ActiveTab; label: string; icon: React.ReactNode }[] = [
    { id: 'workbench', label: '语音合成', icon: <Mic2 className="h-4 w-4" /> },
    { id: 'voices', label: '音色库', icon: <Library className="h-4 w-4" /> },
    { id: 'history', label: '生成历史', icon: <History className="h-4 w-4" /> },
    { id: 'docs', label: 'API 文档中心', icon: <BookOpen className="h-4 w-4" /> },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          {/* Brand */}
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-teal-600 text-white shadow-sm">
              <AudioWaveform className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <h1 className="text-base font-bold tracking-tight text-slate-900">VoxCPM Studio</h1>
                <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700">
                  VoxCPM2
                </span>
                <span className="rounded-md bg-teal-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-teal-700">
                  OmniVoice
                </span>
              </div>
              <p className="text-[11px] text-slate-500">双引擎本地语音合成、600+ 语种与声音克隆工作台</p>
            </div>
          </div>

          {/* Navigation */}
          <nav className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
            {navItems.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'bg-white text-indigo-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.icon}
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {/* Dual-Engine Status Pill */}
          <div className="flex items-center gap-2">
            <div className="inline-flex items-center gap-2.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs">
              {status?.is_inferencing ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-amber-700">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-amber-500" />
                  {status.active_engine === 'omnivoice' ? 'OmniVoice' : 'VoxCPM2'} 推理中 (排队 {status.queue_size})
                </span>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className={`h-2 w-2 rounded-full ${
                        voxStatus?.model_ready
                          ? 'bg-emerald-500'
                          : voxStatus?.status === 'loading'
                            ? 'animate-pulse bg-amber-400'
                            : voxStatus?.status === 'error'
                              ? 'bg-rose-500'
                              : 'bg-slate-300'
                      }`}
                    />
                    <span className="font-medium text-slate-700">VoxCPM2</span>
                  </span>
                  <span className="text-slate-300">|</span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className={`h-2 w-2 rounded-full ${
                        omniStatus?.model_ready
                          ? 'bg-teal-500'
                          : omniStatus?.status === 'loading'
                            ? 'animate-pulse bg-amber-400'
                            : omniStatus?.status === 'error'
                              ? 'bg-rose-500'
                              : 'bg-slate-300'
                      }`}
                    />
                    <span className="font-medium text-slate-700">OmniVoice</span>
                  </span>
                  {status?.model_ready && (
                    <span className="hidden font-mono text-[11px] uppercase text-slate-400 sm:inline">
                      {status.device}
                    </span>
                  )}
                </>
              )}
            </div>

            {status?.auth_enabled && (
              <button
                type="button"
                onClick={() => setShowKeyModal(true)}
                title="配置 Bearer API Key"
                className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
              >
                <KeyRound className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                loadStatus();
                loadVoices();
                loadHistory();
              }}
              title="刷新状态与数据"
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-800"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {activeTab === 'workbench' && (
          <WorkbenchTab
            status={status}
            omniOptions={omniOptions}
            builtinVoices={builtinVoices}
            customVoices={customVoices}
            draft={draft}
            setDraft={setDraft}
            onStatusUpdated={loadStatus}
            onHistoryUpdated={() => {
              loadHistory();
              loadStatus();
            }}
            onVoicesUpdated={loadVoices}
            onNotify={notify}
          />
        )}

        {activeTab === 'voices' && (
          <VoicesTab
            status={status}
            builtinVoices={builtinVoices}
            customVoices={customVoices}
            onRefresh={loadVoices}
            onUseCustomVoice={handleUseCustomVoice}
            onUseBuiltinVoice={handleUseBuiltinVoice}
            onNotify={notify}
          />
        )}

        {activeTab === 'history' && (
          <HistoryTab
            items={historyItems}
            total={historyTotal}
            loading={historyLoading}
            onRefresh={loadHistory}
            onRefillToWorkbench={handleRefillHistory}
            onNotify={notify}
          />
        )}

        {activeTab === 'docs' && (
          <ApiDocsTab
            status={status}
            builtinVoices={builtinVoices}
            customVoices={customVoices}
            openaiAliases={openaiAliases}
            onStatusUpdated={loadStatus}
            onNotify={notify}
          />
        )}
      </main>

      {/* API Key Modal */}
      {showKeyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-sm rounded-xl bg-white p-5 shadow-xl">
            <h3 className="text-sm font-semibold text-slate-800">配置 API 鉴权密钥</h3>
            <p className="mt-1 text-xs text-slate-500">当前后端已启用 VOXCPM_API_KEY Bearer 鉴权。</p>
            <input
              type="password"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder="输入 VOXCPM_API_KEY"
              className="mt-3 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowKeyModal(false)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleSaveApiKey}
                className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white"
              >
                保存
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Container */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`max-w-sm rounded-xl border px-4 py-2.5 text-xs font-medium shadow-lg ${
              t.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : t.type === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-800'
                  : 'border-slate-200 bg-white text-slate-800'
            }`}
          >
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );
}

export default App;
