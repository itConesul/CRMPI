# 05 — Revisão e aprovação

## Decisões
| Data | Pergunta / mudança | Decisão | Quem |
|---|---|---|---|
| 2026-11-30 | Um contato pode estar em várias empresas? | Não: uma por contato | Sciuba (no chat) |
| 2026-11-30 | CNPJ é obrigatório? | Não; quando preenchido, validado e único na organização | Sciuba (no chat) |
| 2026-11-30 | Existe negócio da empresa sem pessoa? | Não: o negócio chega à empresa pelo contato | Sciuba (no chat) |
| 2026-11-30 | Quem cadastra e quem apaga? | `agent`+ cadastra e edita; `manager`+ apaga | Sciuba (no chat) |
| 2026-11-30 | Q1 · vínculo na anonimização | Sai: `company_id` vira nulo; a empresa fica | Sciuba (no chat: "seguir com as propostas") |
| 2026-11-30 | Q2 · empresa ao juntar duplicados | A do principal; sem ela, herda a do absorvido | Sciuba (no chat: "seguir com as propostas") |
| 2026-11-30 | Q3 · zona de perigo | Apaga as empresas junto com os contatos | Sciuba (no chat: "seguir com as propostas") |
| 2026-11-30 | Q4 · coluna de empresa no CSV | Fora desta versão; issue própria | Sciuba (no chat: "seguir com as propostas") |
| 2026-11-30 | Q5 · ferramentas MCP de empresa | Fora desta versão; issue própria | Sciuba (no chat: "seguir com as propostas") |
| 2026-11-30 | Q6 · nome no menu | "Empresas", com a descrição "As empresas dos seus contatos" | Sciuba (no chat: "seguir com as propostas") |

| 2026-12-01 | Q7 · empresário individual na anonimização | Manter a Q1 e abrir aviso na Central para revisar a empresa; nada é apagado sozinho | Sciuba (no chat: "A") |
| 2026-12-01 | Q8 · endereço (empresa e contato) e inscrições (empresa) | Entram na #171 (RF-7, RF-8, CA-6 a CA-8) | Sciuba (no chat: "inserir na 171 todos os requisitos que precisamos de informações") |
| 2026-12-01 | Q9 · endereço ao juntar contatos duplicados | O principal mantém o dele e só herda o do absorvido se não tiver nenhuma parte (tudo ou nada) | Sciuba ("aprovo", sobre a recomendação) |

## Comentários de review
| Data | Revisor | Comentário | Resolução |
|---|---|---|---|
| 2026-12-01 | cMoreiraSul | A linha de RLS do design está incorreta; o CA-1 precisa dizer quem olha | Corrigido em `02-design.md` §1 e §2.5, nota no CA-1 e caso de `agent` em `03-testes.md` |
| 2026-12-01 | cMoreiraSul | Contato absorvido continuaria ligado à empresa | Filtro `is_merged_into is null` (§2.2), com prova |
| 2026-12-01 | cMoreiraSul | Faltam provas de Q3 e da exportação LGPD; trazer a T6 para o primeiro PR | Linhas em `03-testes.md`; T6 no primeiro PR |
| 2026-12-01 | cMoreiraSul | `0245` está no #170; rotas de escrita precisam de `requireSupportWrite()` | Ajustado em §2.2 e §2.4 |
| 2026-12-01 | cMoreiraSul | Empresário individual: dado da pessoa fica no cadastro da empresa. É aceito? | Decidido na Q7 |
| 2026-12-01 | cMoreiraSul | O aviso da Q7 não tem destino no catálogo de `lib/ai/inbox-destino.ts` | Exigido em §2.2, com prova (T8) |
| 2026-12-01 | cMoreiraSul | O aviso chegaria antes da tela | A Q7 passou para o segundo PR |
| 2026-12-01 | cMoreiraSul | A `0246` é do #178 | A migration desta spec passa para a `0247` |
| 2026-12-01 | Sciuba | O #188 entrou em conflito com o #182: a `0247` (empresas) já está na `develop` e não se edita | O endereço e as inscrições (Q8) passam a uma migration nova, a `0248` (T9 a T12); T0 a T3 e T6 ficam `[x]` pelo que o #182 entregou |
| 2026-12-01 | cMoreiraSul (review do #188) | A anonimização: a `0247` só zera `company_id`; a spec deve escolher o lugar do endereço | O gatilho do contato é o único ponto, redefinido na `0248`; o `redact-cascade` não é citado como segundo (§2.2) |
| 2026-12-01 | cMoreiraSul (review do #188) | Limite do Zod por campo, para o CA-6 testar o 422 | Tabela de limites em §2.2 (aprovada por Sciuba em 2026-12-01); T11 e CA-6 a citam |
| 2026-12-01 | cMoreiraSul (review do #188) | O escopo reabriu: o estado volta a `em-revisao` | `README.md` em `em-revisao` |

## Aprovação
- [x] **Aprovada por:** cMoreiraSul, 2026-12-01, em `596e4c9` (#172) — implementação liberada, da versão sem endereço e sem inscrições
- [x] **Reaprovação do acréscimo da Q8** (endereço e inscrições, RF-7, RF-8, T9 a T12): cMoreiraSul, 2026-12-01, em `513e113` (#188)
