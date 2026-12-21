# syntax=docker/dockerfile:1.7
# One image: the built web app is served by the API on the same origin.

FROM node:22-alpine AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM python:3.13-slim AS api
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /app
RUN apt-get update \
 && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-hin tesseract-ocr-kan \
 && rm -rf /var/lib/apt/lists/*
COPY backend/requirements.lock.txt ./
RUN pip install -r requirements.lock.txt
COPY backend/app ./app
COPY --from=web /web/dist ./web
RUN useradd --create-home --uid 10001 app
USER app
ENV STATIC_DIR=/app/web ENVIRONMENT=production
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=4s --retries=5 CMD python -c "import urllib.request,os;urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\",\"8000\")}/api/v1/health')"
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --no-proxy-headers --no-server-header --timeout-graceful-shutdown 10"]
