import React, { useMemo, useState } from 'react';
import { Check, Code2, Copy, ExternalLink, Loader2, Power, Server, Terminal } from 'lucide-react';
import { loadEngine, unloadEngine } from '../api';
import type {
  BuiltinVoice,
  CustomVoice,
  EngineId,
  OpenAIVoiceAlias,
  SystemStatus,
} from '../types';

interface ApiDocsTabProps {
  status: SystemStatus | null;
  builtinVoices: BuiltinVoice[];
  customVoices: CustomVoice[];
  openaiAliases: OpenAIVoiceAlias[];
  onStatusUpdated: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

type SnippetTab = 'openai_py' | 'curl_openai' | 'curl_native' | 'python_req';

export const ApiDocsTab: React.FC<ApiDocsTabProps> = ({
  status,
  builtinVoices,
  customVoices,
  openaiAliases,
  onStatusUpdated,
  onNotify,
}) => {
  const [docEngine, setDocEngine] = useState<EngineId>('omnivoice');
  const [selectedVoice, setSelectedVoice] = useState<string>(
    customVoices[0]?.id || builtinVoices[0]?.id || 'alloy',
  );
  const [activeSnippet, setActiveSnippet] = useState<SnippetTab>('openai_py');
  const [copied, setCopied] = useState(false);
  const [busyEngine, setBusyEngine] = useState<EngineId | null>(null);

  const baseUrl = useMemo(() => {
    if (typeof window !== 'undefined') return window.location.origin;
    return 'http://127.0.0.1:8000';
  }, []);

  const apiKeyPlaceholder = status?.auth_enabled ? '<YOUR_VOXCPM_API_KEY>' : 'local-no-key';

  const handleToggleEngine = async (engineId: EngineId, isReady: boolean) => {
    setBusyEngine(engineId);
    try {
      if (isReady) {
        await unloadEngine(engineId);
        onNotify(`已卸载 ${engineId === 'omnivoice' ? 'OmniVoice' : 'VoxCPM2'} 引擎以释放内存`, 'info');
      } else {
        await loadEngine(engineId);
        onNotify(`已加载 ${engineId === 'omnivoice' ? 'OmniVoice' : 'VoxCPM2'} 引擎`, 'success');
      }
      onStatusUpdated();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '切换引擎状态失败', 'error');
    } finally {
      setBusyEngine(null);
    }
  };

  const snippets: Record<SnippetTab, { title: string; lang: string; code: string }> = useMemo(() => {
    if (docEngine === 'omnivoice') {
      return {
        openai_py: {
          title: 'OpenAI Python SDK · OmniVoice（/v1/audio/speech）',
          lang: 'python',
          code: `from openai import OpenAI

client = OpenAI(
    base_url="${baseUrl}/v1",
    api_key="${apiKeyPlaceholder}",
)

# 将 model 指定为 "omnivoice" 或 "k2-fsa/OmniVoice" 即可路由到 OmniVoice 引擎
with client.audio.speech.with_streaming_response.create(
    model="omnivoice",
    voice="${selectedVoice}",
    input="[laughter] 你好，这是通过 OpenAI SDK 调用本地 OmniVoice 合成的语音。",
    response_format="wav",
    speed=1.0,
    extra_body={
        "language": "zh",
        "instruct": "女，青年，中音调",
        "num_step": 32,
        "guidance_scale": 2.0,
    },
) as response:
    response.stream_to_file("output_omnivoice.wav")
print("已保存 output_omnivoice.wav")`,
        },
        curl_openai: {
          title: 'cURL · OmniVoice（OpenAI 兼容接口）',
          lang: 'bash',
          code: `curl -X POST "${baseUrl}/v1/audio/speech" \\
  -H "Content-Type: application/json" \\${
    status?.auth_enabled ? `\n  -H "Authorization: Bearer ${apiKeyPlaceholder}" \\` : ''
  }
  -d '{
    "model": "omnivoice",
    "voice": "${selectedVoice}",
    "input": "Hello! OmniVoice supports over 600 languages locally.",
    "response_format": "wav",
    "language": "en",
    "instruct": "female, young adult, british accent",
    "speed": 1.0,
    "num_step": 32
  }' \\
  --output omnivoice_speech.wav`,
        },
        curl_native: {
          title: 'cURL · OmniVoice 原生接口（音色设计 & 600+语种 & 克隆）',
          lang: 'bash',
          code: `# 1. OmniVoice 结构化音色设计（支持中文方言 / 英文口音 / 语速 / 固定时长）
curl -X POST "${baseUrl}/api/tts/generate" \\
  -H "Content-Type: application/json" \\
  -d '{
    "engine": "omnivoice",
    "mode": "voice_design",
    "text": "走嘛，今天晚上切吃火锅，巴适得板！",
    "language": "zh",
    "control_instruction": "女，青年，高音调，四川话",
    "speed": 1.0,
    "num_step": 32,
    "cfg_value": 2.0,
    "format": "wav"
  }'

# 2. OmniVoice 零样本声音克隆（multipart 上传音频，prompt_text 可留空自动 ASR）
curl -X POST "${baseUrl}/api/tts/generate" \\
  -F "engine=omnivoice" \\
  -F "mode=voice_clone" \\
  -F "text=这是一段由 OmniVoice 克隆的声音。" \\
  -F "reference_audio=@reference.wav" \\
  -F "format=wav"`,
        },
        python_req: {
          title: 'Python requests · OmniVoice 原生 REST 调用',
          lang: 'python',
          code: `import requests

BASE_URL = "${baseUrl}"

resp = requests.post(
    f"{BASE_URL}/api/tts/generate",
    json={
        "engine": "omnivoice",
        "mode": "voice_design",
        "text": "[laughter] 欢迎体验 OmniVoice 多语种扩散语音模型！",
        "language": "zh",
        "control_instruction": "男，中年，低音调，东北话",
        "speed": 1.05,
        "num_step": 32,
        "cfg_value": 2.0,
        "format": "wav",
    },
    timeout=180,
)
resp.raise_for_status()
meta = resp.json()
print("生成成功:", meta["id"], "引擎:", meta["engine"], "时长:", meta["duration"], "RTF:", meta["rtf"])

audio_bytes = requests.get(f"{BASE_URL}{meta['audio_url']}").content
with open("omnivoice_result.wav", "wb") as f:
    f.write(audio_bytes)`,
        },
      };
    }

    return {
      openai_py: {
        title: 'OpenAI Python SDK · VoxCPM2（/v1/audio/speech）',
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
        title: 'cURL · VoxCPM2（OpenAI 兼容接口）',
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
        title: 'cURL · VoxCPM2 原生合成 & 低延迟流式接口',
        lang: 'bash',
        code: `# 1. 统一合成接口（自动持久化到历史记录并返回音频 URL 与 RTF）
curl -X POST "${baseUrl}/api/tts/generate" \\
  -H "Content-Type: application/json" \\
  -d '{
    "engine": "voxcpm2",
    "mode": "voice_design",
    "text": "欢迎使用 VoxCPM2 本地语音工作台。",
    "voice_id": "${selectedVoice}",
    "control_instruction": "年轻女性，声音温柔清澈，语速适中",
    "cfg_value": 2.0,
    "inference_timesteps": 10,
    "format": "wav"
  }'

# 2. 低延迟流式音频接口（直接分块返回 48kHz WAV 流）
curl -N -X POST "${baseUrl}/api/tts/stream" \\
  -H "Content-Type: application/json" \\
  -d '{
    "engine": "voxcpm2",
    "mode": "standard",
    "text": "这是一段流式实时生成的 48kHz 高保真语音测试。",
    "format": "wav"
  }' \\
  --output stream_output.wav`,
      },
      python_req: {
        title: 'Python requests · VoxCPM2 原生 REST + 流式接收',
        lang: 'python',
        code: `import requests

BASE_URL = "${baseUrl}"

# 1. 调用原生合成接口
resp = requests.post(
    f"{BASE_URL}/api/tts/generate",
    json={
        "engine": "voxcpm2",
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

audio_bytes = requests.get(f"{BASE_URL}{meta['audio_url']}").content
with open("result.wav", "wb") as f:
    f.write(audio_bytes)

# 2. 流式接收分块音频
with requests.post(
    f"{BASE_URL}/api/tts/stream",
    json={"engine": "voxcpm2", "mode": "standard", "text": "流式输出可以显著降低首包等待时间。", "format": "wav"},
    stream=True,
    timeout=120,
) as r:
    r.raise_for_status()
    with open("stream.wav", "wb") as f:
        for chunk in r.iter_content(chunk_size=8192):
            if chunk:
                f.write(chunk)`,
      },
    };
  }, [docEngine, baseUrl, apiKeyPlaceholder, selectedVoice, status?.auth_enabled]);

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

  const vox = status?.engines?.voxcpm2;
  const omni = status?.engines?.omnivoice;

  return (
    <div className="space-y-6">
      {/* Dual Engine Status Cards */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Server className="h-4 w-4 text-indigo-600" />
            <h2 className="text-sm font-semibold text-slate-800">双引擎实时运行状态与内存管理</h2>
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

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {[
            { id: 'voxcpm2' as EngineId, st: vox, accent: 'indigo' },
            { id: 'omnivoice' as EngineId, st: omni, accent: 'teal' },
          ].map(({ id, st, accent }) => {
            const isReady = Boolean(st?.model_ready);
            const isBusy = busyEngine === id || st?.status === 'loading';
            return (
              <div key={id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">
                        {id === 'omnivoice' ? 'OmniVoice (k2-fsa)' : 'VoxCPM2 (OpenBMB)'}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          isReady
                            ? accent === 'teal'
                              ? 'bg-teal-100 text-teal-800'
                              : 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {isReady ? '已就绪' : st?.status || '未加载'}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">{st?.description}</p>
                  </div>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleToggleEngine(id, isReady)}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition disabled:opacity-50 ${
                      isReady
                        ? 'border-slate-200 bg-white text-slate-700 hover:bg-rose-50 hover:text-rose-700'
                        : accent === 'teal'
                          ? 'border-teal-200 bg-teal-600 text-white hover:bg-teal-700'
                          : 'border-indigo-200 bg-indigo-600 text-white hover:bg-indigo-700'
                    }`}
                  >
                    {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Power className="h-3.5 w-3.5" />}
                    {isReady ? '卸载' : '加载'}
                  </button>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2 font-mono text-[11px]">
                  <div className="rounded-lg bg-white p-2">
                    <div className="text-[10px] text-slate-400">设备 / 精度</div>
                    <div className="mt-0.5 font-semibold uppercase text-slate-800">
                      {st ? `${st.device} / ${st.dtype}` : '—'}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white p-2">
                    <div className="text-[10px] text-slate-400">采样率 / 耗时</div>
                    <div className="mt-0.5 font-semibold text-slate-800">
                      {st ? `${st.sample_rate}Hz` : '—'}
                      {st?.load_time_seconds != null ? ` (${st.load_time_seconds}s)` : ''}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white p-2">
                    <div className="text-[10px] text-slate-400">累计合成</div>
                    <div className="mt-0.5 font-semibold text-slate-800">{st?.total_generations ?? 0} 次</div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
          <span>
            PyTorch <strong className="font-mono text-slate-800">{status?.torch_version || '—'}</strong> · 排队中{' '}
            <strong className="font-mono text-slate-800">{status?.queue_size ?? 0}</strong> · 总合成次数{' '}
            <strong className="font-mono text-slate-800">{status?.total_generations ?? 0}</strong>
          </span>
          <span>
            共享 ASR：<strong className="text-slate-800">{status?.asr_status || '—'}</strong>
          </span>
        </div>
      </div>

      {/* Interactive Code Examples */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Code2 className="h-4 w-4 text-indigo-600" />
            <h2 className="text-sm font-semibold text-slate-800">一键复制 API 调用示例</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setDocEngine('voxcpm2')}
                className={`rounded-md px-2.5 py-1 font-semibold transition ${
                  docEngine === 'voxcpm2' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
                }`}
              >
                VoxCPM2
              </button>
              <button
                type="button"
                onClick={() => setDocEngine('omnivoice')}
                className={`rounded-md px-2.5 py-1 font-semibold transition ${
                  docEngine === 'omnivoice' ? 'bg-white text-teal-700 shadow-sm' : 'text-slate-600'
                }`}
              >
                OmniVoice
              </button>
            </div>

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
                ['curl_native', 'cURL (原生 REST)'],
                ['python_req', 'Python requests'],
              ] as [SnippetTab, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveSnippet(key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  activeSnippet === key
                    ? docEngine === 'omnivoice'
                      ? 'bg-teal-600 text-white'
                      : 'bg-indigo-600 text-white'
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
                  ['POST', '/v1/audio/speech', 'OpenAI 兼容语音合成（model="voxcpm2" 或 "omnivoice"，支持 wav/mp3/flac/pcm）'],
                  ['GET', '/v1/models', 'OpenAI 兼容模型列表（包含 voxcpm2 与 omnivoice）'],
                  ['POST', '/api/tts/generate', '双引擎统一合成（engine=voxcpm2|omnivoice，支持全模式与自动持久化历史）'],
                  ['POST', '/api/tts/stream', '流式分块音频输出（VoxCPM2 原生流式 / OmniVoice 分块输出）'],
                  ['GET', '/api/engines/omnivoice/options', '获取 OmniVoice 6类音色属性、非语言标签与 600+ 语种清单'],
                  ['POST', '/api/engines/{id}/load · /unload', '动态加载或卸载 VoxCPM2 / OmniVoice 引擎以灵活管理内存'],
                  ['GET / POST / DELETE', '/api/voices', '双引擎共享音色库查询、上传参考音频、试听与删除'],
                  ['GET / DELETE', '/api/history', '历史合成记录查询（支持按 engine / mode 筛选）、音频播放与删除'],
                  ['POST', '/api/asr/transcribe', '参考音频自动语音识别（按需懒加载 SenseVoiceSmall）'],
                  ['GET', '/api/health · /api/system/status', '服务健康检查与双引擎设备 / 队列 / 模型状态'],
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
