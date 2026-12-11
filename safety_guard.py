"""
Hard credit, concurrency, and disk safety circuit breaker for ClipForge.
Checked before every single job. Halts immediately if any threshold is exceeded.
"""

from __future__ import annotations

import fcntl
import json
import os
import shutil
from datetime import datetime, timezone
from typing import Any, Dict

USAGE_FILE = "/tmp/clipforge_monthly_usage.json"
MIN_FREE_DISK_BYTES = 5 * 1024 * 1024 * 1024  # 5 GB
MAX_CONCURRENT_FARGATE_TASKS = 3


class SafetyLimitError(Exception):
    """Raised when a credit, concurrency, or disk safety threshold is triggered."""

    def __init__(self, code: str, message: str, status_code: int = 429) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


def get_max_monthly_jobs() -> int:
    raw = os.environ.get("MAX_MONTHLY_JOBS", "3000").strip()
    try:
        val = int(raw)
        return max(1, val)
    except ValueError:
        return 3000


def _current_utc_month() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m")


def _read_usage_unlocked() -> Dict[str, Any]:
    month = _current_utc_month()
    if not os.path.exists(USAGE_FILE):
        return {"month": month, "count": 0}
    try:
        with open(USAGE_FILE, "r", encoding="utf-8") as fh:
            data = json.load(fh)
        if data.get("month") != month:
            return {"month": month, "count": 0}
        return {"month": month, "count": int(data.get("count", 0))}
    except (OSError, ValueError, TypeError):
        return {"month": month, "count": 0}


def get_monthly_job_count() -> Dict[str, Any]:
    return _read_usage_unlocked()


def check_monthly_cap() -> Dict[str, Any]:
    max_jobs = get_max_monthly_jobs()
    usage = _read_usage_unlocked()
    if usage["count"] >= max_jobs:
        raise SafetyLimitError(
            code="SYSTEM_PAUSED",
            message="SYSTEM_PAUSED: Monthly credit safety limit reached to prevent extra charges.",
            status_code=429,
        )
    return usage


def increment_monthly_job_count() -> Dict[str, Any]:
    month = _current_utc_month()
    os.makedirs(os.path.dirname(USAGE_FILE), exist_ok=True)
    with open(USAGE_FILE, "a+", encoding="utf-8") as fh:
        fcntl.flock(fh.fileno(), fcntl.LOCK_EX)
        try:
            fh.seek(0)
            raw = fh.read().strip()
            data = {"month": month, "count": 0}
            if raw:
                try:
                    parsed = json.loads(raw)
                    if parsed.get("month") == month:
                        data["count"] = int(parsed.get("count", 0))
                except (ValueError, TypeError):
                    pass

            max_jobs = get_max_monthly_jobs()
            if data["count"] >= max_jobs:
                raise SafetyLimitError(
                    code="SYSTEM_PAUSED",
                    message="SYSTEM_PAUSED: Monthly credit safety limit reached to prevent extra charges.",
                    status_code=429,
                )

            data["count"] += 1
            fh.seek(0)
            fh.truncate()
            json.dump(data, fh)
            fh.flush()
            return data
        finally:
            fcntl.flock(fh.fileno(), fcntl.LOCK_UN)


def check_disk_space(path: str = "/tmp") -> float:
    os.makedirs(path, exist_ok=True)
    usage = shutil.disk_usage(path)
    if usage.free < MIN_FREE_DISK_BYTES:
        raise SafetyLimitError(
            code="SYSTEM_BUSY",
            message="SYSTEM_BUSY: Temporary disk limit reached.",
            status_code=503,
        )
    return round(usage.free / (1024**3), 2)


def get_active_fargate_task_count(ecs_client: Any, cluster_name: str) -> int:
    if not cluster_name:
        return 0
    running = ecs_client.list_tasks(cluster=cluster_name, desiredStatus="RUNNING").get(
        "taskArns", []
    )
    pending = ecs_client.list_tasks(cluster=cluster_name, desiredStatus="PENDING").get(
        "taskArns", []
    )
    return len(set(running) | set(pending))


def check_concurrency_cap(ecs_client: Any, cluster_name: str) -> int:
    active_count = get_active_fargate_task_count(ecs_client, cluster_name)
    if active_count >= MAX_CONCURRENT_FARGATE_TASKS:
        raise SafetyLimitError(
            code="SYSTEM_BUSY",
            message=(
                "SYSTEM_BUSY: Maximum 3 concurrent Fargate jobs running. "
                "Please wait a moment and try again."
            ),
            status_code=429,
        )
    return active_count


def enforce_all_guards(ecs_client: Any, cluster_name: str) -> Dict[str, Any]:
    usage = check_monthly_cap()
    free_gb = check_disk_space("/tmp")
    active_tasks = check_concurrency_cap(ecs_client, cluster_name)
    return {
        "month": usage["month"],
        "monthly_jobs": usage["count"],
        "max_monthly_jobs": get_max_monthly_jobs(),
        "tmp_free_gb": free_gb,
        "active_fargate_tasks": active_tasks,
        "max_concurrent_tasks": MAX_CONCURRENT_FARGATE_TASKS,
    }


def get_guard_snapshot(ecs_client: Any | None, cluster_name: str) -> Dict[str, Any]:
    usage = get_monthly_job_count()
    free_gb = round(shutil.disk_usage("/tmp").free / (1024**3), 2)
    active_tasks = 0
    ecs_error = None
    if ecs_client and cluster_name:
        try:
            active_tasks = get_active_fargate_task_count(ecs_client, cluster_name)
        except Exception as exc:
            ecs_error = str(exc)

    return {
        "month": usage["month"],
        "monthly_jobs": usage["count"],
        "max_monthly_jobs": get_max_monthly_jobs(),
        "tmp_free_gb": free_gb,
        "min_required_free_gb": 5.0,
        "active_fargate_tasks": active_tasks,
        "max_concurrent_tasks": MAX_CONCURRENT_FARGATE_TASKS,
        "ecs_check_error": ecs_error,
    }
