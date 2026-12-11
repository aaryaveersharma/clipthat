"""
Render FastAPI Web Backend for Live-Only YouTube Shorts Generator.
Connects to AWS strictly via Render Environment Variables.
Zero S3, zero Amazon Transcribe, zero NAT Gateway, zero database/history.
"""

from __future__ import annotations

import asyncio
import logging
import os
import re
import secrets
import shutil
import subprocess
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import parse_qs, urlparse

import boto3
import httpx
from fastapi import BackgroundTasks, FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, StreamingResponse
from pydantic import BaseModel

from safety_guard import (
    SafetyLimitError,
    enforce_all_guards,
    get_guard_snapshot,
    increment_monthly_job_count,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [API] %(levelname)s %(message)s",
)
logger = logging.getLogger("clipforge.api")

ALLOWED_YT_HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"}
ALLOWED_UPLOAD_EXTS = {".mp4", ".mov"}
MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024  # 2 GB
MAX_VIDEO_DURATION_SEC = 1800

app = FastAPI(title="ClipForge Live Shorts Generator")

# Ephemeral live-only in-memory map (zero database, zero history)
live_jobs: Dict[str, Dict[str, Any]] = {}
cost_history_metrics: List[Dict[str, Any]] = []


class YoutubeJobRequest(BaseModel):
    youtube_url: str


def _env_config() -> Dict[str, str]:
    return {
        "aws_access_key_id": os.environ.get("AWS_ACCESS_KEY_ID", "").strip(),
        "aws_secret_access_key": os.environ.get("AWS_SECRET_ACCESS_KEY", "").strip(),
        "aws_region": os.environ.get("AWS_REGION", "us-east-1").strip(),
        "ecs_cluster_name": os.environ.get("ECS_CLUSTER_NAME", "").strip(),
        "ecs_task_definition": os.environ.get("ECS_TASK_DEFINITION", "").strip(),
        "ecs_subnet_id": os.environ.get("ECS_SUBNET_ID", "").strip(),
        "ecs_security_group_id": os.environ.get("ECS_SECURITY_GROUP_ID", "").strip(),
        "yt_cookies_b64": os.environ.get("YT_COOKIES_B64", "").strip(),
        "max_monthly_jobs": os.environ.get("MAX_MONTHLY_JOBS", "3000").strip(),
    }


def _missing_required_env(cfg: Dict[str, str]) -> List[str]:
    required_keys = [
        ("AWS_ACCESS_KEY_ID", cfg["aws_access_key_id"]),
        ("AWS_SECRET_ACCESS_KEY", cfg["aws_secret_access_key"]),
        ("AWS_REGION", cfg["aws_region"]),
        ("ECS_CLUSTER_NAME", cfg["ecs_cluster_name"]),
        ("ECS_TASK_DEFINITION", cfg["ecs_task_definition"]),
        ("ECS_SUBNET_ID", cfg["ecs_subnet_id"]),
        ("ECS_SECURITY_GROUP_ID", cfg["ecs_security_group_id"]),
    ]
    return [name for name, val in required_keys if not val]


def _boto_clients(cfg: Dict[str, str]) -> tuple[Any, Any]:
    kwargs = {
        "region_name": cfg["aws_region"],
        "aws_access_key_id": cfg["aws_access_key_id"],
        "aws_secret_access_key": cfg["aws_secret_access_key"],
    }
    return boto3.client("ecs", **kwargs), boto3.client("ec2", **kwargs)


def _validate_youtube_url(raw_url: str) -> str:
    try:
        parsed = urlparse(raw_url.strip())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid YouTube URL.") from exc
    if parsed.scheme not in {"http", "https"}:
        raise HTTPException(status_code=400, detail="URL must start with http or https.")
    host = (parsed.hostname or "").lower()
    if host not in ALLOWED_YT_HOSTS:
        raise HTTPException(status_code=400, detail="Only youtube.com or youtu.be URLs are allowed.")
    if host == "youtu.be":
        vid = parsed.path.lstrip("/").split("/")[0]
    elif parsed.path.startswith("/shorts/"):
        parts = parsed.path.split("/")
        vid = parts[2] if len(parts) > 2 else ""
    elif parsed.path.startswith("/embed/"):
        parts = parsed.path.split("/")
        vid = parts[2] if len(parts) > 2 else ""
    else:
        vid = parse_qs(parsed.query).get("v", [""])[0]

    if not re.fullmatch(r"[A-Za-z0-9_-]{11}", vid):
        raise HTTPException(status_code=400, detail="Invalid 11-character YouTube video ID.")
    return f"https://www.youtube.com/watch?v={vid}"


def _probe_local_duration(path: str) -> float:
    out = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            path,
        ],
        text=True,
    ).strip()
    return float(out)


def _launch_fargate_task(
    cfg: Dict[str, str],
    ecs_client: Any,
    job_id: str,
    job_token: str,
    input_mode: str,
    youtube_url: str = "",
) -> str:
    container_name = os.environ.get("ECS_CONTAINER_NAME", "clipforge-worker").strip()
    overrides = [
        {"name": "AWS_REGION", "value": cfg["aws_region"]},
        {"name": "YT_COOKIES_B64", "value": cfg["yt_cookies_b64"]},
        {"name": "MAX_MONTHLY_JOBS", "value": cfg["max_monthly_jobs"]},
        {"name": "JOB_ID", "value": job_id},
        {"name": "JOB_TOKEN", "value": job_token},
        {"name": "INPUT_MODE", "value": input_mode},
        {"name": "YOUTUBE_URL", "value": youtube_url},
    ]
    resp = ecs_client.run_task(
        cluster=cfg["ecs_cluster_name"],
        taskDefinition=cfg["ecs_task_definition"],
        launchType="FARGATE",
        platformVersion="LATEST",
        count=1,
        networkConfiguration={
            "awsvpcConfiguration": {
                "subnets": [cfg["ecs_subnet_id"]],
                "securityGroups": [cfg["ecs_security_group_id"]],
                "assignPublicIp": "ENABLED",
            }
        },
        overrides={
            "containerOverrides": [
                {
                    "name": container_name,
                    "command": ["python", "-u", "worker.py"],
                    "environment": overrides,
                }
            ]
        },
    )
    tasks = resp.get("tasks", [])
    if not tasks:
        reason = (resp.get("failures") or [{}])[0].get("reason", "RunTask returned no task")
        raise HTTPException(status_code=502, detail=f"ECS RunTask failed: {reason}")
    return str(tasks[0]["taskArn"])


def _resolve_task_public_ip(
    cfg: Dict[str, str], ecs_client: Any, ec2_client: Any, task_arn: str
) -> tuple[str, Optional[str], Optional[str]]:
    desc = ecs_client.describe_tasks(cluster=cfg["ecs_cluster_name"], tasks=[task_arn])
    tasks = desc.get("tasks", [])
    if not tasks:
        return "UNKNOWN", None, "Task not found"
    task = tasks[0]
    last_status = task.get("lastStatus", "UNKNOWN")
    stopped_reason = task.get("stoppedReason")

    eni_id = None
    for att in task.get("attachments", []):
        if att.get("type") == "ElasticNetworkInterface":
            for det in att.get("details", []):
                if det.get("name") == "networkInterfaceId":
                    eni_id = det.get("value")
                    break

    public_ip = None
    if eni_id:
        enis = ec2_client.describe_network_interfaces(NetworkInterfaceIds=[eni_id]).get(
            "NetworkInterfaces", []
        )
        if enis:
            public_ip = enis[0].get("Association", {}).get("PublicIp")
    return last_status, public_ip, stopped_reason


async def _wait_for_worker_ready(
    cfg: Dict[str, str], ecs_client: Any, ec2_client: Any, task_arn: str, job_token: str
) -> str:
    for _ in range(60):
        status, public_ip, stopped_reason = _resolve_task_public_ip(
            cfg, ecs_client, ec2_client, task_arn
        )
        if status == "STOPPED":
            raise HTTPException(
                status_code=502,
                detail=f"Fargate worker stopped unexpectedly: {stopped_reason or 'Check CloudWatch logs'}",
            )
        if status == "RUNNING" and public_ip:
            try:
                async with httpx.AsyncClient(timeout=3.0) as client:
                    res = await client.get(
                        f"http://{public_ip}:8080/internal/health",
                        headers={"X-Job-Token": job_token},
                    )
                    if res.status_code == 200:
                        return public_ip
            except httpx.HTTPError:
                pass
        await asyncio.sleep(2.0)
    raise HTTPException(status_code=504, detail="Timed out waiting for Fargate worker to boot.")


async def _trigger_fargate_wipe(job_id: str) -> None:
    job = live_jobs.get(job_id)
    if not job:
        return
    public_ip = job.get("public_ip")
    if public_ip:
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                await client.post(
                    f"http://{public_ip}:8080/internal/wipe",
                    headers={"X-Job-Token": job["job_token"]},
                )
        except httpx.HTTPError:
            pass
    job["wiped"] = True
    job["stage"] = "wiped"
    live_jobs.pop(job_id, None)


@app.get("/", response_class=HTMLResponse)
def serve_frontend() -> FileResponse:
    for candidate in ("static/index.html", "index.html"):
        if os.path.exists(candidate):
            return FileResponse(candidate, media_type="text/html")
    raise HTTPException(status_code=404, detail="Frontend index.html not found.")


@app.get("/api/health")
def health() -> JSONResponse:
    return JSONResponse({"status": "ok", "mode": "live-only-ephemeral"})


@app.get("/api/health/admin")
def admin_health() -> JSONResponse:
    cfg = _env_config()
    missing = _missing_required_env(cfg)
    ecs_client = None
    if not missing:
        ecs_client, _ = _boto_clients(cfg)
    guard = get_guard_snapshot(ecs_client, cfg["ecs_cluster_name"])
    avg_cost = (
        round(
            sum(item["total_usd"] for item in cost_history_metrics) / len(cost_history_metrics),
            6,
        )
        if cost_history_metrics
        else 0.0
    )
    return JSONResponse(
        {
            "status": "ok",
            "region": cfg["aws_region"],
            "missing_env_vars": missing,
            "cookies_configured": bool(cfg["yt_cookies_b64"]),
            "safety_guard": guard,
            "cost_audit": {
                "target_usd_per_30m_video": 0.0094,
                "tracked_session_jobs": len(cost_history_metrics),
                "average_usd": avg_cost,
                "latest_job_cost": cost_history_metrics[-1] if cost_history_metrics else None,
            },
        }
    )


@app.post("/api/jobs/youtube")
def start_youtube_job(payload: YoutubeJobRequest) -> JSONResponse:
    cfg = _env_config()
    missing = _missing_required_env(cfg)
    if missing:
        raise HTTPException(
            status_code=500,
            detail=f"Missing required Render environment variables: {', '.join(missing)}",
        )

    canonical_url = _validate_youtube_url(payload.youtube_url)
    ecs_client, _ = _boto_clients(cfg)

    try:
        enforce_all_guards(ecs_client, cfg["ecs_cluster_name"])
        increment_monthly_job_count()
    except SafetyLimitError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    job_id = str(uuid.uuid4())
    job_token = secrets.token_urlsafe(32)
    task_arn = _launch_fargate_task(
        cfg=cfg,
        ecs_client=ecs_client,
        job_id=job_id,
        job_token=job_token,
        input_mode="youtube",
        youtube_url=canonical_url,
    )

    live_jobs[job_id] = {
        "job_id": job_id,
        "job_token": job_token,
        "task_arn": task_arn,
        "public_ip": None,
        "input_mode": "youtube",
        "stage": "provisioning_fargate",
        "wiped": False,
        "cost_logged": False,
    }
    return JSONResponse({"job_id": job_id, "stage": "provisioning_fargate"})


@app.post("/api/jobs/upload")
async def start_upload_job(file: UploadFile = File(...)) -> JSONResponse:
    cfg = _env_config()
    missing = _missing_required_env(cfg)
    if missing:
        raise HTTPException(
            status_code=500,
            detail=f"Missing required Render environment variables: {', '.join(missing)}",
        )

    ext = Path(file.filename or "").suffix.lower()
    if ext not in ALLOWED_UPLOAD_EXTS:
        raise HTTPException(status_code=400, detail="Only .mp4 and .mov files are supported.")

    ecs_client, ec2_client = _boto_clients(cfg)
    try:
        enforce_all_guards(ecs_client, cfg["ecs_cluster_name"])
    except SafetyLimitError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    job_id = str(uuid.uuid4())
    job_token = secrets.token_urlsafe(32)
    tmp_dir = os.path.realpath("/tmp")
    staged_path = os.path.realpath(os.path.join(tmp_dir, f"upload_{job_id}{ext}"))
    if not staged_path.startswith(tmp_dir + os.sep):
        raise HTTPException(status_code=400, detail="Invalid upload path.")

    try:
        bytes_written = 0
        with open(staged_path, "wb") as out_fh:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                bytes_written += len(chunk)
                if bytes_written > MAX_UPLOAD_BYTES:
                    raise HTTPException(status_code=413, detail="File exceeds 2 GB maximum.")
                out_fh.write(chunk)

        duration = _probe_local_duration(staged_path)
        if duration > MAX_VIDEO_DURATION_SEC:
            raise HTTPException(
                status_code=400,
                detail="Please upload a video 30 minutes or shorter.",
            )

        try:
            increment_monthly_job_count()
        except SafetyLimitError as exc:
            raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

        task_arn = _launch_fargate_task(
            cfg=cfg,
            ecs_client=ecs_client,
            job_id=job_id,
            job_token=job_token,
            input_mode="upload",
        )
        public_ip = await _wait_for_worker_ready(
            cfg, ecs_client, ec2_client, task_arn, job_token
        )

        async def _file_chunks():
            with open(staged_path, "rb") as fh:
                while True:
                    block = fh.read(1024 * 1024)
                    if not block:
                        break
                    yield block

        async with httpx.AsyncClient(timeout=300.0) as client:
            up_res = await client.post(
                f"http://{public_ip}:8080/internal/upload",
                headers={"X-Job-Token": job_token},
                content=_file_chunks(),
            )
            if up_res.status_code != 200:
                raise HTTPException(status_code=502, detail="Failed transferring video to Fargate.")

        live_jobs[job_id] = {
            "job_id": job_id,
            "job_token": job_token,
            "task_arn": task_arn,
            "public_ip": public_ip,
            "input_mode": "upload",
            "stage": "transcribing",
            "wiped": False,
            "cost_logged": False,
        }
        return JSONResponse({"job_id": job_id, "stage": "transcribing"})
    finally:
        if os.path.exists(staged_path):
            try:
                os.remove(staged_path)
            except OSError:
                pass


@app.get("/api/jobs/{job_id}")
async def get_job_status(job_id: str) -> JSONResponse:
    job = live_jobs.get(job_id)
    if not job:
        raise HTTPException(
            status_code=404,
            detail="Live session expired or already deleted.",
        )

    cfg = _env_config()
    ecs_client, ec2_client = _boto_clients(cfg)
    public_ip = job.get("public_ip")

    if not public_ip:
        ecs_status, discovered_ip, stopped_reason = _resolve_task_public_ip(
            cfg, ecs_client, ec2_client, job["task_arn"]
        )
        if discovered_ip:
            public_ip = discovered_ip
            job["public_ip"] = public_ip
        elif ecs_status == "STOPPED":
            live_jobs.pop(job_id, None)
            return JSONResponse(
                {
                    "job_id": job_id,
                    "stage": "failed",
                    "error": stopped_reason or "Fargate task stopped before starting.",
                }
            )
        else:
            return JSONResponse(
                {
                    "job_id": job_id,
                    "stage": "provisioning_fargate",
                    "message": f"Fargate task status: {ecs_status}",
                }
            )

    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            res = await client.get(
                f"http://{public_ip}:8080/internal/status",
                headers={"X-Job-Token": job["job_token"]},
            )
            if res.status_code == 200:
                data = res.json()
                cost_audit = data.get("cost_audit")
                if cost_audit and not job.get("cost_logged"):
                    job["cost_logged"] = True
                    cost_history_metrics.append(
                        {"job_id": job_id, **cost_audit}
                    )
                    logger.info(
                        "[COST_AUDIT] job=%s total_usd=$%.6f fargate_sec=%.2f bedrock_tokens=%d+%d",
                        job_id,
                        cost_audit["total_usd"],
                        cost_audit["fargate_runtime_sec"],
                        cost_audit["bedrock_input_tokens"],
                        cost_audit["bedrock_output_tokens"],
                    )
                return JSONResponse(data)
    except httpx.HTTPError:
        ecs_status, _, stopped_reason = _resolve_task_public_ip(
            cfg, ecs_client, ec2_client, job["task_arn"]
        )
        if ecs_status == "STOPPED":
            live_jobs.pop(job_id, None)
            return JSONResponse(
                {
                    "job_id": job_id,
                    "stage": "wiped",
                    "message": stopped_reason or "Live session wiped and Fargate stopped.",
                }
            )
    return JSONResponse(
        {
            "job_id": job_id,
            "stage": "booting_worker",
            "message": "Waiting for Fargate worker API...",
        }
    )


@app.get("/api/jobs/{job_id}/download/zip")
async def download_shorts_zip(job_id: str, background_tasks: BackgroundTasks) -> StreamingResponse:
    job = live_jobs.get(job_id)
    if not job or not job.get("public_ip"):
        raise HTTPException(status_code=404, detail="Live session unavailable or expired.")

    url = f"http://{job['public_ip']}:8080/internal/download/zip"
    headers = {"X-Job-Token": job["job_token"]}

    client = httpx.AsyncClient(timeout=None)
    req = client.build_request("GET", url, headers=headers)
    upstream = await client.send(req, stream=True)
    if upstream.status_code != 200:
        await upstream.aclose()
        await client.aclose()
        raise HTTPException(status_code=upstream.status_code, detail="ZIP bundle unavailable.")

    async def _stream_zip():
        try:
            async for chunk in upstream.aiter_bytes(chunk_size=262144):
                yield chunk
        finally:
            await upstream.aclose()
            await client.aclose()

    background_tasks.add_task(_trigger_fargate_wipe, job_id)
    return StreamingResponse(
        _stream_zip(),
        media_type="application/zip",
        headers={"Content-Disposition": 'attachment; filename="shorts_bundle.zip"'},
    )


@app.get("/api/jobs/{job_id}/download/clip/{clip_idx}")
async def download_single_clip(job_id: str, clip_idx: int) -> StreamingResponse:
    if clip_idx < 1 or clip_idx > 5:
        raise HTTPException(status_code=400, detail="Invalid clip index.")
    job = live_jobs.get(job_id)
    if not job or not job.get("public_ip"):
        raise HTTPException(status_code=404, detail="Live session unavailable or expired.")

    url = f"http://{job['public_ip']}:8080/internal/download/clip/{clip_idx}"
    headers = {"X-Job-Token": job["job_token"]}

    client = httpx.AsyncClient(timeout=None)
    req = client.build_request("GET", url, headers=headers)
    upstream = await client.send(req, stream=True)
    if upstream.status_code != 200:
        await upstream.aclose()
        await client.aclose()
        raise HTTPException(status_code=upstream.status_code, detail="Short clip unavailable.")

    async def _stream_clip():
        try:
            async for chunk in upstream.aiter_bytes(chunk_size=262144):
                yield chunk
        finally:
            await upstream.aclose()
            await client.aclose()

    return StreamingResponse(
        _stream_clip(),
        media_type="video/mp4",
        headers={"Content-Disposition": f'attachment; filename="short_{clip_idx}.mp4"'},
    )


@app.post("/api/jobs/{job_id}/wipe")
async def wipe_session_now(job_id: str) -> JSONResponse:
    if job_id not in live_jobs:
        return JSONResponse({"ok": True, "wiped": True})
    await _trigger_fargate_wipe(job_id)
    return JSONResponse({"ok": True, "wiped": True})
