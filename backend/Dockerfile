FROM python:3.12-slim

WORKDIR /app

# Instala dependências primeiro (cache de layers)
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copia o código do backend
COPY . .

# Diretório persistente dedicado para o banco SQLite (artemis.db)
RUN mkdir -p /app/data
ENV DATABASE_PATH=/app/data/artemis.db

EXPOSE 8000

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
