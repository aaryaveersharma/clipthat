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

MAX_VIDEO_DURATION_SEC = 1800  # 30 minutes hard gatekeeper
SHORT_SINGLE_PASS_LIMIT_SEC = 120.0
HARD_DISCOVERY_BUDGET_SEC = 22.0
MAX_DISCOVERY_SAFETY_SEC = 32.0
MAX_ACTIVE_PROCESSING_SEC = 480.0  # Hard 8-minute runtime guard prevents runaway tasks
MAX_BEDROCK_CALLS_PER_JOB = 2
MIN_SPEECH_WORDS = 30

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
}

SUBTITLE_FONT = (
    os.environ.get("SUBTITLE_FONT", "DejaVu Sans").strip()
    if os.environ.get("SUBTITLE_FONT", "DejaVu Sans").strip() in VERIFIED_SUBTITLE_FONTS
    else "DejaVu Sans"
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


MAX_COST_PER_SHORT_USD = _parse_positive_float("MAX_COST_PER_SHORT_USD", 0.012)
MIN_JOB_COST_CEILING_USD = _parse_positive_float("MIN_JOB_COST_CEILING_USD", 0.025)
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
        return _run_tracked_subprocess(cmd, timeout=300, text=True)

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
        raise ValueError("Please upload a video 30 minutes or shorter.")

    if not _has_valid_video(output_mp4):
        cost_tracker.check_limits("yt_dlp_retry")
        logger.warning("Primary yt-dlp attempt failed (%s); retrying with android/tv client.", combined_out[:220])
        dl_proc = _run_yt_dlp("youtube:player_client=android,tv,web_safari")
        combined_out = f"{dl_proc.stdout or ''}\n{dl_proc.stderr or ''}"
        if not os.path.exists(output_mp4) and "does not pass filter" in combined_out.lower():
            raise ValueError("Please upload a video 30 minutes or shorter.")

    if not _has_valid_video(output_mp4):
        err = (dl_proc.stderr or dl_proc.stdout or "yt-dlp download failed").strip()
        raise RuntimeError(f"YouTube fetch error: {err[:300]}")

    actual_duration = _probe_duration_ffprobe(output_mp4)
    if actual_duration > MAX_VIDEO_DURATION_SEC:
        raise ValueError("Please upload a video 30 minutes or shorter.")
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
        lang = getattr(info, "language", None)
        return _segments_to_words(segments, offset_sec=0.0), lang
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

    # Sample up to 3 distributed 65s windows across long videos so discovery takes ~10-18s total
    if total_duration <= 210.0:
        windows = [(0.0, min(total_duration, 210.0))]
    else:
        win_len = 65.0
        windows = [
            (0.0, win_len),
            (max(0.0, total_duration * 0.38), win_len),
            (max(0.0, min(total_duration - win_len, total_duration * 0.72)), win_len),
        ]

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
    detected_lang: Optional[str] = None
    scan_start = time.monotonic()

    try:
        for s_idx, (offset_s, audio_wav) in enumerate(slice_paths):
            cost_tracker.check_limits("during_discovery_scan")
            segments, info = tiny_model.transcribe(
                audio_wav,
                language=detected_lang,
                word_timestamps=False,
                vad_filter=True,
                vad_parameters={"min_silence_duration_ms": 500},
                beam_size=1,
                temperature=0.0,
                compression_ratio_threshold=2.8,
                condition_on_previous_text=False,
            )
            if not detected_lang:
                detected_lang = getattr(info, "language", None)

            for seg in segments:
                text = (seg.text or "").strip()
                if text:
                    parts = text.split()
                    s_t = float(seg.start) + offset_s
                    e_t = max(s_t + 0.2, float(seg.end) + offset_s)
                    step = (e_t - s_t) / max(1, len(parts))
                    for idx, token in enumerate(parts):
                        words.append(
                            {
                                "word": token,
                                "start": round(s_t + idx * step, 3),
                                "end": round(s_t + (idx + 1) * step, 3),
                            }
                        )

                elapsed_scan = time.monotonic() - scan_start
                if elapsed_scan >= HARD_DISCOVERY_BUDGET_SEC and len(words) >= MIN_SPEECH_WORDS:
                    break
                if elapsed_scan >= MAX_DISCOVERY_SAFETY_SEC:
                    break

            pct = min(99, int(((s_idx + 1) / max(1, len(slice_paths))) * 100))
            _update_state(
                stage="transcribing",
                message=f"Scanning video highlights ({pct}%)...",
            )
            elapsed_scan = time.monotonic() - scan_start
            if (elapsed_scan >= HARD_DISCOVERY_BUDGET_SEC and len(words) >= MIN_SPEECH_WORDS) or elapsed_scan >= MAX_DISCOVERY_SAFETY_SEC:
                logger.info(
                    "Discovery scan finished in %.1fs with %d words (lang=%s); advancing.",
                    elapsed_scan,
                    len(words),
                    detected_lang or "auto",
                )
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

    return words, detected_lang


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
    lang_hint = detected_language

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
                if not lang_hint:
                    lang_hint = getattr(info, "language", None)
                clip_words = _segments_to_words(segments, offset_sec=start_s)
                if not clip_words:
                    clip_words = [
                        w
                        for w in fallback_words
                        if w["end"] >= start_s and w["start"] <= end_s
                    ]
                words_by_clip[idx] = clip_words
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


def _group_words_for_prompt(words: List[Dict[str, Any]]) -> str:
    # Compact transcript blocks (up to 260 lines) keep Bedrock input token spend under ~$0.0002
    lines: List[str] = []
    bucket: List[str] = []
    bucket_start = 0.0
    bucket_end = 0.0
    for w in words:
        if not bucket:
            bucket_start = w["start"]
        bucket.append(w["word"])
        bucket_end = w["end"]
        if len(bucket) >= 14 or (bucket_end - bucket_start) >= 7.0:
            lines.append(f"[{bucket_start:.1f}s-{bucket_end:.1f}s] {' '.join(bucket)}")
            bucket = []
    if bucket:
        lines.append(f"[{bucket_start:.1f}s-{bucket_end:.1f}s] {' '.join(bucket)}")
    return "\n".join(lines[:260])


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
                inferenceConfig={"maxTokens": 900, "temperature": 0.2},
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
    words: List[Dict[str, Any]], total_duration: float, max_clips: int
) -> List[Dict[str, Any]]:
    """Free deterministic hook selector scoring high-density speech windows across the timeline."""
    if total_duration < 30.0:
        end_t = min(59.0, max(1.0, total_duration))
        snippet = " ".join(w["word"] for w in words[:16])[:120] or "Full highlight clip"
        return [
            {
                "index": 1,
                "filename": "short_1.mp4",
                "title": "Top Highlight Short",
                "hook": snippet,
                "start_sec": 0.0,
                "end_sec": round(end_t, 2),
                "duration_sec": round(end_t, 2),
            }
        ]

    target_len = 42.0
    possible_clips = max(1, int(total_duration // 32.0))
    clip_count = min(max_clips, possible_clips)

    # Candidate sliding windows every 12 seconds, scored by word count + punchy punctuation
    candidates: List[tuple[float, float, float]] = []
    pos = 0.0
    while pos + 30.0 <= total_duration + 0.5:
        w_start = max(0.0, pos)
        w_end = min(total_duration, w_start + target_len)
        if w_end - w_start < 30.0:
            w_start = max(0.0, w_end - 30.0)
        seg_words = [w for w in words if w["start"] >= w_start and w["end"] <= w_end]
        if seg_words:
            punct_bonus = sum(
                2.5 for w in seg_words if any(ch in w["word"] for ch in ("?", "!", "%"))
            )
            score = len(seg_words) + punct_bonus
            candidates.append((score, w_start, w_end))
        pos += 14.0

    selected_windows: List[tuple[float, float]] = []
    for _, ws, we in sorted(candidates, key=lambda x: -x[0]):
        if all((we <= s + 2.0 or ws >= e - 2.0) for s, e in selected_windows):
            selected_windows.append((ws, we))
            if len(selected_windows) >= clip_count:
                break

    # Backfill evenly if candidate windows overlapped on tight videos
    if len(selected_windows) < clip_count:
        step = total_duration / clip_count
        for i in range(clip_count):
            if len(selected_windows) >= clip_count:
                break
            ws = max(0.0, i * step)
            we = min(total_duration, ws + target_len)
            if we - ws < 30.0:
                ws = max(0.0, we - 30.0)
            if all((we <= s + 1.0 or ws >= e - 1.0) for s, e in selected_windows):
                selected_windows.append((ws, we))

    selected_windows.sort(key=lambda x: x[0])
    hooks: List[Dict[str, Any]] = []
    for i, (w_start, w_end) in enumerate(selected_windows[:clip_count]):
        seg_words = [w for w in words if w["start"] >= w_start and w["end"] <= w_end]
        if seg_words:
            w_start = max(0.0, seg_words[0]["start"] - 0.15)
            w_end = min(
                total_duration,
                max(w_start + 30.0, min(w_start + 58.0, seg_words[-1]["end"] + 0.2)),
            )
            if w_end - w_start < 30.0:
                w_start = max(0.0, w_end - 30.0)
        hook_text = " ".join(w["word"] for w in seg_words[:14]).strip() or f"Highlight moment #{i + 1}"
        title_words = " ".join(w["word"] for w in seg_words[:6]).strip()
        title = (
            (title_words[:60] + "...")
            if len(title_words) > 60
            else (title_words or f"Viral Highlight #{i + 1}")
        )
        hooks.append(
            {
                "index": i + 1,
                "filename": f"short_{i + 1}.mp4",
                "title": title,
                "hook": hook_text[:160],
                "start_sec": round(w_start, 2),
                "end_sec": round(w_end, 2),
                "duration_sec": round(max(1.0, w_end - w_start), 2),
            }
        )
    return hooks


def _select_viral_hooks(
    words: List[Dict[str, Any]], total_duration: float
) -> List[Dict[str, Any]]:
    cost_tracker.check_limits("before_hook_selection")
    _update_state(stage="selecting_hooks", message="Selecting viral hooks via Bedrock Nova Lite...")
    transcript_text = _group_words_for_prompt(words)
    prompt = (
        f"You are an expert YouTube Shorts editor. Analyze this transcript "
        f"(total duration: {total_duration:.1f}s) and select up to {REQUESTED_SHORTS} high-retention "
        "non-overlapping viral Shorts hooks. Each clip MUST be strictly between 30 and 59 seconds long.\n\n"
        f'Return ONLY valid JSON with a top-level key `hooks` containing up to {REQUESTED_SHORTS} objects:\n'
        '{"hooks": [{"title": "string", "hook": "string", "start_sec": 0.0, "end_sec": 45.0}]}\n\n'
        f"Transcript:\n{transcript_text}\n"
    )

    try:
        raw_reply, in_tokens, out_tokens, model_id = _converse_nova_lite(prompt)
    except (ClientError, RuntimeError) as exc:
        logger.warning("Bedrock Nova Lite unavailable (%s); selecting hooks locally ($0.00).", exc)
        return _local_fallback_hooks(words, total_duration, REQUESTED_SHORTS)

    cleaned = re.sub(r"^```(?:json)?|```$", "", raw_reply.strip(), flags=re.MULTILINE).strip()
    s_idx = cleaned.find("{")
    e_idx = cleaned.rfind("}")
    if s_idx == -1 or e_idx == -1:
        logger.warning("Bedrock JSON parse failed; falling back to local hook selector.")
        return _local_fallback_hooks(words, total_duration, REQUESTED_SHORTS)
    parsed = json.loads(cleaned[s_idx : e_idx + 1])
    raw_hooks = parsed.get("hooks", [])
    if not isinstance(raw_hooks, list) or not raw_hooks:
        logger.warning("Bedrock returned zero hooks; falling back to local hook selector.")
        return _local_fallback_hooks(words, total_duration, REQUESTED_SHORTS)

    validated: List[Dict[str, Any]] = []
    for idx, item in enumerate(raw_hooks[:REQUESTED_SHORTS], start=1):
        start = max(0.0, float(item.get("start_sec", 0.0)))
        end = min(total_duration, float(item.get("end_sec", start + 45.0)))

        if total_duration >= 30.0:
            if end - start > 59.0:
                end = start + 59.0
            if end - start < 30.0:
                end = min(total_duration, start + 35.0)
                if end - start < 30.0:
                    start = max(0.0, end - 30.0)
            if end - start > 59.0:
                end = start + 59.0
        else:
            start = 0.0
            end = min(59.0, total_duration)

        validated.append(
            {
                "index": idx,
                "filename": f"short_{idx}.mp4",
                "title": str(item.get("title", f"Short #{idx}"))[:72],
                "hook": str(item.get("hook", "High-retention moment"))[:160],
                "start_sec": round(start, 2),
                "end_sec": round(end, 2),
                "duration_sec": round(max(1.0, end - start), 2),
            }
        )
    return validated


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

    chosen_font = subtitle_font if subtitle_font in VERIFIED_SUBTITLE_FONTS else SUBTITLE_FONT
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

    for i, w in enumerate(clip_words):
        if chunk:
            gap = w["start"] - chunk[-1]["end"]
            chunk_span = w["end"] - chunk[0]["start"]
            # Split cleanly before long natural pauses or once phrase hits 4 words / 2.6s
            if gap > 0.38 or len(chunk) >= 4 or chunk_span >= 2.6:
                rel_s = max(0.0, chunk[0]["start"] - start_sec)
                rel_e = min(clip_duration, max(rel_s + 0.5, chunk[-1]["end"] - start_sec))
                caption_txt = " ".join(x["word"] for x in chunk).replace("{", "(").replace("}", ")")
                raw_cues.append((rel_s, rel_e, caption_txt))
                chunk = []
        chunk.append(w)

    if chunk:
        rel_s = max(0.0, chunk[0]["start"] - start_sec)
        rel_e = min(clip_duration, max(rel_s + 0.5, chunk[-1]["end"] - start_sec))
        caption_txt = " ".join(x["word"] for x in chunk).replace("{", "(").replace("}", ")")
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
        events.append(f"Dialogue: 0,{_ass_ts(rel_s)},{_ass_ts(final_e)},ShortsBold,,0,0,0,,{caption_txt}")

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


def _compute_subject_tracking_crop(
    source_path: str,
    start_sec: float,
    end_sec: float,
    src_dims: Optional[Tuple[int, int]] = None,
) -> tuple[str, Dict[str, Any]]:
    """
    Ultra-fast single-pass FFmpeg raw grayscale subject tracker (haar face + motion centroid fallback)
    followed by native-resolution crop BEFORE scaling to 1080x1920 for 3x+ render & tracking speed.
    """
    try:
        src_w, src_h = src_dims if src_dims else _probe_video_dimensions(source_path)
    except Exception:
        return "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920", {
            "mode": "center_fallback",
            "reason": "probe_failed",
        }

    # Vertical/narrow source already fits 9:16 cleanly with simple center crop
    if src_w * 1920 <= src_h * 1080:
        return "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920", {
            "mode": "portrait_native",
        }

    # Compute 9:16 crop width at NATIVE source height (crop before upscale saves >65% pixel scaling work!)
    crop_w = int(round(src_h * 1080.0 / 1920.0))
    if crop_w % 2 != 0:
        crop_w += 1
    crop_w = min(src_w, max(2, crop_w))
    even_src_h = src_h - (src_h % 2)
    max_crop_x = float(max(0, src_w - crop_w))
    center_crop_x = max_crop_x / 2.0

    if not SUBJECT_TRACKING or max_crop_x < 12:
        return (
            f"crop={crop_w}:{even_src_h}:x={(src_w - crop_w) // 2}:y=0,scale=1080:1920:flags=bilinear",
            {"mode": "center_disabled"},
        )

    try:
        import cv2
        import numpy as np
    except Exception as exc:
        logger.warning("OpenCV not installed; falling back to center crop (%s)", exc)
        return (
            f"crop={crop_w}:{even_src_h}:x={(src_w - crop_w) // 2}:y=0,scale=1080:1920:flags=bilinear",
            {"mode": "center_no_cv2"},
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

    raw_anchors: List[Tuple[float, Optional[float]]] = []
    prev_small_gray: Any = None
    prev_cx: float = 0.5
    face_hits = 0
    motion_hits = 0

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

    for f_idx in range(num_frames):
        rel_t = f_idx * sample_interval
        chunk = raw_bytes[f_idx * frame_size : (f_idx + 1) * frame_size]
        gray = np.frombuffer(chunk, dtype=np.uint8).reshape((proc_h, proc_w))
        eq_gray = cv2.equalizeHist(gray)

        candidates: List[Tuple[float, float]] = []
        if frontal is not None and not frontal.empty():
            faces = frontal.detectMultiScale(
                eq_gray, scaleFactor=1.18, minNeighbors=3, minSize=(18, 18)
            )
            for (fx, fy, fw_box, fh_box) in faces:
                cx = (fx + fw_box * 0.5) / proc_w
                area_ratio = (fw_box * fh_box) / float(frame_size)
                dist_penalty = abs(cx - prev_cx) * 0.35
                center_bonus = 0.08 * (1.0 - abs(cx - 0.5))
                candidates.append((area_ratio * 2.5 + center_bonus - dist_penalty, cx))

        if not candidates and profile is not None and not profile.empty():
            p_faces = profile.detectMultiScale(
                eq_gray, scaleFactor=1.2, minNeighbors=3, minSize=(18, 18)
            )
            for (fx, fy, fw_box, fh_box) in p_faces:
                cx = (fx + fw_box * 0.5) / proc_w
                area_ratio = (fw_box * fh_box) / float(frame_size)
                candidates.append((area_ratio * 2.2 - abs(cx - prev_cx) * 0.35, cx))

            if not candidates and (face_hits == 0 or f_idx % 2 == 0):
                flipped = cv2.flip(eq_gray, 1)
                pf_flip = profile.detectMultiScale(
                    flipped, scaleFactor=1.2, minNeighbors=3, minSize=(18, 18)
                )
                for (fx, fy, fw_box, fh_box) in pf_flip:
                    cx = 1.0 - ((fx + fw_box * 0.5) / proc_w)
                    area_ratio = (fw_box * fh_box) / float(frame_size)
                    candidates.append((area_ratio * 2.1 - abs(cx - prev_cx) * 0.35, cx))

        chosen_cx: Optional[float] = None
        if candidates:
            candidates.sort(key=lambda c: -c[0])
            chosen_cx = max(0.08, min(0.92, candidates[0][1]))
            prev_cx = chosen_cx
            face_hits += 1
        elif prev_small_gray is not None:
            diff = cv2.absdiff(gray, prev_small_gray)
            _, thresh = cv2.threshold(diff, 22, 255, cv2.THRESH_BINARY)
            _, xs = np.where(thresh > 0)
            if len(xs) >= 30:
                motion_cx = float(np.median(xs)) / proc_w
                chosen_cx = max(0.1, min(0.9, motion_cx))
                prev_cx = chosen_cx
                motion_hits += 1

        prev_small_gray = gray.copy()
        raw_anchors.append((rel_t, chosen_cx))

    if face_hits == 0 and motion_hits == 0:
        return (
            f"crop={crop_w}:{even_src_h}:x={(src_w - crop_w) // 2}:y=0,scale=1080:1920:flags=bilinear",
            {"mode": "center_fallback_no_target", "samples": len(raw_anchors)},
        )

    known = [(i, cx) for i, (_, cx) in enumerate(raw_anchors) if cx is not None]
    filled_cx: List[float] = []
    for i in range(len(raw_anchors)):
        val = raw_anchors[i][1]
        if val is not None:
            filled_cx.append(val)
            continue
        prev_known = [k for k in known if k[0] < i]
        next_known = [k for k in known if k[0] > i]
        if prev_known and next_known:
            i0, c0 = prev_known[-1]
            i1, c1 = next_known[0]
            alpha = (i - i0) / max(1, i1 - i0)
            filled_cx.append(c0 + (c1 - c0) * alpha)
        elif prev_known:
            filled_cx.append(prev_known[-1][1])
        elif next_known:
            filled_cx.append(next_known[0][1])
        else:
            filled_cx.append(0.5)

    smoothed: List[float] = [filled_cx[0]]
    for c in filled_cx[1:]:
        prev = smoothed[-1]
        if abs(c - prev) < 0.04:
            smoothed.append(prev)
        else:
            smoothed.append(prev * 0.62 + c * 0.38)

    for i in range(len(smoothed) - 2, -1, -1):
        smoothed[i] = smoothed[i] * 0.72 + smoothed[i + 1] * 0.28

    pixel_samples: List[Tuple[float, float]] = []
    for (t_rel, _), cx_val in zip(raw_anchors, smoothed):
        crop_x = max(0.0, min(max_crop_x, cx_val * src_w - (crop_w / 2.0)))
        pixel_samples.append((t_rel, crop_x))

    crop_x_expr = _build_piecewise_crop_x_expr(pixel_samples, crop_w=crop_w)
    xs_only = [p[1] for p in pixel_samples]
    return (
        f"crop={crop_w}:{even_src_h}:x='{crop_x_expr}':y=0,scale=1080:1920:flags=bilinear",
        {
            "mode": "subject_tracked",
            "face_hits": face_hits,
            "motion_hits": motion_hits,
            "samples": len(pixel_samples),
            "min_x": round(min(xs_only), 1),
            "max_x": round(max(xs_only), 1),
            "center_x": round(center_crop_x, 1),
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

    vf, track_info = _compute_subject_tracking_crop(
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
        vf += f",ass='{escaped_ass}'"

    duration = max(1.0, clip["end_sec"] - clip["start_sec"])
    proc = _run_tracked_subprocess(
        [
            "ffmpeg",
            "-y",
            "-ss",
            f"{clip['start_sec']:.2f}",
            "-i",
            source_path,
            "-t",
            f"{duration:.2f}",
            "-vf",
            vf,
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
            upload_ready_event.wait(timeout=300)
            source_path = os.path.join(JOB_DIR, "input.mp4")
            if not os.path.exists(source_path):
                raise RuntimeError("Uploaded video file did not arrive.")
            duration = _probe_duration_ffprobe(source_path)
            if duration > MAX_VIDEO_DURATION_SEC:
                raise ValueError("Please upload a video 30 minutes or shorter.")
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
