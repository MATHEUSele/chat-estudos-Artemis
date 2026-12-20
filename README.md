<div align="center">

<img src="assets/banner.svg" alt="Artemis 3.0" width="100%" />

<p>
  <img src="https://img.shields.io/badge/versão-3.0-6366F1?style=for-the-badge" alt="Versão 3.0" />
  <img src="https://img.shields.io/badge/stack-FastAPI_%7C_React_%7C_Ollama-0EA5E9?style=for-the-badge" alt="FastAPI | React | Ollama" />
</p>

**Assistente virtual de IA 100% local e privado, com streaming via Server-Sent Events (SSE) e memória progressiva.**  
Evolução de um projeto acadêmico de Sistemas de Informação para uma arquitetura assíncrona com FastAPI, SQLite/FTS5, React + Tailwind CSS 4 e orquestração Docker.

[Por que usar](#-por-que-usar) •
[Fluxo e arquitetura](#-fluxo-e-arquitetura) •
[Funcionalidades](#-funcionalidades-e-comandos) •
[Estrutura](#-estrutura) •
[Instalação e uso](#-instalação-e-uso) •
[Validação e roadmap](#-validação-e-roadmap)

</div>

---

## 🎯 Por que usar

Executar modelos de linguagem depende frequentemente de APIs externas pagas ou interfaces sem controle sobre o contexto de longo prazo. O **Artemis 3.0** entrega um chat completo, rápido e 100% privado usando **Ollama** (nativo no host ou containerizado), preservando conversas localmente em SQLite.

- **Memória progressiva + busca FTS5:** resume automaticamente turnos antigos ao atingir 75% do orçamento de contexto (`MEMORY_TRIGGER_RATIO=0.75`) e recupera trechos relevantes da sessão via SQLite FTS5, mantendo os turnos recentes intactos.
- **Streaming SSE resiliente:** respostas em tempo real por `POST /api/chat/stream` (`text/event-stream`), com bloqueio de concorrência por sessão, idempotência por `request_id` e detecção de desconexão do cliente.
- **Execução flexível (Nativa ou Docker):** rode localmente com modelo leve padrão (`qwen2.5:0.5b`) ou suba toda a stack (`ollama`, `ollama-init`, `backend` e `frontend` Nginx) com persistência de modelos no volume `artemis_ollama_data`.

<div align="center">
  <img src="assets/demo.svg" alt="Demonstração de Artemis 3.0" width="90%" />
</div>

---

## ✅ Estado da versão 3.0

### Entregue

- Persistência de sessões, mensagens e memória progressiva em SQLite/FTS5.
- Migração segura do banco legado e persistência do ArtemisDB em volume Docker.
- Streaming SSE com recuperação de sessões, histórico e interrupções.
- Configurações com tema escuro/claro persistido e conta local com nome do usuário.
- Testes backend e frontend para memória, persistência, streaming, store de chat e preferências.

### Pendente

- Finalizar a captura, transcrição e envio de áudio pela interface.
- Corrigir os pontos de acessibilidade da modal de configurações: foco inicial, focus trap e restauração do foco.
- Integrar completamente a preferência de envio com Enter ao fluxo do chat.
- Implementar exclusão de conversas.
- Preparar autenticação externa, incluindo login com Google.
- Ampliar cobertura, CI, observabilidade e hardening conforme [`docs/BACKLOG.md`](docs/BACKLOG.md).

> O áudio permanece deliberadamente fora da versão 3.0 até que sua implementação e seus testes sejam concluídos.

## 🔄 Fluxo e arquitetura

```mermaid
flowchart LR
  U["Frontend (React + Vite + Zustand)"] -->|"POST /api/chat/stream"| A["Backend (FastAPI + SlowAPI)"]
  A -->|"Sessões, resumo e FTS5"| D[("SQLite (artemis.db)")]
  A -->|"POST /api/chat (stream)"| O["Ollama (qwen2.5:0.5b)"]
  O -->|"Chunks SSE (text_chunk / end)"| U
```

```mermaid
sequenceDiagram
  participant UI as Frontend (React)
  participant API as FastAPI (/api/chat/stream)
  participant DB as SQLite + FTS5
  participant LLM as Ollama (/api/chat)

  UI->>API: POST /api/sessions
  API->>DB: Cria ChatSession
  DB-->>UI: { id, title, created_at }
  UI->>API: POST /api/chat/stream (session_id, message, request_id)
  API->>DB: Reserva turno pendente + carrega resumo/trechos FTS5
  opt Orçamento >= 75% de entrada
    API->>LLM: Compressão progressiva em blocos (temp=0)
    API->>DB: Salva novo resumo versionado em session_memory
  end
  API->>LLM: Streaming de resposta (num_ctx, num_predict)
  LLM-->>UI: SSE data: {"type":"text_chunk", ...}
  API->>DB: Conclui turno e persiste resposta completa
  API-->>UI: SSE data: {"type":"end"} e [DONE]
```

### Guias detalhados do projeto
- 📖 [Guia da LLM Local (Ollama Nativo)](docs/LLM_LOCAL.md)
- 🧠 [Arquitetura de Memória de Conversas e FTS5](docs/CHAT_MEMORY.md)
- 📋 [Backlog e Roadmap de Sprints](docs/BACKLOG.md)

---

## ⚡ Funcionalidades e comandos

### Endpoints da API (`backend/`)

| Item / Endpoint | Emoji | O que faz | Entrada / Saída |
|---|:---:|---|---|
| `GET /health` | 🩺 | Health-check da API protegido por rate limit (`RATE_LIMIT`, padrão `5/minute`) | `200 OK` → `{"status": "ok", "message": "Artemis Backend Online"}` |
| `POST /api/sessions` | 💬 | Cria uma nova sessão isolada de conversa no SQLite | `201 Created` → `{id, title, created_at}` |
| `GET /api/sessions` | 🗂️ | Lista conversas salvas com título derivado da primeira mensagem do usuário | `200 OK` → `[{id, title, created_at}]` |
| `GET /api/sessions/{id}/messages` | 📜 | Retorna histórico completo da sessão e status de cada turno (`complete`, `pending`, `interrupted`) | `session_id` → `[{id, role, content, status}]` |
| `POST /api/chat/stream` | ⚡ | Envia mensagem com controle de `request_id` e transmite resposta via SSE (`GET` legado também disponível) | `{session_id, message, model?, request_id?}` → `text/event-stream` |

### Atalhos de automação (`Makefile` e `scripts/`)

| Item / Comando | Emoji | O que faz | Entrada / Saída |
|---|:---:|---|---|
| `.\scripts\start-local.ps1` | 🚀 | Verifica/inicia `ollama serve`, garante pull do modelo do `backend/.env` e abre Backend + Frontend no Windows | `backend/.env` → API `:8000` + UI `:5173/Art-mis/` |
| `make setup-W` / `make setup-L` | 📦 | Cria `backend/venv`, instala `requirements.txt` e executa `npm install` em `frontend/` (Windows / Linux) | Manifestos → ambientes configurados |
| `make run-W` / `make run-L` | 💻 | Inicia `uvicorn main:app --reload` e `npm run dev` localmente | Código local → `http://localhost:5173/Art-mis/` |
| `make build` | 🏗️ | Gera o build estático do SPA React/Vite preparado para `/Art-mis/` | `frontend/src` → `frontend/dist` |
| `make docker-up` | 🐳 | Constrói e sobe `ollama`, `ollama-init`, `backend` e `frontend` (Nginx) usando `backend/.env.docker` | Containers ativos → `http://localhost/Art-mis/` |
| `make docker-down` | 🛑 | Encerra os containers preservando os volumes `artemis_ollama_data` e `artemis_db_data` (`/app/data/artemis.db`) | Stack Docker → containers parados |
| `make ollama-pull` / `make ollama-list` | 🤖 | Reexecuta o inicializador `ollama-init` para preparar `OLLAMA_MODEL` ou lista modelos no volume Docker | `OLLAMA_MODEL` → pesos verificados no Ollama |

---

## 🗂️ Estrutura

<details open>
<summary><b>Árvore de diretórios do projeto</b></summary>

```text
chat-estudos-Artemis/
├── assets/
│   ├── banner.svg                  # Banner principal do repositório
│   ├── demo.svg                    # Demonstração animada em CSS puro (sem JS)
│   └── logo.svg                    # Ícone vetorial do Artemis 3.0
├── backend/
│   ├── controllers/
│   │   └── chat_controller.py      # Rotas de sessões e streaming SSE (/api/chat/stream)
│   ├── models/
│   │   ├── chat_context.py         # Orçamento de tokens UTF-8 e montagem de janela
│   │   ├── memory_service.py       # Resumo progressivo em blocos e busca SQLite FTS5
│   │   ├── ollama_agent.py         # Cliente assíncrono httpx para /api/chat do Ollama
│   │   └── session_model.py        # Modelos ORM (ChatSession, ChatTurn, Message, SessionMemory)
│   ├── schemas/
│   │   └── chat_schema.py          # Contratos Pydantic (ChatMessage, ChatRequest, ChatStreamEvent)
│   ├── tests/
│   │   ├── manual_memory_smoke.py  # Smoke test opcional com instância real do Ollama
│   │   ├── test_chat_memory.py     # Testes de sessões, contexto e persistência
│   │   ├── test_chat_stream.py     # Testes de streaming SSE e desconexão
│   │   ├── test_progressive_memory.py # Testes de compressão progressiva e FTS5
│   │   └── test_security.py        # Testes de CORS e rate limit
│   ├── .env.docker                 # Variáveis de ambiente para a rede Docker
│   ├── .env.example                # Modelo de configuração local e memória
│   ├── Dockerfile                  # Imagem Docker da API FastAPI
│   ├── config.py                   # Configurações tipadas com pydantic-settings
│   ├── database.py                 # Engine assíncrona SQLAlchemy + aiosqlite
│   ├── main.py                     # Inicialização FastAPI, CORS, SlowAPI, SQLite e FTS5
│   ├── pytest.ini                  # Configuração do pytest
│   └── requirements.txt            # Dependências Python do backend
├── docs/
│   ├── BACKLOG.md                  # Backlog estruturado por épicos e roadmap de sprints
│   ├── CHAT_MEMORY.md              # Documentação técnica da memória progressiva e FTS5
│   └── LLM_LOCAL.md                # Guia de uso com Ollama nativo no Windows
├── frontend/
│   ├── public/
│   │   └── favicon.svg             # Favicon da aplicação web
│   ├── src/
│   │   ├── components/
│   │   │   ├── ChatView.jsx        # Área principal de mensagens e streaming
│   │   │   └── Sidebar.jsx         # Barra lateral de gerenciamento de conversas
│   │   ├── hooks/
│   │   │   ├── useAudioRecorder.js # Captura de áudio pendente para a próxima versão
│   │   │   └── useChatStream.js    # Consumo do stream SSE com suporte a cancelamento
│   │   ├── lib/
│   │   │   └── api.js              # Cliente HTTP para sessões e streaming
│   │   ├── store/
│   │   │   └── chatStore.js        # Estado global da interface com Zustand
│   │   ├── App.jsx                 # Layout responsivo principal
│   │   ├── index.css               # Estilos Tailwind CSS 4 e temas claro/escuro
│   │   └── main.jsx                # Entrypoint React
│   ├── tests/
│   │   └── chat-stream.test.js     # Testes automatizados de streaming no frontend (node --test)
│   ├── Dockerfile                  # Build multi-stage do frontend com Nginx
│   ├── index.html                  # Documento HTML raiz
│   ├── nginx.conf                  # Configuração Nginx para servir o SPA
│   ├── package.json                # Scripts e dependências React, Vite 8 e Tailwind CSS 4
│   ├── postcss.config.js           # Configuração PostCSS (@tailwindcss/postcss)
│   └── vite.config.js              # Base /Art-mis/ e proxy local para /api e /health
├── scripts/
│   └── start-local.ps1             # Script PowerShell para subir Ollama + Backend + Frontend
├── Makefile                        # Comandos de setup, execução local, build e Docker
├── README.md                       # Documentação principal do projeto
└── docker-compose.yml              # Orquestração com healthchecks e volume persistente
```

</details>

---

## 🚀 Instalação e uso

<details open>
<summary><b>Opção 1 — Execução local nativa (sem Docker)</b></summary>

Requer **Python 3.10+**, **Node.js 20+** e **Ollama** instalado na máquina.

```bash
# 1. Instalar dependências do backend (venv) e do frontend (npm)
# No Windows:
make setup-W
# No Linux/macOS:
make setup-L

# 2. Criar backend/.env a partir do exemplo
cp backend/.env.example backend/.env
```

Principais variáveis em `backend/.env` (veja todas as opções de memória em [`backend/.env.example`](backend/.env.example)):

```env
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=qwen2.5:0.5b
OLLAMA_CONTEXT_TOKENS=8192
OLLAMA_RESPONSE_TOKENS=1024
MEMORY_ENABLED=true
FRONTEND_URL=http://localhost:5173
RATE_LIMIT=5/minute
```

Para iniciar tudo no Windows (sobe `ollama serve` se necessário, garante o `ollama pull` do modelo e inicia Backend + Frontend):

```powershell
.\scripts\start-local.ps1
```

Ou, com o Ollama já em execução:

```bash
make run-W   # Windows
make run-L   # Linux / macOS
```

- **Interface Web:** `http://localhost:5173/Art-mis/`
- **Health-check API:** `http://127.0.0.1:8000/health`

</details>

<details open>
<summary><b>Opção 2 — Docker Compose com modelo e banco persistentes</b></summary>

A orquestração em [`docker-compose.yml`](docker-compose.yml) garante a ordem de subida por healthchecks:

```mermaid
flowchart LR
  V[("Volume artemis_ollama_data")] --- O["ollama (healthy)"]
  O --> I["ollama-init (verifica / baixa modelo)"]
  I --> B["backend FastAPI (:8000 /health)"]
  B --> F["frontend Nginx (:80 /Art-mis/)"]
```

```bash
# Construir e subir todos os serviços usando backend/.env.docker
make docker-up

# Ou diretamente via Docker Compose (sem Make):
docker compose --env-file ./backend/.env.docker up -d --build

# Acompanhar download/verificação do modelo na primeira subida
docker compose --env-file ./backend/.env.docker logs -f ollama-init

# Listar modelos persistidos no container e encerrar preservando volumes
make ollama-list
make docker-down
```

- **Interface Web (Nginx):** `http://localhost/Art-mis/`
- **Health-check API:** `http://localhost:8000/health`
- **Persistência:** os pesos ficam no volume `artemis_ollama_data` (`/root/.ollama`) e as conversas no volume `artemis_db_data` (`/app/data/artemis.db`, configurado via `DATABASE_PATH`). Para trocar o modelo, edite `OLLAMA_MODEL` em `backend/.env.docker` e rode `make docker-up`.

</details>

<details>
<summary><b>Execução de testes e build</b></summary>

```bash
# Testes automatizados do backend (sessões, SSE, memória progressiva, FTS5 e segurança)
python -m pytest backend/tests -q

# Suíte completa do frontend (streaming, store e preferências)
cd frontend
npm test
npm run build

# Smoke test opcional de memória com instância real do Ollama (usa banco temporário)
python backend/tests/manual_memory_smoke.py
```

</details>

---

## 🛠️ Validação e roadmap

- **Checks automatizados:**
  - `python -m pytest backend/tests -q` — valida rotas de sessão, streaming SSE, orçamento/compressão progressiva de memória, persistência SQLite, busca FTS5, CORS e rate limiting.
  - `npm test` e `npm run build` (em `frontend/`) — validam streaming SSE, store de chat, preferências e empacotamento Vite.
- **Próximos passos (conforme [`docs/BACKLOG.md`](docs/BACKLOG.md)):**
  - Concluir áudio, acessibilidade da modal, envio com Enter e exclusão de conversas.
  - Preparar autenticação externa e login Google.
  - Ampliar cobertura de testes (`pytest --cov` ≥ 85%) e pipeline CI em GitHub Actions (`ruff`, `mypy`, testes e build Docker).
  - Adicionar endpoint dedicado `/health/ollama` e hardening de cabeçalhos HTTP.
  - Instrumentar observabilidade com logs estruturados (`structlog`), métricas Prometheus (`/metrics`) e traces OpenTelemetry.
