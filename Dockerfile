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
    curl \
    gnupg \
    && curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt \
    && pip install --no-cache-dir --upgrade yt-dlp

# Pre-download faster-whisper 'small' (int8) model at build time for 100% free offline CPU inference
RUN mkdir -p /opt/whisper-models && python3 -c "from faster_whisper import WhisperModel; WhisperModel('small', device='cpu', compute_type='int8', download_root='/opt/whisper-models')"

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY next.config.ts postcss.config.mjs tsconfig.json ./
COPY app ./app
COPY src ./src
COPY public ./public
COPY safety_guard.py worker.py cookies.txt.template ./

RUN npm run build

EXPOSE 3000 8080

# Render runs the Next.js server; AWS ECS Fargate overrides command with ["python", "-u", "worker.py"]
CMD ["sh", "-c", "npx next start -p ${PORT:-3000}"]
