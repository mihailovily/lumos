import json
import sqlite3
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path

from .models import MediaItem, Settings


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


class Store:
    def __init__(self, root: Path):
        self.root = root.resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        self.path = self.root / "lumos.sqlite3"
        self.lock = threading.RLock()
        with self.connect() as db:
            db.executescript("""
                PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY, value TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS jobs (
                    id TEXT PRIMARY KEY, item TEXT NOT NULL, format TEXT NOT NULL,
                    status TEXT NOT NULL, progress REAL NOT NULL DEFAULT 0,
                    stage TEXT NOT NULL DEFAULT '', error TEXT NOT NULL DEFAULT '',
                    path TEXT NOT NULL DEFAULT '', actual TEXT NOT NULL DEFAULT '{}',
                    created TEXT NOT NULL, updated TEXT NOT NULL);
            """)
            columns = {row[1] for row in db.execute("PRAGMA table_info(jobs)")}
            if "history_hidden" not in columns:
                db.execute("ALTER TABLE jobs ADD COLUMN history_hidden INTEGER NOT NULL DEFAULT 0")
            if "error_code" not in columns:
                db.execute("ALTER TABLE jobs ADD COLUMN error_code TEXT NOT NULL DEFAULT ''")
            db.execute(
                "UPDATE jobs SET status='interrupted', stage='Загрузка прервана' WHERE status IN ('running','queued')"
            )
        if not self._settings():
            self.save_settings(Settings(download_dir=str(self.root / "Music")))

    def connect(self):
        db = sqlite3.connect(self.path, timeout=15)
        db.row_factory = sqlite3.Row
        return db

    def _settings(self):
        with self.connect() as db:
            return db.execute("SELECT value FROM settings WHERE id=1").fetchone()

    def settings(self) -> Settings:
        return Settings.model_validate_json(self._settings()["value"])

    def save_settings(self, settings: Settings):
        with self.lock, self.connect() as db:
            db.execute("INSERT OR REPLACE INTO settings VALUES (1, ?)", (settings.model_dump_json(),))

    def create_job(self, item: MediaItem, fmt: dict) -> dict:
        with self.lock, self.connect() as db:
            # The same source/format is an explicit duplicate; different sources/qualities are separate files.
            for row in db.execute("SELECT * FROM jobs WHERE status IN ('queued','running','complete')"):
                old = json.loads(row["item"])
                if (old["source"], old["source_id"], json.loads(row["format"])["id"]) == (
                    item.source,
                    item.source_id,
                    fmt["id"],
                ):
                    if row["status"] != "complete" or Path(row["path"]).is_file():
                        db.execute("UPDATE jobs SET history_hidden=0 WHERE id=?", (row["id"],))
                        existing = self.decode(row)
                        existing["history_hidden"] = 0
                        return existing
            jid, stamp = uuid.uuid4().hex, now()
            db.execute(
                "INSERT INTO jobs (id,item,format,status,created,updated) VALUES (?,?,?,'queued',?,?)",
                (jid, item.model_dump_json(), json.dumps(fmt), stamp, stamp),
            )
        return self.job(jid)

    def decode(self, row):
        data = dict(row)
        for key in ("item", "format", "actual"):
            data[key] = json.loads(data[key])
        if data["path"]:
            data["filename"] = Path(data["path"]).name
        return data

    def job(self, jid: str):
        with self.connect() as db:
            row = db.execute("SELECT * FROM jobs WHERE id=?", (jid,)).fetchone()
        return self.decode(row) if row else None

    def jobs(self):
        with self.connect() as db:
            return [self.decode(row) for row in db.execute("SELECT * FROM jobs ORDER BY created DESC")]

    def update(self, jid: str, **values):
        allowed = {"status", "progress", "stage", "error", "path", "actual", "history_hidden", "error_code"}
        assert set(values) <= allowed
        if "actual" in values:
            values["actual"] = json.dumps(values["actual"])
        values["updated"] = now()
        with self.lock, self.connect() as db:
            db.execute(
                "UPDATE jobs SET " + ",".join(f"{k}=?" for k in values) + " WHERE id=?",
                (*values.values(), jid),
            )

    def hide_history(self, jid=None):
        with self.lock, self.connect() as db:
            query = "UPDATE jobs SET history_hidden=1 WHERE status NOT IN ('running','queued')"
            if jid is not None:
                db.execute(query + " AND id=?", (jid,))
            else:
                db.execute(query)

    def delete_job(self, jid):
        with self.lock, self.connect() as db:
            db.execute("DELETE FROM jobs WHERE id=? AND status='complete'", (jid,))
