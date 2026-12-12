import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, Trash2 } from 'lucide-react';

interface AudioRecorderProps {
  onRecorded: (file: File) => void;
  compact?: boolean;
}

export const AudioRecorder: React.FC<AudioRecorderProps> = ({ onRecorded, compact }) => {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const startRecording = async () => {
    setError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setError('当前浏览器不支持麦克风录音（需 localhost 或 HTTPS）');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const ext = (recorder.mimeType || '').includes('mp4') ? 'm4a' : 'webm';
        const file = new File([blob], `mic_recording_${Date.now()}.${ext}`, {
          type: blob.type,
        });
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        const url = URL.createObjectURL(blob);
        setPreviewUrl(url);
        onRecorded(file);
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      };

      recorder.start();
      mediaRecorderRef.current = recorder;
      setSeconds(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        setSeconds((s) => s + 1);
      }, 1000);
    } catch (err) {
      setError(err instanceof Error ? `无法访问麦克风：${err.message}` : '无法访问麦克风');
    }
  };

  const stopRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setRecording(false);
  };

  const clearRecording = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setSeconds(0);
  };

  const formatSec = (s: number) => {
    const mm = String(Math.floor(s / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        {!recording ? (
          <button
            type="button"
            onClick={startRecording}
            className={`inline-flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 font-medium text-rose-700 transition hover:bg-rose-100 ${
              compact ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-2 text-sm'
            }`}
          >
            <Mic className="h-4 w-4" />
            开始麦克风录音
          </button>
        ) : (
          <button
            type="button"
            onClick={stopRecording}
            className={`inline-flex items-center gap-2 rounded-lg bg-rose-600 font-medium text-white shadow-sm transition hover:bg-rose-700 ${
              compact ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-2 text-sm'
            }`}
          >
            <Square className="h-3.5 w-3.5 fill-current" />
            停止录音 ({formatSec(seconds)})
          </button>
        )}

        {recording && (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-600">
            <span className="h-2 w-2 animate-ping rounded-full bg-rose-500" />
            正在录制（建议 3~15 秒清晰人声）
          </span>
        )}
      </div>

      {previewUrl && !recording && (
        <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-2">
          <audio src={previewUrl} controls className="h-8 flex-1" />
          <button
            type="button"
            onClick={clearRecording}
            title="清除录音"
            className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      )}

      {error && <p className="text-xs text-rose-600">{error}</p>}
    </div>
  );
};
