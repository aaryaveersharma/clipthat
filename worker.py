"""
AWS ECS Fargate Worker (ARM64 / Graviton, 2 vCPU, 4 GB RAM).
Optimized for rapid end-to-end Shorts generation inside ephemeral /tmp/{job_id}/:
  - Immediate uvicorn health binding (Whisper 'base' preloaded concurrently during download)
  - Single-pass yt-dlp + deno EJS solver + concurrent fragments + instant VTT subtitle capture
  - Two-stage transcription for videos > 120s:
      1) Instant YouTube VTT cue parsing OR fast 'tiny' (word_timestamps=False) hook scan
      2) Segment-only audio extraction & 'base' (word_timestamps=True) strictly on selected 30-59s clips
  - Amazon Bedrock (amazon.nova-lite-v1:0) with fast-fail throttling guard -> instant local fallback
  - Parallel 2-worker FFmpeg 9:16 (-preset ultrafast) rendering + styled .ass captions
  - 10-minute self-destruct watchdog + instant post-download wipe & container exit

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
import subprocess
import threading
import time
import zipfile
from typing import Any, Dict, List, Optional
from urllib.parse import parse_qs, urlparse

import boto3
import uvicorn
from botocore.config import Config as BotoConfig
from botocore.exceptions import ClientError
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse

from safety_guard import check_disk_space

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [WORKER] %(levelname)s %(message)s",
)
logger = logging.getLogger("clipforge.worker")

FARGATE_ARM64_HOURLY_USD = 0.079
FARGATE_PER_SEC_USD = FARGATE_ARM64_HOURLY_USD / 3600.0
NOVA_LITE_INPUT_PER_1K_USD = 0.00006
NOVA_LITE_OUTPUT_PER_1K_USD = 0.00024
MAX_VIDEO_DURATION_SEC = 1800  # 30 minutes hard gatekeeper
SHORT_SINGLE_PASS_LIMIT_SEC = 120.0
HARD_DISCOVERY_BUDGET_SEC = 75.0
MAX_DISCOVERY_SAFETY_SEC = 105.0
MIN_SPEECH_WORDS = 40
SELF_DESTRUCT_SECONDS = 600  # 10 minutes
COOKIES_PATH = "/tmp/cookies.txt"
ALLOWED_YT_HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"}

JOB_START_TS = time.monotonic()

JOB_ID = os.environ.get("JOB_ID", "").strip()
JOB_TOKEN = os.environ.get("JOB_TOKEN", "").strip()
INPUT_MODE = os.environ.get("INPUT_MODE", "youtube").strip().lower()
YOUTUBE_URL = os.environ.get("YOUTUBE_URL", "").strip()
AWS_REGION = os.environ.get("AWS_REGION", "us-east-1").strip()
YT_COOKIES_B64 = os.environ.get("YT_COOKIES_B64", "").strip()
YT_COOKIES_GZ_B64 = os.environ.get("YT_COOKIES_GZ_B64", "").strip()
WAIT_FOR_COOKIES = os.environ.get("WAIT_FOR_COOKIES", "").strip() == "1"
WHISPER_MODEL_DIR = os.environ.get("WHISPER_MODEL_DIR", "/opt/whisper-models").strip()
WHISPER_MODEL_SIZE = os.environ.get("WHISPER_MODEL_SIZE", "base").strip()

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
upload_ready_event = threading.Event()
cookies_ready_event = threading.Event()
streamed_cookies_b64: Optional[str] = None
active_downloads = 0
self_destruct_deadline: Optional[float] = None

# Whisper preloader state (loads 'base' in background while video downloads)
whisper_lock = threading.Lock()
preloaded_whisper_model: Any = None
whisper_preload_error: Optional[str] = None
whisper_preload_done = threading.Event()

job_state: Dict[str, Any] = {
    "job_id": JOB_ID,
    "input_mode": INPUT_MODE,
    "stage": "downloading_video" if INPUT_MODE == "youtube" else "awaiting_upload",
    "message": "Fetching YouTube video stream..." if INPUT_MODE == "youtube" else "Container ready for upload.",
    "duration_sec": None,
    "word_count": None,
    "elapsed_sec": 0.0,
    "clips": [],
    "zip_ready": False,
    "wiped": False,
    "error": None,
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
    except OSError as exc:
        logger.warning("Cleanup warning: %s", exc)


def _shutdown_after_delay(delay_sec: float = 0.5) -> None:
    def _exit() -> None:
        time.sleep(delay_sec)
        while True:
            with state_lock:
                busy = active_downloads > 0
            if not busy:
                break
            time.sleep(1.0)
        cleanup_job_files()
        _update_state(wiped=True, stage="wiped", message="Workspace wiped and container stopped.")
        logger.info("Job %s wiped cleanly. Shutting down Fargate container.", JOB_ID)
        os._exit(0)

    threading.Thread(target=_exit, daemon=True).start()


def _start_self_destruct_watchdog(seconds: int = SELF_DESTRUCT_SECONDS) -> None:
    global self_destruct_deadline
    with state_lock:
        self_destruct_deadline = time.monotonic() + seconds

    def _watch() -> None:
        while True:
            time.sleep(2.0)
            with state_lock:
                deadline = self_destruct_deadline
                wiped = job_state.get("wiped", False)
                busy = active_downloads > 0
            if wiped:
                return
            if deadline is not None and time.monotonic() >= deadline and not busy:
                logger.info(
                    "Self-destruct timer (%ss) expired for job %s. Wiping /tmp/%s and exiting.",
                    seconds,
                    JOB_ID,
                    JOB_ID,
                )
                cleanup_job_files()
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
    # Prefer English track if multiple tracks were written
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
        return subprocess.run(cmd, capture_output=True, text=True, check=False)

    def _has_valid_video(path: str) -> bool:
        if not os.path.exists(path) or os.path.getsize(path) < 10240:
            return False
        try:
            return _probe_duration_ffprobe(path) > 0.5
        except Exception:
            return False

    # Pass 1: Default smart client (deno + yt-dlp-ejs + cookies)
    dl_proc = _run_yt_dlp()
    combined_out = f"{dl_proc.stdout or ''}\n{dl_proc.stderr or ''}"

    if not os.path.exists(output_mp4) and "does not pass filter" in combined_out.lower():
        raise ValueError("Please upload a video 30 minutes or shorter.")

    # Pass 2: Fallback without mweb/broken player client variants if initial client failed to produce valid MP4
    if not _has_valid_video(output_mp4):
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
    """Best-effort 5s check for primary English VTT captions; silently falls back to fast tiny Whisper on 429/miss."""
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
            "en,en-orig",
            "--sub-format",
            "vtt",
            "-o",
            sub_tmpl,
        ]
        if cookies_file and os.path.exists(cookies_file):
            cmd.extend(["--cookies", cookies_file])
        cmd.append(canonical_url)
        subprocess.run(cmd, capture_output=True, text=True, check=False, timeout=5)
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
    """Fast WebVTT subtitle parser with rolling duplicate-line suppression."""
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
            # YouTube auto-captions often repeat the previous line at the top of the next rolling cue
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
    subprocess.run(cmd, capture_output=True, check=True)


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


def _transcribe_single_pass_short(video_path: str) -> List[Dict[str, Any]]:
    """Fast single-pass 'base' word-timestamp transcription for short videos (<= 120s)."""
    _update_state(stage="transcribing", message="Extracting audio & syncing word captions...")
    audio_wav = os.path.join(JOB_DIR, "audio_short.wav")
    _extract_audio_wav(video_path, audio_wav)
    model = _consume_preloaded_base_model()
    try:
        segments, _ = model.transcribe(
            audio_wav,
            word_timestamps=True,
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 450},
            beam_size=1,
            condition_on_previous_text=False,
        )
        return _segments_to_words(segments, offset_sec=0.0)
    finally:
        del model
        gc.collect()
        if os.path.exists(audio_wav):
            os.remove(audio_wav)


def _discover_hooks_fast_tiny(video_path: str, total_duration: float) -> List[Dict[str, Any]]:
    """Stage 1 for long videos (> 120s) without subtitles: fast 'tiny' scan with word_timestamps=False."""
    _update_state(stage="transcribing", message="Scanning video for viral hooks (0%)...")
    audio_wav = os.path.join(JOB_DIR, "audio_discovery.wav")
    _extract_audio_wav(video_path, audio_wav)
    tiny_model = _load_whisper_model("tiny")
    words: List[Dict[str, Any]] = []
    scan_start = time.monotonic()
    last_pct = -1

    try:
        segments, _ = tiny_model.transcribe(
            audio_wav,
            word_timestamps=False,
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 500},
            beam_size=1,
            condition_on_previous_text=False,
        )
        for seg in segments:
            text = (seg.text or "").strip()
            if text:
                parts = text.split()
                s_t = float(seg.start)
                e_t = max(s_t + 0.2, float(seg.end))
                step = (e_t - s_t) / max(1, len(parts))
                for idx, token in enumerate(parts):
                    words.append(
                        {
                            "word": token,
                            "start": round(s_t + idx * step, 3),
                            "end": round(s_t + (idx + 1) * step, 3),
                        }
                    )

            pct = min(99, max(1, int((float(seg.end) / max(1.0, total_duration)) * 100)))
            if pct >= last_pct + 8:
                last_pct = pct
                _update_state(
                    stage="transcribing",
                    message=f"Scanning video for viral hooks ({pct}%)...",
                )

            elapsed_scan = time.monotonic() - scan_start
            if elapsed_scan >= HARD_DISCOVERY_BUDGET_SEC and len(words) >= MIN_SPEECH_WORDS:
                logger.info(
                    "Discovery scan budget %.1fs reached with %d words at %.1fs/%.1fs; advancing to hook selection.",
                    elapsed_scan,
                    len(words),
                    float(seg.end),
                    total_duration,
                )
                break
            if elapsed_scan >= MAX_DISCOVERY_SAFETY_SEC:
                logger.warning("Max discovery safety timeout %.1fs reached; advancing.", elapsed_scan)
                break
    finally:
        del tiny_model
        gc.collect()
        if os.path.exists(audio_wav):
            os.remove(audio_wav)

    return words


def _transcribe_selected_clips(
    source_path: str, hooks: List[Dict[str, Any]], fallback_words: List[Dict[str, Any]]
) -> Dict[int, List[Dict[str, Any]]]:
    """Stage 2: Extract ONLY selected 30-59s audio slices and transcribe with 'base' word_timestamps=True."""
    _update_state(
        stage="transcribing",
        message=f"Syncing word-accurate captions across {len(hooks)} selected Shorts...",
    )
    model = _consume_preloaded_base_model()
    words_by_clip: Dict[int, List[Dict[str, Any]]] = {}

    try:
        for clip in hooks:
            idx = clip["index"]
            start_s = float(clip["start_sec"])
            clip_dur = max(1.0, float(clip["end_sec"]) - start_s)
            clip_wav = os.path.join(JOB_DIR, f"clip_{idx}.wav")
            try:
                _extract_audio_wav(source_path, clip_wav, start_sec=start_s, duration_sec=clip_dur)
                segments, _ = model.transcribe(
                    clip_wav,
                    word_timestamps=True,
                    vad_filter=True,
                    vad_parameters={"min_silence_duration_ms": 400},
                    beam_size=1,
                    condition_on_previous_text=False,
                )
                clip_words = _segments_to_words(segments, offset_sec=start_s)
                if not clip_words:
                    clip_words = [
                        w
                        for w in fallback_words
                        if w["end"] >= start_s and w["start"] <= clip["end_sec"]
                    ]
                words_by_clip[idx] = clip_words
            finally:
                if os.path.exists(clip_wav):
                    os.remove(clip_wav)
    finally:
        del model
        gc.collect()

    return words_by_clip


def _group_words_for_prompt(words: List[Dict[str, Any]]) -> str:
    lines: List[str] = []
    bucket: List[str] = []
    bucket_start = 0.0
    bucket_end = 0.0
    for w in words:
        if not bucket:
            bucket_start = w["start"]
        bucket.append(w["word"])
        bucket_end = w["end"]
        if len(bucket) >= 12 or (bucket_end - bucket_start) >= 6.0:
            lines.append(f"[{bucket_start:.1f}s-{bucket_end:.1f}s] {' '.join(bucket)}")
            bucket = []
    if bucket:
        lines.append(f"[{bucket_start:.1f}s-{bucket_end:.1f}s] {' '.join(bucket)}")
    return "\n".join(lines[:450])


def _converse_nova_lite(prompt: str) -> tuple[str, int, int]:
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
        try:
            resp = bedrock.converse(
                modelId=model_id,
                messages=[{"role": "user", "content": [{"text": prompt}]}],
                inferenceConfig={"maxTokens": 1200, "temperature": 0.2},
            )
            text_parts = [
                block.get("text", "")
                for block in resp.get("output", {}).get("message", {}).get("content", [])
            ]
            usage = resp.get("usage", {})
            return (
                "".join(text_parts),
                int(usage.get("inputTokens", 0)),
                int(usage.get("outputTokens", 0)),
            )
        except ClientError as exc:
            last_err = exc
            code = exc.response.get("Error", {}).get("Code", "")
            msg = exc.response.get("Error", {}).get("Message", "")
            if code == "ThrottlingException" or "too many tokens" in msg.lower():
                raise
            if code == "ValidationException" and "inference profile" in msg.lower():
                continue
            raise
    if last_err:
        raise last_err
    raise RuntimeError("Bedrock Nova Lite call failed.")


def _local_fallback_hooks(
    words: List[Dict[str, Any]], total_duration: float
) -> List[Dict[str, Any]]:
    """Deterministic fallback hook selector when Bedrock daily quota is throttled."""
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
    max_clips = min(5, max(1, int(total_duration // 32.0)))
    step = total_duration / max_clips
    hooks: List[Dict[str, Any]] = []
    for i in range(max_clips):
        w_start = max(0.0, i * step)
        w_end = min(total_duration, w_start + target_len)
        if w_end - w_start < 30.0:
            w_start = max(0.0, w_end - 30.0)
        if w_end - w_start > 59.0:
            w_end = w_start + 59.0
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
) -> tuple[List[Dict[str, Any]], int, int, Optional[str]]:
    _update_state(stage="selecting_hooks", message="Selecting viral hooks via Bedrock Nova Lite...")
    transcript_text = _group_words_for_prompt(words)
    prompt = (
        f"You are an expert YouTube Shorts editor. Analyze this transcript "
        f"(total duration: {total_duration:.1f}s) and select up to 5 high-retention non-overlapping "
        "viral Shorts hooks. Each clip MUST be strictly between 30 and 59 seconds long.\n\n"
        "Return ONLY valid JSON with a top-level key `hooks` containing up to 5 objects:\n"
        '{"hooks": [{"title": "string", "hook": "string", "start_sec": 0.0, "end_sec": 45.0}]}\n\n'
        f"Transcript:\n{transcript_text}\n"
    )

    try:
        raw_reply, in_tokens, out_tokens = _converse_nova_lite(prompt)
    except ClientError as exc:
        code = exc.response.get("Error", {}).get("Code", "ClientError")
        msg = exc.response.get("Error", {}).get("Message", str(exc))
        logger.warning("Bedrock Nova Lite throttled/unavailable (%s: %s); selecting hooks locally.", code, msg)
        return _local_fallback_hooks(words, total_duration), 0, 0, f"{code}: {msg}"

    cleaned = re.sub(r"^```(?:json)?|```$", "", raw_reply.strip(), flags=re.MULTILINE).strip()
    s_idx = cleaned.find("{")
    e_idx = cleaned.rfind("}")
    if s_idx == -1 or e_idx == -1:
        logger.warning("Bedrock JSON parse failed; falling back to local hook selector.")
        return _local_fallback_hooks(words, total_duration), in_tokens, out_tokens, "Invalid JSON fallback"
    parsed = json.loads(cleaned[s_idx : e_idx + 1])
    raw_hooks = parsed.get("hooks", [])
    if not isinstance(raw_hooks, list) or not raw_hooks:
        logger.warning("Bedrock returned zero hooks; falling back to local hook selector.")
        return _local_fallback_hooks(words, total_duration), in_tokens, out_tokens, "Empty hooks fallback"

    validated: List[Dict[str, Any]] = []
    for idx, item in enumerate(raw_hooks[:5], start=1):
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
    return validated, in_tokens, out_tokens, None


def _ass_ts(seconds: float) -> str:
    cs_total = max(0, int(round(seconds * 100)))
    h = cs_total // 360000
    m = (cs_total % 360000) // 6000
    s = (cs_total % 6000) // 100
    cs = cs_total % 100
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def _write_ass_subtitles(
    words: List[Dict[str, Any]], start_sec: float, end_sec: float, ass_path: str
) -> bool:
    clip_words = [
        w for w in words if w["end"] >= start_sec and w["start"] <= end_sec
    ]
    if not clip_words:
        return False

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
        "Style: ShortsBold,DejaVu Sans,64,&H00FFFFFF,&H0000D7FF,&H00000000,&H80000000,"
        "-1,0,0,0,100,100,0,0,1,4,2,2,60,60,280,1\n\n"
        "[Events]\n"
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"
    )

    events: List[str] = []
    chunk: List[Dict[str, Any]] = []
    for w in clip_words:
        chunk.append(w)
        if len(chunk) >= 4 or (chunk[-1]["end"] - chunk[0]["start"]) >= 2.2:
            rel_s = max(0.0, chunk[0]["start"] - start_sec)
            rel_e = max(rel_s + 0.25, min(end_sec - start_sec, chunk[-1]["end"] - start_sec))
            caption_txt = " ".join(x["word"] for x in chunk).replace("{", "(").replace("}", ")")
            events.append(f"Dialogue: 0,{_ass_ts(rel_s)},{_ass_ts(rel_e)},ShortsBold,,0,0,0,,{caption_txt}")
            chunk = []
    if chunk:
        rel_s = max(0.0, chunk[0]["start"] - start_sec)
        rel_e = max(rel_s + 0.25, min(end_sec - start_sec, chunk[-1]["end"] - start_sec))
        caption_txt = " ".join(x["word"] for x in chunk).replace("{", "(").replace("}", ")")
        events.append(f"Dialogue: 0,{_ass_ts(rel_s)},{_ass_ts(rel_e)},ShortsBold,,0,0,0,,{caption_txt}")

    with open(ass_path, "w", encoding="utf-8") as fh:
        fh.write(header + "\n".join(events) + "\n")
    return True


def _render_single_clip(
    source_path: str, words: List[Dict[str, Any]], clip: Dict[str, Any]
) -> str:
    idx = clip["index"]
    ass_path = os.path.join(JOB_DIR, f"short_{idx}.ass")
    out_mp4 = os.path.join(JOB_DIR, clip["filename"])
    has_subs = _write_ass_subtitles(words, clip["start_sec"], clip["end_sec"], ass_path)

    vf = "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920"
    if has_subs and os.path.exists(ass_path):
        escaped_ass = ass_path.replace("\\", "/").replace(":", "\\:")
        vf += f",ass='{escaped_ass}'"

    duration = max(1.0, clip["end_sec"] - clip["start_sec"])
    proc = subprocess.run(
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
            "24",
            "-pix_fmt",
            "yuv420p",
            "-threads",
            "1",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-movflags",
            "+faststart",
            out_mp4,
        ],
        capture_output=True,
        check=False,
    )
    if os.path.exists(ass_path):
        os.remove(ass_path)
    if proc.returncode != 0 or not os.path.exists(out_mp4):
        err_msg = (proc.stderr or b"FFmpeg encode failed").decode("utf-8", "ignore")
        raise RuntimeError(f"FFmpeg render error on clip {idx}: {err_msg[-240:]}")
    clip["size_bytes"] = os.path.getsize(out_mp4)
    return out_mp4


def _render_shorts_and_zip(
    source_path: str, words_by_clip: Dict[int, List[Dict[str, Any]]], hooks: List[Dict[str, Any]]
) -> str:
    _update_state(stage="rendering_shorts", message=f"Rendering {len(hooks)} vertical 1080x1920 Shorts...")
    workers = min(2, max(1, len(hooks)))
    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
        futures = [
            pool.submit(_render_single_clip, source_path, words_by_clip.get(clip["index"], []), clip)
            for clip in hooks
        ]
        rendered_paths = [f.result() for f in futures]

    if os.path.exists(source_path):
        os.remove(source_path)

    zip_path = os.path.join(JOB_DIR, "shorts_bundle.zip")
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_STORED) as zf:
        for mp4_path in rendered_paths:
            zf.write(mp4_path, arcname=os.path.basename(mp4_path))
    return zip_path


def _run_pipeline() -> None:
    cookies_file: Optional[str] = None
    try:
        check_disk_space("/tmp")
        # Preload faster-whisper 'base' in background while downloading video
        _start_whisper_preload()

        canonical_yt_url: Optional[str] = None
        if INPUT_MODE == "youtube":
            canonical_yt_url = _validate_youtube_url(YOUTUBE_URL)
            if WAIT_FOR_COOKIES and not YT_COOKIES_GZ_B64 and not YT_COOKIES_B64:
                _update_state(stage="downloading_video", message="Syncing session cookies...")
                cookies_ready_event.wait(timeout=15)
            cookies_file = _decode_cookies()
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

        # Two-stage transcription strategy eliminates full-video word_timestamps bottleneck
        words_by_clip: Dict[int, List[Dict[str, Any]]] = {}

        if duration <= SHORT_SINGLE_PASS_LIMIT_SEC:
            words = _transcribe_single_pass_short(source_path)
            word_count = len(words)
            _update_state(word_count=word_count)
            if word_count < MIN_SPEECH_WORDS:
                raise ValueError("No speech detected to generate Shorts.")
            hooks, in_tokens, out_tokens, bedrock_fallback_reason = _select_viral_hooks(words, duration)
            for clip in hooks:
                words_by_clip[clip["index"]] = words
        else:
            # Stage 1: Best-effort 5s VTT fetch if YouTube, else fast 'tiny' discovery scan
            discovery_words: List[Dict[str, Any]] = []
            vtt_path = _try_fetch_vtt(canonical_yt_url, cookies_file) if canonical_yt_url else None
            if vtt_path:
                _update_state(stage="transcribing", message="Reading YouTube subtitles for instant highlight discovery...")
                discovery_words = _parse_vtt_words(vtt_path)
                try:
                    os.remove(vtt_path)
                except OSError:
                    pass

            if len(discovery_words) < MIN_SPEECH_WORDS:
                discovery_words = _discover_hooks_fast_tiny(source_path, duration)

            word_count = len(discovery_words)
            _update_state(word_count=word_count)
            if word_count < MIN_SPEECH_WORDS:
                raise ValueError("No speech detected to generate Shorts.")

            hooks, in_tokens, out_tokens, bedrock_fallback_reason = _select_viral_hooks(
                discovery_words, duration
            )

            # Stage 2: Extract ONLY the selected 30-59s clips and run 'base' word-level sync
            words_by_clip = _transcribe_selected_clips(source_path, hooks, discovery_words)

        _render_shorts_and_zip(source_path, words_by_clip, hooks)

        elapsed_sec = round(time.monotonic() - JOB_START_TS, 2)
        fargate_usd = round(elapsed_sec * FARGATE_PER_SEC_USD, 6)
        bedrock_usd = round(
            (in_tokens / 1000.0) * NOVA_LITE_INPUT_PER_1K_USD
            + (out_tokens / 1000.0) * NOVA_LITE_OUTPUT_PER_1K_USD,
            6,
        )
        total_usd = round(fargate_usd + bedrock_usd, 6)
        cost_audit = {
            "fargate_runtime_sec": elapsed_sec,
            "fargate_usd": fargate_usd,
            "bedrock_model_id": "local-fallback" if bedrock_fallback_reason else "amazon.nova-lite-v1:0",
            "bedrock_input_tokens": in_tokens,
            "bedrock_output_tokens": out_tokens,
            "bedrock_usd": bedrock_usd,
            "bedrock_fallback_reason": bedrock_fallback_reason,
            "total_usd": total_usd,
            "target_cap_usd": 0.0094,
            "within_target": total_usd <= 0.0094,
        }
        logger.info(
            "[COST_AUDIT] job=%s duration=%.1fs fargate_sec=%.2fs fargate_usd=$%.6f "
            "bedrock_in=%d bedrock_out=%d bedrock_usd=$%.6f total_usd=$%.6f",
            JOB_ID,
            duration,
            elapsed_sec,
            fargate_usd,
            in_tokens,
            out_tokens,
            bedrock_usd,
            total_usd,
        )

        _start_self_destruct_watchdog(SELF_DESTRUCT_SECONDS)
        _update_state(
            stage="ready",
            message=f"Shorts ready in {elapsed_sec:.1f}s. Download before the 10-minute auto-delete timer expires.",
            clips=hooks,
            zip_ready=True,
            elapsed_sec=elapsed_sec,
            cost_audit=cost_audit,
        )
    except Exception as exc:
        logger.error("Job %s failed: %s", JOB_ID, exc)
        cleanup_job_files()
        _update_state(stage="failed", error=str(exc), message=str(exc))
        _shutdown_after_delay(45.0)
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


def _decrement_download() -> None:
    global active_downloads
    with state_lock:
        active_downloads = max(0, active_downloads - 1)


@internal_app.get("/internal/download/zip")
def internal_download_zip(x_job_token: Optional[str] = Header(default=None)) -> FileResponse:
    global active_downloads
    _require_token(x_job_token)
    zip_path = os.path.realpath(os.path.join(JOB_DIR, "shorts_bundle.zip"))
    if not zip_path.startswith(JOB_DIR + os.sep) or not os.path.exists(zip_path):
        raise HTTPException(status_code=404, detail="ZIP bundle not available.")
    with state_lock:
        active_downloads += 1
    return FileResponse(
        path=zip_path,
        media_type="application/zip",
        filename="shorts_bundle.zip",
        background=_decrement_download,
    )


@internal_app.get("/internal/download/clip/{clip_idx}")
def internal_download_clip(
    clip_idx: int, x_job_token: Optional[str] = Header(default=None)
) -> FileResponse:
    global active_downloads
    _require_token(x_job_token)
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
        background=_decrement_download,
    )


@internal_app.post("/internal/wipe")
def internal_wipe(x_job_token: Optional[str] = Header(default=None)) -> JSONResponse:
    _require_token(x_job_token)
    _shutdown_after_delay(0.5)
    return JSONResponse({"ok": True, "wiping": True})


if __name__ == "__main__":
    threading.Thread(target=_run_pipeline, daemon=True).start()
    uvicorn.run(internal_app, host="0.0.0.0", port=8080, log_level="warning")
