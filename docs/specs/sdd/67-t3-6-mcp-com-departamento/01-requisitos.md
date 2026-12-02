# 01 — Requisitos

| # | Requisito | Origem |
|---|---|---|
| RF-1 | Cada token de API tem um alcance: **empresa inteira** ou **departamentos escolhidos** | F1 (`67-expediente-e-setor/02-design.md` §1) |
| RF-2 | Empresa inteira só por escolha explícita; nunca por omissão, no formulário nem na API | F1 |
| RF-3 | Com o isolamento ligado, o token de departamentos só alcança conversa **sem setor** ou de um dos seus | F1; decisão C e Q10 |
| RF-4 | Vale para **leitura e escrita**, em toda ferramenta que chega a uma conversa, direta ou indiretamente | RF-14 e F6 da #67 |
| RF-5 | Conversa fora do alcance responde como inexistente; nada é gravado | proposta |
| RF-6 | Com o isolamento desligado, o MCP se comporta como hoje | RF-6 da T3.4 |
| RF-7 | O agente de IA nativo (em processo) continua processo de sistema, sem restrição | `02-design.md` §1 da #67, grupo D |
| RF-8 | Falha ao ler o alcance **recusa** a chamada (falha fechada) | `lib/visibilidade/carregar.ts` |
| RF-9 | Criar token registra o alcance no audit | doutrina de audit |

## Fora de escopo
- `visibility_mode` para token: não há usuário que seja "dono".
- RLS (T4b) e rotas REST de pessoa (T3.5). Bearer `dsk_` só é aceito em `/api/mcp`.
- Número de WhatsApp por departamento (#135) e distribuição por setor (#68, #73).
- Alterar o alcance de um token existente: revoga-se e cria-se outro (Q-3).
