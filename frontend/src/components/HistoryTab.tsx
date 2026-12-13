import React, { useMemo, useState } from 'react';
import {
  Clock,
  Download,
  History,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { deleteHistory } from '../api';
import type { HistoryItem } from '../types';

interface HistoryTabProps {
  items: HistoryItem[];
  total: number;
  loading: boolean;
  onRefresh: () => void;
  onRefillToWorkbench: (item: HistoryItem) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const MODE_LABELS: Record<string, { label: string; color: string }> = {
  standard: { label: '标准合成', color: 'bg-slate-100 text-slate-700' },
  voice_design: { label: '音色设计', color: 'bg-indigo-50 text-indigo-700' },
  controllable_clone: { label: '可控克隆', color: 'bg-emerald-50 text-emerald-700' },
  ultimate_clone: { label: '极致克隆', color: 'bg-amber-50 text-amber-700' },
  voice_clone: { label: '声音克隆', color: 'bg-teal-50 text-teal-700' },
};

export const HistoryTab: React.FC<HistoryTabProps> = ({
  items,
  total,
  loading,
  onRefresh,
  onRefillToWorkbench,
  onNotify,
}) => {
  const [engineFilter, setEngineFilter] = useState<string>('all');
  const [modeFilter, setModeFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    return items.filter((it) => {
      if (engineFilter !== 'all' && (it.engine || 'voxcpm2') !== engineFilter) return false;
      if (modeFilter !== 'all' && it.mode !== modeFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hit =
          it.text.toLowerCase().includes(q) ||
          it.voice_name.toLowerCase().includes(q) ||
          it.control_instruction.toLowerCase().includes(q) ||
          (it.language || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [items, engineFilter, modeFilter, search]);

  const handleDelete = async (item: HistoryItem) => {
    if (!window.confirm('确认删除这条历史记录及音频文件吗？')) return;
    try {
      await deleteHistory(item.id);
      onRefresh();
      onNotify('已删除历史记录', 'info');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '删除失败', 'error');
    }
  };

  const formatDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleString('zh-CN', { hour12: false });
    } catch {
      return iso;
    }
  };

  return (
    <div className="space-y-4">
      {/* Filter Bar */}
      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Engine filter */}
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'all', label: `全部引擎 (${total})` },
              { id: 'voxcpm2', label: 'VoxCPM2' },
              { id: 'omnivoice', label: 'OmniVoice' },
            ].map((eng) => (
              <button
                key={eng.id}
                type="button"
                onClick={() => setEngineFilter(eng.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  engineFilter === eng.id
                    ? eng.id === 'omnivoice'
                      ? 'bg-teal-600 text-white'
                      : 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {eng.label}
              </button>
            ))}
          </div>

          <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索文本、音色、语种或描述..."
              className="w-full rounded-lg border border-slate-200 py-1.5 pl-8 pr-3 text-xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>
        </div>

        {/* Mode filter */}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5">
          {[
            { id: 'all', label: '全部模式' },
            { id: 'standard', label: '标准/自动' },
            { id: 'voice_design', label: '音色设计' },
            { id: 'voice_clone', label: 'OmniVoice 克隆' },
            { id: 'controllable_clone', label: '可控克隆' },
            { id: 'ultimate_clone', label: '极致克隆' },
          ].map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setModeFilter(m.id)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                modeFilter === m.id
                  ? 'bg-slate-800 text-white'
                  : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* List */}
      {loading && items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-400">
          正在加载生成历史...
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-white py-14 text-center">
          <History className="h-8 w-8 text-slate-300" />
          <p className="mt-2 text-sm font-medium text-slate-600">暂无匹配的生成记录</p>
          <p className="mt-1 text-xs text-slate-400">在工作台合成语音后，所有结果与参数会自动持久化到这里。</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => {
            const isOmni = item.engine === 'omnivoice';
            const badge = MODE_LABELS[item.mode] || { label: item.mode, color: 'bg-slate-100 text-slate-700' };
            return (
              <div
                key={item.id}
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-slate-300"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold ${
                          isOmni ? 'bg-teal-100 text-teal-800' : 'bg-indigo-100 text-indigo-800'
                        }`}
                      >
                        {isOmni ? 'OmniVoice' : 'VoxCPM2'}
                      </span>
                      <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${badge.color}`}>
                        {badge.label}
                      </span>
                      <span className="text-xs font-medium text-slate-700">{item.voice_name || '默认音色'}</span>
                      {item.language && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                          {item.language}
                        </span>
                      )}
                      <span className="font-mono text-[11px] uppercase text-slate-400">
                        {item.format} · {item.sample_rate / 1000}kHz
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                        <Clock className="h-3 w-3" />
                        {formatDate(item.created_at)}
                      </span>
                    </div>

                    <p className="mt-2 text-sm leading-relaxed text-slate-800">{item.text}</p>

                    {item.control_instruction && (
                      <p className={`mt-1 text-xs ${isOmni ? 'text-teal-700' : 'text-indigo-600'}`}>
                        指令：{item.control_instruction}
                      </p>
                    )}

                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-slate-500">
                      <span>时长 {item.duration.toFixed(2)}s</span>
                      <span>耗时 {item.inference_time.toFixed(2)}s</span>
                      <span className={`font-semibold ${isOmni ? 'text-teal-600' : 'text-indigo-600'}`}>
                        RTF {item.rtf.toFixed(3)}x
                      </span>
                      <span>CFG {item.cfg_value}</span>
                      <span>步数 {item.inference_timesteps}</span>
                      {item.speed && item.speed !== 1 && <span>语速 {item.speed}x</span>}
                      {item.seed != null && <span>Seed {item.seed}</span>}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onRefillToWorkbench(item)}
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      回填参数
                    </button>
                    <a
                      href={item.audio_url}
                      download={`${item.engine || 'voxcpm'}_${item.id}.${item.format}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      下载
                    </a>
                    <button
                      type="button"
                      onClick={() => handleDelete(item)}
                      title="删除记录"
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <audio src={item.audio_url} controls preload="none" className="mt-3 h-9 w-full" />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
