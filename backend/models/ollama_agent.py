import json
from typing import Optional
import httpx
from config import settings
from schemas.chat_schema import ChatStreamEvent


async def summarize_messages(messages, model=None):
    """A bounded, non-streaming call; callers retain the old memory on failure."""
    async with httpx.AsyncClient(timeout=settings.MEMORY_TIMEOUT_SECONDS) as client:
        response = await client.post(f"{settings.OLLAMA_BASE_URL}/api/chat", json={
            "model": model or settings.OLLAMA_MODEL,
            "messages": messages,
            "stream": False,
            "options": {"num_ctx": settings.OLLAMA_CONTEXT_TOKENS,
                        "num_predict": settings.MEMORY_SUMMARY_TOKENS, "temperature": 0},
        })
        response.raise_for_status()
        data = response.json()
        if data.get("error") or not data.get("done") or data.get("done_reason") == "length":
            raise ValueError("Resumo incompleto ou rejeitado pelo Ollama.")
        summary = data.get("message", {}).get("content", "").strip()
        if not summary:
            raise ValueError("Resumo vazio.")
        return summary


async def stream_chat_response(
    messages: list[dict[str, str]],
    interaction_id: Optional[str] = None,
    model: Optional[str] = None,
):
    """
    Função geradora que se comunica com o Ollama (rodando no host)
    e faz streaming da resposta chunk a chunk para o endpoint SSE.
    """
    url = f"{settings.OLLAMA_BASE_URL}/api/chat"
    payload = {
        "model": model or settings.OLLAMA_MODEL,
        "messages": messages,
        "stream": True,
        "options": {
            "num_ctx": settings.OLLAMA_CONTEXT_TOKENS,
            "num_predict": settings.OLLAMA_RESPONSE_TOKENS,
        },
    }

    try:
        timeout = httpx.Timeout(connect=10.0, read=120.0, write=10.0, pool=10.0)
        async with httpx.AsyncClient(timeout=timeout) as client:
            async with client.stream("POST", url, json=payload) as response:
                response.raise_for_status()
                async for line in response.aiter_lines():
                    if line.strip():
                        data = json.loads(line)
                        if data.get("error"):
                            raise RuntimeError(data["error"])
                        content = data.get("message", {}).get("content", "")
                        if content:
                            yield ChatStreamEvent(
                                type="text_chunk", content=content
                            ).model_dump_json()
                        if data.get("done"):
                            yield ChatStreamEvent(type="end", content="").model_dump_json()
                            return
                raise RuntimeError("Ollama encerrou a conexão antes de concluir a resposta.")
    except httpx.ConnectError:
        yield ChatStreamEvent(
            type="error",
            content=(
                f"Não foi possível conectar ao Ollama em {settings.OLLAMA_BASE_URL}. "
                "Verifique se o Ollama está rodando e configurado com OLLAMA_HOST=0.0.0.0:11434."
            ),
        ).model_dump_json()
    except Exception as e:
        yield ChatStreamEvent(
            type="error", content=f"Erro no Ollama: {str(e)}"
        ).model_dump_json()
