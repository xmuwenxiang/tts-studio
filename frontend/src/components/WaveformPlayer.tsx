import React, { useEffect, useRef, useState } from 'react';
import { BookmarkPlus, Download, Pause, Play, RotateCcw } from 'lucide-react';

export interface PlayerAudioMeta {
  id?: string;
  audioUrl: string;
  format: string;
  duration: number;
  inferenceTime: number;
  rtf: number;
  sampleRate: number;
  seed?: number | null;
  ttfb?: number | null;
  isStream?: boolean;
  label?: string;
}

interface WaveformPlayerProps {
  audio: PlayerAudioMeta;
  onSaveAsVoice?: (audio: PlayerAudioMeta) => void;
  onReuseParams?: () => void;
}

export const WaveformPlayer: React.FC<WaveformPlayerProps> = ({
  audio,
  onSaveAsVoice,
  onReuseParams,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [totalDuration, setTotalDuration] = useState(audio.duration || 0);

  // Decode audio into normalized waveform peaks
  useEffect(() => {
    let cancelled = false;
    setIsPlaying(false);
    setCurrentTime(0);
    setTotalDuration(audio.duration || 0);

    const decode = async () => {
      try {
        const res = await fetch(audio.audioUrl);
        const arrayBuf = await res.arrayBuffer();
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
        await ctx.close();
        if (cancelled) return;

        const channelData = decoded.getChannelData(0);
        const bars = 96;
        const blockSize = Math.max(1, Math.floor(channelData.length / bars));
        const nextPeaks: number[] = [];
        let maxPeak = 0.001;

        for (let i = 0; i < bars; i++) {
          let sum = 0;
          const start = i * blockSize;
          const end = Math.min(channelData.length, start + blockSize);
          for (let j = start; j < end; j++) {
            const v = Math.abs(channelData[j]);
            if (v > sum) sum = v;
          }
          nextPeaks.push(sum);
          if (sum > maxPeak) maxPeak = sum;
        }
        setPeaks(nextPeaks.map((p) => Math.max(0.08, p / maxPeak)));
        if (decoded.duration > 0) setTotalDuration(decoded.duration);
      } catch {
        // Fallback decorative waveform if decode fails on exotic codec
        const fallback = Array.from({ length: 72 }, (_, i) => 0.25 + 0.55 * Math.abs(Math.sin(i * 0.45)));
        if (!cancelled) setPeaks(fallback);
      }
    };
    decode();

    return () => {
      cancelled = true;
    };
  }, [audio.audioUrl, audio.duration]);

  // Draw waveform on canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || peaks.length === 0) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || 560;
    const height = canvas.clientHeight || 72;
    canvas.width = width * dpr;
    canvas.height = height * dpr;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const progress = totalDuration > 0 ? Math.min(1, currentTime / totalDuration) : 0;
    const barGap = 2;
    const barWidth = Math.max(2, (width - barGap * (peaks.length - 1)) / peaks.length);
    const centerY = height / 2;

    peaks.forEach((p, idx) => {
      const x = idx * (barWidth + barGap);
      const barHeight = Math.max(4, p * (height - 12));
      const y = centerY - barHeight / 2;
      const ratio = idx / peaks.length;

      ctx.fillStyle = ratio <= progress ? '#4f46e5' : '#cbd5e1';
      ctx.beginPath();
      ctx.roundRect(x, y, barWidth, barHeight, 2);
      ctx.fill();
    });
  }, [peaks, currentTime, totalDuration]);

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      try {
        await el.play();
      } catch {
        // Ignore autoplay interruption
      }
    } else {
      el.pause();
    }
  };

  const handleSeek = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const el = audioRef.current;
    const canvas = canvasRef.current;
    if (!el || !canvas || totalDuration <= 0) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    el.currentTime = ratio * totalDuration;
    setCurrentTime(el.currentTime);
  };

  const formatTime = (sec: number) => {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <audio
        ref={audioRef}
        src={audio.audioUrl}
        preload="none"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(totalDuration);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          if (Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0) {
            setTotalDuration(e.currentTarget.duration);
          }
        }}
      />

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={togglePlay}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white shadow-sm transition hover:bg-indigo-700"
          aria-label={isPlaying ? '暂停' : '播放'}
        >
          {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="ml-0.5 h-5 w-5" />}
        </button>

        <div className="min-w-0 flex-1">
          <canvas
            ref={canvasRef}
            onClick={handleSeek}
            className="h-[68px] w-full cursor-pointer rounded-md"
            title="点击波形任意位置跳转播放"
          />
          <div className="mt-1 flex items-center justify-between text-xs text-slate-500">
            <span>{formatTime(currentTime)}</span>
            <span className="truncate px-2 font-medium text-slate-700">
              {audio.label || (audio.isStream ? '流式合成音频' : '合成结果')}
            </span>
            <span>{formatTime(totalDuration)}</span>
          </div>
        </div>
      </div>

      {/* Metrics Bar */}
      <div className="mt-4 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 sm:grid-cols-5">
        <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
          <div className="text-[11px] text-slate-500">音频时长</div>
          <div className="font-mono text-sm font-semibold text-slate-800">{audio.duration.toFixed(2)}s</div>
        </div>
        <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
          <div className="text-[11px] text-slate-500">推理耗时</div>
          <div className="font-mono text-sm font-semibold text-slate-800">{audio.inferenceTime.toFixed(2)}s</div>
        </div>
        <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
          <div className="text-[11px] text-slate-500">RTF 实时率</div>
          <div className="font-mono text-sm font-semibold text-indigo-700">{audio.rtf.toFixed(3)}x</div>
        </div>
        <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
          <div className="text-[11px] text-slate-500">{audio.ttfb != null ? '首包延迟 TTFB' : '采样率'}</div>
          <div className="font-mono text-sm font-semibold text-slate-800">
            {audio.ttfb != null ? `${audio.ttfb.toFixed(2)}s` : `${(audio.sampleRate / 1000).toFixed(0)} kHz`}
          </div>
        </div>
        <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
          <div className="text-[11px] text-slate-500">随机种子 Seed</div>
          <div className="truncate font-mono text-sm font-semibold text-slate-800">
            {audio.seed != null ? audio.seed : '—'}
          </div>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <a
          href={audio.audioUrl}
          download={`voxcpm_${audio.id || Date.now()}.${audio.format}`}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
        >
          <Download className="h-3.5 w-3.5" />
          下载 {audio.format.toUpperCase()}
        </a>

        {onSaveAsVoice && (
          <button
            type="button"
            onClick={() => onSaveAsVoice(audio)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 transition hover:bg-indigo-100"
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            保存为克隆音色
          </button>
        )}

        {onReuseParams && (
          <button
            type="button"
            onClick={onReuseParams}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            锁定此 Seed 复用参数
          </button>
        )}
      </div>
    </div>
  );
};
