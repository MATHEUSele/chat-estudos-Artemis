# Memória de conversas

O backend recupera as mensagens da sessão no SQLite e envia os turnos completos recentes ao Ollama via `/api/chat`. O navegador envia apenas a mensagem nova, o ID da sessão e um UUID de solicitação. O histórico recebido no campo legado `messages` não é importado: apenas a última mensagem, obrigatoriamente do usuário, é utilizada. O banco é a fonte de verdade.

## Uso

- `POST /api/sessions`: cria uma conversa e retorna seu `id`.
- `GET /api/sessions`: lista conversas, com título derivado da primeira pergunta.
- `GET /api/sessions/{id}/messages`: recupera o histórico e o estado das perguntas.
- `POST /api/chat/stream`: recebe `{ "session_id": 1, "message": "Olá", "request_id": "UUID" }` e retorna SSE. O GET legado continua disponível, com os mesmos parâmetros na query.

Uma sessão inexistente retorna 404. Repetir um `request_id` concluído com os mesmos parâmetros reproduz a resposta salva, sem gerar mensagens extras. Solicitações pendentes, interrompidas ou com parâmetros diferentes retornam 409. Uma tentativa nova usa um UUID novo. A interface usa POST sem reconexão automática.

## Limites e falhas

`OLLAMA_CONTEXT_TOKENS` (8192 por padrão) configura `num_ctx`; `OLLAMA_RESPONSE_TOKENS` (1024) configura `num_predict`. O contexto reserva espaço para a resposta e uma margem de 256 tokens. A seleção usa uma estimativa conservadora pelo tamanho UTF-8, com margem por mensagem; não é uma contagem exata do tokenizer de cada modelo. Mensagens grandes demais são rejeitadas com 422 antes de serem salvas. Ajuste os valores ao modelo e à memória disponível.

Perguntas e respostas antigas permanecem no banco. O envio ao modelo inclui apenas pares completos recentes que couberem no orçamento. Ainda não há resumo automático nem memória entre conversas; informações fora dessa janela podem deixar de ser lembradas.

Uma resposta só é salva após o evento de conclusão do Ollama. Falhas e cancelamentos marcam o turno como interrompido e o excluem do contexto futuro. A interface permite parar a geração e indica interrupções. Uma restrição única no banco impede duas gerações simultâneas na mesma sessão.

## Atualização

Reinicie o backend e reconstrua/reinicie o frontend. Na inicialização, a aplicação cria a tabela adicional `chat_turns`, recupera sessões de mensagens antigas sem excluir o histórico e marca solicitações pendentes de uma execução anterior como interrompidas. Não modifica colunas existentes. Respostas antigas não têm metadados de conclusão e são tratadas como legado.

Execute **um processo backend por banco SQLite**, como na implantação local atual. A recuperação na inicialização pressupõe que não existe outro processo gerando respostas. Para múltiplas réplicas, substitua essa recuperação por leases com expiração e propriedade do worker.

Sessões separam conversas, não contas: o projeto ainda não tem autenticação/autorização por usuário.

## Validação

Backend: `python -m pytest backend/tests -q` a partir da raiz.

Frontend: `npm run build` e `node --test tests/chat-stream.test.js` dentro de `frontend`.

Teste manual: informe um nome, pergunte o nome na mensagem seguinte, atualize a página e continue. Crie outra conversa para verificar o isolamento, depois volte à anterior pela lateral.
