# Production image (used by Render; works on any Docker host).
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

# mysqlclient needs the MySQL client headers; ca-certificates provides the CA bundle for TLS DB connections.
RUN apt-get update \
 && apt-get install -y --no-install-recommends build-essential default-libmysqlclient-dev pkg-config ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt

COPY . .
# Static files are collected at build time (a throwaway key is enough for collectstatic).
RUN DJANGO_SECRET_KEY=build-only DB_ENGINE=sqlite python manage.py collectstatic --noinput

RUN useradd --create-home app && mkdir -p media storage && chown -R app:app /app
USER app

EXPOSE 8000
CMD ["sh", "deploy/start.sh"]
