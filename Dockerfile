FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=3000 \
    APP_ENV=managed \
    SESSION_COOKIE_SECURE=true \
    PUBLIC_PREVIEW=true \
    TRUSTED_PROXY_HOPS=1

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
RUN mkdir -p instance && chmod 700 instance

EXPOSE 3000
CMD ["sh", "-c", "exec gunicorn --workers 2 --threads 4 --timeout 120 --bind 0.0.0.0:${PORT:-3000} app:app"]
