import React, { useRef, useState } from 'react';
import {
  ArrowRight,
  Loader2,
  Plus,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  UserCheck,
  Wand2,
} from 'lucide-react';
import { createVoice, deleteVoice, transcribeAudio } from '../api';
import type { BuiltinVoice, CustomVoice, EngineId, SystemStatus } from '../types';
import { AudioRecorder } from './AudioRecorder';

interface VoicesTabProps {
  status: SystemStatus | null;
  builtinVoices: BuiltinVoice[];
  customVoices: CustomVoice[];
  onRefresh: () => void;
  onUseCustomVoice: (
    voice: CustomVoice,
    mode: 'controllable_clone' | 'ultimate_clone' | 'voice_clone',
    engine?: EngineId,
  ) => void;
  onUseBuiltinVoice: (voice: BuiltinVoice, engine?: EngineId) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const VoicesTab: React.FC<VoicesTabProps> = ({
  status,
  builtinVoices,
  customVoices,
  onRefresh,
  onUseCustomVoice,
  onUseBuiltinVoice,
  onNotify,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [promptText, setPromptText] = useState('');
  const [tags, setTags] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [inputMode, setInputMode] = useState<'upload' | 'mic'>('upload');
  const [submitting, setSubmitting] = useState(false);
  const [asrLoading, setAsrLoading] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleSelectFile = (f: File) => {
    setFile(f);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(URL.createObjectURL(f));
    if (!name.trim()) {
      setName(f.name.replace(/\.[^.]+$/, '').slice(0, 32));
    }
  };

  const handleAsr = async () => {
    if (!file) {
      onNotify('请先上传或录制参考音频', 'error');
      return;
    }
    setAsrLoading(true);
    try {
      const res = await transcribeAudio({ file });
      setPromptText(res.text);
      onNotify(`ASR 自动识别完成 (${res.elapsed_seconds}s)`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'ASR 识别失败', 'error');
    } finally {
      setAsrLoading(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      onNotify('请输入音色名称', 'error');
      return;
    }
    if (!file) {
      onNotify('请上传或录制一段参考音频', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('name', name.trim());
      fd.append('description', description.trim());
      fd.append('prompt_text', promptText.trim());
      fd.append('tags', tags.trim());
      await createVoice(fd);
      setName('');
      setDescription('');
      setPromptText('');
      setTags('');
      setFile(null);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
      onRefresh();
      onNotify('自定义音色已保存到音色库（VoxCPM2 & OmniVoice 通用）', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '创建音色失败', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (voice: CustomVoice) => {
    if (!window.confirm(`确认删除自定义音色「${voice.name}」吗？删除后不可恢复。`)) return;
    try {
      await deleteVoice(voice.id);
      onRefresh();
      onNotify(`已删除音色「${voice.name}」`, 'info');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '删除失败', 'error');
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left: Create New Custom Voice */}
      <div className="lg:col-span-4">
        <form onSubmit={handleCreate} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
              <Plus className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-800">新建自定义克隆音色</h2>
              <p className="text-xs text-slate-400">上传 3~10 秒清晰人声，VoxCPM2 / OmniVoice 双引擎通用</p>
            </div>
          </div>

          <div className="space-y-3.5">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">音色名称 *</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：我的旁白音色 / 客服小助手"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-medium text-slate-700">参考音频 *</label>
                <div className="inline-flex rounded-md bg-slate-100 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setInputMode('upload')}
                    className={`rounded px-2 py-0.5 font-medium ${
                      inputMode === 'upload' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    上传文件
                  </button>
                  <button
                    type="button"
                    onClick={() => setInputMode('mic')}
                    className={`rounded px-2 py-0.5 font-medium ${
                      inputMode === 'mic' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    实时录音
                  </button>
                </div>
              </div>

              {inputMode === 'upload' ? (
                <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 p-3 text-center">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="audio/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleSelectFile(f);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    选择音频文件
                  </button>
                  {file && <p className="mt-1.5 truncate text-xs text-slate-600">{file.name}</p>}
                  {previewUrl && <audio src={previewUrl} controls className="mt-2 h-8 w-full" />}
                </div>
              ) : (
                <AudioRecorder compact onRecorded={handleSelectFile} />
              )}
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-medium text-slate-700">参考音频文本（克隆推荐填写）</label>
                {status?.asr_available && (
                  <button
                    type="button"
                    disabled={asrLoading || !file}
                    onClick={handleAsr}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 hover:underline disabled:opacity-40"
                  >
                    {asrLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Wand2 className="h-3 w-3" />}
                    ASR 识别
                  </button>
                )}
              </div>
              <textarea
                rows={2}
                value={promptText}
                onChange={(e) => setPromptText(e.target.value)}
                placeholder="填写参考音频里说的内容，供 VoxCPM2 极致克隆与 OmniVoice 零样本克隆直接使用..."
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">标签（逗号分隔）</label>
              <input
                type="text"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                placeholder="例如：男声, 播客, 中文"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">备注说明</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="记录音色特点或适用场景"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:bg-slate-300"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              保存到音色库
            </button>
          </div>
        </form>
      </div>

      {/* Right: Custom Voices + Builtin Presets */}
      <div className="space-y-6 lg:col-span-8">
        {/* Custom Voices */}
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-800">
              <UserCheck className="h-4 w-4 text-indigo-600" />
              自定义克隆音色 ({customVoices.length})
            </h2>
            <span className="text-xs text-slate-400">支持双引擎与 OpenAI API 直接通过 voice_id 调用</span>
          </div>

          {customVoices.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
              暂无自定义克隆音色。请在左侧上传一段清晰人声或使用麦克风录制。
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              {customVoices.map((v) => (
                <div key={v.id} className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-semibold text-slate-800">{v.name}</h3>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                          ID: {v.id} · {v.duration.toFixed(1)}s
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDelete(v)}
                        title="删除音色"
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    {v.description && <p className="mt-2 text-xs text-slate-600">{v.description}</p>}
                    {v.prompt_text && (
                      <p className="mt-1.5 line-clamp-2 rounded bg-slate-50 px-2 py-1 text-[11px] text-slate-500">
                        参考文本：{v.prompt_text}
                      </p>
                    )}

                    {v.tags.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {v.tags.map((t) => (
                          <span
                            key={t}
                            className="inline-flex items-center gap-0.5 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600"
                          >
                            <Tag className="h-2.5 w-2.5" />
                            {t}
                          </span>
                        ))}
                      </div>
                    )}

                    <audio src={v.audio_url} controls preload="none" className="mt-3 h-8 w-full" />
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-1.5 border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() => onUseCustomVoice(v, 'controllable_clone', 'voxcpm2')}
                      className="flex items-center justify-center gap-0.5 rounded-lg bg-indigo-50 px-2 py-1.5 text-[11px] font-medium text-indigo-700 transition hover:bg-indigo-100"
                    >
                      可控克隆
                      <ArrowRight className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onUseCustomVoice(v, 'ultimate_clone', 'voxcpm2')}
                      className="flex items-center justify-center gap-0.5 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-700 transition hover:bg-slate-50"
                    >
                      极致克隆
                      <ArrowRight className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onUseCustomVoice(v, 'voice_clone', 'omnivoice')}
                      className="flex items-center justify-center gap-0.5 rounded-lg bg-teal-50 px-2 py-1.5 text-[11px] font-medium text-teal-700 transition hover:bg-teal-100"
                    >
                      OmniVoice
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Built-in Voice Design Presets */}
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-800">
              <Sparkles className="h-4 w-4 text-indigo-600" />
              内置音色设计预设 ({builtinVoices.length})
            </h2>
            <span className="text-xs text-slate-400">同时适配 VoxCPM2 自然语言与 OmniVoice 属性指令</span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {builtinVoices.map((preset) => (
              <div
                key={preset.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-800">{preset.name}</h3>
                    <span className="rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700">
                      {preset.category}
                    </span>
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-400">{preset.id}</p>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600">{preset.description}</p>
                  {preset.omnivoice_instruct && (
                    <p className="mt-1.5 rounded bg-teal-50/70 px-2 py-1 font-mono text-[11px] text-teal-700">
                      OmniVoice: {preset.omnivoice_instruct}
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-1">
                    {preset.tags.map((t) => (
                      <span key={t} className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-600">
                        {t}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    onClick={() => onUseBuiltinVoice(preset, 'voxcpm2')}
                    className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.5 py-1.5 text-xs font-medium text-indigo-700 transition hover:bg-indigo-100"
                  >
                    VoxCPM2
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                  {preset.omnivoice_instruct && (
                    <button
                      type="button"
                      onClick={() => onUseBuiltinVoice(preset, 'omnivoice')}
                      className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-teal-200 bg-teal-50/70 px-2.5 py-1.5 text-xs font-medium text-teal-700 transition hover:bg-teal-100"
                    >
                      OmniVoice
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
