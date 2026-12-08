#!/usr/bin/env python3
"""Prune old cron logs and cap the non-dated append-only logs.

- Deletes dated logs in logs/cron/ older than RETAIN_DAYS.
- Truncates non-dated logs (espn_live.log, score_updates.log, sb_poller.log)
  to their last TAIL_LINES lines once they exceed MAX_BYTES.
"""
import os
import sys
import time
from pathlib import Path

PROJECT_DIR = Path(__file__).resolve().parent.parent
LOG_DIRS = [PROJECT_DIR / "logs" / "cron", PROJECT_DIR / "logs"]

RETAIN_DAYS = 45
MAX_BYTES = 5 * 1024 * 1024  # 5 MB
TAIL_LINES = 2000


def prune_old_logs():
    cutoff = time.time() - RETAIN_DAYS * 86400
    removed = 0
    freed = 0
    for d in LOG_DIRS:
        if not d.is_dir():
            continue
        for f in d.glob("*.log"):
            try:
                st = f.stat()
            except OSError:
                continue
            if st.st_mtime < cutoff:
                freed += st.st_size
                f.unlink()
                removed += 1
    print(f"Pruned {removed} logs older than {RETAIN_DAYS}d ({freed / 1e6:.1f} MB freed)")


def cap_append_logs():
    for d in LOG_DIRS:
        if not d.is_dir():
            continue
        for f in d.glob("*.log"):
            try:
                size = f.stat().st_size
            except OSError:
                continue
            if size <= MAX_BYTES:
                continue
            try:
                lines = f.read_bytes().splitlines(keepends=True)[-TAIL_LINES:]
                f.write_bytes(b"".join(lines))
                print(f"Truncated {f.name}: {size / 1e6:.1f} MB -> last {TAIL_LINES} lines")
            except OSError as e:
                print(f"Failed to truncate {f}: {e}", file=sys.stderr)


if __name__ == "__main__":
    prune_old_logs()
    cap_append_logs()
