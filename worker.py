"""
AWS ECS Fargate Worker (ARM64 / Graviton, 2 vCPU, 4 GB RAM).
Optimized for rapid, low-cost Shorts generation inside ephemeral /tmp/{job_id}/:
  - Immediate uvicorn health binding (Whisper 'base' preloaded concurrently during download)
  - Single-pass yt-dlp + deno EJS solver + concurrent fragments + free VTT subtitle capture
  - Two-stage transcription for videos > 120s (zero Amazon Transcribe):
      1) Instant YouTube VTT cue parsing OR time-bounded 'tiny' hook scan
      2) Segment-only audio extraction & 'base' (word_timestamps=True) strictly on selected 30-59s clips
  - Amazon Bedrock (amazon.nova-lite-v1:0) with strict call-count guard -> free local fallback
  - Parallel 2-worker FFmpeg 9:16 (-preset ultrafast) rendering + styled .ass captions
  - Real-time per-job CostTracker & hard per-Short ceiling watchdog (independent of delayed AWS billing)
  - Reduced 240s auto-delete + 75s post-ZIP early exit & instant cleanup

Zero S3, zero Amazon Transcribe, zero external storage.
"""

from __future__ import annotations

import base64
import concurrent.futures
import gc
import glob
import gzip
import hmac
import html
import json
import logging
import os
import re
import shutil
import signal
import subprocess
import threading
import time
import zipfile
from typing import Any, Dict, List, Optional, Set, Tuple
from urllib.parse import parse_qs, urlparse

import boto3
import uvicorn
from botocore.config import Config as BotoConfig
from botocore.exceptions import ClientError
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from starlette.background import BackgroundTask

from safety_guard import check_disk_space

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [WORKER] %(levelname)s %(message)s",
)
logger = logging.getLogger("clipforge.worker")

# Measured ap-southeast-2 (Sydney) pricing from live AWS Cost Explorer:
# - ECS Fargate ARM64 vCPU: $0.03885 / vCPU-hr * 2 = $0.07770 / hr
# - ECS Fargate ARM64 RAM:  $0.00426 / GB-hr * 4   = $0.01704 / hr
# - VPC Public IPv4 InUse:  $0.00500 / hr
FARGATE_VCPU_HOURLY_USD = 2.0 * 0.03885
FARGATE_MEM_HOURLY_USD = 4.0 * 0.00426
PUBLIC_IPV4_HOURLY_USD = 0.00500
FARGATE_TOTAL_HOURLY_USD = FARGATE_VCPU_HOURLY_USD + FARGATE_MEM_HOURLY_USD + PUBLIC_IPV4_HOURLY_USD
FARGATE_TOTAL_PER_SEC_USD = FARGATE_TOTAL_HOURLY_USD / 3600.0

# Amazon Bedrock Nova Lite pricing (ap-southeast-2) & cross-region egress (APS2 -> Render USW2)
NOVA_LITE_INPUT_PER_1K_USD = 0.00006
NOVA_LITE_OUTPUT_PER_1K_USD = 0.00024
EGRESS_PER_GB_USD = 0.098

def _parse_max_duration_sec() -> int:
    raw = os.environ.get("MAX_VIDEO_DURATION_SEC", "1800").strip()
    try:
        val = int(float(raw))
    except ValueError:
        return 1800
    if val in (1800, 3600, 7200, 10800):
        return val
    return max(1800, min(10800, val))


def _format_duration_limit_label(limit_sec: int) -> str:
    if limit_sec >= 10800:
        return "3 hours"
    if limit_sec >= 7200:
        return "2 hours"
    if limit_sec >= 3600:
        return "60 minutes"
    return "30 minutes"


MAX_VIDEO_DURATION_SEC = _parse_max_duration_sec()
MAX_VIDEO_DURATION_LABEL = _format_duration_limit_label(MAX_VIDEO_DURATION_SEC)
SHORT_SINGLE_PASS_LIMIT_SEC = 120.0
HARD_DISCOVERY_BUDGET_SEC = (
    50.0 if MAX_VIDEO_DURATION_SEC >= 10800 else
    42.0 if MAX_VIDEO_DURATION_SEC >= 7200 else
    32.0 if MAX_VIDEO_DURATION_SEC >= 3600 else
    24.0
)
MAX_DISCOVERY_SAFETY_SEC = HARD_DISCOVERY_BUDGET_SEC + 14.0
MAX_ACTIVE_PROCESSING_SEC = (
    1380.0 if MAX_VIDEO_DURATION_SEC >= 10800 else
    1080.0 if MAX_VIDEO_DURATION_SEC >= 7200 else
    780.0 if MAX_VIDEO_DURATION_SEC >= 3600 else
    480.0
)
YT_DLP_TIMEOUT_SEC = (
    960 if MAX_VIDEO_DURATION_SEC >= 10800 else
    720 if MAX_VIDEO_DURATION_SEC >= 7200 else
    480 if MAX_VIDEO_DURATION_SEC >= 3600 else
    300
)
MAX_BEDROCK_CALLS_PER_JOB = 2
MIN_SPEECH_WORDS = 30
TARGET_SHORT_DURATION_SEC = 60.0
MIN_SHORT_DURATION_SEC = 50.0
MAX_SHORT_DURATION_SEC = 63.0

try:
    POST_READY_RETENTION_SECONDS = max(
        30, min(3600, int(os.environ.get("POST_READY_RETENTION_SECONDS", "300").strip() or "300"))
    )
except ValueError:
    POST_READY_RETENTION_SECONDS = 300

SELF_DESTRUCT_SECONDS = POST_READY_RETENTION_SECONDS  # Central 5-minute temporary post-ready retention cap
COOKIES_PATH = "/tmp/cookies.txt"
ALLOWED_YT_HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"}

VERIFIED_SUBTITLE_FONTS = {
    "DejaVu Sans",
    "Liberation Sans",
    "Liberation Sans Narrow",
    "Liberation Serif",
    "DejaVu Serif",
    "JetBrains Mono",
    "Bebas Neue",
    "Anton",
    "Poppins",
    "Barlow Condensed",
    "Archivo Black",
    "Bangers",
}
ARABIC_SUBTITLE_FONT = "Noto Sans Arabic"
TELUGU_SUBTITLE_FONT = "Noto Sans Telugu"
MALAYALAM_SUBTITLE_FONT = "Noto Sans Malayalam"
TAMIL_SUBTITLE_FONT = "Noto Sans Tamil"
KANNADA_SUBTITLE_FONT = "Noto Sans Kannada"
BENGALI_SUBTITLE_FONT = "Noto Sans Bengali"
GUJARATI_SUBTITLE_FONT = "Noto Sans Gujarati"
GURMUKHI_SUBTITLE_FONT = "Noto Sans Gurmukhi"
ORIYA_SUBTITLE_FONT = "Noto Sans Oriya"
DEVANAGARI_SUBTITLE_FONT = "Noto Sans Devanagari"
SINHALA_SUBTITLE_FONT = "Noto Sans Sinhala"
THAI_SUBTITLE_FONT = "Noto Sans Thai"
HEBREW_SUBTITLE_FONT = "Noto Sans Hebrew"
FALLBACK_MULTILINGUAL_FONT = "Noto Sans"

SUBTITLE_FONT = (
    os.environ.get("SUBTITLE_FONT", "Bebas Neue").strip()
    if os.environ.get("SUBTITLE_FONT", "Bebas Neue").strip() in VERIFIED_SUBTITLE_FONTS
    else "Bebas Neue"
)
SUBTITLE_COLOR = os.environ.get("SUBTITLE_COLOR", "#FFFFFF").strip()
SUBTITLE_OUTLINE_COLOR = os.environ.get("SUBTITLE_OUTLINE_COLOR", "#000000").strip()
SUBTITLE_POSITION = os.environ.get("SUBTITLE_POSITION", "bottom").strip().lower()
if SUBTITLE_POSITION not in {"top", "middle", "bottom"}:
    SUBTITLE_POSITION = "bottom"
SUBTITLE_SIZE = os.environ.get("SUBTITLE_SIZE", "standard").strip().lower()
if SUBTITLE_SIZE not in {"compact", "standard", "large"}:
    SUBTITLE_SIZE = "standard"
SUBTITLE_BG_BOX = os.environ.get("SUBTITLE_BG_BOX", "0").strip() == "1"
SUBJECT_TRACKING = os.environ.get("SUBJECT_TRACKING", "1").strip() != "0"

JOB_START_TS = time.monotonic()

JOB_ID = os.environ.get("JOB_ID", "").strip()
JOB_TOKEN = os.environ.get("JOB_TOKEN", "").strip()
INPUT_MODE = os.environ.get("INPUT_MODE", "youtube").strip().lower()
YOUTUBE_URL = os.environ.get("YOUTUBE_URL", "").strip()
AWS_REGION = os.environ.get("AWS_REGION", "ap-southeast-2").strip()
YT_COOKIES_B64 = os.environ.get("YT_COOKIES_B64", "").strip()
YT_COOKIES_GZ_B64 = os.environ.get("YT_COOKIES_GZ_B64", "").strip()
WAIT_FOR_COOKIES = os.environ.get("WAIT_FOR_COOKIES", "").strip() == "1"
WHISPER_MODEL_DIR = os.environ.get("WHISPER_MODEL_DIR", "/opt/whisper-models").strip()
WHISPER_MODEL_SIZE = os.environ.get("WHISPER_MODEL_SIZE", "base").strip()

try:
    REQUESTED_SHORTS = max(1, min(5, int(os.environ.get("REQUESTED_SHORTS", "5").strip() or "5")))
except ValueError:
    REQUESTED_SHORTS = 5


def _parse_positive_float(name: str, default_val: float) -> float:
    raw = os.environ.get(name, "").strip()
    if not raw:
        return default_val
    try:
        parsed = float(raw)
        return parsed if parsed > 0 else default_val
    except ValueError:
        return default_val


_default_min_ceiling = (
    0.085 if MAX_VIDEO_DURATION_SEC >= 10800 else
    0.065 if MAX_VIDEO_DURATION_SEC >= 7200 else
    0.045 if MAX_VIDEO_DURATION_SEC >= 3600 else
    0.025
)
MAX_COST_PER_SHORT_USD = _parse_positive_float("MAX_COST_PER_SHORT_USD", 0.012)
MIN_JOB_COST_CEILING_USD = _parse_positive_float("MIN_JOB_COST_CEILING_USD", _default_min_ceiling)
BASE_JOB_CEILING_USD = round(max(MIN_JOB_COST_CEILING_USD, REQUESTED_SHORTS * MAX_COST_PER_SHORT_USD), 6)

# Optional strict test override: can ONLY lower ceiling below BASE_JOB_CEILING_USD (never raise spend)
_override_raw = os.environ.get("COST_CEILING_OVERRIDE_USD", "").strip()
if _override_raw:
    try:
        _ov = float(_override_raw)
        JOB_COST_CEILING_USD = round(min(BASE_JOB_CEILING_USD, max(0.00001, _ov)), 6)
    except ValueError:
        JOB_COST_CEILING_USD = BASE_JOB_CEILING_USD
else:
    JOB_COST_CEILING_USD = BASE_JOB_CEILING_USD

SIMULATE_OVER_BUDGET_STAGE = os.environ.get("SIMULATE_OVER_BUDGET_STAGE", "").strip().lower()

if not re.fullmatch(r"[a-f0-9-]{36}", JOB_ID):
    raise RuntimeError("Invalid or missing JOB_ID UUID.")
if len(JOB_TOKEN) < 16:
    raise RuntimeError("Invalid or missing JOB_TOKEN.")

TMP_ROOT = os.path.realpath("/tmp")
JOB_DIR = os.path.realpath(os.path.join(TMP_ROOT, JOB_ID))
if not JOB_DIR.startswith(TMP_ROOT + os.sep):
    raise RuntimeError("JOB_DIR escapes /tmp boundary.")
os.makedirs(JOB_DIR, exist_ok=True)

state_lock = threading.Lock()
subproc_lock = threading.Lock()
active_subprocesses: Set[subprocess.Popen[Any]] = set()
cancelled_event = threading.Event()
upload_ready_event = threading.Event()
cookies_ready_event = threading.Event()
streamed_cookies_b64: Optional[str] = None
active_downloads = 0
self_destruct_deadline: Optional[float] = None
worker_startup_sec: float = 0.0

# Whisper preloader state (loads 'base' in background while video downloads)
whisper_lock = threading.Lock()
preloaded_whisper_model: Any = None
whisper_preload_error: Optional[str] = None
whisper_preload_done = threading.Event()


class CostGuardTriggeredError(Exception):
    """Raised immediately when real-time job cost or anomaly limits exceed configured thresholds."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


class CostTracker:
    """Thread-safe real-time resource & cost accounting independent of delayed AWS billing."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.bedrock_calls = 0
        self.bedrock_input_tokens = 0
        self.bedrock_output_tokens = 0
        self.bedrock_model_id = "none"
        self.bedrock_fallback_reason: Optional[str] = None
        self.whisper_calls = 0
        self.discovery_passes = 0
        self.egress_est_bytes = 0
        self.generated_shorts = 0
        self.guard_triggered = False
        self.guard_reason: Optional[str] = None
        self.cleanup_completed = False

    def record_bedrock(
        self,
        calls: int,
        in_tokens: int,
        out_tokens: int,
        model_id: str,
        fallback_reason: Optional[str] = None,
    ) -> None:
        with self._lock:
            self.bedrock_calls += calls
            self.bedrock_input_tokens += max(0, in_tokens)
            self.bedrock_output_tokens += max(0, out_tokens)
            self.bedrock_model_id = model_id
            self.bedrock_fallback_reason = fallback_reason

    def record_whisper(self, is_discovery: bool = False) -> None:
        with self._lock:
            self.whisper_calls += 1
            if is_discovery:
                self.discovery_passes += 1

    def record_generated_clip(self, size_bytes: int) -> None:
        with self._lock:
            self.generated_shorts += 1
            self.egress_est_bytes += max(0, size_bytes)

    def mark_cleanup_completed(self) -> None:
        with self._lock:
            self.cleanup_completed = True

    def trigger(self, reason: str) -> None:
        with self._lock:
            if not self.guard_triggered:
                self.guard_triggered = True
                self.guard_reason = reason

    def snapshot(self) -> Dict[str, Any]:
        with self._lock:
            runtime_sec = max(0.0, time.monotonic() - JOB_START_TS)
            vcpu_usd = (runtime_sec / 3600.0) * FARGATE_VCPU_HOURLY_USD
            mem_usd = (runtime_sec / 3600.0) * FARGATE_MEM_HOURLY_USD
            ip_usd = (runtime_sec / 3600.0) * PUBLIC_IPV4_HOURLY_USD
            fargate_usd = vcpu_usd + mem_usd + ip_usd
            bedrock_usd = (
                (self.bedrock_input_tokens / 1000.0) * NOVA_LITE_INPUT_PER_1K_USD
                + (self.bedrock_output_tokens / 1000.0) * NOVA_LITE_OUTPUT_PER_1K_USD
            )
            egress_usd = (self.egress_est_bytes / (1024.0 ** 3)) * EGRESS_PER_GB_USD
            total_usd = fargate_usd + bedrock_usd + egress_usd
            per_short = (
                round(total_usd / self.generated_shorts, 6) if self.generated_shorts > 0 else None
            )
            return {
                "requested_shorts": REQUESTED_SHORTS,
                "generated_shorts": self.generated_shorts,
                "worker_startup_sec": round(worker_startup_sec, 2),
                "processing_duration_sec": round(runtime_sec, 2),
                "fargate_runtime_sec": round(runtime_sec, 2),
                "fargate_vcpu_usd": round(vcpu_usd, 6),
                "fargate_memory_usd": round(mem_usd, 6),
                "public_ipv4_usd": round(ip_usd, 6),
                "fargate_usd": round(fargate_usd, 6),
                "bedrock_model_id": self.bedrock_model_id,
                "bedrock_calls": self.bedrock_calls,
                "bedrock_input_tokens": self.bedrock_input_tokens,
                "bedrock_output_tokens": self.bedrock_output_tokens,
                "bedrock_usd": round(bedrock_usd, 6),
                "bedrock_fallback_reason": self.bedrock_fallback_reason,
                "whisper_calls": self.whisper_calls,
                "egress_est_bytes": self.egress_est_bytes,
                "egress_est_usd": round(egress_usd, 6),
                "total_usd": round(total_usd, 6),
                "cost_ceiling_usd": JOB_COST_CEILING_USD,
                "per_short_ceiling_usd": MAX_COST_PER_SHORT_USD,
                "cost_per_generated_short_usd": per_short,
                "cost_guard_triggered": self.guard_triggered,
                "cost_guard_reason": self.guard_reason,
                "cleanup_completed": self.cleanup_completed,
                "target_cap_usd": JOB_COST_CEILING_USD,
                "within_target": total_usd <= JOB_COST_CEILING_USD,
            }

    def check_limits(self, checkpoint: str) -> None:
        snap = self.snapshot()
        if SIMULATE_OVER_BUDGET_STAGE == checkpoint:
            reason = f"Simulated over-budget cost guard triggered at checkpoint '{checkpoint}'"
            self.trigger(reason)
            raise CostGuardTriggeredError(reason)
        if snap["bedrock_calls"] > MAX_BEDROCK_CALLS_PER_JOB:
            reason = f"Abnormal Bedrock call count ({snap['bedrock_calls']} > {MAX_BEDROCK_CALLS_PER_JOB})"
            self.trigger(reason)
            raise CostGuardTriggeredError(reason)
        if snap["discovery_passes"] if "discovery_passes" in snap else self.discovery_passes > 1:
            reason = f"Duplicate discovery Whisper pass blocked at {checkpoint}"
            self.trigger(reason)
            raise CostGuardTriggeredError(reason)
        if snap["processing_duration_sec"] > MAX_ACTIVE_PROCESSING_SEC:
            reason = (
                f"Processing duration {snap['processing_duration_sec']:.1f}s exceeded "
                f"safety cap {MAX_ACTIVE_PROCESSING_SEC:.0f}s at {checkpoint}"
            )
            self.trigger(reason)
            raise CostGuardTriggeredError(reason)
        if snap["total_usd"] > JOB_COST_CEILING_USD:
            reason = (
                f"Estimated cost ${snap['total_usd']:.6f} exceeded job hard ceiling "
                f"${JOB_COST_CEILING_USD:.6f} at {checkpoint}"
            )
            self.trigger(reason)
            raise CostGuardTriggeredError(reason)


cost_tracker = CostTracker()

job_state: Dict[str, Any] = {
    "job_id": JOB_ID,
    "input_mode": INPUT_MODE,
    "requested_shorts": REQUESTED_SHORTS,
    "generated_shorts": 0,
    "stage": "downloading_video" if INPUT_MODE == "youtube" else "awaiting_upload",
    "message": "Fetching YouTube video stream..." if INPUT_MODE == "youtube" else "Container ready for upload.",
    "duration_sec": None,
    "word_count": None,
    "elapsed_sec": 0.0,
    "clips": [],
    "zip_ready": False,
    "wiped": False,
    "error": None,
    "cost_ceiling_usd": JOB_COST_CEILING_USD,
    "cost_guard_triggered": False,
    "partial_success": False,
    "credits_refund_ratio": 0.0,
    "cost_audit": None,
    "self_destruct_remaining_sec": None,
}

internal_app = FastAPI(title="ClipForge Fargate Worker")


def _require_token(x_job_token: Optional[str]) -> None:
    if not x_job_token or not hmac.compare_digest(x_job_token, JOB_TOKEN):
        raise HTTPException(status_code=403, detail="Forbidden")


def _update_state(**kwargs: Any) -> None:
    with state_lock:
        job_state.update(kwargs)


def cleanup_job_files() -> None:
    try:
        if os.path.exists(JOB_DIR):
            shutil.rmtree(JOB_DIR, ignore_errors=True)
        if os.path.exists(COOKIES_PATH):
            os.remove(COOKIES_PATH)
        cost_tracker.mark_cleanup_completed()
    except OSError as exc:
        logger.warning("Cleanup warning: %s", exc)


def _log_cost_audit(audit: Dict[str, Any], duration_sec: float = 0.0) -> None:
    logger.info(
        "[COST_AUDIT] job=%s requested_shorts=%d generated_shorts=%d startup_sec=%.2f "
        "processing_sec=%.2f fargate_usd=$%.6f ipv4_usd=$%.6f bedrock_calls=%d "
        "bedrock_in=%d bedrock_out=%d bedrock_usd=$%.6f whisper_calls=%d "
        "egress_bytes=%d egress_usd=$%.6f total_usd=$%.6f ceiling_usd=$%.6f "
        "guard_triggered=%s guard_reason=%s cleanup=%s",
        JOB_ID,
        audit["requested_shorts"],
        audit["generated_shorts"],
        audit["worker_startup_sec"],
        audit["processing_duration_sec"],
        audit["fargate_vcpu_usd"] + audit["fargate_memory_usd"],
        audit["public_ipv4_usd"],
        audit["bedrock_calls"],
        audit["bedrock_input_tokens"],
        audit["bedrock_output_tokens"],
        audit["bedrock_usd"],
        audit["whisper_calls"],
        audit["egress_est_bytes"],
        audit["egress_est_usd"],
        audit["total_usd"],
        audit["cost_ceiling_usd"],
        audit["cost_guard_triggered"],
        audit.get("cost_guard_reason") or "none",
        audit["cleanup_completed"],
    )


def _kill_all_active_subprocesses() -> None:
    with subproc_lock:
        procs = list(active_subprocesses)
    for proc in procs:
        try:
            pgid = os.getpgid(proc.pid)
            os.killpg(pgid, signal.SIGTERM)
        except Exception:
            try:
                proc.terminate()
            except Exception:
                pass
    time.sleep(0.25)
    for proc in procs:
        try:
            if proc.poll() is None:
                pgid = os.getpgid(proc.pid)
                os.killpg(pgid, signal.SIGKILL)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass


def _run_tracked_subprocess(
    cmd: List[str], timeout: Optional[float] = None, text: bool = False
) -> subprocess.CompletedProcess[Any]:
    if cancelled_event.is_set():
        raise RuntimeError("Job was cancelled.")
    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=text,
        start_new_session=True,
    )
    with subproc_lock:
        active_subprocesses.add(proc)
    try:
        out, err = proc.communicate(timeout=timeout)
        return subprocess.CompletedProcess(cmd, proc.returncode, out, err)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
        except Exception:
            proc.kill()
        out, err = proc.communicate()
        raise
    finally:
        with subproc_lock:
            active_subprocesses.discard(proc)


def _shutdown_after_delay(delay_sec: float = 0.5, force_hard_limit: bool = False) -> None:
    def _exit() -> None:
        time.sleep(delay_sec)
        if not force_hard_limit:
            wait_start = time.monotonic()
            while time.monotonic() - wait_start < 4.0:
                with state_lock:
                    busy = active_downloads > 0
                if not busy:
                    break
                time.sleep(0.5)
        _kill_all_active_subprocesses()
        cleanup_job_files()
        final_audit = cost_tracker.snapshot()
        _update_state(
            wiped=True,
            stage="wiped",
            zip_ready=False,
            message="Workspace wiped and container stopped.",
            cost_audit=final_audit,
        )
        _log_cost_audit(final_audit)
        logger.info("Job %s wiped cleanly. Shutting down Fargate container.", JOB_ID)
        os._exit(0)

    threading.Thread(target=_exit, daemon=True).start()


def _start_self_destruct_watchdog(seconds: int = POST_READY_RETENTION_SECONDS) -> None:
    global self_destruct_deadline
    with state_lock:
        self_destruct_deadline = time.monotonic() + seconds

    def _watch() -> None:
        while True:
            time.sleep(1.0)
            with state_lock:
                deadline = self_destruct_deadline
                wiped = job_state.get("wiped", False)
            if wiped:
                return
            if deadline is not None and time.monotonic() >= deadline:
                # Absolute hard limit: mark wiped immediately even if downloads/polling are active,
                # allow up to 2s grace for a flushing socket, then terminate subprocesses and exit.
                _update_state(
                    wiped=True,
                    stage="wiped",
                    zip_ready=False,
                    self_destruct_remaining_sec=0,
                    message=f"Temporary {seconds}s retention window expired. Removing output files.",
                )
                grace_start = time.monotonic()
                while time.monotonic() - grace_start < 2.0:
                    with state_lock:
                        busy = active_downloads > 0
                    if not busy:
                        break
                    time.sleep(0.4)
                logger.info(
                    "[RETENTION_EXPIRED] Hard limit (%ss) expired for job %s. Wiping /tmp/%s, stopping subprocesses, and exiting.",
                    seconds,
                    JOB_ID,
                    JOB_ID,
                )
                _kill_all_active_subprocesses()
                cleanup_job_files()
                final_audit = cost_tracker.snapshot()
                _log_cost_audit(final_audit)
                os._exit(0)

    threading.Thread(target=_watch, daemon=True).start()


def _load_whisper_model(size: str) -> Any:
    from faster_whisper import WhisperModel

    return WhisperModel(
        size,
        device="cpu",
        compute_type="int8",
        download_root=WHISPER_MODEL_DIR,
        local_files_only=True,
        cpu_threads=2,
        num_workers=1,
    )


def _start_whisper_preload() -> None:
    def _load() -> None:
        global preloaded_whisper_model, whisper_preload_error
        try:
            model = _load_whisper_model(WHISPER_MODEL_SIZE)
            with whisper_lock:
                preloaded_whisper_model = model
        except Exception as exc:
            whisper_preload_error = str(exc)
            logger.warning("Whisper preload warning: %s", exc)
        finally:
            whisper_preload_done.set()

    threading.Thread(target=_load, daemon=True).start()


def _consume_preloaded_base_model() -> Any:
    global preloaded_whisper_model
    whisper_preload_done.wait(timeout=30)
    with whisper_lock:
        model = preloaded_whisper_model
        preloaded_whisper_model = None
    if model is None:
        model = _load_whisper_model(WHISPER_MODEL_SIZE)
    return model


def _validate_youtube_url(raw_url: str) -> str:
    parsed = urlparse(raw_url.strip())
    if parsed.scheme not in {"http", "https"}:
        raise ValueError("Invalid URL scheme.")
    host = (parsed.hostname or "").lower()
    if host not in ALLOWED_YT_HOSTS:
        raise ValueError("Only youtube.com or youtu.be URLs are allowed.")

    video_id = ""
    if host == "youtu.be":
        video_id = parsed.path.lstrip("/").split("/")[0]
    elif parsed.path.startswith("/shorts/"):
        parts = parsed.path.split("/")
        video_id = parts[2] if len(parts) > 2 else ""
    elif parsed.path.startswith("/embed/"):
        parts = parsed.path.split("/")
        video_id = parts[2] if len(parts) > 2 else ""
    elif parsed.path.startswith("/live/"):
        parts = parsed.path.split("/")
        video_id = parts[2] if len(parts) > 2 else ""
    else:
        video_id = parse_qs(parsed.query).get("v", [""])[0]

    if not re.fullmatch(r"[A-Za-z0-9_-]{11}", video_id):
        raise ValueError("Could not extract a valid 11-character YouTube video ID.")
    return f"https://www.youtube.com/watch?v={video_id}"


def _decode_cookies() -> Optional[str]:
    text: Optional[str] = None
    try:
        if streamed_cookies_b64:
            raw_bytes = base64.b64decode(streamed_cookies_b64, validate=True)
            text = raw_bytes.decode("utf-8")
        elif YT_COOKIES_GZ_B64:
            compressed = base64.b64decode(YT_COOKIES_GZ_B64, validate=True)
            text = gzip.decompress(compressed).decode("utf-8")
        elif YT_COOKIES_B64:
            raw_bytes = base64.b64decode(YT_COOKIES_B64, validate=True)
            text = raw_bytes.decode("utf-8")
    except Exception as exc:
        logger.warning("Failed to decode cookies: %s", exc)
        return None

    if not text:
        return None
    if "# Netscape" not in text and "youtube.com" not in text:
        logger.warning("Decoded cookies do not look like Netscape cookies.txt")
    with open(COOKIES_PATH, "w", encoding="utf-8") as fh:
        fh.write(text)
    os.chmod(COOKIES_PATH, 0o600)
    return COOKIES_PATH


def _probe_duration_ffprobe(media_path: str) -> float:
    out = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            media_path,
        ],
        text=True,
    ).strip()
    return float(out)


def _find_downloaded_vtt() -> Optional[str]:
    candidates = sorted(glob.glob(os.path.join(JOB_DIR, "*.vtt")))
    if not candidates:
        return None
    for path in candidates:
        lower = os.path.basename(path).lower()
        if ".en" in lower:
            return path
    return candidates[0]


def _fetch_youtube_video(canonical_url: str, cookies_file: Optional[str]) -> tuple[str, float]:
    _update_state(stage="downloading_video", message="Downloading stream via fast single-pass yt-dlp...")
    output_mp4 = os.path.join(JOB_DIR, "source.mp4")

    def _run_yt_dlp(extra_client_args: Optional[str] = None) -> subprocess.CompletedProcess[str]:
        cmd = [
            "yt-dlp",
            "--no-playlist",
            "--no-warnings",
            "--concurrent-fragments",
            "4",
            "--match-filter",
            f"duration <= {MAX_VIDEO_DURATION_SEC}",
            "-f",
            "bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/bestvideo[width<=720][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=720]+bestaudio/bestvideo[width<=720]+bestaudio/best[height<=720]/best",
            "--merge-output-format",
            "mp4",
            "-o",
            output_mp4,
        ]
        if extra_client_args:
            cmd.extend(["--extractor-args", extra_client_args])
        if cookies_file and os.path.exists(cookies_file):
            cmd.extend(["--cookies", cookies_file])
        cmd.append(canonical_url)
        return _run_tracked_subprocess(cmd, timeout=YT_DLP_TIMEOUT_SEC, text=True)

    def _has_valid_video(path: str) -> bool:
        if not os.path.exists(path) or os.path.getsize(path) < 10240:
            return False
        try:
            return _probe_duration_ffprobe(path) > 0.5
        except Exception:
            return False

    dl_proc = _run_yt_dlp()
    combined_out = f"{dl_proc.stdout or ''}\n{dl_proc.stderr or ''}"

    if not os.path.exists(output_mp4) and "does not pass filter" in combined_out.lower():
        raise ValueError(f"Please upload a video {MAX_VIDEO_DURATION_LABEL} or shorter.")

    if not _has_valid_video(output_mp4):
        cost_tracker.check_limits("yt_dlp_retry")
        logger.warning("Primary yt-dlp attempt failed (%s); retrying with android/tv client.", combined_out[:220])
        dl_proc = _run_yt_dlp("youtube:player_client=android,tv,web_safari")
        combined_out = f"{dl_proc.stdout or ''}\n{dl_proc.stderr or ''}"
        if not os.path.exists(output_mp4) and "does not pass filter" in combined_out.lower():
            raise ValueError(f"Please upload a video {MAX_VIDEO_DURATION_LABEL} or shorter.")

    if not _has_valid_video(output_mp4):
        err = (dl_proc.stderr or dl_proc.stdout or "yt-dlp download failed").strip()
        raise RuntimeError(f"YouTube fetch error: {err[:300]}")

    actual_duration = _probe_duration_ffprobe(output_mp4)
    if actual_duration > MAX_VIDEO_DURATION_SEC:
        raise ValueError(f"Please upload a video {MAX_VIDEO_DURATION_LABEL} or shorter.")
    _update_state(duration_sec=actual_duration)
    return output_mp4, actual_duration


def _try_fetch_vtt(canonical_url: str, cookies_file: Optional[str]) -> Optional[str]:
    """Best-effort fast free subtitle check across English/Hindi auto/manual tracks."""
    try:
        sub_tmpl = os.path.join(JOB_DIR, "subs.%(ext)s")
        cmd = [
            "yt-dlp",
            "--no-playlist",
            "--no-warnings",
            "--skip-download",
            "--write-subs",
            "--write-auto-subs",
            "--sub-langs",
            "en,en-orig,en-US,hi,hi-orig",
            "--sub-format",
            "vtt",
            "-o",
            sub_tmpl,
        ]
        if cookies_file and os.path.exists(cookies_file):
            cmd.extend(["--cookies", cookies_file])
        cmd.append(canonical_url)
        subprocess.run(cmd, capture_output=True, text=True, check=False, timeout=12)
        return _find_downloaded_vtt()
    except Exception:
        return None


def _vtt_ts_to_sec(raw_ts: str) -> float:
    parts = raw_ts.strip().replace(",", ".").split(":")
    if len(parts) == 3:
        h, m, s = parts
        return int(h) * 3600 + int(m) * 60 + float(s)
    if len(parts) == 2:
        m, s = parts
        return int(m) * 60 + float(s)
    return float(parts[0])


def _parse_vtt_words(vtt_path: str) -> List[Dict[str, Any]]:
    words: List[Dict[str, Any]] = []
    if not vtt_path or not os.path.exists(vtt_path):
        return words

    with open(vtt_path, "r", encoding="utf-8", errors="ignore") as fh:
        raw_text = fh.read()

    ts_re = re.compile(
        r"(\d{1,2}:)?\d{2}:\d{2}[.,]\d{3}\s*-->\s*(\d{1,2}:)?\d{2}:\d{2}[.,]\d{3}"
    )
    time_extract_re = re.compile(
        r"((?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3})\s*-->\s*((?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3})"
    )
    tag_re = re.compile(r"<[^>]+>")

    blocks = re.split(r"\r?\n\r?\n+", raw_text.strip())
    last_clean_line = ""

    for block in blocks:
        lines = [ln.strip() for ln in block.splitlines() if ln.strip()]
        if not lines:
            continue
        ts_line_idx = -1
        for i, ln in enumerate(lines):
            if ts_re.search(ln):
                ts_line_idx = i
                break
        if ts_line_idx == -1:
            continue

        match = time_extract_re.search(lines[ts_line_idx])
        if not match:
            continue
        c_start = _vtt_ts_to_sec(match.group(1))
        c_end = max(c_start + 0.15, _vtt_ts_to_sec(match.group(2)))

        body_lines = []
        for ln in lines[ts_line_idx + 1 :]:
            cleaned = html.unescape(tag_re.sub("", ln)).strip()
            cleaned = re.sub(r"\s+", " ", cleaned)
            if not cleaned:
                continue
            if cleaned == last_clean_line:
                continue
            body_lines.append(cleaned)

        phrase = " ".join(body_lines).strip()
        if not phrase:
            continue
        last_clean_line = body_lines[-1]

        tokens = phrase.split()
        span = max(0.2, c_end - c_start)
        step = span / max(1, len(tokens))
        for idx, token in enumerate(tokens):
            words.append(
                {
                    "word": token,
                    "start": round(c_start + idx * step, 3),
                    "end": round(c_start + (idx + 1) * step, 3),
                }
            )
    return words


def _extract_audio_wav(
    video_path: str,
    audio_wav: str,
    start_sec: Optional[float] = None,
    duration_sec: Optional[float] = None,
) -> None:
    cmd = ["ffmpeg", "-y"]
    if start_sec is not None:
        cmd.extend(["-ss", f"{max(0.0, start_sec):.2f}"])
    cmd.extend(["-i", video_path])
    if duration_sec is not None:
        cmd.extend(["-t", f"{max(0.5, duration_sec):.2f}"])
    cmd.extend(
        [
            "-vn",
            "-ac",
            "1",
            "-ar",
            "16000",
            "-c:a",
            "pcm_s16le",
            "-threads",
            "2",
            audio_wav,
        ]
    )
    proc = _run_tracked_subprocess(cmd, text=True)
    if proc.returncode != 0:
        raise RuntimeError(f"FFmpeg audio extract error: {(proc.stderr or '')[-240:]}")


def _segments_to_words(segments: Any, offset_sec: float = 0.0) -> List[Dict[str, Any]]:
    words: List[Dict[str, Any]] = []
    for seg in segments:
        if getattr(seg, "words", None):
            for w in seg.words:
                token = (w.word or "").strip()
                if token:
                    words.append(
                        {
                            "word": token,
                            "start": round(float(w.start) + offset_sec, 3),
                            "end": round(float(w.end) + offset_sec, 3),
                        }
                    )
        else:
            text = (getattr(seg, "text", "") or "").strip()
            if text:
                parts = text.split()
                s_t = float(seg.start) + offset_sec
                e_t = max(s_t + 0.2, float(seg.end) + offset_sec)
                step = (e_t - s_t) / max(1, len(parts))
                for idx, token in enumerate(parts):
                    words.append(
                        {
                            "word": token,
                            "start": round(s_t + idx * step, 3),
                            "end": round(s_t + (idx + 1) * step, 3),
                        }
                    )
    return words


_DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
_TELUGU_RE = re.compile(r"[\u0C00-\u0C7F]")
_MALAYALAM_RE = re.compile(r"[\u0D00-\u0D7F]")
_TAMIL_RE = re.compile(r"[\u0B80-\u0BFF]")
_KANNADA_RE = re.compile(r"[\u0C80-\u0CFF]")
_BENGALI_RE = re.compile(r"[\u0980-\u09FF]")
_GUJARATI_RE = re.compile(r"[\u0A80-\u0AFF]")
_GURMUKHI_RE = re.compile(r"[\u0A00-\u0A7F]")
_ORIYA_RE = re.compile(r"[\u0B00-\u0B7F]")
_SINHALA_RE = re.compile(r"[\u0D80-\u0DFF]")
_THAI_RE = re.compile(r"[\u0E00-\u0E7F]")
_HEBREW_RE = re.compile(r"[\u0590-\u05FF]")
_PERSO_ARABIC_RE = re.compile(r"[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]")
_LATIN_ALPHA_RE = re.compile(r"[A-Za-z]")
_SCRIPT_SPECS: List[Tuple[str, re.Pattern[str], str, bool]] = [
    ("perso_arabic", _PERSO_ARABIC_RE, ARABIC_SUBTITLE_FONT, True),
    ("hebrew", _HEBREW_RE, HEBREW_SUBTITLE_FONT, True),
    ("telugu", _TELUGU_RE, TELUGU_SUBTITLE_FONT, False),
    ("malayalam", _MALAYALAM_RE, MALAYALAM_SUBTITLE_FONT, False),
    ("tamil", _TAMIL_RE, TAMIL_SUBTITLE_FONT, False),
    ("kannada", _KANNADA_RE, KANNADA_SUBTITLE_FONT, False),
    ("bengali", _BENGALI_RE, BENGALI_SUBTITLE_FONT, False),
    ("gujarati", _GUJARATI_RE, GUJARATI_SUBTITLE_FONT, False),
    ("gurmukhi", _GURMUKHI_RE, GURMUKHI_SUBTITLE_FONT, False),
    ("oriya", _ORIYA_RE, ORIYA_SUBTITLE_FONT, False),
    ("devanagari", _DEVANAGARI_RE, DEVANAGARI_SUBTITLE_FONT, False),
    ("sinhala", _SINHALA_RE, SINHALA_SUBTITLE_FONT, False),
    ("thai", _THAI_RE, THAI_SUBTITLE_FONT, False),
]
_SCRIPT_TO_LANG: Dict[str, str] = {
    "telugu": "te",
    "malayalam": "ml",
    "tamil": "ta",
    "kannada": "kn",
    "bengali": "bn",
    "gujarati": "gu",
    "gurmukhi": "pa",
    "oriya": "or",
    "sinhala": "si",
    "thai": "th",
    "hebrew": "he",
}
_SCRIPT_TO_FONT: Dict[str, str] = {name: font for name, _, font, _ in _SCRIPT_SPECS}
_RTL_SCRIPTS = {name for name, _, _, is_rtl in _SCRIPT_SPECS if is_rtl}
_URDU_EXCLUSIVE_CHARS = set("ٹڈڑپچژگککہںھ۔ے")
_ARABIC_EXCLUSIVE_CHARS = set("ةىيك")
_URDU_LEXICAL_TOKENS = {
    "میں", "ہے", "ہیں", "نہیں", "کیا", "اور", "کا", "کی", "کے", "کو", "سے", "یہ", "وہ",
    "بھی", "تو", "تھا", "تھی", "تھے", "کر", "کرنا", "کرو", "رہا", "رہی", "رہے", "ہو",
    "ہوگا", "ہوگی", "اچھا", "بہت", "یار", "بھائی", "ہم", "تم", "آپ", "میرا", "میری",
    "میرے", "اپنا", "اپنے", "اپنی", "والا", "والی", "والے", "لیکن", "اگر", "کیونکہ", "ابھی",
    "آج", "کل", "سب", "کچھ", "کوئی", "لوگ", "بات", "کام", "وقت", "ویڈیو", "یوٹیوب", "گے",
}
_ARABIC_LEXICAL_TOKENS = {
    "في", "من", "على", "هذا", "هذه", "التي", "الذي", "إن", "أن", "كان", "ليس", "مع",
    "عن", "إلى", "هو", "هي", "نحن", "أنت", "هم", "كما", "لكن", "أو", "كل", "بعد",
    "قبل", "بين", "جداً", "كيف", "لماذا", "ماذا", "هنا", "هناك", "الآن", "اليوم",
}

_DEVANAGARI_VOCAB: Dict[str, str] = {
    "मैं": "main", "हूँ": "hoon", "हूं": "hoon", "है": "hai", "हैं": "hain", "हो": "ho",
    "नहीं": "nahi", "ना": "na", "क्या": "kya", "क्यों": "kyun", "कैसे": "kaise",
    "कब": "kab", "कहाँ": "kahan", "कहां": "kahan", "कौन": "kaun", "किस": "kis",
    "और": "aur", "लेकिन": "lekin", "मगर": "magar", "अगर": "agar", "क्योंकि": "kyunki",
    "इसलिए": "isliye", "तो": "toh", "भी": "bhi", "ही": "hi", "था": "tha", "थी": "thi",
    "थे": "the", "होगा": "hoga", "होगी": "hogi", "होंगे": "honge", "करना": "karna",
    "करते": "karte", "करता": "karta", "करती": "karti", "करो": "karo", "कर": "kar",
    "किया": "kiya", "रहा": "raha", "रही": "rahi", "रहे": "rahe", "सकता": "sakta",
    "सकते": "sakte", "सकती": "sakti", "चाहिए": "chahiye", "अच्छा": "accha",
    "अच्छे": "acche", "अच्छी": "acchi", "बहुत": "bahut", "ज़्यादा": "zyada",
    "ज्यादा": "zyada", "थोड़ा": "thoda", "अभी": "abhi", "आज": "aaj", "कल": "kal",
    "सब": "sab", "सभी": "sabhi", "कुछ": "kuch", "कोई": "koi", "लोग": "log",
    "दोस्त": "dost", "दोस्तों": "dosto", "भाई": "bhai", "यार": "yaar", "सर": "sir",
    "गाइज़": "guys", "ये": "ye", "यह": "yeh", "वो": "wo", "वह": "woh", "इस": "is",
    "उस": "us", "यहाँ": "yahan", "यहां": "yahan", "वहाँ": "wahan", "वहां": "wahan",
    "हम": "hum", "तुम": "tum", "आप": "aap", "मेरा": "mera", "मेरी": "meri",
    "मेरे": "mere", "तेरा": "tera", "उनका": "unka", "हमारा": "hamara", "अपना": "apna",
    "अपने": "apne", "अपनी": "apni", "का": "ka", "की": "ki", "के": "ke", "को": "ko",
    "से": "se", "पर": "par", "में": "mein", "तक": "tak", "वाला": "wala",
    "वाली": "wali", "वाले": "wale", "साथ": "saath", "बात": "baat", "समय": "samay",
    "काम": "kaam", "पैसा": "paisa", "पैसे": "paise", "जिंदगी": "zindagi",
    "ज़िंदगी": "zindagi", "दुनिया": "duniya", "समझ": "samajh", "देखो": "dekho",
    "सुनो": "suno", "बताओ": "batao", "पता": "pata", "मतलब": "matlab",
    "शुरू": "shuru", "खत्म": "khatam", "पहले": "pehle", "बाद": "baad",
    "अंदर": "andar", "बाहर": "bahar", "ऊपर": "oopar", "नीचे": "neeche",
    "सही": "sahi", "गलत": "galat", "मुश्किल": "mushkil", "आसान": "aasan",
    "जरूरी": "zaroori", "ज़रूरी": "zaroori", "कहानी": "kahani", "तरीका": "tareeka",
    "फायदा": "faida", "नुकसान": "nuksan", "दिल": "dil", "दिमाग": "dimag",
    "घर": "ghar", "नाम": "naam", "जवाब": "jawab", "सवाल": "sawal", "खुश": "khush",
    "भारत": "bharat", "इंडिया": "India", "नमस्ते": "namaste", "धन्यवाद": "dhanyawad",
    "शुक्रिया": "shukriya", "वीडियो": "video", "यूट्यूब": "YouTube", "शॉर्ट्स": "Shorts",
    "चैनल": "channel", "सब्सक्राइब": "subscribe", "लाइक": "like", "कमेंट": "comment",
    "शेयर": "share", "फॉलो": "follow", "मोबाइल": "mobile", "फोन": "phone",
    "इंटरनेट": "internet", "ऑनलाइन": "online", "बिज़नेस": "business",
    "बिजनेस": "business", "मार्केटिंग": "marketing", "प्रॉब्लम": "problem",
    "सक्सेस": "success", "करियर": "career", "स्टूडेंट": "student",
    "इम्पोर्टेन्ट": "important", "एक्चुअली": "actually", "बेसिकली": "basically",
    "फाइनली": "finally", "स्पेशल": "special", "फैमिली": "family", "फ्रेंड": "friend",
    "मनी": "money", "टाइम": "time", "लाइफ": "life", "वर्क": "work", "गेम": "game",
    "गेमिंग": "gaming", "प्ले": "play", "स्टार्ट": "start", "स्टॉप": "stop",
    "चेक": "check", "सपोर्ट": "support", "अपडेट": "update", "सिस्टम": "system",
    "प्रोजेक्ट": "project", "क्वालिटी": "quality", "लेवल": "level", "टीम": "team",
    "प्लेटफॉर्म": "platform", "कंटेंट": "content", "क्रिएटर": "creator",
}

_URDU_VOCAB: Dict[str, str] = {
    "میں": "main", "ہوں": "hoon", "ہے": "hai", "ہیں": "hain", "ہو": "ho",
    "نہیں": "nahi", "نہ": "na", "کیا": "kya", "کیوں": "kyun", "کیسے": "kaise",
    "کب": "kab", "کہاں": "kahan", "کون": "kaun", "کس": "kis", "اور": "aur",
    "لیکن": "lekin", "مگر": "magar", "اگر": "agar", "کیونکہ": "kyunki",
    "اس": "is", "لیے": "liye", "اسلیے": "isliye", "تو": "toh", "بھی": "bhi",
    "ہی": "hi", "تھا": "tha", "تھی": "thi", "تھے": "the", "ہوگا": "hoga",
    "ہوگی": "hogi", "کرنا": "karna", "کرتے": "karte", "کرتا": "karta",
    "کرتی": "karti", "کرو": "karo", "کر": "kar", "رہا": "raha", "رہی": "rahi",
    "رہے": "rahe", "سکتا": "sakta", "سکتے": "sakte", "سکتی": "sakti",
    "چاہیے": "chahiye", "اچھا": "accha", "اچھے": "acche", "اچھی": "acchi",
    "بہت": "bahut", "زیادہ": "zyada", "تھوڑا": "thoda", "ابھی": "abhi",
    "آج": "aaj", "کل": "kal", "سب": "sab", "کچھ": "kuch", "کوئی": "koi",
    "لوگ": "log", "دوست": "dost", "بھائی": "bhai", "یار": "yaar", "سر": "sir",
    "یہ": "yeh", "وہ": "woh", "یہاں": "yahan", "وہاں": "wahan", "ہم": "hum",
    "تم": "tum", "آپ": "aap", "میرا": "mera", "میری": "meri", "میرے": "mere",
    "تیرا": "tera", "ان": "in", "کا": "ka", "کی": "ki", "کے": "ke", "کو": "ko",
    "سے": "se", "پر": "par", "تک": "tak", "اپنا": "apna", "اپنے": "apne",
    "اپنی": "apni", "والا": "wala", "والی": "wali", "والے": "wale",
    "ساتھ": "saath", "بات": "baat", "وقت": "waqt", "کام": "kaam",
    "پیسہ": "paisa", "پیسے": "paise", "زندگی": "zindagi", "دنیا": "duniya",
    "سمجھ": "samajh", "دیکھو": "dekho", "سنو": "suno", "بتاؤ": "batao",
    "پتا": "pata", "مسئلہ": "masla", "مطلب": "matlab", "شروع": "shuru",
    "ختم": "khatam", "پہلے": "pehle", "بعد": "baad", "اندر": "andar",
    "باہر": "bahar", "اوپر": "oopar", "نیچے": "neeche", "صحیح": "sahi",
    "غلط": "ghalat", "مشکل": "mushkil", "آسان": "aasan", "ضروری": "zaroori",
    "حقیقت": "haqeeqat", "کہانی": "kahani", "طریقہ": "tareeqa",
    "فائدہ": "faida", "نقصان": "nuksan", "دل": "dil", "دماغ": "dimag",
    "آنکھ": "aankh", "ہاتھ": "haath", "گھر": "ghar", "شہر": "shehar",
    "ملک": "mulk", "نام": "naam", "جواب": "jawab", "سوال": "sawal",
    "خوش": "khush", "بھارت": "bharat", "پاکستان": "pakistan",
    "انڈیا": "India", "شکریہ": "shukriya", "ویڈیو": "video",
    "یوٹیوب": "YouTube", "چینل": "channel", "سبسکرائب": "subscribe",
    "لائک": "like", "کمنٹ": "comment", "شیئر": "share", "فالو": "follow",
    "گیم": "game", "گیمنگ": "gaming", "ٹائم": "time", "موبائل": "mobile",
}

_DEVA_CONSONANTS: Dict[str, str] = {
    "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "ng",
    "च": "ch", "छ": "chh", "ज": "j", "झ": "jh", "ञ": "ny",
    "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n",
    "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
    "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m",
    "य": "y", "र": "r", "ल": "l", "व": "v", "श": "sh",
    "ष": "sh", "स": "s", "ह": "h", "ळ": "l",
    "क़": "q", "ख़": "kh", "ग़": "gh", "ज़": "z", "ड़": "d", "ढ़": "dh", "फ़": "f",
    "य़": "y",
}
_DEVA_VOWELS: Dict[str, str] = {
    "अ": "a", "आ": "aa", "इ": "i", "ई": "ee", "उ": "u", "ऊ": "oo",
    "ऋ": "ri", "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au", "ऑ": "o", "ऍ": "e",
}
_DEVA_MATRAS: Dict[str, str] = {
    "ा": "a", "ि": "i", "ी": "ee", "ु": "u", "ू": "oo", "ृ": "ri",
    "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "o", "ॅ": "e",
}
_DEVA_DIGITS = str.maketrans("०१२३४५६७८९।", "0123456789.")

_URDU_CONSONANTS: Dict[str, str] = {
    "ب": "b", "پ": "p", "ت": "t", "ٹ": "t", "ث": "s", "ج": "j", "چ": "ch",
    "ح": "h", "خ": "kh", "د": "d", "ڈ": "d", "ذ": "z", "ر": "r", "ڑ": "r",
    "ز": "z", "ژ": "zh", "س": "s", "ش": "sh", "ص": "s", "ض": "z", "ط": "t",
    "ظ": "z", "غ": "gh", "ف": "f", "ق": "q", "ک": "k", "ك": "k", "گ": "g",
    "ل": "l", "م": "m", "ن": "n", "ں": "n", "ہ": "h", "ھ": "h", "ۃ": "h",
    "ء": "", "ئ": "i", "ؤ": "o",
}
_URDU_ASPIRATED = {
    "بھ": "bh", "پھ": "ph", "تھ": "th", "ٹھ": "th", "جھ": "jh", "چھ": "chh",
    "دھ": "dh", "ڈھ": "dh", "ڑھ": "rh", "کھ": "kh", "گھ": "gh",
}
_URDU_PUNCT_TRANS = str.maketrans("،؟۔۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", ",?.01234567890123456789")


def _split_token_punct(token: str) -> Tuple[str, str, str]:
    m = re.match(r"^([^\w\u0600-\u06FF\u0900-\u097F]*)(.*?)([^\w\u0600-\u06FF\u0900-\u097F]*)$", token)
    if not m:
        return "", token, ""
    return m.group(1), m.group(2), m.group(3)


def _transliterate_devanagari_to_hinglish(token: str) -> str:
    if not _DEVANAGARI_RE.search(token):
        return token.translate(_DEVA_DIGITS)
    prefix, core, suffix = _split_token_punct(token.translate(_DEVA_DIGITS))
    if not core:
        return prefix + suffix
    if core in _DEVANAGARI_VOCAB:
        return f"{prefix}{_DEVANAGARI_VOCAB[core]}{suffix}"

    out: List[str] = []
    i = 0
    n = len(core)
    while i < n:
        ch = core[i]
        # Handle Nukta pairs like ज़, फ़, क़, ख़, ग़, ड़, ढ़
        pair = core[i : i + 2] if i + 1 < n and core[i + 1] == "़" else None
        if pair and pair in _DEVA_CONSONANTS:
            base = _DEVA_CONSONANTS[pair]
            i += 2
        elif ch in _DEVA_CONSONANTS:
            base = _DEVA_CONSONANTS[ch]
            i += 1
        elif ch in _DEVA_VOWELS:
            out.append(_DEVA_VOWELS[ch])
            i += 1
            continue
        elif ch in ("ं", "ँ"):
            out.append("n")
            i += 1
            continue
        elif ch == "ः":
            out.append("h")
            i += 1
            continue
        elif ch in _DEVA_MATRAS:
            out.append(_DEVA_MATRAS[ch])
            i += 1
            continue
        elif ch == "्":
            i += 1
            continue
        else:
            if not ("\u0900" <= ch <= "\u097F"):
                out.append(ch)
            i += 1
            continue

        # Consonant matched: inspect following sign
        if i < n and core[i] == "्":
            out.append(base)
            i += 1
        elif i < n and core[i] in _DEVA_MATRAS:
            out.append(base + _DEVA_MATRAS[core[i]])
            i += 1
        else:
            # Schwa deletion on word-final bare consonant (unless single consonant or cluster ending in y/r/v)
            at_end = i == n or (i == n - 1 and core[i] in ("ं", "ँ"))
            if at_end and out:
                out.append(base)
            else:
                out.append(base + "a")

    roman = "".join(out)
    roman = re.sub(r"aa+$", "a", roman)
    roman = _DEVANAGARI_RE.sub("", roman)
    return f"{prefix}{roman}{suffix}"


def _transliterate_urdu_to_roman(token: str) -> str:
    clean_tok = token.translate(_URDU_PUNCT_TRANS)
    if not _PERSO_ARABIC_RE.search(clean_tok):
        return clean_tok
    prefix, core, suffix = _split_token_punct(clean_tok)
    if not core:
        return prefix + suffix
    if core in _URDU_VOCAB:
        return f"{prefix}{_URDU_VOCAB[core]}{suffix}"

    # Strip Arabic diacritics before phonetic transliteration
    stripped = re.sub(r"[\u064B-\u065F\u0670]", "", core)
    if stripped in _URDU_VOCAB:
        return f"{prefix}{_URDU_VOCAB[stripped]}{suffix}"

    out: List[str] = []
    i = 0
    n = len(stripped)
    while i < n:
        pair = stripped[i : i + 2]
        if pair in _URDU_ASPIRATED:
            out.append(_URDU_ASPIRATED[pair])
            i += 2
            continue
        ch = stripped[i]
        if ch in ("ا", "أ", "إ"):
            if i == 0:
                out.append("a")
            else:
                out.append("a")
            i += 1
        elif ch == "آ":
            out.append("aa")
            i += 1
        elif ch == "و":
            out.append("w" if i == 0 else ("o" if i == n - 1 else "oo"))
            i += 1
        elif ch in ("ی", "ي"):
            out.append("y" if i == 0 else ("i" if i == n - 1 else "ee"))
            i += 1
        elif ch == "ے":
            out.append("e")
            i += 1
        elif ch == "ع":
            if i == 0:
                out.append("a")
            i += 1
        elif ch in _URDU_CONSONANTS:
            c_rom = _URDU_CONSONANTS[ch]
            out.append(c_rom)
            # Insert natural short vowel 'a' between consecutive Urdu consonants without vowel letters
            if (
                c_rom
                and i + 1 < n
                and stripped[i + 1] in _URDU_CONSONANTS
                and stripped[i + 1] not in ("ں", "ھ")
                and (not out or out[-1] not in ("a", "e", "i", "o", "u"))
            ):
                if i < n - 1 and stripped[i + 1] != " ":
                    out.append("a")
            i += 1
        else:
            out.append(ch)
            i += 1

    roman = "".join(out)
    roman = re.sub(r"([aeiou])\1{2,}", r"\1\1", roman)
    return f"{prefix}{roman}{suffix}"


def _inspect_script_counts(words: List[Dict[str, Any]]) -> Dict[str, int]:
    joined = " ".join(str(w.get("word", "")) for w in words)
    counts: Dict[str, int] = {
        "latin": len(_LATIN_ALPHA_RE.findall(joined)),
        "urdu_exclusive": sum(1 for ch in joined if ch in _URDU_EXCLUSIVE_CHARS),
        "arabic_exclusive": sum(1 for ch in joined if ch in _ARABIC_EXCLUSIVE_CHARS),
    }
    for script_name, pattern, _, _ in _SCRIPT_SPECS:
        counts[script_name] = len(pattern.findall(joined))
    return counts


def _resolve_spoken_language(
    whisper_lang: Optional[str],
    whisper_prob: Optional[float],
    words: List[Dict[str, Any]],
) -> str:
    """
    Resolve spoken language accurately from Whisper metadata + transcript script/lexical cues
    without running any extra Whisper pass or paid external speech API.
    """
    lang_code = (whisper_lang or "").strip().lower()
    prob = float(whisper_prob) if whisper_prob is not None else 0.5
    counts = _inspect_script_counts(words)
    tokens = [re.sub(r"^[،؟۔.,?!\"'()]+|[،؟۔.,?!\"'()]+$", "", str(w.get("word", ""))) for w in words]
    urdu_hits = sum(1 for t in tokens if t in _URDU_LEXICAL_TOKENS)
    arabic_hits = sum(1 for t in tokens if t in _ARABIC_LEXICAL_TOKENS or t.startswith("ال") or t.endswith("ة"))

    # Native regional Indic / non-Latin scripts should never be coerced into Hindi/Hinglish
    dominant_native = max(
        ((name, counts.get(name, 0)) for name in _SCRIPT_TO_LANG),
        key=lambda item: item[1],
        default=("", 0),
    )
    if dominant_native[1] > 0 and dominant_native[1] >= counts.get("devanagari", 0):
        return _SCRIPT_TO_LANG[dominant_native[0]]

    if counts.get("devanagari", 0) > 0:
        return "hi"

    if counts.get("perso_arabic", 0) > 0:
        urdu_score = counts["urdu_exclusive"] * 2 + urdu_hits * 2
        arabic_score = counts["arabic_exclusive"] + arabic_hits * 2
        if urdu_score > arabic_score or (lang_code in {"ur", "hi", "sd", "pa"} and urdu_score >= arabic_score):
            return "ur" if lang_code == "ur" or counts["urdu_exclusive"] >= 2 else "hi"
        if arabic_score > 0 or (lang_code == "ar" and prob >= 0.72 and urdu_score == 0):
            return "ar"
        return "ur" if prob < 0.72 else (lang_code or "ar")

    if lang_code in {"hi", "ur", "ar", "en", "te", "ml", "ta", "kn", "bn", "gu", "pa", "or", "si", "th", "he"}:
        return lang_code
    return lang_code or "en"


def _normalize_clip_words_for_language(
    clip_words: List[Dict[str, Any]],
    resolved_lang: str,
) -> List[Dict[str, Any]]:
    """
    Produce natural display captions matching ClipThat language policy while preserving 1-to-1
    word timestamps:
      - 'hi' / 'ur': Hinglish / Roman-Urdu (transliterate Devanagari & Perso-Arabic; preserve English words)
      - 'ar': Preserve genuine Arabic script strictly
      - Regional native scripts ('te', 'ml', 'ta', 'kn', 'bn', 'gu', 'pa', 'or', 'si', 'th', 'he'): preserve natively
      - 'en' / other: Preserve text cleanly (and transliterate stray Devanagari in code-switched Hinglish)
    """
    if not clip_words:
        return []
    preserve_native_langs = {"ar", "te", "ml", "ta", "kn", "bn", "gu", "pa", "or", "si", "th", "he"}
    out: List[Dict[str, Any]] = []
    for w in clip_words:
        raw = str(w.get("word", "")).strip()
        if not raw:
            continue
        if resolved_lang in preserve_native_langs:
            norm_word = raw
        elif resolved_lang in {"hi", "ur"}:
            if _DEVANAGARI_RE.search(raw):
                norm_word = _transliterate_devanagari_to_hinglish(raw)
            elif _PERSO_ARABIC_RE.search(raw):
                norm_word = _transliterate_urdu_to_roman(raw)
            else:
                norm_word = raw
        else:
            if _DEVANAGARI_RE.search(raw):
                norm_word = _transliterate_devanagari_to_hinglish(raw)
            else:
                norm_word = raw
        if norm_word:
            out.append(
                {
                    "word": norm_word,
                    "start": float(w["start"]),
                    "end": float(w["end"]),
                }
            )
    return out


def _transcribe_single_pass_short(video_path: str) -> tuple[List[Dict[str, Any]], Optional[str]]:
    cost_tracker.check_limits("before_short_transcribe")
    cost_tracker.record_whisper(is_discovery=False)
    _update_state(stage="transcribing", message="Extracting audio & syncing word captions...")
    audio_wav = os.path.join(JOB_DIR, "audio_short.wav")
    _extract_audio_wav(video_path, audio_wav)
    model = _consume_preloaded_base_model()
    try:
        segments, info = model.transcribe(
            audio_wav,
            word_timestamps=True,
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 450},
            beam_size=1,
            temperature=0.0,
            compression_ratio_threshold=2.8,
            condition_on_previous_text=False,
        )
        raw_words = _segments_to_words(segments, offset_sec=0.0)
        raw_lang = getattr(info, "language", None)
        lang_prob = getattr(info, "language_probability", None)
        resolved_lang = _resolve_spoken_language(raw_lang, lang_prob, raw_words)
        normalized = _normalize_clip_words_for_language(raw_words, resolved_lang)
        logger.info(
            "[LANGUAGE] job=%s mode=short detected=%s prob=%.2f resolved=%s scripts=%s",
            JOB_ID,
            raw_lang or "unknown",
            float(lang_prob or 0.0),
            resolved_lang,
            json.dumps(_inspect_script_counts(raw_words)),
        )
        return normalized, resolved_lang
    finally:
        del model
        gc.collect()
        if os.path.exists(audio_wav):
            os.remove(audio_wav)


def _discover_hooks_fast_tiny(video_path: str, total_duration: float) -> tuple[List[Dict[str, Any]], Optional[str]]:
    """Stage 1 for long videos (> 120s) without subtitles: fast sampled 'tiny' scan with temperature=0.0."""
    cost_tracker.check_limits("before_discovery_scan")
    cost_tracker.record_whisper(is_discovery=True)
    _update_state(stage="transcribing", message="Scanning video highlights (0%)...")

    # Sample distributed 80s windows across the full video timeline so every candidate supports a clean ~60s sentence-aligned clip
    if total_duration <= 240.0:
        windows = [(0.0, min(total_duration, 240.0))]
    else:
        win_len = 80.0
        sample_count = min(6, max(4, REQUESTED_SHORTS + 1))
        usable_span = max(0.0, total_duration - win_len)
        if usable_span <= 10.0:
            windows = [(0.0, total_duration)]
        else:
            step = usable_span / max(1, sample_count - 1)
            windows = [(round(i * step, 2), win_len) for i in range(sample_count)]

    slice_paths: List[tuple[float, str]] = []
    def _extract_slice(idx_and_win: tuple[int, tuple[float, float]]) -> tuple[float, str]:
        i, (ws, wd) = idx_and_win
        p = os.path.join(JOB_DIR, f"disc_{i}.wav")
        _extract_audio_wav(video_path, p, start_sec=ws, duration_sec=wd)
        return ws, p

    with concurrent.futures.ThreadPoolExecutor(max_workers=min(2, len(windows))) as pool:
        slice_paths = list(pool.map(_extract_slice, enumerate(windows)))

    tiny_model = _load_whisper_model("tiny")
    words: List[Dict[str, Any]] = []
    locked_hint: Optional[str] = None
    last_lang: Optional[str] = None
    last_prob: float = 0.0
    scan_start = time.monotonic()

    try:
        for s_idx, (offset_s, audio_wav) in enumerate(slice_paths):
            cost_tracker.check_limits("during_discovery_scan")
            segments, info = tiny_model.transcribe(
                audio_wav,
                language=locked_hint,
                word_timestamps=False,
                vad_filter=True,
                vad_parameters={"min_silence_duration_ms": 500},
                beam_size=1,
                temperature=0.0,
                compression_ratio_threshold=2.8,
                condition_on_previous_text=False,
            )
            slice_words: List[Dict[str, Any]] = []
            for seg in segments:
                text = (seg.text or "").strip()
                if text:
                    parts = text.split()
                    s_t = float(seg.start) + offset_s
                    e_t = max(s_t + 0.2, float(seg.end) + offset_s)
                    step = (e_t - s_t) / max(1, len(parts))
                    for idx, token in enumerate(parts):
                        slice_words.append(
                            {
                                "word": token,
                                "start": round(s_t + idx * step, 3),
                                "end": round(s_t + (idx + 1) * step, 3),
                            }
                        )

                elapsed_scan = time.monotonic() - scan_start
                if elapsed_scan >= HARD_DISCOVERY_BUDGET_SEC and len(words) + len(slice_words) >= MIN_SPEECH_WORDS:
                    break
                if elapsed_scan >= MAX_DISCOVERY_SAFETY_SEC:
                    break

            words.extend(slice_words)
            cand_lang = getattr(info, "language", None)
            cand_prob = float(getattr(info, "language_probability", 0.0) or 0.0)
            if cand_lang and cand_prob >= last_prob:
                last_lang = cand_lang
                last_prob = cand_prob
            # Only lock language hint when slice speech is substantial and confidence is high
            if not locked_hint and cand_lang and len(slice_words) >= 12 and cand_prob >= 0.80:
                if cand_lang not in {"ar", "sd"} or cand_prob >= 0.88:
                    locked_hint = cand_lang

            pct = min(99, int(((s_idx + 1) / max(1, len(slice_paths))) * 100))
            _update_state(
                stage="transcribing",
                message=f"Scanning video highlights ({pct}%)...",
            )
            elapsed_scan = time.monotonic() - scan_start
            if (elapsed_scan >= HARD_DISCOVERY_BUDGET_SEC and len(words) >= MIN_SPEECH_WORDS) or elapsed_scan >= MAX_DISCOVERY_SAFETY_SEC:
                break
    finally:
        del tiny_model
        gc.collect()
        for _, p in slice_paths:
            if os.path.exists(p):
                try:
                    os.remove(p)
                except OSError:
                    pass

    resolved_lang = _resolve_spoken_language(last_lang, last_prob, words)
    normalized_words = _normalize_clip_words_for_language(words, resolved_lang)
    logger.info(
        "[LANGUAGE] job=%s mode=discovery detected=%s prob=%.2f resolved=%s words=%d",
        JOB_ID,
        last_lang or "auto",
        last_prob,
        resolved_lang,
        len(normalized_words),
    )
    return normalized_words, resolved_lang


def _transcribe_selected_clips(
    source_path: str,
    hooks: List[Dict[str, Any]],
    fallback_words: List[Dict[str, Any]],
    detected_language: Optional[str] = None,
) -> Dict[int, List[Dict[str, Any]]]:
    cost_tracker.check_limits("before_clip_sync")
    _update_state(
        stage="transcribing",
        message=f"Syncing word-accurate captions across {len(hooks)} selected Shorts...",
    )

    # Pre-extract all selected clip WAVs concurrently before running Whisper
    def _prep_wav(clip: Dict[str, Any]) -> tuple[int, float, float, str]:
        idx = clip["index"]
        start_s = float(clip["start_sec"])
        clip_dur = max(1.0, float(clip["end_sec"]) - start_s)
        clip_wav = os.path.join(JOB_DIR, f"clip_{idx}.wav")
        _extract_audio_wav(source_path, clip_wav, start_sec=start_s, duration_sec=clip_dur)
        return idx, start_s, float(clip["end_sec"]), clip_wav

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        prepped = list(pool.map(_prep_wav, hooks))

    model = _consume_preloaded_base_model()
    words_by_clip: Dict[int, List[Dict[str, Any]]] = {}
    # Never lock uncertain Arabic/Urdu discovery guess on higher-accuracy 'base' pass; let 'base' verify!
    lang_hint = detected_language if detected_language not in {None, "", "ar", "ur"} else None

    try:
        for idx, start_s, end_s, clip_wav in prepped:
            cost_tracker.check_limits(f"clip_sync_{idx}")
            cost_tracker.record_whisper(is_discovery=False)
            try:
                segments, info = model.transcribe(
                    clip_wav,
                    language=lang_hint,
                    word_timestamps=True,
                    vad_filter=True,
                    vad_parameters={"min_silence_duration_ms": 400},
                    beam_size=1,
                    temperature=0.0,
                    compression_ratio_threshold=2.8,
                    condition_on_previous_text=False,
                )
                clip_raw_lang = getattr(info, "language", None) or lang_hint or detected_language
                clip_prob = getattr(info, "language_probability", None)
                clip_words = _segments_to_words(segments, offset_sec=start_s)
                if not clip_words:
                    clip_words = [
                        w
                        for w in fallback_words
                        if w["end"] >= start_s and w["start"] <= end_s
                    ]
                resolved_clip_lang = _resolve_spoken_language(clip_raw_lang, clip_prob, clip_words)
                normalized_clip_words = _normalize_clip_words_for_language(clip_words, resolved_clip_lang)
                logger.info(
                    "[LANGUAGE] job=%s clip=%d detected=%s prob=%.2f resolved=%s words=%d",
                    JOB_ID,
                    idx,
                    clip_raw_lang or "unknown",
                    float(clip_prob or 0.0),
                    resolved_clip_lang,
                    len(normalized_clip_words),
                )
                if not lang_hint and clip_prob and float(clip_prob) >= 0.85 and resolved_clip_lang not in {"ur"}:
                    lang_hint = resolved_clip_lang
                words_by_clip[idx] = normalized_clip_words
            finally:
                if os.path.exists(clip_wav):
                    try:
                        os.remove(clip_wav)
                    except OSError:
                        pass
    finally:
        del model
        gc.collect()

    return words_by_clip


_WEAK_OPENERS = {
    "and", "but", "so", "or", "because", "which", "then", "also", "though", "yet", "while", "until"
}
_HOOK_CUES = (
    "why ", "how ", "what if", "here's", "here is", "the secret", "the truth", "nobody",
    "never ", "always ", "stop ", "imagine ", "believe", "mistake", "actually", "listen",
    "watch ", "wait ", "question", "reason", "biggest", "most people", "think about",
)


def _build_utterances(words: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Group word timestamps into natural spoken sentences/clauses using punctuation and pauses."""
    if not words:
        return []
    ordered = sorted(words, key=lambda item: (float(item.get("start", 0.0)), float(item.get("end", 0.0))))
    utterances: List[Dict[str, Any]] = []
    bucket: List[Dict[str, Any]] = []

    def _flush() -> None:
        nonlocal bucket
        if not bucket:
            return
        text = " ".join(str(w.get("word", "")).strip() for w in bucket if str(w.get("word", "")).strip())
        if text:
            last_token = str(bucket[-1].get("word", "")).strip()
            ends_sentence = bool(re.search(r'[.?!।]["\')\]]*$', last_token))
            ends_question = "?" in last_token
            low_text = text.lower()
            first_alpha = re.sub(r'^[^a-zA-Z]+', '', text.split()[0]).lower() if text.split() else ""
            starts_continuation = first_alpha in _WEAK_OPENERS or (
                bool(text) and text[0].islower()
            )
            hook_score = 0.0
            if "?" in text:
                hook_score += 2.2
            if "!" in text:
                hook_score += 1.4
            if any(ch.isdigit() for ch in text):
                hook_score += 1.0
            for cue in _HOOK_CUES:
                if cue in low_text:
                    hook_score += 1.2
            if starts_continuation:
                hook_score -= 1.8
            utterances.append(
                {
                    "start": float(bucket[0]["start"]),
                    "end": float(bucket[-1]["end"]),
                    "text": text,
                    "word_count": len(bucket),
                    "ends_sentence": ends_sentence,
                    "ends_question": ends_question,
                    "starts_continuation": starts_continuation,
                    "hook_score": hook_score,
                }
            )
        bucket = []

    for w in ordered:
        tok = str(w.get("word", "")).strip()
        if not tok:
            continue
        if bucket:
            gap = float(w["start"]) - float(bucket[-1]["end"])
            prev_tok = str(bucket[-1].get("word", "")).strip()
            prev_ends_sentence = bool(re.search(r'[.?!।]["\')\]]*$', prev_tok))
            span = float(w["end"]) - float(bucket[0]["start"])
            if prev_ends_sentence or gap >= 0.45 or len(bucket) >= 18 or span >= 8.5:
                _flush()
        bucket.append(w)
    _flush()
    return utterances


def _group_words_for_prompt(words: List[Dict[str, Any]]) -> str:
    # Group into natural sentence blocks and evenly cover full timeline (up to 3h) within ~280 prompt lines
    utterances = _build_utterances(words)
    if utterances:
        lines = [f"[{u['start']:.1f}s-{u['end']:.1f}s] {u['text']}" for u in utterances]
    else:
        lines = []
        bucket: List[str] = []
        bucket_start = 0.0
        bucket_end = 0.0
        for w in words:
            if not bucket:
                bucket_start = float(w["start"])
            bucket.append(str(w["word"]))
            bucket_end = float(w["end"])
            if len(bucket) >= 14 or (bucket_end - bucket_start) >= 7.0:
                lines.append(f"[{bucket_start:.1f}s-{bucket_end:.1f}s] {' '.join(bucket)}")
                bucket = []
        if bucket:
            lines.append(f"[{bucket_start:.1f}s-{bucket_end:.1f}s] {' '.join(bucket)}")

    max_lines = 280
    if len(lines) <= max_lines:
        return "\n".join(lines)
    indices = [round(i * (len(lines) - 1) / (max_lines - 1)) for i in range(max_lines)]
    dedup_lines = [lines[idx] for idx in dict.fromkeys(indices)]
    return "\n".join(dedup_lines)


def _snap_hook_boundaries(
    words: List[Dict[str, Any]],
    utterances: List[Dict[str, Any]],
    raw_start: float,
    raw_end: float,
    total_duration: float,
    blocked_ranges: Optional[List[Tuple[float, float]]] = None,
) -> Tuple[float, float, str, str]:
    """
    Snap clip boundaries to natural hook/sentence openings and complete sentence endings,
    targeting ~60 seconds without cutting mid-thought or padding dead silence.
    """
    blocked = blocked_ranges or []

    def _overlaps_blocked(s: float, e: float) -> bool:
        return any(not (e <= bs + 2.0 or s >= be - 2.0) for bs, be in blocked)

    if total_duration <= 64.0:
        if not utterances:
            return 0.0, round(total_duration, 2), "Full highlight clip", "Top Highlight Short"
        first_u = utterances[0]
        last_u = utterances[-1]
        s = max(0.0, first_u["start"] - 0.18) if first_u["start"] <= 6.0 else 0.0
        e = min(total_duration, last_u["end"] + 0.35)
        if e - s < 8.0:
            s = 0.0
            e = total_duration
        hook_txt = " ".join(u["text"] for u in utterances[:2]).strip()[:160]
        title_txt = " ".join(hook_txt.split()[:7]).strip()
        return round(s, 2), round(e, 2), hook_txt, (title_txt[:60] + "..." if len(title_txt) > 60 else title_txt)

    if not utterances:
        s = max(0.0, min(raw_start, max(0.0, total_duration - TARGET_SHORT_DURATION_SEC)))
        e = min(total_duration, s + TARGET_SHORT_DURATION_SEC)
        return round(s, 2), round(e, 2), "High-retention spoken highlight", "Viral Highlight"

    max_possible_start = max(0.0, total_duration - MIN_SHORT_DURATION_SEC)
    desired_start = max(0.0, min(raw_start, max_possible_start))
    if raw_end - raw_start > 5.0 and desired_start + MIN_SHORT_DURATION_SEC > total_duration:
        desired_start = max(0.0, total_duration - TARGET_SHORT_DURATION_SEC)

    # Search nearby utterances for the strongest clean sentence/hook opening
    start_candidates: List[Tuple[float, int]] = []
    for idx, u in enumerate(utterances):
        if u["start"] > max_possible_start + 2.0:
            break
        dist = abs(u["start"] - desired_start)
        if dist <= 12.0:
            prev_clean = (
                idx == 0
                or utterances[idx - 1]["ends_sentence"]
                or (u["start"] - utterances[idx - 1]["end"] >= 0.42)
            )
            score = u["hook_score"] - dist * 0.25
            if prev_clean:
                score += 4.5
            else:
                score -= 3.5
            if u["starts_continuation"]:
                score -= 2.5
            # Reward candidates where the clip window won't overlap existing selections
            cand_s = max(0.0, u["start"] - 0.18)
            if not _overlaps_blocked(cand_s, min(total_duration, cand_s + TARGET_SHORT_DURATION_SEC)):
                score += 2.0
            start_candidates.append((score, idx))

    if start_candidates:
        start_candidates.sort(key=lambda x: -x[0])
        chosen_start_idx = start_candidates[0][1]
    else:
        chosen_start_idx = min(
            range(len(utterances)),
            key=lambda i: abs(utterances[i]["start"] - desired_start),
        )

    snapped_start = max(0.0, utterances[chosen_start_idx]["start"] - 0.18)

    # Ensure there is no >2.5s silent gap right inside the clip past 42s; trim cleanly before dead silence
    effective_ceiling = min(total_duration, snapped_start + MAX_SHORT_DURATION_SEC)
    last_spoken_before_silence: Optional[Dict[str, Any]] = None
    in_clip_utts: List[Dict[str, Any]] = []
    for idx in range(chosen_start_idx, len(utterances)):
        u = utterances[idx]
        if u["start"] > effective_ceiling + 1.0:
            break
        if in_clip_utts:
            gap = u["start"] - in_clip_utts[-1]["end"]
            if gap > 2.4 and (in_clip_utts[-1]["end"] - snapped_start) >= 42.0:
                last_spoken_before_silence = in_clip_utts[-1]
                break
        in_clip_utts.append(u)

    if last_spoken_before_silence is not None:
        snapped_end = min(total_duration, last_spoken_before_silence["end"] + 0.28)
    else:
        # Target 60.0s by selecting the nearest complete sentence ending in [50s, 63s]
        ideal_end = min(total_duration, snapped_start + TARGET_SHORT_DURATION_SEC)
        end_candidates: List[Tuple[float, Dict[str, Any]]] = []
        for u in in_clip_utts:
            dur_at_u = u["end"] - snapped_start
            if 48.0 <= dur_at_u <= MAX_SHORT_DURATION_SEC:
                proximity = -abs((snapped_start + TARGET_SHORT_DURATION_SEC) - u["end"])
                sentence_bonus = 5.0 if u["ends_sentence"] else 0.0
                ideal_window_bonus = 2.0 if 55.0 <= dur_at_u <= 61.5 else 0.0
                end_candidates.append((sentence_bonus + ideal_window_bonus + proximity * 0.45, u))

        if end_candidates:
            end_candidates.sort(key=lambda x: -x[0])
            best_end_u = end_candidates[0][1]
            snapped_end = min(total_duration, best_end_u["end"] + 0.26)
        else:
            # Check if transcript only covered a sampled window ending before +50s while the full video continues.
            # If the transcript has speech right up to the end of its sampled window, extend cleanly to ~60s
            # (second-pass Whisper on the selected clip will transcribe those remaining seconds accurately).
            latest_utt_end = in_clip_utts[-1]["end"] if in_clip_utts else snapped_start
            has_later_transcript = any(u["start"] > latest_utt_end + 0.5 for u in utterances)
            if not has_later_transcript and (latest_utt_end - snapped_start) >= 35.0 and snapped_start + TARGET_SHORT_DURATION_SEC <= total_duration:
                snapped_end = min(total_duration, snapped_start + TARGET_SHORT_DURATION_SEC)
            elif in_clip_utts and (in_clip_utts[-1]["end"] - snapped_start) >= 25.0:
                snapped_end = min(total_duration, in_clip_utts[-1]["end"] + 0.28)
            else:
                snapped_end = min(total_duration, ideal_end)

    # Do not extend if remaining source duration genuinely ends earlier
    if snapped_end <= snapped_start + 10.0:
        snapped_end = min(total_duration, snapped_start + min(TARGET_SHORT_DURATION_SEC, total_duration - snapped_start))

    clip_utts = [
        u for u in utterances
        if u["end"] >= snapped_start and u["start"] <= snapped_end
    ]
    hook_txt = " ".join(u["text"] for u in clip_utts[:2]).strip()[:160] or utterances[chosen_start_idx]["text"][:160]
    title_words = hook_txt.split()[:7]
    title_txt = " ".join(title_words).strip()
    title_final = (
        (title_txt[:60] + "...")
        if len(title_txt) > 60
        else (title_txt or "Viral Highlight")
    )
    return round(snapped_start, 2), round(snapped_end, 2), hook_txt, title_final


def _converse_nova_lite(prompt: str) -> tuple[str, int, int, str]:
    bedrock = boto3.client(
        "bedrock-runtime",
        region_name=AWS_REGION,
        config=BotoConfig(retries={"max_attempts": 1}, connect_timeout=4, read_timeout=12),
    )
    candidate_models = ["amazon.nova-lite-v1:0"]
    if AWS_REGION.startswith("us-"):
        candidate_models.append("us.amazon.nova-lite-v1:0")
    elif AWS_REGION.startswith("ap-"):
        candidate_models.append("apac.amazon.nova-lite-v1:0")
    elif AWS_REGION.startswith("eu-"):
        candidate_models.append("eu.amazon.nova-lite-v1:0")

    last_err: Optional[Exception] = None
    for model_id in candidate_models:
        if cost_tracker.bedrock_calls >= MAX_BEDROCK_CALLS_PER_JOB:
            raise RuntimeError("Bedrock per-job API call limit reached.")
        try:
            resp = bedrock.converse(
                modelId=model_id,
                messages=[{"role": "user", "content": [{"text": prompt}]}],
                inferenceConfig={"maxTokens": 1100, "temperature": 0.2},
            )
            text_parts = [
                block.get("text", "")
                for block in resp.get("output", {}).get("message", {}).get("content", [])
            ]
            usage = resp.get("usage", {})
            in_t = int(usage.get("inputTokens", 0))
            out_t = int(usage.get("outputTokens", 0))
            cost_tracker.record_bedrock(1, in_t, out_t, model_id, None)
            return "".join(text_parts), in_t, out_t, model_id
        except ClientError as exc:
            last_err = exc
            code = exc.response.get("Error", {}).get("Code", "")
            msg = exc.response.get("Error", {}).get("Message", "")
            if code == "ThrottlingException" or "too many tokens" in msg.lower():
                cost_tracker.record_bedrock(1, 0, 0, "local-fallback", f"{code}: {msg}")
                raise
            if code == "ValidationException" and "inference profile" in msg.lower():
                continue
            cost_tracker.record_bedrock(1, 0, 0, "local-fallback", f"{code}: {msg}")
            raise
    if last_err:
        raise last_err
    raise RuntimeError("Bedrock Nova Lite call failed.")


def _local_fallback_hooks(
    words: List[Dict[str, Any]],
    total_duration: float,
    max_clips: int,
    blocked_ranges: Optional[List[Tuple[float, float]]] = None,
) -> List[Dict[str, Any]]:
    """Deterministic hook selector targeting ~60s sentence-aligned clips across the timeline."""
    utterances = _build_utterances(words)
    if total_duration <= 64.0:
        s, e, hook_txt, title_txt = _snap_hook_boundaries(
            words, utterances, 0.0, total_duration, total_duration, blocked_ranges
        )
        return [
            {
                "index": 1,
                "filename": "short_1.mp4",
                "title": title_txt or "Top Highlight Short",
                "hook": hook_txt,
                "start_sec": s,
                "end_sec": e,
                "duration_sec": round(max(1.0, e - s), 2),
            }
        ]

    possible_clips = max(1, int((total_duration + 6.0) // MIN_SHORT_DURATION_SEC))
    clip_count = min(max_clips, possible_clips)

    # Score candidate 60s windows aligned to clean utterance openings
    candidates: List[Tuple[float, float, float]] = []
    if utterances:
        last_step_t = -999.0
        for idx, u in enumerate(utterances):
            ws = max(0.0, u["start"] - 0.18)
            if ws + MIN_SHORT_DURATION_SEC > total_duration:
                break
            if ws - last_step_t < 8.0 and idx > 0 and not utterances[idx - 1]["ends_sentence"]:
                continue
            last_step_t = ws
            we = min(total_duration, ws + TARGET_SHORT_DURATION_SEC)
            seg_utts = [x for x in utterances if x["start"] >= ws and x["end"] <= we + 2.0]
            word_cnt = sum(x["word_count"] for x in seg_utts)
            if word_cnt < 12:
                continue
            prev_clean = (
                idx == 0
                or utterances[idx - 1]["ends_sentence"]
                or (u["start"] - utterances[idx - 1]["end"] >= 0.42)
            )
            open_bonus = 12.0 if prev_clean else -4.0
            hook_bonus = u["hook_score"] * 4.0 + sum(x["hook_score"] for x in seg_utts[:3]) * 1.5
            score = word_cnt + open_bonus + hook_bonus
            candidates.append((score, ws, we))

    # Add evenly distributed fallback grid positions in case transcript was sparse
    step = max(20.0, (total_duration - TARGET_SHORT_DURATION_SEC) / max(1, clip_count * 2))
    pos = 0.0
    while pos + MIN_SHORT_DURATION_SEC <= total_duration + 0.5:
        ws = max(0.0, pos)
        we = min(total_duration, ws + TARGET_SHORT_DURATION_SEC)
        seg_words = [w for w in words if w["start"] >= ws and w["end"] <= we]
        if seg_words:
            punct_bonus = sum(2.5 for w in seg_words if any(ch in w["word"] for ch in ("?", "!", "%")))
            candidates.append((len(seg_words) + punct_bonus, ws, we))
        pos += step

    blocked = list(blocked_ranges or [])
    chosen: List[Tuple[float, float, str, str]] = []
    for _, ws, we in sorted(candidates, key=lambda x: -x[0]):
        if len(chosen) >= clip_count:
            break
        s, e, hook_txt, title_txt = _snap_hook_boundaries(
            words, utterances, ws, we, total_duration, blocked
        )
        if any(not (e <= bs + 2.0 or s >= be - 2.0) for bs, be in blocked):
            continue
        blocked.append((s, e))
        chosen.append((s, e, hook_txt, title_txt))

    chosen.sort(key=lambda x: x[0])
    hooks: List[Dict[str, Any]] = []
    for i, (s, e, hook_txt, title_txt) in enumerate(chosen[:clip_count], start=1):
        hooks.append(
            {
                "index": i,
                "filename": f"short_{i}.mp4",
                "title": title_txt or f"Viral Highlight #{i}",
                "hook": hook_txt[:160] or f"Highlight moment #{i}",
                "start_sec": round(s, 2),
                "end_sec": round(e, 2),
                "duration_sec": round(max(1.0, e - s), 2),
            }
        )
    return hooks


def _select_viral_hooks(
    words: List[Dict[str, Any]], total_duration: float
) -> List[Dict[str, Any]]:
    cost_tracker.check_limits("before_hook_selection")
    _update_state(stage="selecting_hooks", message="Selecting ~60s viral hooks via Bedrock Nova Lite...")
    transcript_text = _group_words_for_prompt(words)
    utterances = _build_utterances(words)
    possible_clips = 1 if total_duration <= 64.0 else min(
        REQUESTED_SHORTS, max(1, int((total_duration + 6.0) // MIN_SHORT_DURATION_SEC))
    )

    prompt = (
        f"You are an expert YouTube Shorts editor. Analyze this transcript "
        f"(total duration: {total_duration:.1f}s) and select up to {possible_clips} compelling, "
        "non-overlapping viral Shorts segments.\n\n"
        "STRICT RULES:\n"
        "1. TARGET ~60 SECONDS PER CLIP: Each clip MUST target ~60 seconds (55–62s ideal when sufficient meaningful speech exists; never stop at 30–40s if the conversation/story continues).\n"
        "2. NATURAL HOOK OPENING: Every clip MUST start cleanly at the start of a strong hook, question, bold claim, or new thought — NEVER mid-sentence or mid-clause.\n"
        "3. COMPLETE ENDING: Every clip MUST end cleanly at the completion of a sentence, takeaway, or punchline — NEVER cut off mid-sentence or include dead silence.\n"
        "4. NO OVERLAP OR PADDING: Never repeat footage or overlap timestamps across clips.\n\n"
        f'Return ONLY valid JSON with a top-level key `hooks` containing up to {possible_clips} objects:\n'
        '{"hooks": [{"title": "string", "hook": "string", "start_sec": 0.0, "end_sec": 60.0}]}\n\n'
        f"Transcript:\n{transcript_text}\n"
    )

    try:
        raw_reply, in_tokens, out_tokens, model_id = _converse_nova_lite(prompt)
    except (ClientError, RuntimeError) as exc:
        logger.warning("Bedrock Nova Lite unavailable (%s); selecting hooks locally ($0.00).", exc)
        return _local_fallback_hooks(words, total_duration, possible_clips)

    cleaned = re.sub(r"^```(?:json)?|```$", "", raw_reply.strip(), flags=re.MULTILINE).strip()
    s_idx = cleaned.find("{")
    e_idx = cleaned.rfind("}")
    if s_idx == -1 or e_idx == -1:
        logger.warning("Bedrock JSON parse failed; falling back to local hook selector.")
        return _local_fallback_hooks(words, total_duration, possible_clips)
    try:
        parsed = json.loads(cleaned[s_idx : e_idx + 1])
    except Exception:
        logger.warning("Bedrock returned malformed JSON; falling back to local hook selector.")
        return _local_fallback_hooks(words, total_duration, possible_clips)
    raw_hooks = parsed.get("hooks", [])
    if not isinstance(raw_hooks, list) or not raw_hooks:
        logger.warning("Bedrock returned zero hooks; falling back to local hook selector.")
        return _local_fallback_hooks(words, total_duration, possible_clips)

    validated: List[Dict[str, Any]] = []
    blocked: List[Tuple[float, float]] = []
    for item in raw_hooks[:possible_clips]:
        try:
            raw_s = max(0.0, float(item.get("start_sec", 0.0)))
            raw_e = min(total_duration, float(item.get("end_sec", raw_s + TARGET_SHORT_DURATION_SEC)))
        except (TypeError, ValueError):
            continue
        s, e, fallback_hook, fallback_title = _snap_hook_boundaries(
            words, utterances, raw_s, raw_e, total_duration, blocked
        )
        if any(not (e <= bs + 2.0 or s >= be - 2.0) for bs, be in blocked):
            continue
        blocked.append((s, e))
        title_str = str(item.get("title") or "").strip()[:72] or fallback_title
        hook_str = str(item.get("hook") or "").strip()[:160] or fallback_hook
        validated.append(
            {
                "title": title_str,
                "hook": hook_str,
                "start_sec": s,
                "end_sec": e,
                "duration_sec": round(max(1.0, e - s), 2),
            }
        )

    if len(validated) < possible_clips and total_duration > 64.0:
        needed = possible_clips - len(validated)
        supplements = _local_fallback_hooks(words, total_duration, needed, blocked_ranges=blocked)
        for sup in supplements:
            if len(validated) >= possible_clips:
                break
            validated.append(
                {
                    "title": sup["title"],
                    "hook": sup["hook"],
                    "start_sec": sup["start_sec"],
                    "end_sec": sup["end_sec"],
                    "duration_sec": sup["duration_sec"],
                }
            )

    if not validated:
        return _local_fallback_hooks(words, total_duration, possible_clips)

    validated.sort(key=lambda h: h["start_sec"])
    final_hooks: List[Dict[str, Any]] = []
    for idx, item in enumerate(validated[:possible_clips], start=1):
        final_hooks.append(
            {
                "index": idx,
                "filename": f"short_{idx}.mp4",
                "title": item["title"],
                "hook": item["hook"],
                "start_sec": item["start_sec"],
                "end_sec": item["end_sec"],
                "duration_sec": item["duration_sec"],
            }
        )
    return final_hooks


def _ass_ts(seconds: float) -> str:
    cs_total = max(0, int(round(seconds * 100)))
    h = cs_total // 360000
    m = (cs_total % 360000) // 6000
    s = (cs_total % 6000) // 100
    cs = cs_total % 100
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def _hex_to_ass_bgr(hex_str: str, fallback: str = "&H00FFFFFF") -> str:
    clean = (hex_str or "").strip().lstrip("#").upper()
    if not re.fullmatch(r"[0-9A-F]{6}", clean):
        return fallback
    rr, gg, bb = clean[0:2], clean[2:4], clean[4:6]
    return f"&H00{bb}{gg}{rr}"


def _classify_char_script(ch: str) -> Optional[str]:
    if not ch or ch.isspace():
        return None
    if _LATIN_ALPHA_RE.match(ch):
        return "latin"
    for script_name, pattern, _, _ in _SCRIPT_SPECS:
        if pattern.match(ch):
            return script_name
    return None


def _select_base_subtitle_font(
    clip_words: List[Dict[str, Any]],
    requested_font: Optional[str],
) -> Tuple[str, Dict[str, int], bool]:
    counts = _inspect_script_counts(clip_words)
    default_latin = requested_font if requested_font in VERIFIED_SUBTITLE_FONTS else SUBTITLE_FONT
    non_latin = [
        (name, counts.get(name, 0))
        for name in _SCRIPT_TO_FONT
        if counts.get(name, 0) > 0
    ]
    has_rtl = any(counts.get(name, 0) > 0 for name in _RTL_SCRIPTS)
    if not non_latin:
        return default_latin, counts, False
    # Choose the dominant non-Latin script font whenever a clip contains non-Latin glyphs
    dominant_script, _ = max(non_latin, key=lambda item: item[1])
    return _SCRIPT_TO_FONT[dominant_script], counts, has_rtl


def _format_ass_mixed_script_text(
    raw_text: str,
    base_font: str,
    latin_font: str,
    has_rtl: bool,
) -> str:
    """
    Preserve ligatures/shaping inside every script run:
      - RTL cues (Arabic/Hebrew/native Urdu): keep as one unbroken FriBidi paragraph wrapped
        in Unicode RLE/PDF (\\u202B...\\u202C) without inline {\\fn...} tags so mixed RTL + Latin
        + digits + punctuation stay in exact right-to-left reading order with Fontconfig fallback.
      - LTR cues (Telugu/Malayalam/Indic/Thai/etc. + English): apply inline {\\fn...} overrides
        only at script boundaries so native glyphs use Noto Sans and Latin uses the chosen font.
    """
    clean = raw_text.replace("{", "(").replace("}", ")").replace("\\", "/")
    if not clean:
        return ""

    if has_rtl and any(_classify_char_script(ch) in _RTL_SCRIPTS for ch in clean):
        return f"\u202b{clean}\u202c"

    # Determine font for each character while keeping neutral spaces/digits/punctuation glued
    # to the adjacent script run so shaping and kerning are never broken.
    char_fonts: List[Optional[str]] = []
    for ch in clean:
        sc = _classify_char_script(ch)
        if sc == "latin":
            char_fonts.append(latin_font)
        elif sc and sc in _SCRIPT_TO_FONT:
            char_fonts.append(_SCRIPT_TO_FONT[sc])
        else:
            char_fonts.append(None)

    # Forward-fill then backward-fill neutral characters with nearest script font
    last_font: Optional[str] = None
    for i, f in enumerate(char_fonts):
        if f is not None:
            last_font = f
        elif last_font is not None:
            char_fonts[i] = last_font
    next_font: str = base_font
    for i in range(len(char_fonts) - 1, -1, -1):
        if char_fonts[i] is not None:
            next_font = char_fonts[i] or base_font
        else:
            char_fonts[i] = next_font

    # Group contiguous identical font runs
    runs: List[Tuple[str, str]] = []
    for ch, f in zip(clean, char_fonts):
        run_font = f or base_font
        if runs and runs[-1][0] == run_font:
            runs[-1] = (run_font, runs[-1][1] + ch)
        else:
            runs.append((run_font, ch))

    parts: List[str] = []
    current_font = base_font
    for run_font, seg in runs:
        if run_font != current_font:
            parts.append(f"{{\\fn{run_font}}}")
            current_font = run_font
        parts.append(seg)
    if current_font != base_font:
        parts.append(f"{{\\fn{base_font}}}")

    return "".join(parts)


def _write_ass_subtitles(
    words: List[Dict[str, Any]],
    start_sec: float,
    end_sec: float,
    ass_path: str,
    subtitle_font: Optional[str] = None,
    subtitle_color: Optional[str] = None,
    outline_color: Optional[str] = None,
    position: Optional[str] = None,
    size: Optional[str] = None,
    bg_box: Optional[bool] = None,
) -> bool:
    clip_words = [
        w for w in words if w["end"] >= start_sec and w["start"] <= end_sec
    ]
    if not clip_words:
        return False

    latin_font = subtitle_font if subtitle_font in VERIFIED_SUBTITLE_FONTS else SUBTITLE_FONT
    chosen_font, script_counts, has_rtl = _select_base_subtitle_font(clip_words, latin_font)
    primary_ass = _hex_to_ass_bgr(subtitle_color or SUBTITLE_COLOR, "&H00FFFFFF")
    outline_ass = _hex_to_ass_bgr(outline_color or SUBTITLE_OUTLINE_COLOR, "&H00000000")
    pos = (position or SUBTITLE_POSITION).lower()
    sz_key = (size or SUBTITLE_SIZE).lower()
    use_box = SUBTITLE_BG_BOX if bg_box is None else bool(bg_box)

    font_size = 54 if sz_key == "compact" else (74 if sz_key == "large" else 64)
    alignment = 8 if pos == "top" else (5 if pos == "middle" else 2)
    margin_v = 220 if pos == "top" else (0 if pos == "middle" else 290)
    border_style = 3 if use_box else 1
    back_colour = "&HC8000000" if use_box else "&H80000000"
    outline_width = 12 if use_box else 5
    shadow_depth = 0 if use_box else 2

    header = (
        "[Script Info]\n"
        "ScriptType: v4.00+\n"
        "PlayResX: 1080\n"
        "PlayResY: 1920\n"
        "ScaledBorderAndShadow: yes\n\n"
        "[V4+ Styles]\n"
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, "
        "Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, "
        "Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n"
        f"Style: ShortsBold,{chosen_font},{font_size},{primary_ass},&H0000D7FF,{outline_ass},{back_colour},"
        f"-1,0,0,0,100,100,0,0,{border_style},{outline_width},{shadow_depth},{alignment},72,72,{margin_v},1\n\n"
        "[Events]\n"
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"
    )

    clip_duration = max(0.5, end_sec - start_sec)
    raw_cues: List[Tuple[float, float, str]] = []
    chunk: List[Dict[str, Any]] = []

    for w in clip_words:
        if chunk:
            gap = w["start"] - chunk[-1]["end"]
            chunk_span = w["end"] - chunk[0]["start"]
            prev_ends_sentence = bool(re.search(r'[.?!।؟۔]["\')\]]*$', str(chunk[-1]["word"]).strip()))
            # Split cleanly at sentence endings, natural pauses, or once phrase hits 4 words / 2.6s
            if prev_ends_sentence or gap > 0.38 or len(chunk) >= 4 or chunk_span >= 2.6:
                rel_s = max(0.0, chunk[0]["start"] - start_sec)
                rel_e = min(clip_duration, max(rel_s + 0.5, chunk[-1]["end"] - start_sec))
                caption_txt = " ".join(str(x["word"]) for x in chunk)
                raw_cues.append((rel_s, rel_e, caption_txt))
                chunk = []
        chunk.append(w)

    if chunk:
        rel_s = max(0.0, chunk[0]["start"] - start_sec)
        rel_e = min(clip_duration, max(rel_s + 0.5, chunk[-1]["end"] - start_sec))
        caption_txt = " ".join(str(x["word"]) for x in chunk)
        raw_cues.append((rel_s, rel_e, caption_txt))

    # Extend short cue dwell times smoothly up to next cue start - 0.04s so subtitles never flash off screen too quickly
    events: List[str] = []
    for idx, (rel_s, rel_e, caption_txt) in enumerate(raw_cues):
        next_s = raw_cues[idx + 1][0] if idx + 1 < len(raw_cues) else clip_duration
        max_end = min(clip_duration, max(rel_e, next_s - 0.04)) if idx + 1 < len(raw_cues) else clip_duration
        comfortable_end = min(max_end, max(rel_e + 0.25, rel_s + 1.15))
        final_e = max(rel_e, comfortable_end)
        if final_e <= rel_s:
            final_e = min(clip_duration, rel_s + 0.4)
        styled_txt = _format_ass_mixed_script_text(caption_txt, chosen_font, latin_font, has_rtl)
        events.append(f"Dialogue: 0,{_ass_ts(rel_s)},{_ass_ts(final_e)},ShortsBold,,0,0,0,,{styled_txt}")

    active_scripts = {k: v for k, v in script_counts.items() if v > 0}
    logger.info(
        "[SUBTITLE_STYLE] font=%s latin_font=%s rtl=%s cues=%d pos=%s size=%s scripts=%s",
        chosen_font,
        latin_font,
        has_rtl,
        len(events),
        pos,
        sz_key,
        json.dumps(active_scripts),
    )

    with open(ass_path, "w", encoding="utf-8") as fh:
        fh.write(header + "\n".join(events) + "\n")
    return True


def _probe_video_dimensions(media_path: str) -> Tuple[int, int]:
    out = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=width,height",
            "-of",
            "csv=s=x:p=0",
            media_path,
        ],
        text=True,
    ).strip()
    parts = out.split("x")
    if len(parts) == 2:
        return max(2, int(parts[0])), max(2, int(parts[1]))
    return 1280, 720


def _build_piecewise_crop_x_expr(samples: List[Tuple[float, float]], crop_w: int = 1080) -> str:
    """Builds a compact FFmpeg per-frame linear interpolation expression clipped inside bounds."""
    if not samples:
        return f"(iw-{crop_w})/2"
    # Compress monotonic / near-stationary intermediate points so FFmpeg filtergraph stays lean
    reduced: List[Tuple[float, float]] = [samples[0]]
    min_delta = max(4.0, crop_w * 0.015)
    for pt in samples[1:-1]:
        prev_t, prev_x = reduced[-1]
        if abs(pt[1] - prev_x) >= min_delta or (pt[0] - prev_t) >= 3.0:
            reduced.append(pt)
    if len(samples) > 1:
        reduced.append(samples[-1])

    if len(reduced) == 1 or max(abs(p[1] - reduced[0][1]) for p in reduced) < max(3.0, crop_w * 0.01):
        fixed_x = int(round(reduced[0][1]))
        return f"clip({fixed_x},0,iw-{crop_w})"

    expr = f"{reduced[-1][1]:.1f}"
    for i in range(len(reduced) - 2, -1, -1):
        t0, x0 = reduced[i]
        t1, x1 = reduced[i + 1]
        dt = max(0.05, t1 - t0)
        slope = (x1 - x0) / dt
        if abs(slope) < 0.05:
            seg_expr = f"{x0:.1f}"
        else:
            seg_expr = f"({x0:.1f}+({slope:.2f})*(t-{t0:.2f}))"
        expr = f"if(lt(t,{t1:.2f}),{seg_expr},{expr})"
    return f"clip({expr},0,iw-{crop_w})"


def _compute_adaptive_landscape_crop_width(
    src_w: int,
    src_h: int,
    med_face_w_norm: float,
    med_face_h_norm: float,
    max_horiz_spread_norm: float,
    wide_presentation_mode: bool = False,
) -> int:
    """
    Choose an adaptive horizontal crop width that prevents hyper-zooming on horizontal sources
    and automatically widens to preserve dual speakers, close-ups, or screen/presentation content.
    """
    if wide_presentation_mode or max_horiz_spread_norm > 0.28 or med_face_h_norm >= 0.48:
        return src_w - (src_w % 2)
    if med_face_h_norm >= 0.34 or med_face_w_norm >= 0.22:
        target_w = int(round(max(src_h * 1.28, src_w * 0.76)))
    elif med_face_h_norm > 0.0:
        # Balanced ~4:5 / 1:1 crop preserves head, shoulders & gestures without extreme zoom
        target_w = int(round(max(src_h * 0.92, src_w * 0.56)))
    else:
        # Unknown/no faces detected -> keep wide enough to avoid cropping slides or subjects
        target_w = src_w
    target_w = min(src_w, max(int(round(src_h * 0.75)), target_w))
    if target_w % 2 != 0:
        target_w = max(2, target_w - 1)
    return min(src_w - (src_w % 2), target_w)


def _stabilize_shot_anchors(
    anchors: List[Tuple[float, Optional[float], bool]],
    deadzone: float = 0.055,
) -> List[float]:
    """
    Shot-aware stabilizer:
      - Splits stabilization cleanly at scene cuts so camera cuts switch cleanly.
      - Rejects single-frame outlier spikes.
      - Locks stationary speakers to the shot median to eliminate jitter.
      - Applies deadzone + bidirectional EMA only when real movement occurs within a shot.
    """
    if not anchors:
        return []

    shots: List[List[Tuple[int, Optional[float]]]] = []
    current_shot: List[Tuple[int, Optional[float]]] = []
    for idx, (_, cx, is_cut) in enumerate(anchors):
        if is_cut and current_shot:
            shots.append(current_shot)
            current_shot = []
        current_shot.append((idx, cx))
    if current_shot:
        shots.append(current_shot)

    out = [0.5] * len(anchors)
    for shot in shots:
        cleaned: List[Optional[float]] = [cx for _, cx in shot]
        # Reject isolated 1-frame outlier jumps inside the same shot
        for i in range(1, len(cleaned) - 1):
            prev_v, cur_v, next_v = cleaned[i - 1], cleaned[i], cleaned[i + 1]
            if prev_v is not None and cur_v is not None and next_v is not None:
                if abs(cur_v - prev_v) > 0.24 and abs(cur_v - next_v) > 0.24 and abs(prev_v - next_v) <= 0.14:
                    cleaned[i] = None

        known = [(i, v) for i, v in enumerate(cleaned) if v is not None]
        if not known:
            for global_idx, _ in shot:
                out[global_idx] = 0.5
            continue

        filled: List[float] = []
        for i in range(len(cleaned)):
            val = cleaned[i]
            if val is not None:
                filled.append(val)
                continue
            prev_k = [k for k in known if k[0] < i]
            next_k = [k for k in known if k[0] > i]
            if prev_k and next_k:
                i0, c0 = prev_k[-1]
                i1, c1 = next_k[0]
                alpha = (i - i0) / max(1, i1 - i0)
                filled.append(c0 + (c1 - c0) * alpha)
            elif prev_k:
                filled.append(prev_k[-1][1])
            else:
                filled.append(next_k[0][1])

        sorted_known = sorted(v for _, v in known)
        median_cx = sorted_known[len(sorted_known) // 2]
        spread = max(filled) - min(filled)
        if spread <= deadzone * 1.6:
            smoothed = [median_cx] * len(filled)
        else:
            smoothed = [filled[0]]
            for c in filled[1:]:
                prev = smoothed[-1]
                if abs(c - prev) < deadzone:
                    smoothed.append(prev)
                else:
                    smoothed.append(prev * 0.68 + c * 0.32)
            for i in range(len(smoothed) - 2, -1, -1):
                smoothed[i] = smoothed[i] * 0.72 + smoothed[i + 1] * 0.28

        for (global_idx, _), s_val in zip(shot, smoothed):
            out[global_idx] = max(0.05, min(0.95, s_val))

    return out


def _detect_gaming_facecam_layout(
    frames_gray: List[Any],
    faces_per_frame: List[List[Tuple[float, float, float, float]]],
    proc_w: int,
    proc_h: int,
    cv2: Any,
    np: Any,
) -> Optional[Dict[str, Any]]:
    """
    Strictly detect gaming / reaction videos that embed a small streamer facecam PiP in one corner
    over active full-screen gameplay. Explicitly rejects talking-head, interview, or split-screen clips.
    """
    if len(frames_gray) < 3:
        return None

    center_face_frames = 0
    total_face_frames = 0
    large_face_frames = 0
    dual_speaker_frames = 0
    corner_hits: Dict[str, List[Tuple[float, float, float, float]]] = {
        "TL": [], "TR": [], "BL": [], "BR": []
    }

    for f_faces in faces_per_frame:
        if not f_faces:
            continue
        total_face_frames += 1
        # Check for dual horizontally separated faces (podcast/split-screen -> reject gaming PiP)
        if len(f_faces) >= 2:
            cxs = [fx + fw * 0.5 for fx, _, fw, _ in f_faces]
            if max(cxs) - min(cxs) > 0.28:
                dual_speaker_frames += 1

        for (fx, fy, fw, fh) in f_faces:
            cx = fx + fw * 0.5
            cy = fy + fh * 0.5
            if fw > 0.23 or fh > 0.38:
                large_face_frames += 1
                break
            if 0.34 <= cx <= 0.66 and 0.16 <= cy <= 0.84:
                center_face_frames += 1
            elif cx < 0.35 and cy < 0.44:
                corner_hits["TL"].append((fx, fy, fw, fh))
            elif cx > 0.65 and cy < 0.44:
                corner_hits["TR"].append((fx, fy, fw, fh))
            elif cx < 0.35 and cy > 0.56:
                corner_hits["BL"].append((fx, fy, fw, fh))
            elif cx > 0.65 and cy > 0.56:
                corner_hits["BR"].append((fx, fy, fw, fh))

    if total_face_frames == 0:
        return None
    if large_face_frames > max(1, int(total_face_frames * 0.20)):
        return None
    if dual_speaker_frames > max(1, int(total_face_frames * 0.20)):
        return None
    if center_face_frames > max(1, int(total_face_frames * 0.22)):
        return None

    best_corner, best_boxes = max(corner_hits.items(), key=lambda kv: len(kv[1]))
    min_required = max(3, int(len(frames_gray) * 0.40))
    if len(best_boxes) < min_required:
        return None

    cxs = [b[0] + b[2] * 0.5 for b in best_boxes]
    cys = [b[1] + b[3] * 0.5 for b in best_boxes]
    if float(np.std(cxs)) > 0.08 or float(np.std(cys)) > 0.08:
        return None

    med_fx = float(np.median([b[0] for b in best_boxes]))
    med_fy = float(np.median([b[1] for b in best_boxes]))
    med_fw = float(np.median([b[2] for b in best_boxes]))
    med_fh = float(np.median([b[3] for b in best_boxes]))

    cam_w_norm = max(0.22, min(0.34, med_fw * 2.55))
    cam_h_norm = max(0.22, min(0.38, med_fh * 2.35))
    cam_x_norm = 0.0 if best_corner in ("TL", "BL") else max(0.0, 1.0 - cam_w_norm)
    cam_y_norm = 0.0 if best_corner in ("TL", "TR") else max(0.0, 1.0 - cam_h_norm)

    # Refine anchoring if face sits slightly inset from exact screen edge
    if best_corner in ("TL", "BL") and med_fx > 0.08:
        cam_x_norm = max(0.0, min(0.14, med_fx - cam_w_norm * 0.28))
    elif best_corner in ("TR", "BR") and (med_fx + med_fw) < 0.92:
        cam_x_norm = max(0.55, min(1.0 - cam_w_norm, med_fx + med_fw + cam_w_norm * 0.28 - cam_w_norm))

    # Measure gameplay activity & rectangular border edges outside the corner webcam box
    x0 = max(0, min(proc_w - 1, int(round(cam_x_norm * proc_w))))
    y0 = max(0, min(proc_h - 1, int(round(cam_y_norm * proc_h))))
    x1 = max(x0 + 1, min(proc_w, int(round((cam_x_norm + cam_w_norm) * proc_w))))
    y1 = max(y0 + 1, min(proc_h, int(round((cam_y_norm + cam_h_norm) * proc_h))))

    outside_mask = np.ones((proc_h, proc_w), dtype=bool)
    outside_mask[y0:y1, x0:x1] = False

    motion_diffs: List[float] = []
    edge_scores: List[float] = []
    border_scores: List[float] = []
    inner_x = x1 if best_corner in ("TL", "BL") else x0
    inner_y = y1 if best_corner in ("TL", "TR") else y0

    for idx, g in enumerate(frames_gray[:14]):
        gx = cv2.Sobel(g, cv2.CV_16S, 1, 0, ksize=3)
        gy = cv2.Sobel(g, cv2.CV_16S, 0, 1, ksize=3)
        abs_gx = np.abs(gx)
        abs_gy = np.abs(gy)
        edge_scores.append(float(np.mean(abs_gx[outside_mask] + abs_gy[outside_mask])))

        bx0, bx1 = max(0, inner_x - 8), min(proc_w, inner_x + 8)
        by0, by1 = max(0, inner_y - 8), min(proc_h, inner_y + 8)
        v_band = float(np.max(np.mean(abs_gx[y0:y1, bx0:bx1], axis=0))) if bx1 > bx0 and y1 > y0 else 0.0
        h_band = float(np.max(np.mean(abs_gy[by0:by1, x0:x1], axis=1))) if by1 > by0 and x1 > x0 else 0.0
        border_scores.append((v_band + h_band) * 0.5)

        if idx > 0:
            diff = cv2.absdiff(g, frames_gray[idx - 1])
            motion_diffs.append(float(np.mean(diff[outside_mask])))

    avg_outside_motion = float(np.mean(motion_diffs)) if motion_diffs else 0.0
    avg_outside_edges = float(np.mean(edge_scores)) if edge_scores else 0.0
    avg_border_strength = float(np.mean(border_scores)) if border_scores else 0.0

    # Require active non-static background/gameplay AND either clear PiP border or HUD edge richness
    if avg_outside_motion < 2.2 or avg_outside_edges < 6.0:
        return None
    if avg_border_strength < 14.0 and avg_outside_motion < 5.0:
        return None

    return {
        "corner": best_corner,
        "cam_x_norm": round(cam_x_norm, 4),
        "cam_y_norm": round(cam_y_norm, 4),
        "cam_w_norm": round(cam_w_norm, 4),
        "cam_h_norm": round(cam_h_norm, 4),
        "corner_hits": len(best_boxes),
        "border_strength": round(avg_border_strength, 1),
        "outside_motion": round(avg_outside_motion, 2),
    }


def _compute_subject_tracking_crop(
    source_path: str,
    start_sec: float,
    end_sec: float,
    src_dims: Optional[Tuple[int, int]] = None,
) -> tuple[str, bool, Dict[str, Any]]:
    """
    Adaptive framing & stabilized subject tracking:
      - Detects Gaming + Corner Facecam PiP strictly and builds 1080x1920 top-facecam + full-gameplay split.
      - Uses adaptive crop width + clean black letterboxing instead of extreme 608x1080 hyper-zoom.
      - Uses scene-cut MAD reset, upper/mid face priority, hysteresis, outlier rejection, and deadzone hold.
    Returns (filter_spec, is_filter_complex, track_info).
    """
    try:
        src_w, src_h = src_dims if src_dims else _probe_video_dimensions(source_path)
    except Exception:
        return "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920", False, {
            "mode": "center_fallback",
            "reason": "probe_failed",
        }

    # Vertical/narrow source already fits 9:16 cleanly with simple center crop
    if src_w * 1920 <= src_h * 1080:
        return "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920", False, {
            "mode": "portrait_native",
        }

    even_src_h = src_h - (src_h % 2)
    even_src_w = src_w - (src_w % 2)

    if not SUBJECT_TRACKING:
        return (
            "scale=1080:1920:force_original_aspect_ratio=decrease:flags=bilinear,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:black",
            False,
            {"mode": "adaptive_letterbox_tracking_disabled"},
        )

    try:
        import cv2
        import numpy as np
    except Exception as exc:
        logger.warning("OpenCV not installed; falling back to adaptive letterbox (%s)", exc)
        return (
            "scale=1080:1920:force_original_aspect_ratio=decrease:flags=bilinear,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:black",
            False,
            {"mode": "adaptive_letterbox_no_cv2"},
        )

    clip_dur = max(1.0, end_sec - start_sec)
    sample_interval = 1.5 if clip_dur <= 60.0 else 2.0
    sample_fps = 1.0 / sample_interval

    cascade_dir = getattr(getattr(cv2, "data", None), "haarcascades", "")
    cascade_cls = getattr(cv2, "CascadeClassifier", None) or getattr(
        getattr(cv2, "objdetect", None), "CascadeClassifier", None
    )
    frontal = None
    profile = None
    if cascade_dir and callable(cascade_cls):
        try:
            f_path = os.path.join(cascade_dir, "haarcascade_frontalface_default.xml")
            p_path = os.path.join(cascade_dir, "haarcascade_profileface.xml")
            if os.path.exists(f_path):
                frontal = cascade_cls(f_path)
            if os.path.exists(p_path):
                profile = cascade_cls(p_path)
        except Exception as exc:
            logger.warning("OpenCV haar cascade load warning: %s", exc)

    proc_w = 240
    proc_h = max(2, (int(round(src_h * (proc_w / max(1, src_w)))) // 2) * 2)
    frame_size = proc_w * proc_h

    ff_cmd = [
        "ffmpeg",
        "-v",
        "error",
        "-threads",
        "1",
        "-ss",
        f"{start_sec:.2f}",
        "-t",
        f"{clip_dur:.2f}",
        "-i",
        source_path,
        "-an",
        "-sn",
        "-dn",
        "-vf",
        f"fps={sample_fps:.4f},scale={proc_w}:{proc_h}:flags=fast_bilinear,format=gray",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "gray",
        "pipe:1",
    ]
    ff_proc = _run_tracked_subprocess(ff_cmd, timeout=60, text=False)
    raw_bytes = ff_proc.stdout if ff_proc.returncode == 0 and ff_proc.stdout else b""
    num_frames = len(raw_bytes) // frame_size if frame_size > 0 else 0

    frames_gray: List[Any] = []
    faces_per_frame: List[List[Tuple[float, float, float, float]]] = []
    raw_anchors: List[Tuple[float, Optional[float], bool]] = []
    prev_small_gray: Any = None
    prev_cx: float = 0.5
    face_hits = 0
    motion_hits = 0
    face_ws: List[float] = []
    face_hs: List[float] = []
    horiz_spreads: List[float] = []
    scene_cuts = 0

    for f_idx in range(num_frames):
        rel_t = f_idx * sample_interval
        chunk = raw_bytes[f_idx * frame_size : (f_idx + 1) * frame_size]
        gray = np.frombuffer(chunk, dtype=np.uint8).reshape((proc_h, proc_w))
        frames_gray.append(gray)
        eq_gray = cv2.equalizeHist(gray)

        is_scene_cut = False
        if prev_small_gray is not None:
            luma_mad = float(np.mean(np.abs(gray.astype(np.int16) - prev_small_gray.astype(np.int16))))
            if luma_mad >= 28.0:
                is_scene_cut = True
                prev_cx = 0.5
                scene_cuts += 1

        frame_boxes: List[Tuple[float, float, float, float]] = []
        candidates: List[Tuple[float, float]] = []
        if frontal is not None and not frontal.empty():
            faces = frontal.detectMultiScale(
                eq_gray, scaleFactor=1.18, minNeighbors=3, minSize=(16, 16)
            )
            for (fx, fy, fw_box, fh_box) in faces:
                nx, ny = fx / float(proc_w), fy / float(proc_h)
                nw, nh = fw_box / float(proc_w), fh_box / float(proc_h)
                frame_boxes.append((nx, ny, nw, nh))
                cx = nx + nw * 0.5
                cy = ny + nh * 0.5
                area_ratio = nw * nh
                upper_mid_bonus = 0.14 if 0.12 <= cy <= 0.72 else -0.10
                # Strong hysteresis prevents small background faces from stealing focus
                dist_penalty = 0.0 if is_scene_cut else (abs(cx - prev_cx) * 0.65)
                center_bonus = 0.08 * (1.0 - abs(cx - 0.5))
                candidates.append((area_ratio * 3.0 + upper_mid_bonus + center_bonus - dist_penalty, cx))

        if not candidates and profile is not None and not profile.empty():
            p_faces = profile.detectMultiScale(
                eq_gray, scaleFactor=1.2, minNeighbors=3, minSize=(16, 16)
            )
            for (fx, fy, fw_box, fh_box) in p_faces:
                nx, ny = fx / float(proc_w), fy / float(proc_h)
                nw, nh = fw_box / float(proc_w), fh_box / float(proc_h)
                frame_boxes.append((nx, ny, nw, nh))
                cx = nx + nw * 0.5
                area_ratio = nw * nh
                dist_penalty = 0.0 if is_scene_cut else (abs(cx - prev_cx) * 0.60)
                candidates.append((area_ratio * 2.4 - dist_penalty, cx))

            if not candidates and (face_hits == 0 or f_idx % 2 == 0):
                flipped = cv2.flip(eq_gray, 1)
                pf_flip = profile.detectMultiScale(
                    flipped, scaleFactor=1.2, minNeighbors=3, minSize=(16, 16)
                )
                for (fx, fy, fw_box, fh_box) in pf_flip:
                    nw, nh = fw_box / float(proc_w), fh_box / float(proc_h)
                    cx = 1.0 - ((fx + fw_box * 0.5) / float(proc_w))
                    nx = max(0.0, cx - nw * 0.5)
                    ny = fy / float(proc_h)
                    frame_boxes.append((nx, ny, nw, nh))
                    area_ratio = nw * nh
                    dist_penalty = 0.0 if is_scene_cut else (abs(cx - prev_cx) * 0.60)
                    candidates.append((area_ratio * 2.3 - dist_penalty, cx))

        faces_per_frame.append(frame_boxes)
        if frame_boxes:
            for (_, _, nw, nh) in frame_boxes:
                face_ws.append(nw)
                face_hs.append(nh)
            if len(frame_boxes) >= 2:
                f_cxs = [b[0] + b[2] * 0.5 for b in frame_boxes]
                horiz_spreads.append(max(f_cxs) - min(f_cxs))

        chosen_cx: Optional[float] = None
        if candidates:
            candidates.sort(key=lambda c: -c[0])
            chosen_cx = max(0.08, min(0.92, candidates[0][1]))
            prev_cx = chosen_cx
            face_hits += 1
        elif prev_small_gray is not None and not is_scene_cut:
            diff = cv2.absdiff(gray, prev_small_gray)
            _, thresh = cv2.threshold(diff, 26, 255, cv2.THRESH_BINARY)
            _, xs = np.where(thresh > 0)
            if 35 <= len(xs) <= int(frame_size * 0.35):
                motion_cx = float(np.median(xs)) / proc_w
                chosen_cx = max(0.12, min(0.88, motion_cx))
                prev_cx = chosen_cx
                motion_hits += 1

        prev_small_gray = gray.copy()
        raw_anchors.append((rel_t, chosen_cx, is_scene_cut))

    # 1. Gaming + Corner Facecam PiP layout detection (strict multi-signal check)
    gaming_pip = _detect_gaming_facecam_layout(
        frames_gray, faces_per_frame, proc_w, proc_h, cv2, np
    )
    if gaming_pip is not None:
        cam_w = max(64, int(round(gaming_pip["cam_w_norm"] * src_w)) & ~1)
        cam_h = max(64, int(round(gaming_pip["cam_h_norm"] * src_h)) & ~1)
        cam_x = max(0, min(src_w - cam_w, int(round(gaming_pip["cam_x_norm"] * src_w)) & ~1))
        cam_y = max(0, min(src_h - cam_h, int(round(gaming_pip["cam_y_norm"] * src_h)) & ~1))
        filter_graph = (
            f"[0:v]split=2[cam_src][game_src];"
            f"[cam_src]crop={cam_w}:{cam_h}:{cam_x}:{cam_y},"
            f"scale=920:520:force_original_aspect_ratio=decrease:flags=bilinear,"
            f"pad=1080:780:(ow-iw)/2:oh-ih-14:black[top_cam];"
            f"[game_src]scale=1080:900:force_original_aspect_ratio=decrease:flags=bilinear,"
            f"pad=1080:1140:(ow-iw)/2:14:black[bot_game];"
            f"[top_cam][bot_game]vstack=inputs=2"
        )
        return filter_graph, True, {
            "mode": "gaming_facecam_pip",
            "cam_box": [cam_x, cam_y, cam_w, cam_h],
            **gaming_pip,
        }

    # 2. Adaptive horizontal crop width + clean black letterboxing
    med_face_w = float(np.median(face_ws)) if face_ws else 0.0
    med_face_h = float(np.median(face_hs)) if face_hs else 0.0
    max_spread = float(max(horiz_spreads)) if horiz_spreads else 0.0
    wide_presentation = face_hits <= max(1, int(num_frames * 0.15))

    crop_w = _compute_adaptive_landscape_crop_width(
        even_src_w, even_src_h, med_face_w, med_face_h, max_spread, wide_presentation
    )
    max_crop_x = float(max(0, even_src_w - crop_w))

    if max_crop_x < 12 or (face_hits == 0 and motion_hits == 0):
        return (
            "scale=1080:1920:force_original_aspect_ratio=decrease:flags=bilinear,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:black",
            False,
            {
                "mode": "adaptive_wide_letterbox",
                "crop_w": even_src_w,
                "src_dims": [src_w, src_h],
                "samples": len(raw_anchors),
            },
        )

    stabilized_cx = _stabilize_shot_anchors(raw_anchors, deadzone=0.055)
    pixel_samples: List[Tuple[float, float]] = []
    for (t_rel, _, _), cx_val in zip(raw_anchors, stabilized_cx):
        crop_x = max(0.0, min(max_crop_x, cx_val * src_w - (crop_w / 2.0)))
        pixel_samples.append((t_rel, crop_x))

    crop_x_expr = _build_piecewise_crop_x_expr(pixel_samples, crop_w=crop_w)
    xs_only = [p[1] for p in pixel_samples]
    return (
        f"crop={crop_w}:{even_src_h}:x='{crop_x_expr}':y=0,"
        f"scale=1080:1920:force_original_aspect_ratio=decrease:flags=bilinear,"
        f"pad=1080:1920:(ow-iw)/2:(oh-ih)/2:black",
        False,
        {
            "mode": "adaptive_subject_tracked_letterbox",
            "crop_w": crop_w,
            "src_dims": [src_w, src_h],
            "face_hits": face_hits,
            "motion_hits": motion_hits,
            "scene_cuts": scene_cuts,
            "samples": len(pixel_samples),
            "min_x": round(min(xs_only), 1),
            "max_x": round(max(xs_only), 1),
        },
    )


def _render_single_clip(
    source_path: str,
    words: List[Dict[str, Any]],
    clip: Dict[str, Any],
    src_dims: Optional[Tuple[int, int]] = None,
    threads: int = 1,
) -> Dict[str, Any]:
    idx = clip["index"]
    ass_path = os.path.join(JOB_DIR, f"short_{idx}.ass")
    out_mp4 = os.path.join(JOB_DIR, clip["filename"])
    has_subs = _write_ass_subtitles(words, clip["start_sec"], clip["end_sec"], ass_path)

    filter_spec, is_complex, track_info = _compute_subject_tracking_crop(
        source_path, float(clip["start_sec"]), float(clip["end_sec"]), src_dims=src_dims
    )
    clip["tracking"] = track_info
    logger.info(
        "[SUBJECT_TRACKING] clip=%d font=%s color=%s outline=%s pos=%s size=%s bg_box=%s tracking=%s",
        idx,
        SUBTITLE_FONT,
        SUBTITLE_COLOR,
        SUBTITLE_OUTLINE_COLOR,
        SUBTITLE_POSITION,
        SUBTITLE_SIZE,
        SUBTITLE_BG_BOX,
        json.dumps(track_info),
    )
    if has_subs and os.path.exists(ass_path):
        escaped_ass = ass_path.replace("\\", "/").replace(":", "\\:")
        filter_spec += f",ass='{escaped_ass}'"

    duration = max(1.0, clip["end_sec"] - clip["start_sec"])
    ffmpeg_cmd = [
        "ffmpeg",
        "-y",
        "-ss",
        f"{clip['start_sec']:.2f}",
        "-i",
        source_path,
        "-t",
        f"{duration:.2f}",
    ]
    if is_complex:
        ffmpeg_cmd.extend(["-filter_complex", f"{filter_spec}[vout]", "-map", "[vout]", "-map", "0:a?"])
    else:
        ffmpeg_cmd.extend(["-vf", filter_spec])

    ffmpeg_cmd.extend(
        [
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-crf",
            "25",
            "-maxrate",
            "3500k",
            "-bufsize",
            "7000k",
            "-pix_fmt",
            "yuv420p",
            "-threads",
            str(max(1, threads)),
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-movflags",
            "+faststart",
            out_mp4,
        ]
    )
    proc = _run_tracked_subprocess(ffmpeg_cmd)
    if os.path.exists(ass_path):
        os.remove(ass_path)
    if proc.returncode != 0 or not os.path.exists(out_mp4):
        err_msg = (proc.stderr or b"FFmpeg encode failed").decode("utf-8", "ignore")
        raise RuntimeError(f"FFmpeg render error on clip {idx}: {err_msg[-240:]}")
    sz = os.path.getsize(out_mp4)
    clip["size_bytes"] = sz
    cost_tracker.record_generated_clip(sz)
    _update_state(generated_shorts=cost_tracker.generated_shorts)
    return {"clip": clip, "path": out_mp4}


def _render_shorts_and_zip(
    source_path: str, words_by_clip: Dict[int, List[Dict[str, Any]]], hooks: List[Dict[str, Any]]
) -> tuple[List[Dict[str, Any]], bool, Optional[str]]:
    """
    Renders Shorts in 2-clip parallel batches, checking the cost guard between batches
    so any budget trip stops further rendering cleanly and preserves completed Shorts.
    """
    cost_tracker.check_limits("before_render")
    _update_state(stage="rendering_shorts", message=f"Rendering {len(hooks)} vertical 1080x1920 Shorts...")

    try:
        src_dims: Optional[Tuple[int, int]] = _probe_video_dimensions(source_path)
    except Exception:
        src_dims = None

    completed_clips: List[Dict[str, Any]] = []
    completed_paths: List[str] = []
    guard_reason: Optional[str] = None

    batch_size = 2
    for offset in range(0, len(hooks), batch_size):
        checkpoint = f"after_clip_{len(completed_clips)}" if completed_clips else "render_batch_start"
        try:
            cost_tracker.check_limits(checkpoint)
        except CostGuardTriggeredError as exc:
            guard_reason = exc.reason
            if not completed_clips:
                raise
            logger.warning("Cost guard triggered mid-render after %d clips: %s", len(completed_clips), guard_reason)
            break

        batch = hooks[offset : offset + batch_size]
        clip_threads = 2 if len(batch) == 1 else 1
        with concurrent.futures.ThreadPoolExecutor(max_workers=len(batch)) as pool:
            futures = [
                pool.submit(
                    _render_single_clip,
                    source_path,
                    words_by_clip.get(clip["index"], []),
                    clip,
                    src_dims,
                    clip_threads,
                )
                for clip in batch
            ]
            for fut in futures:
                res = fut.result()
                completed_clips.append(res["clip"])
                completed_paths.append(res["path"])

    if os.path.exists(source_path):
        os.remove(source_path)

    zip_path = os.path.join(JOB_DIR, "shorts_bundle.zip")
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_STORED) as zf:
        for mp4_path in completed_paths:
            zf.write(mp4_path, arcname=os.path.basename(mp4_path))

    return completed_clips, guard_reason is not None, guard_reason


def _run_cost_watchdog() -> None:
    """Independent 2-second monitor checking runtime/cost limits while pipeline executes."""
    while True:
        time.sleep(2.0)
        with state_lock:
            st = job_state.get("stage", "")
            wiped = job_state.get("wiped", False)
        if wiped or st in {"ready", "failed", "wiped"}:
            return
        try:
            cost_tracker.check_limits("watchdog_tick")
        except CostGuardTriggeredError as exc:
            logger.warning("Background cost watchdog tripped for job %s: %s", JOB_ID, exc.reason)
            return


def _run_pipeline() -> None:
    global worker_startup_sec
    cookies_file: Optional[str] = None
    duration = 0.0
    try:
        check_disk_space("/tmp")
        _start_whisper_preload()
        worker_startup_sec = time.monotonic() - JOB_START_TS
        threading.Thread(target=_run_cost_watchdog, daemon=True).start()

        cost_tracker.check_limits("pipeline_start")

        canonical_yt_url: Optional[str] = None
        vtt_future: Optional[concurrent.futures.Future[Optional[str]]] = None
        vtt_pool: Optional[concurrent.futures.ThreadPoolExecutor] = None
        if INPUT_MODE == "youtube":
            canonical_yt_url = _validate_youtube_url(YOUTUBE_URL)
            if WAIT_FOR_COOKIES and not YT_COOKIES_GZ_B64 and not YT_COOKIES_B64:
                _update_state(stage="downloading_video", message="Syncing session cookies...")
                cookies_ready_event.wait(timeout=15)
            cookies_file = _decode_cookies()
            vtt_pool = concurrent.futures.ThreadPoolExecutor(max_workers=1)
            vtt_future = vtt_pool.submit(_try_fetch_vtt, canonical_yt_url, cookies_file)
            source_path, duration = _fetch_youtube_video(canonical_yt_url, cookies_file)
        else:
            upload_ready_event.wait(timeout=max(300, YT_DLP_TIMEOUT_SEC))
            source_path = os.path.join(JOB_DIR, "input.mp4")
            if not os.path.exists(source_path):
                raise RuntimeError("Uploaded video file did not arrive.")
            duration = _probe_duration_ffprobe(source_path)
            if duration > MAX_VIDEO_DURATION_SEC:
                raise ValueError(f"Please upload a video {MAX_VIDEO_DURATION_LABEL} or shorter.")
            _update_state(duration_sec=duration)

        cost_tracker.check_limits("after_download")

        words_by_clip: Dict[int, List[Dict[str, Any]]] = {}
        if duration <= SHORT_SINGLE_PASS_LIMIT_SEC:
            if vtt_pool:
                vtt_pool.shutdown(wait=False)
            words, _ = _transcribe_single_pass_short(source_path)
            word_count = len(words)
            _update_state(word_count=word_count)
            if word_count < MIN_SPEECH_WORDS:
                raise ValueError("No speech detected to generate Shorts.")
            hooks = _select_viral_hooks(words, duration)
            for clip in hooks:
                words_by_clip[clip["index"]] = words
        else:
            discovery_words: List[Dict[str, Any]] = []
            detected_lang: Optional[str] = None
            vtt_path: Optional[str] = None
            if vtt_future:
                try:
                    vtt_path = vtt_future.result(timeout=4)
                except Exception:
                    vtt_path = None
                finally:
                    if vtt_pool:
                        vtt_pool.shutdown(wait=False)

            if vtt_path:
                _update_state(stage="transcribing", message="Reading YouTube subtitles for instant highlight discovery...")
                discovery_words = _parse_vtt_words(vtt_path)
                vtt_name = os.path.basename(vtt_path).lower()
                lang_match = re.search(r"\.([a-z]{2})(?:-[a-z0-9]+)?\.vtt$", vtt_name)
                if lang_match:
                    detected_lang = lang_match.group(1)
                if discovery_words:
                    resolved_vtt_lang = _resolve_spoken_language(detected_lang, 0.90, discovery_words)
                    discovery_words = _normalize_clip_words_for_language(discovery_words, resolved_vtt_lang)
                    detected_lang = resolved_vtt_lang
                try:
                    os.remove(vtt_path)
                except OSError:
                    pass

            if len(discovery_words) < MIN_SPEECH_WORDS:
                discovery_words, detected_lang = _discover_hooks_fast_tiny(source_path, duration)

            word_count = len(discovery_words)
            _update_state(word_count=word_count)
            if word_count < MIN_SPEECH_WORDS:
                raise ValueError("No speech detected to generate Shorts.")

            hooks = _select_viral_hooks(discovery_words, duration)
            words_by_clip = _transcribe_selected_clips(
                source_path, hooks, discovery_words, detected_language=detected_lang
            )

        completed_clips, partial_guard_triggered, _ = _render_shorts_and_zip(
            source_path, words_by_clip, hooks
        )

        # Final post-render check if simulated at completion
        if SIMULATE_OVER_BUDGET_STAGE == "after_render_fail":
            cost_tracker.trigger("Simulated over-budget abort after render check")
            raise CostGuardTriggeredError("Simulated over-budget abort after render check")

        cost_audit = cost_tracker.snapshot()
        elapsed_sec = cost_audit["processing_duration_sec"]
        generated_count = len(completed_clips)
        refund_ratio = (
            round(max(0.0, (REQUESTED_SHORTS - generated_count) / max(1, REQUESTED_SHORTS)), 4)
            if partial_guard_triggered and generated_count < REQUESTED_SHORTS
            else 0.0
        )

        _log_cost_audit(cost_audit, duration)
        # Keep safety watchdog at minimum 15m so Next.js always finishes Azure Blob transfer before worker exits
        _start_self_destruct_watchdog(max(900, POST_READY_RETENTION_SECONDS))

        if partial_guard_triggered:
            ready_msg = (
                f"Generated {generated_count} of {REQUESTED_SHORTS} Shorts before reaching the safety "
                f"processing limit ({elapsed_sec:.1f}s). Unused credits have been refunded."
            )
        else:
            ready_msg = (
                f"Shorts rendered in {elapsed_sec:.1f}s and saving to your permanent library."
            )

        _update_state(
            stage="ready",
            message=ready_msg,
            clips=completed_clips,
            generated_shorts=generated_count,
            zip_ready=True,
            elapsed_sec=elapsed_sec,
            cost_guard_triggered=partial_guard_triggered,
            partial_success=partial_guard_triggered,
            credits_refund_ratio=refund_ratio,
            cost_audit=cost_audit,
        )
    except CostGuardTriggeredError as exc:
        logger.error("Cost guard stopped job %s cleanly: %s", JOB_ID, exc.reason)
        cleanup_job_files()
        cost_audit = cost_tracker.snapshot()
        _log_cost_audit(cost_audit, duration)
        user_msg = (
            "Processing could not be completed due to a temporary processing limit. "
            "Your credits have been preserved."
        )
        _update_state(
            stage="failed",
            error=user_msg,
            message=user_msg,
            generated_shorts=0,
            cost_guard_triggered=True,
            credits_refund_ratio=1.0,
            cost_audit=cost_audit,
        )
        _shutdown_after_delay(20.0)
    except Exception as exc:
        logger.error("Job %s failed: %s", JOB_ID, exc)
        cleanup_job_files()
        cost_audit = cost_tracker.snapshot()
        _log_cost_audit(cost_audit, duration)
        _update_state(
            stage="failed",
            error=str(exc),
            message=str(exc),
            generated_shorts=0,
            credits_refund_ratio=1.0,
            cost_audit=cost_audit,
        )
        _shutdown_after_delay(20.0)
    finally:
        if cookies_file and os.path.exists(cookies_file):
            try:
                os.remove(cookies_file)
            except OSError:
                pass


@internal_app.get("/internal/health")
def internal_health(x_job_token: Optional[str] = Header(default=None)) -> JSONResponse:
    _require_token(x_job_token)
    return JSONResponse({"ok": True, "job_id": JOB_ID, "stage": job_state["stage"]})


@internal_app.post("/internal/cookies")
async def internal_cookies(
    request: Request, x_job_token: Optional[str] = Header(default=None)
) -> JSONResponse:
    global streamed_cookies_b64
    _require_token(x_job_token)
    body = await request.json()
    b64 = str(body.get("cookies_b64", "")).strip()
    if b64:
        streamed_cookies_b64 = b64
    cookies_ready_event.set()
    return JSONResponse({"ok": True})


@internal_app.post("/internal/upload")
async def internal_upload(
    request: Request, x_job_token: Optional[str] = Header(default=None)
) -> JSONResponse:
    _require_token(x_job_token)
    if INPUT_MODE != "upload":
        raise HTTPException(status_code=400, detail="Job not configured for upload mode.")
    check_disk_space("/tmp")
    dest = os.path.join(JOB_DIR, "input.mp4")
    total = 0
    max_bytes = 2 * 1024 * 1024 * 1024  # 2 GB
    with open(dest, "wb") as fh:
        async for chunk in request.stream():
            total += len(chunk)
            if total > max_bytes:
                cleanup_job_files()
                raise HTTPException(status_code=413, detail="Upload exceeds 2 GB limit.")
            fh.write(chunk)
    _update_state(stage="uploaded", message="Video uploaded to Fargate ephemeral disk.")
    upload_ready_event.set()
    return JSONResponse({"ok": True, "bytes": total})


@internal_app.get("/internal/status")
def internal_status(x_job_token: Optional[str] = Header(default=None)) -> JSONResponse:
    _require_token(x_job_token)
    with state_lock:
        payload = dict(job_state)
        payload["elapsed_sec"] = round(time.monotonic() - JOB_START_TS, 1)
        if self_destruct_deadline is not None and not payload.get("wiped"):
            payload["self_destruct_remaining_sec"] = max(
                0, int(round(self_destruct_deadline - time.monotonic()))
            )
    return JSONResponse(payload)


def _on_download_complete(tighten_to_zip_grace: bool = False) -> None:
    global active_downloads
    with state_lock:
        active_downloads = max(0, active_downloads - 1)


@internal_app.get("/internal/download/zip")
def internal_download_zip(x_job_token: Optional[str] = Header(default=None)) -> FileResponse:
    global active_downloads
    _require_token(x_job_token)
    with state_lock:
        if job_state.get("wiped") or (
            self_destruct_deadline is not None and time.monotonic() >= self_destruct_deadline
        ):
            raise HTTPException(status_code=410, detail="Retention window expired.")
    zip_path = os.path.realpath(os.path.join(JOB_DIR, "shorts_bundle.zip"))
    if not zip_path.startswith(JOB_DIR + os.sep) or not os.path.exists(zip_path):
        raise HTTPException(status_code=404, detail="ZIP bundle not available.")
    with state_lock:
        active_downloads += 1
    return FileResponse(
        path=zip_path,
        media_type="application/zip",
        filename="shorts_bundle.zip",
        background=BackgroundTask(_on_download_complete, False),
    )


@internal_app.get("/internal/download/clip/{clip_idx}")
def internal_download_clip(
    clip_idx: int, x_job_token: Optional[str] = Header(default=None)
) -> FileResponse:
    global active_downloads
    _require_token(x_job_token)
    with state_lock:
        if job_state.get("wiped") or (
            self_destruct_deadline is not None and time.monotonic() >= self_destruct_deadline
        ):
            raise HTTPException(status_code=410, detail="Retention window expired.")
    if clip_idx < 1 or clip_idx > 5:
        raise HTTPException(status_code=400, detail="Invalid clip index.")
    clip_path = os.path.realpath(os.path.join(JOB_DIR, f"short_{clip_idx}.mp4"))
    if not clip_path.startswith(JOB_DIR + os.sep) or not os.path.exists(clip_path):
        raise HTTPException(status_code=404, detail="Short clip not found.")
    with state_lock:
        active_downloads += 1
    return FileResponse(
        path=clip_path,
        media_type="video/mp4",
        filename=f"short_{clip_idx}.mp4",
        background=BackgroundTask(_on_download_complete, False),
    )


@internal_app.post("/internal/cancel")
def internal_cancel(x_job_token: Optional[str] = Header(default=None)) -> JSONResponse:
    _require_token(x_job_token)
    cancelled_event.set()
    _update_state(
        stage="cancelled",
        zip_ready=False,
        wiped=True,
        credits_refund_ratio=1.0,
        message="Generation cancelled. Terminating subprocesses and cleaning up.",
    )
    _shutdown_after_delay(0.15, force_hard_limit=True)
    return JSONResponse({"ok": True, "cancelled": True})


@internal_app.post("/internal/wipe")
def internal_wipe(x_job_token: Optional[str] = Header(default=None)) -> JSONResponse:
    _require_token(x_job_token)
    _update_state(wiped=True, stage="wiped", zip_ready=False)
    _shutdown_after_delay(0.25, force_hard_limit=True)
    return JSONResponse({"ok": True, "wiping": True})


if __name__ == "__main__":
    threading.Thread(target=_run_pipeline, daemon=True).start()
    uvicorn.run(internal_app, host="0.0.0.0", port=8080, log_level="warning")
