from config import settings

SYSTEM_MESSAGE = {
    "role": "system",
    "content": "Você é Artemis, uma assistente de estudos. Responda em português e use o contexto da conversa. Se uma informação não estiver disponível, peça esclarecimentos.",
}


def message_cost(message):
    # Conservative estimate for byte-based tokenizers; includes template overhead.
    # Deliberately overestimates instead of relying on chars/4 for Portuguese.
    return len(message["content"].encode("utf-8")) + 32


def build_context(history, current):
    budget = settings.OLLAMA_CONTEXT_TOKENS - settings.OLLAMA_RESPONSE_TOKENS - 256
    latest = {"role": "user", "content": current}
    used = message_cost(SYSTEM_MESSAGE) + message_cost(latest)
    if used > budget:
        raise ValueError("Mensagem muito longa para o contexto configurado. Divida o texto em partes.")

    # Keep whole, completed turns. Never start the window with an assistant.
    turns = []
    pending = None
    for message in history:
        if message.role == "user":
            pending = {"role": "user", "content": message.content}
        elif message.role in ("model", "assistant") and pending:
            turns.append([pending, {"role": "assistant", "content": message.content}])
            pending = None
    selected = []
    for turn in reversed(turns):
        cost = sum(message_cost(message) for message in turn)
        if used + cost > budget:
            break
        selected.append(turn)
        used += cost
    return [SYSTEM_MESSAGE.copy(), *[m for turn in reversed(selected) for m in turn], latest]
