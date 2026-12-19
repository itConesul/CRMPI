# 01 — Requisitos

## Contexto
A #72 (PRD-06) pede abas pelo ciclo de vida do atendimento, etiquetas coloridas por conversa, botão de
finalizar, retorno à fila quando o cliente volta a escrever e um painel de supervisão. Boa parte já
existe (ver [`02-design.md`](02-design.md) §1).

## Objetivo
Quem atende separa o que está em andamento do que já terminou, e reconhece o assunto de uma conversa
pela cor da etiqueta.

## Não-objetivos
- Painel de supervisão `/app/supervisao` e TME por sessão (spec B).
- Coluna nova de estado (`chat_status`) e tabelas `tags`/`lead_tags` (decisão da #72).
- Migrar dados ou mudar os valores de `conversations.status`.
- Mudar o critério das abas Fila e Automático.
- Cor para as etiquetas de **contato** ou de **negócio**.
- Arquivar em lote ou automaticamente.
- Mudar o que a ferramenta MCP faz com status e etiquetas.

## Requisitos
| ID | Requisito | Origem |
|---|---|---|
| RF-01 | A caixa de entrada ganha a aba **Em atendimento**: conversas com uma pessoa no comando e não finalizadas, dentro do que o usuário pode ver. | #72: "Abas Em Atendimento…"; Q-1 |
| RF-02 | A aba "Fechadas" passa a se chamar **Finalizadas** e mostra `closed` e `resolved`. O endereço `?filter=closed` continua valendo. | #72: "Finalizados"; decisão da #72 |
| RF-03 | A caixa de entrada ganha a aba **Arquivadas** (`archived`). | #72: "Arquivados"; decisão da #72 |
| RF-04 | Quem atende (`agent`+) pode **arquivar** uma conversa finalizada. | acréscimo da spec; Q-2 |
| RF-05 | O botão de encerrar passa a se chamar **Finalizar atendimento**. | #72: "botão Finalizar Atendimento" |
| RF-06 | Finalizar, reabrir e arquivar atualizam a lista e os contadores das abas sem esperar a atualização periódica. | #72: aceite (1), "na hora" |
| RF-07 | Mensagem do cliente numa conversa finalizada ou arquivada devolve a conversa à fila ativa, **sem dono e no mesmo departamento**, sem perder o histórico, abrindo novo atendimento. **Já atendido**; a spec só o vigia. | #72: aceite (2) |
| RF-08 | Cada etiqueta do vocabulário da organização pode ter uma cor, escolhida numa paleta com contraste conferido. | #72: "etiquetas coloridas"; decisão da #72 |
| RF-09 | `manager`+ administra o vocabulário (incluir, retirar, escolher a cor) em Configurações › Atendimento. | acréscimo da spec; Q-3 |
| RF-10 | A cor aparece nas etiquetas da conversa: no painel lateral e na lista de conversas. | #72: "etiquetas coloridas por conversa"; Q-4 |
| RNF-01 | Nenhuma mudança de schema. A lista do vocabulário continua no formato atual, para que voltar à versão anterior da imagem não esvazie as sugestões. | decisão da #72; `CLAUDE.md` (rollback) |
| RNF-02 | Toda mudança de vocabulário ou cor grava auditoria e preserva as demais chaves de `organizations.settings`. | `CLAUDE.md` |
| RNF-03 | As sete abas ficam **todas à vista ao mesmo tempo** em 1280×720 e em 390×844, sem rolagem horizontal da barra nem da página: o que não cabe numa linha passa para a de baixo. | decisão D3 de 08/12; emenda 1 |

## Critérios de aceite
| ID | Cobre | Nível | Dado / Quando / Então |
|---|---|---|---|
| CA-01 | RF-01 | unitário | Dado a aba Em atendimento, quando a tela monta o filtro, então pede `comando=humano` e `exclude_finished=true`. |
| CA-02 | RF-01 | unitário | Dado conversas com dono (abertas e finalizadas), quando a rota de contadores responde, então o número de "Em atendimento" conta só as com dono e não finalizadas. |
| CA-03 | RF-02 | unitário | Dado `?filter=closed`, quando a tela abre, então a aba selecionada é "Finalizadas" e o filtro pede `status=closed,resolved`. |
| CA-04 | RF-03 | unitário | Dado a aba Arquivadas, quando a tela monta o filtro, então pede `status=archived`. |
| CA-05 | RF-04 | unitário | Dado uma conversa finalizada, quando `agent`+ confirma "Arquivar", então a tela envia `status=archived` com a revisão esperada. Em conversa não finalizada, e para `viewer`, o botão não aparece. |
| CA-06 | RF-05, RF-06 | E2E | Dado uma conversa assumida, aberta na aba Em atendimento, quando o atendente clica em "Finalizar atendimento" e confirma, então ela sai da aba, aparece em Finalizadas e o contador de Em atendimento diminui em até 5 s. |
| CA-07 | RF-06 | unitário | Quando finalizar, reabrir ou arquivar termina, então as consultas de lista e de contadores são invalidadas. |
| CA-08 | RF-07 | integração | Dado uma conversa finalizada ou arquivada, com ou sem dono, quando chega mensagem nova do cliente, então ela reabre uma única vez, fica sem dono e mantém o departamento; mensagem antiga ou de saída não reabre. |
| CA-09 | RF-07 | E2E | Dado uma conversa finalizada, quando o cliente escreve de novo e nenhum automático a assume, então ela aparece na aba Fila com um atendimento novo. |
| CA-10 | RF-08 | unitário | Dado a paleta, quando se mede o contraste de cada cor com o texto usado, então todos são ≥ 4,5:1; cor fora da paleta é recusada pela rota. |
| CA-11 | RF-09, RNF-02 | unitário | Quando `manager`+ salva o vocabulário e as cores, então as outras chaves de `settings` permanecem iguais e há uma entrada de auditoria; `agent` e `viewer` recebem 403. |
| CA-12 | RNF-01 | unitário | Depois de salvar cores, `canonical_conversation_tags` continua sendo uma lista de textos aceita pelo schema atual. |
| CA-13 | RF-10 | unitário | Dado uma etiqueta com cor, quando o painel lateral e o item da lista são desenhados, então usam essa cor; sem cor definida, o visual é o de hoje. |
| CA-14 | RF-09, RF-10 | E2E | Um gerente cria a etiqueta "urgente" com uma cor, um atendente a aplica a uma conversa e a cor aparece na lista. |
| CA-15 | RNF-03 | E2E (medição) | Em 1280×720 e 390×844, cada uma das sete abas é clicável e `document.documentElement.scrollWidth` não passa da largura da janela. |
| CA-16 | RNF-03 | E2E (medição) | Em 1280×720 e 390×844, antes de qualquer clique e sem contadores nas abas, cada uma das sete aparece inteira dentro da barra, em no máximo duas linhas, e a barra não rola na horizontal (`scrollWidth` ≤ `clientWidth`). |

## Riscos
- **Sete abas** numa coluna estreita (CA-15 e CA-16 vigiam). Com contadores grandes pode surgir uma terceira linha:
  continuam todas à vista, e a lista de conversas perde essa altura.
- **Duas gravações ao mesmo tempo** em `organizations.settings` podem se sobrescrever: é o padrão das
  rotas de configuração atuais, sem função de merge no banco.
- **Texto do botão** muda: specs de E2E que procuram "Fechar" precisam acompanhar.

## Perguntas em aberto
Nenhuma para começar o review. Q-1 a Q-6 foram decididas pela recomendação abaixo
([`05-revisao.md`](05-revisao.md)); o revisor pode revertê-las.

| ID | Pergunta | Recomendação |
|---|---|---|
| Q-1 | "Em atendimento" é quem tem dono (`comando=humano`) ou `status=claimed`, como na tabela da #72? E o que o automático conduz entra? | Quem tem dono; o automático fica só na aba Automático, como a Fila já faz |
| Q-2 | A aba Arquivadas ficaria vazia pela tela, porque não há botão de arquivar. Entra o botão? | Sim, só em conversa finalizada |
| Q-3 | Não existe tela que edite o vocabulário. Quem administra e onde? | `manager`+, em Configurações › Atendimento |
| Q-4 | A lista mostra hoje as etiquetas do **contato**. Mostra também as da conversa? | Sim: as da conversa, com cor, junto das do contato |
| Q-5 | Com o automático no ar, a conversa que volta pode ir para a aba **Automático**, e não para a Fila. Atende o aceite (2)? | Sim: é "fila ativa", coerente com a Fila atual |
| Q-6 | Agente em modo restrito vê a aba Em atendimento? | Sim: o banco já limita ao que ele pode ver |

## Alinhamento com as decisões transversais (2026-12-16)
Fonte: [`docs/produto/decisoes-transversais.md`](../../../produto/decisoes-transversais.md).

**Decisões aplicáveis:** DT-06 (só conclui com tela provada por e2e), DT-07 (aba Automático, nunca some da lista), RP-01 (corpo da issue vira resumo + link).

Nenhum requisito desta spec muda. A conclusão (estado `concluida`) exige a prova por e2e dos CA-06, CA-09, CA-14, CA-15 e CA-16 registrada em `03-testes.md`.
