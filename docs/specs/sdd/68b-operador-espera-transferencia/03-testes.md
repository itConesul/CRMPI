# 03 — Testes e provas

## Matriz de rastreabilidade
| Requisito | Critério | Nível | Teste (arquivo::nome) | Parte | Evidência (comando) | Status |
|---|---|---|---|---|---|---|
| RF-01, RF-03 | CA-01 | tela | `tests/e2e/presenca-do-atendente.spec.ts` | T1 | `.superpowers/evidence/` | pendente |
| RF-02 | CA-02 | unitário | `components/shell/PresencaDoAtendente.test.tsx` | T1 | - | pendente |
| RF-04 | CA-03 | unitário | `components/shell/PresencaDoAtendente.test.tsx` | T1 | - | pendente |
| RF-05 | CA-04 | unitário | `components/shell/PresencaDoAtendente.test.tsx` | T1 | - | pendente |
| RF-06 | CA-05 | unitário | `lib/inbox/espera.test.ts` | T2 | - | pendente |
| RF-07 | CA-06 | unitário | `lib/inbox/espera.test.ts` | T2 | - | pendente |
| RF-08 | CA-07 | tela | `tests/e2e/espera-colorida.spec.ts` | T2 | `.superpowers/evidence/` | pendente |
| RF-07 | CA-06 (minutos de expediente) | unitário | `lib/expediente/expediente.test.ts` | T2 | - | pendente |
| RF-09 | CA-08 | unitário | `components/inbox/EsperaBadge.test.tsx` | T2 | - | pendente |
| RF-10 | CA-09 | unitário | `lib/inbox/espera.test.ts` | T2 | - | pendente |
| RF-11 | CA-10 | tela | `tests/e2e/transferir-conversa.spec.ts` | T3 | `.superpowers/evidence/` | pendente |
| RF-12 | CA-11 | integração | `tests/invariants/transferencia-para-setor.test.ts` | T3 | `pnpm test:db` | pendente |
| RF-12 | CA-12, CA-13 | unitário | `app/api/v1/conversations/[id]/transfer/route.setor.test.ts` | T3 | - | pendente |
| RF-12 | CA-14 | integração | `tests/invariants/transferencia-para-setor.test.ts` (falha forçada dentro da função: setor e dono intactos) | T3 | `pnpm test:db` | pendente |
| RF-13 | CA-15 | unitário | `app/api/v1/conversations/[id]/transfer/route.setor.test.ts` | T3 | - | pendente |
| RF-14 | CA-16 | unitário | `app/api/v1/conversations/[id]/transfer/route.setor.test.ts` | T3 | - | pendente |
| RF-15 | CA-17 | tela | `tests/e2e/transferir-conversa.spec.ts` | T3 | `.superpowers/evidence/` | pendente |
| RF-11, RF-12 | CA-18 | unitário | `app/api/v1/conversations/[id]/transfer/route.setor.test.ts` | T3 | - | pendente |
| RF-12 | CA-19 | unitário | `app/api/v1/conversations/[id]/transfer/route.setor.test.ts` | T3 | - | pendente |
| RF-17 | CA-20 | tela | `tests/e2e/transferir-conversa.spec.ts` | T3 | `.superpowers/evidence/` | pendente |
| RF-11, RF-12 | CA-21 | unitário | `app/api/v1/conversations/[id]/transfer/route.setor.test.ts` (sessão e token, sem `reason`) | T3 | - | pendente |

Cada teste é visto vermelho antes do código e vermelho de novo sob **sabotagem que de fato altera o resultado**:
- T1: trocar `isHeartbeatStale` por `false` faz CA-02 falhar.
- T2: inverter a comparação `last_inbound_at > last_outbound_at`, e mover uma fronteira de 5 para 6, fazem CA-05/CA-06 falharem; contar minutos corridos no lugar dos de expediente faz o caso 17:55 → 09:05 do CA-06 falhar.
- T3: tirar a transação da função (gravar o setor e deixar a liberação falhar sem desfazer) faz CA-14 falhar; trocar o setor sem liberar o dono faz CA-11 falhar; remover o `requireRole("manager")` faz CA-12 falhar; voltar `reason` a opcional faz CA-18 e CA-21 falharem; tirar o filtro de unidades do gerente faz CA-19 falhar.

## Prova pela tela
Obrigatória nas três (as três tocam UI). Ambiente fresco estilo VPS:
- Banco do `supabase/baseline.sql` (pg15) + `scripts/bootstrap-owner.ts`; `next build` + `next start`; worktree com
  `node_modules` real, fora de `/tmp`; **sem** `RESEND_API_KEY` e demais envs opcionais.
- **T1:** logar como `agent`, ligar no menu e ver Online; abrir a Equipe como gerente e ver a mesma pessoa
  disponível; deixar a aba aberta além do corte do cron (ajustando `HEARTBEAT_TIMEOUT_MINUTES` só no ambiente de
  prova, declarado no PR) e provar que segue Online. Depois desligar e ver a pessoa sair do rodízio.
- **T2:** semear conversas com `last_inbound_at` de 2, 7 e 20 minutos atrás; medir por `getComputedStyle` a cor de
  cada badge; responder uma pela tela e ver o badge sumir sem recarregar; avançar o relógio do navegador e ver a
  cor trocar. Repetir com a organização **dentro** e **fora** do expediente (a cor só muda dentro; o texto mostra o
  tempo corrido nos dois) e **sem** expediente configurado (tempo útil igual ao corrido, que é o estado de uma VPS
  recém-instalada). Medidas por ferramenta, nunca a olho.
- **T3:** gerente transfere para um setor com um membro Online; a conversa aparece para o membro; a timeline
  mostra a nota. Tentar confirmar sem nota: o botão fica desabilitado. Como gerente de uma unidade, ver só os
  departamentos dela, e ver o aviso ao escolher um destino que tira a conversa da vista dele. Repetir com setor sem ninguém: aviso no diálogo e conversa na Fila. Repetir como `agent`: a
  opção de setor não existe.

Registrar os casos em `docs/testing/user-journey-map.md`; a presença do `agent` é `[P0]` (sem ela o rodízio não
tem a quem entregar).

## Gates antes de cada PR
- [ ] `pnpm typecheck` (inclui testes)
- [ ] `pnpm lint` nos arquivos tocados
- [ ] testes das áreas tocadas (suíte completa fica com o CI, declarado no PR)
- [ ] `pnpm test:db` na T3 (usa o distribuidor real)
- [ ] `pnpm release:conferir`
