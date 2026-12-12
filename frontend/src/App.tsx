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
  HistoryItem,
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
  mode: 'voice_design',
  text: '欢迎来到 VoxCPM2 本地语音合成工作台。你可以自由体验音色设计、可控声音克隆、极致克隆与低延迟流式合成。',
  controlInstruction: '年轻女性，声音温柔清澈，语速适中，吐字清晰自然，富有亲和力',
  voiceId: 'preset-gentle-female',
  promptText: '',
  cfgValue: 2.0,
  inferenceTimesteps: 10,
  seed: '',
  randomSeed: true,
  format: 'wav',
  normalize: false,
  denoise: false,
  streaming: false,
};

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('workbench');
  const [status, setStatus] = useState<SystemStatus | null>(null);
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
    loadVoices();
    loadHistory();
    const timer = window.setInterval(loadStatus, 5000);
    return () => window.clearInterval(timer);
  }, [loadStatus, loadVoices, loadHistory]);

  const handleUseCustomVoice = (
    voice: CustomVoice,
    mode: 'controllable_clone' | 'ultimate_clone',
  ) => {
    setDraft((prev) => ({
      ...prev,
      mode,
      voiceId: voice.id,
      promptText: voice.prompt_text || prev.promptText,
      controlInstruction: mode === 'controllable_clone' ? '' : prev.controlInstruction,
    }));
    setActiveTab('workbench');
    notify(`已载入自定义音色「${voice.name}」到工作台`, 'success');
  };

  const handleUseBuiltinVoice = (preset: BuiltinVoice) => {
    setDraft((prev) => ({
      ...prev,
      mode: 'voice_design',
      voiceId: preset.id,
      controlInstruction: preset.description,
      text: preset.sample_text || prev.text,
    }));
    setActiveTab('workbench');
    notify(`已应用预设音色「${preset.name}」`, 'success');
  };

  const handleRefillHistory = (item: HistoryItem) => {
    const validModes: TTSMode[] = ['standard', 'voice_design', 'controllable_clone', 'ultimate_clone'];
    const mode = validModes.includes(item.mode as TTSMode) ? (item.mode as TTSMode) : 'standard';
    const validFormats: OutputFormat[] = ['wav', 'mp3', 'flac'];
    const format = validFormats.includes(item.format as OutputFormat) ? (item.format as OutputFormat) : 'wav';

    setDraft((prev) => ({
      ...prev,
      mode,
      text: item.text,
      controlInstruction: item.control_instruction || '',
      voiceId: item.voice_id || '',
      promptText: item.prompt_text || '',
      cfgValue: item.cfg_value,
      inferenceTimesteps: item.inference_timesteps,
      normalize: item.normalize,
      denoise: item.denoise,
      seed: item.seed != null ? String(item.seed) : '',
      randomSeed: item.seed == null,
      format,
    }));
    setActiveTab('workbench');
    notify('已将历史记录参数回填到工作台', 'info');
  };

  const handleSaveApiKey = () => {
    setApiKey(keyInput);
    setShowKeyModal(false);
    loadStatus();
    loadVoices();
    loadHistory();
    notify('API Key 设置已更新', 'success');
  };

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
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <AudioWaveform className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-slate-900">VoxCPM Studio</h1>
                <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700">
                  VoxCPM2
                </span>
              </div>
              <p className="text-[11px] text-slate-500">本地 48kHz 语音合成与声音克隆工作台</p>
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

          {/* Status Pill */}
          <div className="flex items-center gap-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs">
              <span
                className={`h-2 w-2 rounded-full ${
                  status?.model_ready
                    ? status.is_inferencing
                      ? 'animate-pulse bg-amber-500'
                      : 'bg-emerald-500'
                    : status?.status === 'error'
                      ? 'bg-rose-500'
                      : 'animate-pulse bg-slate-400'
                }`}
              />
              <span className="font-medium text-slate-700">
                {status?.model_ready
                  ? status.is_inferencing
                    ? `推理中 (排队 ${status.queue_size})`
                    : `${status.device.toUpperCase()} 就绪`
                  : status?.status === 'loading'
                    ? '模型加载中'
                    : '连接服务中'}
              </span>
              {status?.model_ready && (
                <span className="hidden font-mono text-[11px] text-slate-400 sm:inline">
                  {status.sample_rate / 1000}kHz
                </span>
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
            builtinVoices={builtinVoices}
            customVoices={customVoices}
            draft={draft}
            setDraft={setDraft}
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
