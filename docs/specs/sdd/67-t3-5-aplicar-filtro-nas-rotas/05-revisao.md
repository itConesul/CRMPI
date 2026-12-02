# 05 — Revisão e aprovação

## Perguntas (cada uma com a recomendação da spec; **nenhuma respondida ainda**)

A Q-1 da primeira versão ("especificar agora?") **caiu**: os pré-requisitos foram cumpridos e a spec foi reescrita sobre a `develop` de hoje.

| # | Pergunta | Recomendação desta spec | Por que importa |
|---|---|---|---|
| **Q-1** | Rota **só de `manager`+** ou que **já prova pela sessão** entra na T3.5 como **classificação** (sai da lista, sem filtro novo)? | **Sim**, com motivo e teste da propriedade (grupos A e B) | Sem isso o teto da varredura nunca chega a zero, e aplicar a função ali seria segunda defesa sobre a RLS ou o papel |
| **Q-2** | **`ai/inbox` (GET)** entra agora ou espera a T4b? A regra de quem vê o aviso, sobretudo o **sem conversa**, ainda não é policy | **Espera a T4b.** O filtro do servidor espelha o banco; adiantar a regra cria duas fontes da verdade. Fica na lista com destino T4b | Decide se a T3.5 tem 1 ou 2 rotas a migrar |
| **Q-3** | **Um PR ou vários?** | **Dois:** grupo D (muda resultado) e classificações A e B (não muda) | Reverter um sem o outro |
| **Q-4** | As escritas com admin (grupo C), em especial **`ai/inbox/resolve-all`**, ficam abertas até a T4b? | **Sim, declarado.** É a razão de a T4b só ligar depois da T3.5, e o fragmento diz | O dono precisa saber que, com o setor ligado, `resolve-all` de um `agent` ainda alcançaria avisos de outros setores até a T4b |
| **Q-5** | Fragmento de `.changes/`: **`nada_mudou`** ou **`capacidade_nova`**? | **`capacidade_nova`**, descrevendo que o `agent` em `own` passa a ver menos em `ai/cases/[id]/reply`. A Q-4 da T3.4 já registrou o efeito como pretendido | O operador precisa saber que o `agent` passa a ver menos |

## Decisões
| Data | Pergunta | Decisão | Efeito no design | Confirmado por |
|---|---|---|---|---|
| — | — | — | — | — |

## Comentários de review
| Data | Quem | Ponto | Como foi atendido |
|---|---|---|---|
| — | — | — | — |

## Medições de pré-implementação
- **T0:** a preencher (lista por chamada pelo analisador da T3.4). A triagem do `02-design.md` §2 foi feita **por leitura**, em 2026-12-02, e não prova o que o analisador dirá.

## Aprovação
- [ ] **Spec aprovada por:** (revisor), em (data)
- [ ] **Q-1 a Q-5** respondidas e registradas acima
