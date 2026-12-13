#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

HOST="${HOST:-127.0.0.1}"
PORT="${PORT:-8000}"
RELOAD=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --host)
      HOST="$2"
      shift 2
      ;;
    --port)
      PORT="$2"
      shift 2
      ;;
    --reload)
      RELOAD="--reload --reload-dir backend"
      shift
      ;;
    --model-path)
      export VOXCPM_MODEL_PATH="$2"
      shift 2
      ;;
    --omnivoice-path)
      export OMNIVOICE_MODEL_PATH="$2"
      shift 2
      ;;
    --device)
      export VOXCPM_DEVICE="$2"
      export OMNIVOICE_DEVICE="$2"
      shift 2
      ;;
    -h|--help)
      cat <<EOF
VoxCPM & OmniVoice Studio 一键启动脚本

用法:
  ./start.sh [选项]

选项:
  --host <ADDR>             监听地址 (默认: 127.0.0.1, 或环境变量 HOST)
  --port <PORT>             监听端口 (默认: 8000, 或环境变量 PORT)
  --reload                  开启后端热重载开发模式
  --model-path <PATH>       指定 VoxCPM2 模型目录 (默认: ./models/VoxCPM2)
  --omnivoice-path <PATH>   指定 OmniVoice 模型目录 (默认: ./models/OmniVoice)
  --device <DEVICE>         指定推理设备: auto | mps | cpu | cuda (默认: auto)
  -h, --help                显示帮助信息

环境变量:
  VOXCPM_MODEL_PATH         VoxCPM2 模型目录路径
  OMNIVOICE_MODEL_PATH      OmniVoice 模型目录路径
  VOXCPM_DEVICE             VoxCPM2 推理设备 (auto / mps / cpu / cuda)
  OMNIVOICE_DEVICE          OmniVoice 推理设备 (默认继承 VOXCPM_DEVICE)
  OMNIVOICE_PRELOAD         启动时预加载 OmniVoice (true / false, 默认 true)
  VOXCPM_API_KEY            可选 Bearer API 鉴权密钥 (默认留空免鉴权)
  VOXCPM_LOAD_DENOISER      是否启用 ZipEnhancer 降噪 (true / false, 默认 true)
EOF
      exit 0
      ;;
    *)
      echo "[start.sh] 未知参数: $1 (使用 --help 查看帮助)" >&2
      exit 1
      ;;
  esac
done

export VOXCPM_MODEL_PATH="${VOXCPM_MODEL_PATH:-$ROOT_DIR/models/VoxCPM2}"
export OMNIVOICE_MODEL_PATH="${OMNIVOICE_MODEL_PATH:-$ROOT_DIR/models/OmniVoice}"
export VOXCPM_DEVICE="${VOXCPM_DEVICE:-auto}"
export OMNIVOICE_DEVICE="${OMNIVOICE_DEVICE:-$VOXCPM_DEVICE}"
export TOKENIZERS_PARALLELISM=false

if [[ ! -d "$ROOT_DIR/.venv" ]]; then
  echo "[start.sh] 错误：未找到虚拟环境 .venv，请先运行安装步骤。" >&2
  exit 1
fi

# shellcheck disable=SC1091
source "$ROOT_DIR/.venv/bin/activate"

# Check VoxCPM2 weights
if [[ ! -f "$VOXCPM_MODEL_PATH/config.json" ]]; then
  echo "[start.sh] 未检测到本地 VoxCPM2 模型权重 ($VOXCPM_MODEL_PATH)，开始自动下载..."
  python "$ROOT_DIR/scripts/download_model.py" --model voxcpm2 --model-dir "$VOXCPM_MODEL_PATH" --with-denoiser
fi

# Check OmniVoice weights (optional auto-download if OMNIVOICE_PRELOAD != false)
if [[ "${OMNIVOICE_PRELOAD:-true}" != "false" && ! -f "$OMNIVOICE_MODEL_PATH/config.json" ]]; then
  echo "[start.sh] 未检测到本地 OmniVoice 模型权重 ($OMNIVOICE_MODEL_PATH)，开始自动下载..."
  python "$ROOT_DIR/scripts/download_model.py" --model omnivoice --omnivoice-dir "$OMNIVOICE_MODEL_PATH" || true
fi

# Check frontend build
if [[ ! -f "$ROOT_DIR/frontend/dist/index.html" ]]; then
  echo "[start.sh] 未检测到前端构建产物，正在执行前端构建..."
  if [[ ! -d "$ROOT_DIR/frontend/node_modules" ]]; then
    npm --prefix "$ROOT_DIR/frontend" install
  fi
  npm --prefix "$ROOT_DIR/frontend" run build
fi

echo "============================================================"
echo "  VoxCPM & OmniVoice Studio (双引擎本地语音工作台)"
echo "  Web 工作台:      http://${HOST}:${PORT}/"
echo "  API 文档:        http://${HOST}:${PORT}/docs"
echo "  OpenAI API:      http://${HOST}:${PORT}/v1/audio/speech"
echo "  VoxCPM2 路径:    ${VOXCPM_MODEL_PATH}"
echo "  OmniVoice 路径:  ${OMNIVOICE_MODEL_PATH}"
echo "  推理设备:        ${VOXCPM_DEVICE}"
echo "============================================================"

# shellcheck disable=SC2086
exec uvicorn backend.main:app --host "$HOST" --port "$PORT" $RELOAD
