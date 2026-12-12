import React, { useMemo, useState } from 'react';
import { Check, Code2, Copy, ExternalLink, Server, Terminal } from 'lucide-react';
import type { BuiltinVoice, CustomVoice, OpenAIVoiceAlias, SystemStatus } from '../types';

interface ApiDocsTabProps {
  status: SystemStatus | null;
  builtinVoices: BuiltinVoice[];
  customVoices: CustomVoice[];
  openaiAliases: OpenAIVoiceAlias[];
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

type SnippetTab = 'openai_py' | 'curl_openai' | 'curl_native' | 'python_req';

export const ApiDocsTab: React.FC<ApiDocsTabProps> = ({
  status,
  builtinVoices,
  customVoices,
  openaiAliases,
  onNotify,
}) => {
  const [selectedVoice, setSelectedVoice] = useState<string>(
    customVoices[0]?.id || builtinVoices[0]?.id || 'alloy',
  );
  const [activeSnippet, setActiveSnippet] = useState<SnippetTab>('openai_py');
  const [copied, setCopied] = useState(false);

  const baseUrl = useMemo(() => {
    if (typeof window !== 'undefined') return window.location.origin;
    return 'http://127.0.0.1:8000';
  }, []);

  const apiKeyPlaceholder = status?.auth_enabled ? '<YOUR_VOXCPM_API_KEY>' : 'local-no-key';

  const snippets: Record<SnippetTab, { title: string; lang: string; code: string }> = useMemo(
    () => ({
      openai_py: {
        title: 'OpenAI Python SDK（兼容 /v1/audio/speech）',
        lang: 'python',
        code: `from openai import OpenAI

client = OpenAI(
    base_url="${baseUrl}/v1",
    api_key="${apiKeyPlaceholder}",
)

# 支持内置预设、OpenAI 音色别名 (alloy/nova...) 或自定义音色 voice_id
with client.audio.speech.with_streaming_response.create(
    model="voxcpm2",
    voice="${selectedVoice}",
    input="你好，这是通过 OpenAI Python SDK 调用本地 VoxCPM2 生成的语音。",
    response_format="wav",
    extra_body={
        "instruct": "语气自然亲切，节奏清晰",
        "cfg_value": 2.0,
        "inference_timesteps": 10,
    },
) as response:
    response.stream_to_file("output_openai.wav")
print("已保存 output_openai.wav")`,
      },
      curl_openai: {
        title: 'cURL（OpenAI 兼容接口）',
        lang: 'bash',
        code: `curl -X POST "${baseUrl}/v1/audio/speech" \\
  -H "Content-Type: application/json" \\${
    status?.auth_enabled ? `\n  -H "Authorization: Bearer ${apiKeyPlaceholder}" \\` : ''
  }
  -d '{
    "model": "voxcpm2",
    "voice": "${selectedVoice}",
    "input": "你好，欢迎使用本地部署的 VoxCPM2 语音服务。",
    "response_format": "wav",
    "speed": 1.0,
    "cfg_value": 2.0,
    "inference_timesteps": 10
  }' \\
  --output speech.wav`,
      },
      curl_native: {
        title: 'cURL（原生合成 & 流式接口）',
        lang: 'bash',
        code: `# 1. 统一合成接口（自动持久化到历史记录并返回音频 URL 与 RTF）
curl -X POST "${baseUrl}/api/tts/generate" \\
  -H "Content-Type: application/json" \\
  -d '{
    "mode": "voice_design",
    "text": "欢迎使用 VoxCPM2 本地语音工作台。",
    "voice_id": "${selectedVoice}",
    "control_instruction": "年轻女性，声音温柔清澈，语速适中",
    "cfg_value": 2.0,
    "inference_timesteps": 10,
    "format": "wav"
  }'

# 2. 低延迟流式音频接口（直接分块返回 WAV 流）
curl -N -X POST "${baseUrl}/api/tts/stream" \\
  -H "Content-Type: application/json" \\
  -d '{
    "mode": "standard",
    "text": "这是一段流式实时生成的 48kHz 高保真语音测试。",
    "format": "wav"
  }' \\
  --output stream_output.wav`,
      },
      python_req: {
        title: 'Python requests（原生 REST + 流式接收）',
        lang: 'python',
        code: `import requests

BASE_URL = "${baseUrl}"

# 1. 调用原生合成接口
resp = requests.post(
    f"{BASE_URL}/api/tts/generate",
    json={
        "mode": "voice_design",
        "text": "本地 Apple Silicon 也能流畅运行 48kHz 语音大模型。",
        "voice_id": "${selectedVoice}",
        "control_instruction": "沉稳磁性男声，吐字清晰自然",
        "cfg_value": 2.0,
        "inference_timesteps": 10,
        "format": "wav",
    },
    timeout=120,
)
resp.raise_for_status()
meta = resp.json()
print("生成成功:", meta["id"], "时长:", meta["duration"], "RTF:", meta["rtf"])

# 下载音频文件
audio_bytes = requests.get(f"{BASE_URL}{meta['audio_url']}").content
with open("result.wav", "wb") as f:
    f.write(audio_bytes)

# 2. 流式接收分块音频
with requests.post(
    f"{BASE_URL}/api/tts/stream",
    json={"mode": "standard", "text": "流式输出可以显著降低首包等待时间。", "format": "wav"},
    stream=True,
    timeout=120,
) as r:
    r.raise_for_status()
    with open("stream.wav", "wb") as f:
        for chunk in r.iter_content(chunk_size=8192):
            if chunk:
                f.write(chunk)`,
      },
    }),
    [baseUrl, apiKeyPlaceholder, selectedVoice, status?.auth_enabled],
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(snippets[activeSnippet].code);
      setCopied(true);
      onNotify('代码已复制到剪贴板', 'success');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotify('复制失败，请手动选中复制', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* System Status Cards */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Server className="h-4 w-4 text-indigo-600" />
            <h2 className="text-sm font-semibold text-slate-800">实时服务与模型运行状态</h2>
          </div>
          <div className="flex items-center gap-2">
            <a
              href="/docs"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
            >
              Swagger UI (/docs)
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <a
              href="/redoc"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              ReDoc (/redoc)
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg bg-slate-50 p-3">
            <div className="text-[11px] text-slate-500">模型状态</div>
            <div className="mt-1 text-sm font-semibold text-emerald-700">
              {status?.model_ready ? '已就绪 (VoxCPM2)' : status?.status || '连接中'}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-400">
              加载耗时：{status?.load_time_seconds != null ? `${status.load_time_seconds}s` : '—'}
            </div>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <div className="text-[11px] text-slate-500">推理设备与精度</div>
            <div className="mt-1 font-mono text-sm font-semibold uppercase text-slate-800">
              {status ? `${status.device} / ${status.dtype}` : '—'}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-400">
              PyTorch {status?.torch_version || '—'}
            </div>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <div className="text-[11px] text-slate-500">输出采样率 & 调度</div>
            <div className="mt-1 font-mono text-sm font-semibold text-slate-800">
              {status ? `${status.sample_rate} Hz` : '48000 Hz'}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              排队中：{status?.queue_size ?? 0} · 累计合成：{status?.total_generations ?? 0}
            </div>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <div className="text-[11px] text-slate-500">降噪与 ASR 模块</div>
            <div className="mt-1 text-xs font-semibold text-slate-800">
              降噪：{status?.denoiser_available ? '可用' : '已降级'}
            </div>
            <div className="mt-0.5 truncate text-[11px] text-slate-400" title={status?.asr_status || ''}>
              ASR：{status?.asr_status || '—'}
            </div>
          </div>
        </div>
      </div>

      {/* Interactive Code Examples */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Code2 className="h-4 w-4 text-indigo-600" />
            <h2 className="text-sm font-semibold text-slate-800">一键复制 API 调用示例</h2>
          </div>

          <div className="flex items-center gap-2">
            <label className="text-xs text-slate-500">示例音色 ID：</label>
            <select
              value={selectedVoice}
              onChange={(e) => setSelectedVoice(e.target.value)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-800"
            >
              {customVoices.length > 0 && (
                <optgroup label="自定义克隆音色">
                  {customVoices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.id})
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="内置音色设计预设">
                {builtinVoices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.id})
                  </option>
                ))}
              </optgroup>
              <optgroup label="OpenAI 兼容音色别名">
                {openaiAliases.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.id}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>
        </div>

        {/* Snippet Tabs */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['openai_py', 'OpenAI Python SDK'],
                ['curl_openai', 'cURL (OpenAI)'],
                ['curl_native', 'cURL (原生 & 流式)'],
                ['python_req', 'Python requests'],
              ] as [SnippetTab, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveSnippet(key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  activeSnippet === key
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? '已复制' : '复制代码'}
          </button>
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2 text-xs text-slate-400">
            <span className="flex items-center gap-1.5">
              <Terminal className="h-3.5 w-3.5" />
              {snippets[activeSnippet].title}
            </span>
            <span className="font-mono text-[11px]">{baseUrl}</span>
          </div>
          <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-slate-100">
            <code>{snippets[activeSnippet].code}</code>
          </pre>
        </div>

        {/* Endpoint Summary Table */}
        <div className="mt-5">
          <h3 className="mb-2 text-xs font-semibold text-slate-700">核心 API 端点一览</h3>
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-medium">方法</th>
                  <th className="px-3 py-2 font-medium">路径</th>
                  <th className="px-3 py-2 font-medium">说明</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {[
                  ['POST', '/v1/audio/speech', 'OpenAI 兼容语音合成（支持 wav/mp3/flac/pcm、speed、instruct、stream）'],
                  ['GET', '/v1/models', 'OpenAI 兼容模型列表'],
                  ['POST', '/api/tts/generate', 'VoxCPM2 全模式合成（standard / voice_design / controllable_clone / ultimate_clone）'],
                  ['POST', '/api/tts/stream', 'VoxCPM2 低延迟流式音频输出（分块 WAV / PCM）'],
                  ['GET / POST / DELETE', '/api/voices', '音色库查询、上传参考音频、试听与删除'],
                  ['GET / DELETE', '/api/history', '历史合成记录查询、音频播放与删除'],
                  ['POST', '/api/asr/transcribe', '参考音频自动语音识别（按需懒加载 FunASR）'],
                  ['GET', '/api/health · /api/system/status', '服务健康检查与设备 / 队列 / 模型状态'],
                ].map(([method, path, desc]) => (
                  <tr key={path}>
                    <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold text-indigo-600">{method}</td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-slate-800">{path}</td>
                    <td className="px-3 py-2 text-slate-600">{desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
