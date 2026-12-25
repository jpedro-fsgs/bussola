# Bússola — ETL Python 3.12 (não roda contínuo; use `docker compose run --rm etl ...`)
FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    BUSSOLA_ROOT=/app
COPY services/etl/pyproject.toml ./pyproject.toml
COPY services/etl/bussola_etl ./bussola_etl
COPY db ./db
RUN pip install --no-cache-dir .
CMD ["python", "-m", "bussola_etl", "ping"]
