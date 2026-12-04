# Artemis 2.0A 🌌

**Artemis 2.02** é a evolução de um projeto acadêmico de Inteligência Artificial para um assistente virtual moderno, performático e visualmente impressionante. Originalmente idealizado no segundo período do curso de Sistemas de Informação, a arquitetura foi reconstruída do zero para refletir padrões de excelência da indústria (MVC, microsserviços, assincronicidade, Server-Sent Events (SSE) e Containerização).

---

## 📁 Estrutura do Projeto

```text
chat-estudos-Artemis/
├── backend/                # API FastAPI, SQLite (aiosqlite) e cliente Ollama
│   ├── controllers/        # Rotas REST e SSE (/api/chat/stream)
│   ├── models/             # Agente Ollama e modelos ORM (SQLAlchemy)
│   ├── schemas/            # Schemas Pydantic
│   ├── tests/              # Testes unitários (pytest)
│   ├── config.py           # Leitura de variáveis de ambiente (.env)
│   ├── database.py         # Conexão assíncrona com SQLite
│   ├── main.py             # Entrypoint da API FastAPI
│   ├── requirements.txt    # Dependências Python
│   └── Dockerfile          # Imagem Docker do backend
├── frontend/               # SPA React + Vite + Tailwind CSS 4
│   ├── public/             # Arquivos estáticos (favicon)
│   ├── src/
│   │   ├── components/     # ChatView e Sidebar
│   │   ├── hooks/          # Stream SSE (EventSource) e gravação de áudio
│   │   └── store/          # Estado global com Zustand
│   ├── nginx.conf          # Configuração Nginx para produção
│   └── Dockerfile          # Multi-stage build do frontend
├── docs/                   # Documentação e planejamento
│   ├── LLM_LOCAL.md        # Guia completo da LLM local (Ollama nativo)
│   └── BACKLOG.md          # Backlog, e-prints de PR e roadmap de melhorias
├── scripts/                # Utilitários de automação
│   └── start-local.ps1     # Inicialização local (Ollama + Backend + Frontend)
├── docker-compose.yml      # Orquestração dos containers
└── Makefile                # Atalhos para setup, execução local e Docker
```

---

## 🚀 Arquitetura e Tecnologias

### 1. Frontend Premium (Interface e Interatividade)
- **React + Vite:** Construção ultrarrápida e componentizada em JavaScript (JSX).
- **Tailwind CSS 4 & Glassmorphism:** Estilização moderna com temas escuros (Dark Mode), transparências translúcidas e toques "neon".
- **Nginx:** Servidor web reverso de altíssima performance para servir os builds estáticos do SPA de forma containerizada.
- **Framer Motion & Zustand:** Animações fluidas e gerenciamento de estado global.
- **Microfone Opus:** Captura de voz otimizada para o codec `audio/webm;codecs=opus`, minimizando latência.

### 2. Backend Robusto (Lógica e API)
- **FastAPI (Python):** Servidor rápido e operando de forma assíncrona.
- **SQLAlchemy + aiosqlite:** Banco de dados SQLite persistente.
- **Server-Sent Events (`SSE`):** Streaming em tempo real unidirecional (`/api/chat/stream`) consumido via `EventSource` no frontend.
- **SlowAPI:** Rate limiting seguro (`5/minute` na rota `/health`) para proteção da API.

### 3. Motor de Inteligência Artificial (Ollama)
- Infraestrutura **100% local e privada**, sem dependência de APIs externas.
- Suporta execução via **Ollama nativo** na máquina local (recomendado para testes rápidos com modelos leves como `qwen2.5:0.5b`) ou via **container Docker** (`qwen2.5-coder:1.5b` / `7b`).
- 📖 **Guias:** [Guia da LLM Local](./docs/LLM_LOCAL.md) | [Backlog e Roadmap](./docs/BACKLOG.md)

---

## 🛠️ Como Instalar e Rodar Localmente

Você pode rodar o Artemis de duas formas: **nativamente no Windows (sem Docker)** ou **via Docker**.

### ⚡ Opção 1: Execução Local Nativa (Windows / Sem Docker — Mais Rápida)

Ideal para desenvolvimento e testes rápidos utilizando o Ollama instalado diretamente na máquina e o modelo leve `qwen2.5:0.5b` (~397 MB), que fica persistido em disco (`%USERPROFILE%\.ollama\models`).

1. **Configurar dependências (apenas na 1ª execução)**
   ```bash
   make setup-W
   ```

2. **Configurar o `backend/.env`**
   ```env
   OLLAMA_BASE_URL=http://localhost:11434
   OLLAMA_MODEL=qwen2.5:0.5b
   FRONTEND_URL=http://localhost:5173
   ```
   *(Se a variável `OLLAMA_HOST` do Windows apontar para outro IP, use esse IP em `OLLAMA_BASE_URL`. Veja [docs/LLM_LOCAL.md](./docs/LLM_LOCAL.md)).*

3. **Iniciar Ollama + Backend + Frontend**
   ```powershell
   .\scripts\start-local.ps1
   ```
   Ou, se o Ollama já estiver rodando:
   ```bash
   make run-W
   ```

4. **Acessar a Plataforma**
   - 🌐 **Chat Interface:** http://localhost:5173/Art-mis/
   - ⚙️ **Backend Health:** http://127.0.0.1:8000/health

### 🐳 Opção 2 — Docker com modelo persistente

Execute `make docker-up` para construir e iniciar os serviços. O inicializador verifica o modelo configurado e baixa seus pesos quando necessário. O backend inicia depois da preparação bem-sucedida do modelo.

Sem Make, execute na raiz do projeto:

```bash
docker compose --env-file ./backend/.env.docker up -d --build
```

A interface fica em http://localhost/Art-mis/ e a API em http://localhost:8000/health.

#### Persistência Docker passo a passo

1. Configure `OLLAMA_MODEL=qwen2.5:0.5b` em `backend/.env.docker`.
2. Execute `make docker-up`. A primeira execução precisa de internet para baixar imagens e o modelo.
3. Acompanhe a preparação com `docker compose logs -f ollama-init`. Uma falha no download encerra o inicializador com erro e bloqueia a subida do backend.
4. Execute `make ollama-list` e envie uma mensagem pelo chat.
5. Execute `make docker-down` seguido de `make docker-up`. O log do inicializador deve indicar que o modelo já está disponível.

```mermaid
flowchart LR
    O[Ollama saudável] --> I[Verificar ou baixar modelo]
    V[(artemis_ollama_data)] --- O
    I --> B[Backend]
    B --> F[Frontend]
```

O volume `artemis_ollama_data` guarda os modelos em `/root/.ollama`. Inspecione-o com `docker volume inspect artemis_ollama_data`. O comando `docker compose down` preserva esse volume. `docker compose down -v` remove o volume e os modelos armazenados.

Para trocar o modelo, altere `OLLAMA_MODEL` em `backend/.env.docker` e execute `make docker-up` novamente. Os comandos Make usam esse arquivo para resolver o modelo tanto do backend quanto do inicializador. Ao usar Compose diretamente, inclua `--env-file ./backend/.env.docker`. Uma variável `OLLAMA_MODEL` definida no terminal tem precedência sobre o arquivo. `make ollama-pull` prepara o modelo configurado, reutilizando os pesos existentes.

Após corrigir uma falha de rede ou uma tag inválida, execute `make docker-up` novamente. O inicializador verifica a disponibilidade antes de liberar a API.

O SQLite continua armazenado em `./backend/artemis.db`, montado em `/app/artemis.db`.

---

## 🔐 Configuração do Ambiente

Na pasta `/backend`, crie ou verifique o arquivo `.env` (baseado no `backend/.env.example`):

```env
# Motor de IA — Ollama container (mesma rede Docker)
OLLAMA_BASE_URL=http://ollama:11434
OLLAMA_MODEL=qwen2.5-coder:7b

# URL do frontend para regras de CORS
FRONTEND_URL=http://localhost
```

---

*Projeto desenvolvido com dedicação e foco em design premium, IA open-source e alta performance.*
