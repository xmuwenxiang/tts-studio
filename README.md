# VoxCPM & OmniVoice Studio

基于 **OpenBMB/VoxCPM2** 与 **k2-fsa/OmniVoice** 的双引擎本地中文语音合成工作台与完整对外 API 服务，针对 **Apple Silicon (MPS)** 深度适配，单端口开箱即用，支持离线本地加载与共享音色库/历史记录。

## 核心特性

- **双引擎本地部署（统一 MPS 串行保护，无显存冲突）**
  - **VoxCPM2（48kHz 高保真）**：自然语言自由音色设计、可控声音克隆、极致克隆、ZipEnhancer 参考音频降噪，以及基于 `generate_streaming` 的低首包延迟分块流式输出。
  - **OmniVoice（24kHz · 600+ 语种 · 扩散语言模型）**：支持 600+ 语种零样本合成、6 维度结构化音色设计（性别 / 年龄 / 音调 / 耳语 / 10 种英文口音 / 12 种中文方言）、零样本声音克隆（带 `VoiceClonePrompt` 内存缓存加速与自动 ASR 回退）、原生语速 `speed` 与固定时长 `duration` 控制，以及 `[laughter]` / `[sigh]` 非语言表情标签与拼音/音素发音纠偏。
  - **灵活内存管理**：支持通过 UI 或 API (`/api/engines/{id}/load` & `/unload`) 动态加载或卸载任意引擎。
- **OpenAI 兼容接口（单端点双引擎路由）**
  - `POST /v1/audio/speech`：通过 `model="voxcpm2"` 或 `model="omnivoice"` 自动路由引擎，兼容 `wav` / `mp3` / `flac` / `pcm`、`speed`、内置预设、OpenAI 音色别名（`alloy`/`nova`/`fable` 等）与自定义音色 `voice_id`。
  - `GET /v1/models`：返回已部署双引擎元数据。
- **双引擎统一原生 REST & 流式接口**
  - `POST /api/tts/generate`：通过 `engine` (`voxcpm2` | `omnivoice`) 选择引擎，支持 JSON 或 multipart 上传，自动持久化历史记录（记录引擎、语种、语速与 RTF 指标）。
  - `POST /api/tts/stream`：流式分块输出（VoxCPM2 原生流式 / OmniVoice 分块传输）。
  - `GET /api/engines/omnivoice/options`：返回 OmniVoice 6 类音色属性、非语言标签及 646 种支持语言列表。
  - 共享**音色库 CRUD**（`/api/voices`）、**生成历史 SQLite CRUD**（`/api/history`，支持按 `engine` 与 `mode` 筛选）与按需懒加载 **FunASR SenseVoiceSmall**（`/api/asr/transcribe`）。
- **现代中文 Web 工作台（React + Vite + Tailwind CSS）**
  - 顶部双引擎状态栏 + 一键引擎切换卡片；OmniVoice 专属 600+ 语种搜索、非语言标签一键插入、结构化音色属性选择器与语速/固定时长控制；Canvas 波形可视化播放器、实时 RTF 指标与双引擎 API 代码示例中心。

---

## 快速启动与服务管理

```bash
# 前台启动
./start.sh

# 后台守护启动 / 查看状态 / 查看日志 / 重启 / 停止
./start.sh start -d
./start.sh status
./start.sh logs
./start.sh restart -d
./start.sh stop
```

启动完成后访问：
- **中文 Web 工作台**：`http://127.0.0.1:8000/`
- **Swagger API 文档**：`http://127.0.0.1:8000/docs`
- **ReDoc 文档**：`http://127.0.0.1:8000/redoc`

### 常用环境变量

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `HOST` | `127.0.0.1` (`start.sh`) | 服务监听地址 |
| `PORT` | `8000` | 服务端口 |
| `VOXCPM_MODEL_PATH` | `./models/VoxCPM2` | VoxCPM2 本地权重路径 |
| `OMNIVOICE_MODEL_PATH` | `./models/OmniVoice` | OmniVoice 本地权重路径 |
| `VOXCPM_DEVICE` / `OMNIVOICE_DEVICE` | `auto` | 推理设备：`auto` / `mps` / `cpu` / `cuda` |
| `VOXCPM_PRELOAD` / `OMNIVOICE_PRELOAD` | `true` | 启动时是否自动预加载对应引擎 |
| `OMNIVOICE_DTYPE` | `auto` | OmniVoice 推理精度：`auto` (MPS/CUDA 用 fp16, CPU 用 fp32) / `float16` / `float32` |
| `VOXCPM_API_KEY` | 空（免鉴权） | 非空时对 API 请求校验 `Authorization: Bearer <key>` |
| `VOXCPM_LOAD_DENOISER` | `true` | 是否加载 VoxCPM2 ZipEnhancer 降噪器 |
| `VOXCPM_ENABLE_ASR` | `true` | 是否允许按需懒加载 FunASR SenseVoiceSmall |

---

## API 快速示例

### OpenAI Python SDK（自由切换 `voxcpm2` / `omnivoice`）

```python
from openai import OpenAI

client = OpenAI(base_url="http://127.0.0.1:8000/v1", api_key="local-no-key")

# 使用 OmniVoice（600+ 语种 + 结构化音色设计 + 非语言标签）
with client.audio.speech.with_streaming_response.create(
    model="omnivoice",
    voice="preset-sichuan-female",
    input="[laughter] 走嘛，今天晚上切吃火锅，巴适得板！",
    response_format="wav",
    extra_body={"language": "zh", "num_step": 32},
) as resp:
    resp.stream_to_file("omnivoice.wav")
```

### 下载权重与端到端验证

```bash
# 下载双引擎权重（优先 ModelScope，自动回退 HuggingFace）
.venv/bin/python scripts/download_model.py --model all --with-denoiser

# 运行双引擎端到端实测验证
.venv/bin/python scripts/verify_e2e.py http://127.0.0.1:8000
```
