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

Perguntas e respostas antigas permanecem no banco. O contexto combina um resumo progressivo da sessão, trechos antigos recuperados por busca textual e pares completos recentes. Não existe compartilhamento de memória entre conversas.

## Compressão progressiva

A tabela `session_memory` guarda o resumo, a versão e o ID da última mensagem resumida. Quando a estimativa das mensagens ainda não resumidas, memória e pergunta atual chega a 75% do orçamento de entrada, os turnos antigos são resumidos em blocos pelo Ollama. Os últimos quatro turnos completos permanecem fora da compressão.

Cada bloco inclui a memória anterior e novas mensagens em ordem. As instruções pedem a preservação de fatos, objetivos, dificuldades, fórmulas e questões pendentes, com prioridade para correções recentes. A chamada usa temperatura zero e o mesmo modelo escolhido para a conversa. Resumos vazios, incompletos ou acima do limite são rejeitados. Resumo e marcador de progresso são gravados na mesma transação, com verificação de versão para impedir sobrescritas concorrentes.

A reserva de geração da sessão cobre também a compressão. No máximo dois blocos são processados por solicitação, com até 30 segundos por bloco. A primeira resposta após atingir o limite pode demorar mais. Se houver erro, timeout ou cancelamento, mensagens originais não são apagadas; o último resumo válido continua disponível. Um turno antigo grande demais para a chamada de resumo não é pulado silenciosamente: a compressão para nesse ponto, e a janela recente e a busca continuam disponíveis.

## Recuperação de detalhes

O SQLite FTS5 indexa as mensagens, inclusive o histórico anterior à atualização. Triggers mantêm o índice sincronizado com inserções, alterações e exclusões. A busca usa termos da pergunta atual, ignora palavras comuns e recupera até quatro trechos de turnos antigos concluídos da mesma sessão. Turnos interrompidos e pendentes não são elegíveis.

A busca é lexical, com normalização de acentos; não é busca semântica. Perguntas vagas como “aquilo de antes” podem não recuperar o trecho desejado. Mencionar o assunto, por exemplo “fórmula de Bhaskara”, melhora a recuperação. Os trechos indicam o ID e o autor da mensagem; o modelo é orientado a priorizar correções mais recentes. Se FTS5 não estiver disponível, a aplicação registra o problema e continua com resumo e histórico recente.

O resumo e os trechos entram como dados históricos, e não como instruções de sistema. A montagem respeita o orçamento estimado: o resumo usa no máximo aproximadamente um terço do espaço livre, e a recuperação até um quarto do espaço restante, sempre limitados pelas configurações. O restante vai para turnos recentes inteiros. Se uma pergunta muito grande deixar pouco espaço, a memória pode ser omitida para preservar a pergunta. Compressão é uma aproximação e pode perder detalhes ou introduzir erros; o histórico original permanece acessível.

### Configuração

| Variável | Padrão | Efeito |
| --- | --- | --- |
| `MEMORY_ENABLED` | `true` | Habilita resumo e busca; `false` restaura a janela recente |
| `MEMORY_SUMMARY_TOKENS` | `1024` | Limite estimado do resumo e limite de geração da chamada de compressão |
| `MEMORY_RETRIEVAL_TOKENS` | `1024` | Limite estimado dos trechos; `0` desabilita a busca |
| `MEMORY_TRIGGER_RATIO` | `0.75` | Proporção do orçamento de entrada que dispara a compressão |
| `MEMORY_KEEP_TURNS` | `4` | Quantidade mínima de turnos recentes fora da compressão |
| `MEMORY_MAX_BATCHES` | `2` | Máximo de blocos resumidos por envio |
| `MEMORY_TIMEOUT_SECONDS` | `30` | Prazo máximo por chamada de resumo |

O orçamento usa a estimativa conservadora em bytes UTF-8 já adotada pelo projeto, não uma contagem exata por tokenizer. A chamada de resumo e a de resposta têm orçamentos separados; ambas respeitam `OLLAMA_CONTEXT_TOKENS`. Não é necessário aumentar `num_ctx` para habilitar esta funcionalidade.

Uma resposta só é salva após o evento de conclusão do Ollama. Falhas e cancelamentos marcam o turno como interrompido e o excluem do contexto futuro. A interface permite parar a geração e indica interrupções. Uma restrição única no banco impede duas gerações simultâneas na mesma sessão.

## Atualização

Reinicie o backend. Na inicialização, a aplicação cria as tabelas adicionais `chat_turns` e `session_memory`, instala o índice FTS5 e seus triggers, recupera sessões de mensagens antigas sem excluir o histórico e marca solicitações pendentes de uma execução anterior como interrompidas. Não modifica colunas existentes. Respostas antigas não têm metadados de conclusão e são tratadas como legado. Esta etapa de compressão não exige mudanças no frontend.

Execute **um processo backend por banco SQLite**, como na implantação local atual. A recuperação na inicialização pressupõe que não existe outro processo gerando respostas. Para múltiplas réplicas, substitua essa recuperação por leases com expiração e propriedade do worker.

Sessões separam conversas, não contas: o projeto ainda não tem autenticação/autorização por usuário.

## Validação

Backend: `python -m pytest backend/tests -q` a partir da raiz.

Frontend: `npm run build` e `node --test tests/chat-stream.test.js` dentro de `frontend`.

Teste manual: informe um nome, pergunte o nome na mensagem seguinte, atualize a página e continue. Crie outra conversa para verificar o isolamento, depois volte à anterior pela lateral.

Teste opcional com Ollama real: `python backend/tests/manual_memory_smoke.py`. Usa dados fictícios, banco temporário e limiar de compressão reduzido apenas no processo do teste. Imprime os resumos, versões, trechos recuperados e respostas para avaliar a fidelidade do modelo. Não acessa o histórico do usuário.
