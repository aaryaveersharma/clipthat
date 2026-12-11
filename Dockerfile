FROM --platform=$TARGETPLATFORM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    OMP_NUM_THREADS=2 \
    CT2_VERBOSE=0 \
    WHISPER_MODEL_DIR=/opt/whisper-models

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    fonts-dejavu-core \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt \
    && pip install --no-cache-dir --upgrade yt-dlp

# Pre-download faster-whisper 'small' (int8) model at build time for 100% free offline CPU inference
RUN mkdir -p /opt/whisper-models && python3 -c "from faster_whisper import WhisperModel; WhisperModel('small', device='cpu', compute_type='int8', download_root='/opt/whisper-models')"

COPY safety_guard.py worker.py api.py cookies.txt.template ./
COPY static ./static

EXPOSE 8000 8080

# Render runs FastAPI web server; ECS Fargate overrides CMD with ["python", "-u", "worker.py"]
CMD ["sh", "-c", "uvicorn api:app --host 0.0.0.0 --port ${PORT:-8000}"]
