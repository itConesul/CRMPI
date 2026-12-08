# 05 — Revisão e aprovação

## Decisões
| Data | Pergunta / mudança | Decisão | Quem |
|---|---|---|---|
| 2026-12-07 | Q-1: um departamento ou vários | Vários | cMoreiraSul |
| 2026-12-07 | Q-2: o que decide o menu | Setor de quem atende (leitura) e setor da conversa (menu) | cMoreiraSul |
| 2026-12-07 | Q-3: quem cria | `manager`+ | cMoreiraSul |
| 2026-12-07 | Q-4: pessoais expostas pelo MCP | Corrigir já, em PR separado | cMoreiraSul |

## Aprovação do schema (#71)
- [ ] **Aprovado por:** ______ em ______ — link do comentário na issue

## Comentários de review
| Data | Revisor | Comentário | Resolução |
|---|---|---|---|
| 2026-12-07 | Sciuba | `manager` lia todas, contra a spec 263 (D5, RF-4) | Lê as de toda a equipe e as de departamento ao alcance (RF-23, CA-51) |
| 2026-12-07 | Sciuba | Escrita do `manager` limitada às unidades dele; com vários departamentos, exigir todos | Adotado (RF-28, CA-51, CA-52) |
| 2026-12-07 | Sciuba | Valer em RLS, API e MCP, com aceite para o gerente de outra unidade | CA-51 a CA-53. No MCP não há `manager`: vale o alcance do token (`02-design.md` §2) |
| 2026-12-07 | Sciuba | `deleteDepartmentHandler` junto do #271; migration depois da pilha da 263 | Registrado (`02-design.md` §3 e §4) |

## Aprovação
- [ ] **Aprovada por:** ______ em ______ — implementação liberada
