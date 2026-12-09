# The processing worker (worker/main.ts) with ffmpeg and exiftool. Build from the repository root:
#   docker build -f worker/Dockerfile -t story-map-worker .
#   docker run --rm -e WORKER_SECRET=… -e WORKER_APP_URL=https://… story-map-worker
# Debian trixie: its ffmpeg (7.1) reads HEIC photos; older releases' ffmpeg can't.
FROM node:24-trixie-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg libimage-exiftool-perl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
RUN npm init -y >/dev/null && npm install --no-audit --no-fund tsx@4.23.15 zod@4.6.7
COPY src/lib/jobs/protocol.ts src/lib/jobs/protocol.ts
COPY worker/main.ts worker/process.ts worker/
USER node
CMD ["npx", "tsx", "worker/main.ts"]
