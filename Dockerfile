FROM composer:2 AS composer_bin

FROM python:3.12-slim AS runtime_base

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    DEBIAN_FRONTEND=noninteractive \
    MALLOC_ARENA_MAX=2 \
    MALLOC_TRIM_THRESHOLD_=65536 \
    MALLOC_MMAP_THRESHOLD_=65536

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        php-cli \
        php-opcache \
        php-curl \
        php-gd \
        php-mbstring \
        php-xml \
        php-zip \
        php-pgsql \
    && rm -rf /var/lib/apt/lists/*

# Install Python/Django dependencies before copying app source to preserve Docker layer cache.
COPY admin_app/requirements-admin.txt /app/admin_app/requirements-admin.txt
RUN pip install --no-cache-dir -r /app/admin_app/requirements-admin.txt

FROM runtime_base AS php_deps

ENV COMPOSER_ALLOW_SUPERUSER=1
RUN apt-get update \
    && apt-get install -y --no-install-recommends unzip \
    && rm -rf /var/lib/apt/lists/*
COPY --from=composer_bin /usr/bin/composer /usr/local/bin/composer
COPY composer.json composer.lock /app/
RUN composer install --no-dev --no-interaction --prefer-dist --no-progress --no-ansi

FROM runtime_base

# Create non-root runtime user before copying app files so OverlayFS does not duplicate /app via chown -R.
RUN useradd --system --uid 10001 --create-home ftc \
    && mkdir -p /app/scratch/sessions \
    && chown -R ftc:ftc /app

COPY --chown=ftc:ftc --from=php_deps /app/vendor /app/vendor
COPY --chown=ftc:ftc . /app
COPY --chown=ftc:ftc docker-entrypoint.sh /docker-entrypoint.sh
RUN sed -i 's/\r$//' /docker-entrypoint.sh && chmod 0755 /docker-entrypoint.sh

USER ftc

# Collect static files for Django Admin (CSS/JS) as non-root user.
RUN DJANGO_SETTINGS_MODULE=admin_site.settings \
    DJANGO_SECRET_KEY=build-time-placeholder \
    DATABASE_URL=postgresql://x:x@localhost/x \
    python admin_app/manage.py collectstatic --noinput --no-color

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
    CMD python -c "import os, urllib.request; urllib.request.urlopen('http://127.0.0.1:' + os.environ.get('PORT', '8080') + '/health/live', timeout=4).read()"

ENTRYPOINT ["/docker-entrypoint.sh"]
