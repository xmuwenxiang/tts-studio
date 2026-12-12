# VoxCPM Studio

基于 **OpenBMB/VoxCPM (VoxCPM2)** 的本地中文语音合成工作台与完整对外 API 服务，针对 **Apple Silicon (MPS)** 进行深度适配，单端口开箱即用，支持离线秒加载。

## 核心特性

- **真实本地 VoxCPM2 部署（48kHz 高保真）**
  - 自动适配 Apple Silicon `mps`（遵循上游 `float32` 数值稳定策略与 `optimize=False`），并支持 `cpu` / `cuda`。
  - 本地独立权重管理（`./models/VoxCPM2`）+ 本地 ZipEnhancer 参考音频降噪（`./models/speech_zipenhancer_ans_multiloss_16k_base`），支持完全离线运行与优雅降级。
  - 独立推理线程 + 异步互斥锁串行调度 MPS 推理，避免并发请求导致 MPS 崩溃或阻塞事件循环。
- **OpenAI 兼容接口（即插即用）**
  - `POST /v1/audio/speech`：完整支持 `wav` / `mp3` / `flac` / `pcm`、`speed`、内置音色/OpenAI 别名（`alloy`/`nova` 等）/自定义音色 `voice_id`，以及 VoxCPM 扩展参数（`instruct` / `control`、`cfg_value`、`inference_timesteps`、`seed`、`stream`）。
  - `GET /v1/models`：返回已部署模型元数据。
- **VoxCPM2 全模式原生 REST & 流式接口**
  - 四大模式完整覆盖：**标准合成 (`standard`)**、**音色设计 (`voice_design`)**、**可控声音克隆 (`controllable_clone`)**、**极致克隆 (`ultimate_clone`)**。
  - `POST /api/tts/stream`：基于 `model.generate_streaming(...)` 的低首包延迟分块 WAV / PCM 流式输出。
  - 完整的**音色库 CRUD**（`/api/voices`）、**生成历史 SQLite 持久化 CRUD**（`/api/history`）与按需懒加载 **FunASR 自动语音识别**（`/api/asr/transcribe`）。
- **现代中文 Web 工作台（React + Vite + Tailwind CSS）**
  - 四模式工作台、多语言/方言一键示例、浏览器麦克风实时录音、拖拽上传音频、Canvas 波形可视化播放器、实时 RTF/耗时指标、音色库管理、生成历史回填、以及一键复制的 API 调试中心。

---

## 目录结构

```text
voxcpm-studio/
├── start.sh                 # 一键启动脚本（自动检查环境、模型与前端构建）
├── backend/                 # FastAPI + Uvicorn 后端服务
│   ├── main.py              # OpenAI 兼容 API、原生 TTS/流式/音色库/历史/ASR 与静态前端托管
│   ├── engine.py            # VoxCPM2 推理引擎、MPS 串行调度、流式桥接与懒加载 ASR
│   ├── database.py          # SQLite 持久化层（voices & history）
│   ├── audio_utils.py       # ffmpeg/soundfile 格式转换、语速调整与流式 WAV 头生成
│   ├── presets.py           # 内置中文/英文/日语/方言音色设计预设与 OpenAI 音色映射
│   ├── schemas.py           # Pydantic 请求模型
│   └── config.py            # 环境变量配置管理
├── frontend/                # React + TypeScript + Vite + Tailwind CSS 中文工作台
├── scripts/
│   ├── download_model.py    # ModelScope / HuggingFace 权重下载脚本
│   └── verify_e2e.py        # 真实模型端到端接口与音频质量验证脚本
├── vendor/VoxCPM/           # 上游 OpenBMB/VoxCPM 源码（git ignored）
├── models/                  # 本地模型权重目录（git ignored）
├── data/                    # SQLite 数据库、参考音色与输出音频（git ignored）
└── .venv/                   # uv 管理的 Python 3.12 虚拟环境（git ignored）
```

---

## 快速启动

### 一键启动服务

```bash
./start.sh
```

启动完成后访问：
- **中文 Web 工作台**：`http://127.0.0.1:8000/`
- **Swagger API 文档**：`http://127.0.0.1:8000/docs`
- **ReDoc 文档**：`http://127.0.0.1:8000/redoc`

### 启动参数与环境变量

```bash
# 自定义端口与监听地址（局域网访问）
./start.sh --host 0.0.0.0 --port 8080

# 开发热重载模式
./start.sh --reload

# 指定自定义模型目录或设备
VOXCPM_MODEL_PATH=./models/VoxCPM2 VOXCPM_DEVICE=mps ./start.sh

# 开启可选 Bearer API Key 鉴权
VOXCPM_API_KEY=sk-my-secret-key ./start.sh
```

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `HOST` | `127.0.0.1` (`start.sh`) | 服务监听地址 |
| `PORT` | `8000` | 服务端口 |
| `VOXCPM_MODEL_PATH` | `./models/VoxCPM2` | VoxCPM2 本地权重路径 |
| `VOXCPM_DEVICE` | `auto` | 推理设备：`auto` / `mps` / `cpu` / `cuda` |
| `VOXCPM_API_KEY` | 空（免鉴权） | 非空时对 API 请求校验 `Authorization: Bearer <key>` |
| `VOXCPM_LOAD_DENOISER` | `true` | 是否加载 ZipEnhancer 参考音频降噪器 |
| `VOXCPM_ENABLE_ASR` | `true` | 是否允许 `/api/asr/transcribe` 按需懒加载 FunASR |

---

## API 接口一览

### 1. OpenAI 兼容接口

- `GET /v1/models`
- `POST /v1/audio/speech`

```python
from openai import OpenAI

client = OpenAI(base_url="http://127.0.0.1:8000/v1", api_key="local-no-key")
with client.audio.speech.with_streaming_response.create(
    model="voxcpm2",
    voice="preset-gentle-female",  # 也支持 alloy/nova 或自定义 voice_id
    input="你好，这是运行在 Apple Silicon 本地的高保真语音合成。",
    response_format="wav",
    extra_body={"cfg_value": 2.0, "inference_timesteps": 10},
) as resp:
    resp.stream_to_file("speech.wav")
```

### 2. VoxCPM 原生接口

| 方法与路径 | 功能说明 |
| --- | --- |
| `GET /api/health` | 轻量健康检查（模型就绪状态、设备、采样率） |
| `GET /api/system/status` | 完整运行状态（加载耗时、设备/精度、队列数、降噪与 ASR 状态） |
| `POST /api/tts/generate` | 统一合成（支持 JSON 或 multipart 上传，自动持久化历史记录） |
| `POST /api/tts/stream` | 流式分块合成（返回 `audio/wav` 或 `audio/pcm` 流） |
| `GET /api/voices` | 获取内置预设音色与自定义克隆音色列表 |
| `POST /api/voices` | 上传参考音频创建自定义音色 |
| `GET /api/voices/{voice_id}/audio` | 试听/下载参考音频 |
| `DELETE /api/voices/{voice_id}` | 删除自定义音色 |
| `GET /api/history` | 分页/筛选查询生成历史 |
| `GET /api/history/{id}/audio` | 播放/下载历史合成音频 |
| `DELETE /api/history/{id}` | 删除历史记录及音频 |
| `POST /api/asr/transcribe` | 为参考音频自动识别文本（按需懒加载 SenseVoiceSmall） |

#### 原生合成 cURL 示例

```bash
curl -X POST "http://127.0.0.1:8000/api/tts/generate" \
  -H "Content-Type: application/json" \
  -d '{
    "mode": "voice_design",
    "text": "欢迎使用 VoxCPM2 本地语音工作台。",
    "control_instruction": "年轻女性，声音温柔清澈，语速适中",
    "cfg_value": 2.0,
    "inference_timesteps": 10,
    "format": "wav"
  }'
```

#### 流式合成 cURL 示例

```bash
curl -N -X POST "http://127.0.0.1:8000/api/tts/stream" \
  -H "Content-Type: application/json" \
  -d '{
    "mode": "standard",
    "text": "低延迟流式语音输出测试。",
    "format": "wav"
  }' \
  --output stream.wav
```

---

## 本地重装 / 开发说明

```bash
# 1. 创建 Python 3.12 虚拟环境并安装依赖
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -e vendor/VoxCPM fastapi "uvicorn[standard]" python-multipart httpx aiofiles

# 2. 下载 VoxCPM2 与 ZipEnhancer 权重（优先 ModelScope，自动回退 HuggingFace）
.venv/bin/python scripts/download_model.py --with-denoiser

# 3. 构建前端静态产物
npm --prefix frontend install
npm --prefix frontend run build

# 4. 启动服务并运行端到端验证
./start.sh
.venv/bin/python scripts/verify_e2e.py http://127.0.0.1:8000
```
