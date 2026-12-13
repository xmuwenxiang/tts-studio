"""SQLite persistence layer for custom voices and multi-engine generation history."""

from __future__ import annotations

import json
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from .config import settings


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class StudioDatabase:
    def __init__(self, db_path: Path = settings.DB_PATH) -> None:
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=30.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA foreign_keys=ON;")
        return conn

    def _init_schema(self) -> None:
        with self._lock, self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS voices (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    description TEXT NOT NULL DEFAULT '',
                    prompt_text TEXT NOT NULL DEFAULT '',
                    tags TEXT NOT NULL DEFAULT '[]',
                    audio_filename TEXT NOT NULL,
                    duration REAL NOT NULL DEFAULT 0.0,
                    sample_rate INTEGER NOT NULL DEFAULT 48000,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS history (
                    id TEXT PRIMARY KEY,
                    engine TEXT NOT NULL DEFAULT 'voxcpm2',
                    mode TEXT NOT NULL,
                    text TEXT NOT NULL,
                    control_instruction TEXT NOT NULL DEFAULT '',
                    voice_id TEXT NOT NULL DEFAULT '',
                    voice_name TEXT NOT NULL DEFAULT '',
                    prompt_text TEXT NOT NULL DEFAULT '',
                    language TEXT NOT NULL DEFAULT '',
                    speed REAL NOT NULL DEFAULT 1.0,
                    cfg_value REAL NOT NULL DEFAULT 2.0,
                    inference_timesteps INTEGER NOT NULL DEFAULT 10,
                    normalize INTEGER NOT NULL DEFAULT 0,
                    denoise INTEGER NOT NULL DEFAULT 0,
                    seed INTEGER,
                    format TEXT NOT NULL DEFAULT 'wav',
                    audio_filename TEXT NOT NULL,
                    duration REAL NOT NULL DEFAULT 0.0,
                    sample_rate INTEGER NOT NULL DEFAULT 48000,
                    inference_time REAL NOT NULL DEFAULT 0.0,
                    rtf REAL NOT NULL DEFAULT 0.0,
                    created_at TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_history_created_at ON history(created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_voices_created_at ON voices(created_at DESC);
                """
            )
            # Non-destructive schema migration for existing studio.db databases
            cols = {
                row["name"]
                for row in conn.execute("PRAGMA table_info(history)").fetchall()
            }
            if "engine" not in cols:
                conn.execute("ALTER TABLE history ADD COLUMN engine TEXT NOT NULL DEFAULT 'voxcpm2'")
            if "language" not in cols:
                conn.execute("ALTER TABLE history ADD COLUMN language TEXT NOT NULL DEFAULT ''")
            if "speed" not in cols:
                conn.execute("ALTER TABLE history ADD COLUMN speed REAL NOT NULL DEFAULT 1.0")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_history_engine ON history(engine)")

    # ---------- Voices CRUD ----------

    def _row_to_voice(self, row: sqlite3.Row) -> Dict[str, Any]:
        tags_raw = row["tags"] or "[]"
        try:
            tags = json.loads(tags_raw)
        except json.JSONDecodeError:
            tags = []
        return {
            "id": row["id"],
            "name": row["name"],
            "type": "custom",
            "description": row["description"],
            "prompt_text": row["prompt_text"],
            "tags": tags,
            "audio_filename": row["audio_filename"],
            "audio_url": f"/api/voices/{row['id']}/audio",
            "duration": round(float(row["duration"]), 3),
            "sample_rate": int(row["sample_rate"]),
            "created_at": row["created_at"],
        }

    def create_voice(
        self,
        *,
        voice_id: str,
        name: str,
        description: str,
        prompt_text: str,
        tags: List[str],
        audio_filename: str,
        duration: float,
        sample_rate: int,
    ) -> Dict[str, Any]:
        created_at = _utc_now()
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT INTO voices (
                    id, name, description, prompt_text, tags,
                    audio_filename, duration, sample_rate, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    voice_id,
                    name,
                    description,
                    prompt_text,
                    json.dumps(tags, ensure_ascii=False),
                    audio_filename,
                    float(duration),
                    int(sample_rate),
                    created_at,
                ),
            )
            row = conn.execute("SELECT * FROM voices WHERE id = ?", (voice_id,)).fetchone()
        return self._row_to_voice(row)

    def list_voices(self) -> List[Dict[str, Any]]:
        with self._lock, self._connect() as conn:
            rows = conn.execute("SELECT * FROM voices ORDER BY created_at DESC").fetchall()
        return [self._row_to_voice(r) for r in rows]

    def get_voice(self, voice_id: str) -> Optional[Dict[str, Any]]:
        with self._lock, self._connect() as conn:
            row = conn.execute("SELECT * FROM voices WHERE id = ?", (voice_id,)).fetchone()
        return self._row_to_voice(row) if row else None

    def delete_voice(self, voice_id: str) -> Optional[Dict[str, Any]]:
        with self._lock, self._connect() as conn:
            row = conn.execute("SELECT * FROM voices WHERE id = ?", (voice_id,)).fetchone()
            if not row:
                return None
            conn.execute("DELETE FROM voices WHERE id = ?", (voice_id,))
        return self._row_to_voice(row)

    # ---------- History CRUD ----------

    def _row_to_history(self, row: sqlite3.Row) -> Dict[str, Any]:
        keys = row.keys()
        return {
            "id": row["id"],
            "engine": row["engine"] if "engine" in keys and row["engine"] else "voxcpm2",
            "mode": row["mode"],
            "text": row["text"],
            "control_instruction": row["control_instruction"],
            "voice_id": row["voice_id"],
            "voice_name": row["voice_name"],
            "prompt_text": row["prompt_text"],
            "language": row["language"] if "language" in keys and row["language"] else "",
            "speed": round(float(row["speed"]), 3) if "speed" in keys and row["speed"] is not None else 1.0,
            "cfg_value": float(row["cfg_value"]),
            "inference_timesteps": int(row["inference_timesteps"]),
            "normalize": bool(row["normalize"]),
            "denoise": bool(row["denoise"]),
            "seed": row["seed"],
            "format": row["format"],
            "audio_filename": row["audio_filename"],
            "audio_url": f"/api/history/{row['id']}/audio",
            "duration": round(float(row["duration"]), 3),
            "sample_rate": int(row["sample_rate"]),
            "inference_time": round(float(row["inference_time"]), 3),
            "rtf": round(float(row["rtf"]), 4),
            "created_at": row["created_at"],
        }

    def create_history(
        self,
        *,
        item_id: str,
        engine: str = "voxcpm2",
        mode: str,
        text: str,
        control_instruction: str,
        voice_id: str,
        voice_name: str,
        prompt_text: str,
        language: str = "",
        speed: float = 1.0,
        cfg_value: float,
        inference_timesteps: int,
        normalize: bool,
        denoise: bool,
        seed: Optional[int],
        fmt: str,
        audio_filename: str,
        duration: float,
        sample_rate: int,
        inference_time: float,
        rtf: float,
    ) -> Dict[str, Any]:
        created_at = _utc_now()
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT INTO history (
                    id, engine, mode, text, control_instruction, voice_id, voice_name,
                    prompt_text, language, speed, cfg_value, inference_timesteps, normalize, denoise,
                    seed, format, audio_filename, duration, sample_rate,
                    inference_time, rtf, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    item_id,
                    engine or "voxcpm2",
                    mode,
                    text,
                    control_instruction,
                    voice_id,
                    voice_name,
                    prompt_text,
                    language or "",
                    float(speed),
                    float(cfg_value),
                    int(inference_timesteps),
                    1 if normalize else 0,
                    1 if denoise else 0,
                    seed,
                    fmt,
                    audio_filename,
                    float(duration),
                    int(sample_rate),
                    float(inference_time),
                    float(rtf),
                    created_at,
                ),
            )
            row = conn.execute("SELECT * FROM history WHERE id = ?", (item_id,)).fetchone()
        return self._row_to_history(row)

    def list_history(
        self,
        *,
        limit: int = 50,
        offset: int = 0,
        engine: Optional[str] = None,
        mode: Optional[str] = None,
        search: Optional[str] = None,
    ) -> Dict[str, Any]:
        where_clauses: List[str] = []
        params: List[Any] = []
        if engine and engine != "all":
            where_clauses.append("engine = ?")
            params.append(engine)
        if mode and mode != "all":
            where_clauses.append("mode = ?")
            params.append(mode)
        if search and search.strip():
            like = f"%{search.strip()}%"
            where_clauses.append(
                "(text LIKE ? OR control_instruction LIKE ? OR voice_name LIKE ? OR language LIKE ?)"
            )
            params.extend([like, like, like, like])

        where_sql = f"WHERE {' AND '.join(where_clauses)}" if where_clauses else ""

        with self._lock, self._connect() as conn:
            total_row = conn.execute(
                f"SELECT COUNT(*) AS cnt FROM history {where_sql}", params
            ).fetchone()
            rows = conn.execute(
                f"SELECT * FROM history {where_sql} ORDER BY created_at DESC LIMIT ? OFFSET ?",
                [*params, limit, offset],
            ).fetchall()

        return {
            "total": int(total_row["cnt"]),
            "items": [self._row_to_history(r) for r in rows],
        }

    def get_history(self, item_id: str) -> Optional[Dict[str, Any]]:
        with self._lock, self._connect() as conn:
            row = conn.execute("SELECT * FROM history WHERE id = ?", (item_id,)).fetchone()
        return self._row_to_history(row) if row else None

    def delete_history(self, item_id: str) -> Optional[Dict[str, Any]]:
        with self._lock, self._connect() as conn:
            row = conn.execute("SELECT * FROM history WHERE id = ?", (item_id,)).fetchone()
            if not row:
                return None
            conn.execute("DELETE FROM history WHERE id = ?", (item_id,))
        return self._row_to_history(row)


db = StudioDatabase()
