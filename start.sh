#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

HOST="${HOST:-127.0.0.1}"
PORT="${PORT:-8000}"
RELOAD=""
DAEMON="false"
ACTION="start"

PID_DIR="$ROOT_DIR/data"
PID_FILE="$PID_DIR/studio.pid"
LOG_FILE="$PID_DIR/studio.log"

show_help() {
  cat <<EOF
VoxCPM & OmniVoice Studio 一键管理脚本

用法:
  ./start.sh [命令] [选项]

命令:
  start                     启动服务（默认命令；默认前台运行，加 -d 后台运行）
  stop                      停止运行中的服务
  restart                   重启服务（先优雅停止再重新启动）
  status                    查看服务运行状态与 PID
  logs                      实时查看后台日志 (tail -f data/studio.log)

选项:
  -d, --daemon              后台守护模式运行（日志写入 data/studio.log）
  --host <ADDR>             监听地址 (默认: 127.0.0.1, 或环境变量 HOST)
  --port <PORT>             监听端口 (默认: 8000, 或环境变量 PORT)
  --reload                  开启后端热重载开发模式
  --model-path <PATH>       指定 VoxCPM2 模型目录 (默认: ./models/VoxCPM2)
  --omnivoice-path <PATH>   指定 OmniVoice 模型目录 (默认: ./models/OmniVoice)
  --device <DEVICE>         指定推理设备: auto | mps | cpu | cuda (默认: auto)
  -h, --help                显示帮助信息

示例:
  ./start.sh                       # 前台启动服务
  ./start.sh start -d              # 后台启动服务
  ./start.sh status                # 查看运行状态
  ./start.sh restart -d            # 后台重启服务
  ./start.sh stop                  # 停止服务

环境变量:
  VOXCPM_MODEL_PATH         VoxCPM2 模型目录路径
  OMNIVOICE_MODEL_PATH      OmniVoice 模型目录路径
  VOXCPM_DEVICE             VoxCPM2 推理设备 (auto / mps / cpu / cuda)
  OMNIVOICE_DEVICE          OmniVoice 推理设备 (默认继承 VOXCPM_DEVICE)
  OMNIVOICE_PRELOAD         启动时预加载 OmniVoice (true / false, 默认 true)
  VOXCPM_API_KEY            可选 Bearer API 鉴权密钥 (默认留空免鉴权)
  VOXCPM_LOAD_DENOISER      是否启用 ZipEnhancer 降噪 (true / false, 默认 true)
EOF
}

# Parse optional leading subcommand
if [[ $# -gt 0 ]]; then
  case "$1" in
    start|stop|restart|status|logs)
      ACTION="$1"
      shift
      ;;
  esac
fi

while [[ $# -gt 0 ]]; do
  case "$1" in
    -d|--daemon)
      DAEMON="true"
      shift
      ;;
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
      show_help
      exit 0
      ;;
    *)
      echo "[start.sh] 未知参数: $1 (使用 --help 查看帮助)" >&2
      exit 1
      ;;
  esac
done

is_studio_pid() {
  local pid="$1"
  local from_pidfile="${2:-false}"
  [[ -n "$pid" && "$pid" =~ ^[0-9]+$ ]] || return 1
  kill -0 "$pid" 2>/dev/null || return 1
  local cmd
  cmd="$(ps -p "$pid" -o command= 2>/dev/null || true)"
  if [[ -z "$cmd" ]]; then
    # If ps is unavailable/restricted, trust PID file match
    [[ "$from_pidfile" == "true" ]]
    return $?
  fi
  [[ "$cmd" == *"backend.main:app"* || "$cmd" == *"uvicorn"* || "$cmd" == *"$ROOT_DIR/.venv"* ]]
}

find_running_pids() {
  local pids=()
  local pid

  if [[ -f "$PID_FILE" ]]; then
    pid="$(tr -d '[:space:]' < "$PID_FILE" 2>/dev/null || true)"
    if is_studio_pid "$pid" "true"; then
      pids+=("$pid")
    fi
  fi

  # Fallback: check listener on target port (covers foreground starts or missing PID file)
  if command -v lsof >/dev/null 2>&1; then
    while IFS= read -r pid; do
      if is_studio_pid "$pid"; then
        local seen="false"
        for existing in "${pids[@]+"${pids[@]}"}"; do
          if [[ "$existing" == "$pid" ]]; then
            seen="true"
            break
          fi
        done
        if [[ "$seen" == "false" ]]; then
          pids+=("$pid")
        fi
      fi
    done < <(lsof -tiTCP:"$PORT" -sTCP:LISTEN 2>/dev/null || true)
  fi

  if [[ ${#pids[@]} -gt 0 ]]; then
    printf '%s\n' "${pids[@]}"
  fi
}

stop_server() {
  local pids=()
  while IFS= read -r pid; do
    [[ -n "$pid" ]] && pids+=("$pid")
  done < <(find_running_pids)

  if [[ ${#pids[@]} -eq 0 ]]; then
    rm -f "$PID_FILE"
    echo "[start.sh] 服务未在运行 (端口 ${PORT})。"
    return 0
  fi

  echo "[start.sh] 正在停止 Studio 服务 (PID: ${pids[*]})..."
  for pid in "${pids[@]}"; do
    kill -TERM "$pid" 2>/dev/null || true
  done

  # Wait up to 10 seconds for graceful shutdown
  local waited=0
  while [[ $waited -lt 20 ]]; do
    local alive=0
    for pid in "${pids[@]}"; do
      if kill -0 "$pid" 2>/dev/null; then
        alive=1
        break
      fi
    done
    if [[ $alive -eq 0 ]]; then
      break
    fi
    sleep 0.5
    waited=$((waited + 1))
  done

  # Force kill if still alive
  for pid in "${pids[@]}"; do
    if kill -0 "$pid" 2>/dev/null; then
      echo "[start.sh] 进程 ${pid} 未在超时内退出，发送 SIGKILL..."
      kill -KILL "$pid" 2>/dev/null || true
    fi
  done

  rm -f "$PID_FILE"
  echo "[start.sh] 服务已停止。"
}

status_server() {
  local pids=()
  while IFS= read -r pid; do
    [[ -n "$pid" ]] && pids+=("$pid")
  done < <(find_running_pids)

  if [[ ${#pids[@]} -eq 0 ]]; then
    rm -f "$PID_FILE"
    echo "[start.sh] 状态: 未运行 (端口 ${PORT})"
    return 1
  fi

  echo "[start.sh] 状态: 运行中 (PID: ${pids[*]}, 端口: ${PORT})"
  echo "[start.sh] 地址: http://${HOST}:${PORT}/"
  if [[ -f "$LOG_FILE" ]]; then
    echo "[start.sh] 日志: ${LOG_FILE}"
  fi
  return 0
}

logs_server() {
  if [[ ! -f "$LOG_FILE" ]]; then
    echo "[start.sh] 未找到日志文件: ${LOG_FILE}（请先以 -d / --daemon 模式启动）" >&2
    exit 1
  fi
  exec tail -n 80 -f "$LOG_FILE"
}

prepare_env() {
  export VOXCPM_MODEL_PATH="${VOXCPM_MODEL_PATH:-$ROOT_DIR/models/VoxCPM2}"
  export OMNIVOICE_MODEL_PATH="${OMNIVOICE_MODEL_PATH:-$ROOT_DIR/models/OmniVoice}"
  export VOXCPM_DEVICE="${VOXCPM_DEVICE:-auto}"
  export OMNIVOICE_DEVICE="${OMNIVOICE_DEVICE:-$VOXCPM_DEVICE}"
  export TOKENIZERS_PARALLELISM=false

  mkdir -p "$PID_DIR"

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
}

start_server() {
  local existing=()
  while IFS= read -r pid; do
    [[ -n "$pid" ]] && existing+=("$pid")
  done < <(find_running_pids)

  if [[ ${#existing[@]} -gt 0 ]]; then
    echo "[start.sh] 服务已在运行中 (PID: ${existing[*]}, 端口: ${PORT})。"
    echo "[start.sh] 如需重启请执行: ./start.sh restart"
    exit 1
  fi

  prepare_env

  echo "============================================================"
  echo "  VoxCPM & OmniVoice Studio (双引擎本地语音工作台)"
  echo "  Web 工作台:      http://${HOST}:${PORT}/"
  echo "  API 文档:        http://${HOST}:${PORT}/docs"
  echo "  OpenAI API:      http://${HOST}:${PORT}/v1/audio/speech"
  echo "  VoxCPM2 路径:    ${VOXCPM_MODEL_PATH}"
  echo "  OmniVoice 路径:  ${OMNIVOICE_MODEL_PATH}"
  echo "  推理设备:        ${VOXCPM_DEVICE}"
  echo "============================================================"

  if [[ "$DAEMON" == "true" ]]; then
    # shellcheck disable=SC2086
    nohup uvicorn backend.main:app --host "$HOST" --port "$PORT" $RELOAD >> "$LOG_FILE" 2>&1 < /dev/null &
    local new_pid=$!
    echo "$new_pid" > "$PID_FILE"
    sleep 1
    if kill -0 "$new_pid" 2>/dev/null; then
      echo "[start.sh] 后台启动成功 (PID: ${new_pid})"
      echo "[start.sh] 查看日志: ./start.sh logs  (或 tail -f ${LOG_FILE})"
      echo "[start.sh] 停止服务: ./start.sh stop"
    else
      rm -f "$PID_FILE"
      echo "[start.sh] 后台启动失败，请检查日志: ${LOG_FILE}" >&2
      tail -n 30 "$LOG_FILE" >&2 || true
      exit 1
    fi
  else
    echo "$$" > "$PID_FILE"
    # shellcheck disable=SC2086
    exec uvicorn backend.main:app --host "$HOST" --port "$PORT" $RELOAD
  fi
}

case "$ACTION" in
  start)
    start_server
    ;;
  stop)
    stop_server
    ;;
  restart)
    stop_server
    start_server
    ;;
  status)
    status_server
    ;;
  logs)
    logs_server
    ;;
esac
