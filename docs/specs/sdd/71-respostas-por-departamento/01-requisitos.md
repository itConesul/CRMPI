# 01 — Requisitos

> Q-1 a Q-4 decididas em 2026-12-07 ([`05-revisao.md`](05-revisao.md)).

## Contexto
A [#71](https://github.com/itConesul/CRMPI/issues/71) diz que o PRD-05 "depende em parte do PRD-01 (respostas
rápidas por departamento)" e que, em vez de uma tabela nova, falta "no máximo `department_id`" em
`message_templates`. Os departamentos já existem. Hoje uma resposta é **pessoal** ou **de toda a equipe**.

## Objetivo
Cada setor ter as suas respostas, sem encher o menu `/` dos outros.

## Não-objetivos
- Tabela nova de respostas rápidas.
- Corrigir o vazamento das respostas pessoais pelas ferramentas MCP: sai em PR separado, antes (Q-4).
- Resposta pessoal ligada a departamento.
- Mudar o follow-up, que envia a resposta escolhida pelo identificador.
- Departamento em modelos aprovados da plataforma.

## Termos
- **Interruptor:** `organizations.settings.unit_access.enabled`, da [spec 263](../263-unidades-departamentos-funis/).
- **Departamento ao alcance do `manager`:** o de uma unidade dele (`manager_units`) ou o que não tem unidade.
  Com o interruptor desligado, todos estão ao alcance. Pertencer ao departamento não amplia o alcance do `manager`.

## Requisitos
| ID | Requisito | Origem |
|---|---|---|
| RF-21 | `manager`+ cria ou edita uma resposta compartilhada para um ou mais departamentos, ou para toda a equipe. | #71: dependência do PRD-01; Q-1, Q-3 |
| RF-22 | No menu `/`, aparecem as pessoais, as de toda a equipe e, entre as que a pessoa pode ler, as marcadas para o departamento da conversa. Conversa sem departamento: todas as que ela pode ler. | Q-2 |
| RF-23 | `agent` e `viewer` que não são de nenhum dos departamentos da resposta não a leem, nem pela API de dados direta. `manager` lê as de toda a equipe e as que têm ao menos um departamento ao alcance dele; `admin` lê todas. | Q-2; spec 263, D5 e RF-4 |
| RF-24 | A tela de respostas rápidas mostra de qual departamento é cada uma. | `sistema-vivo.md`: configuração com superfície |
| RF-25 | Apagar um departamento que tem respostas é recusado, dizendo quantas são. | mesmo comportamento de conversas e números |
| RF-26 | As ferramentas MCP só devolvem resposta de departamento dentro do alcance do token. | Alcance de token (#67, T3.6) |
| RF-27 | A resposta e os seus departamentos são gravados juntos: falha não deixa resposta de setor visível a toda a equipe. | Q-1: passa a haver duas tabelas |
| RF-28 | O `manager` só cria, edita ou apaga resposta de departamento se **todos** os departamentos dela, os atuais e os pedidos, estão ao alcance dele. A de toda a equipe continua `manager`+; o `admin` não tem essa restrição. | review do #284; spec 263, RF-4 e regra A→B (§6) |
| RNF-21 | Quem já instalou recebe a mudança pelo `update.sh`; as respostas existentes continuam como estão. | Doutrina de migrations |
| RNF-22 | Uma resposta só pode apontar para departamento da própria organização. | Doutrina de multi-tenancy |

## Critérios de aceite
| ID | Cobre | Nível | Dado / Quando / Então |
|---|---|---|---|
| CA-41 | RF-21 | unitário | Dado um `manager`; cria uma compartilhada para Vendas e Suporte. Um `agent` que tente: 403. Pessoal com departamento: 422. |
| CA-42 | RF-22 | unitário | Dado um atendente de Vendas e Financeiro numa conversa de Vendas; o menu `/` mostra pessoais, gerais e as marcadas para Vendas (inclusive a de Vendas e Suporte), não a só do Financeiro. |
| CA-43 | RF-22 | unitário | Dado uma conversa sem departamento; o menu mostra todas as que ele pode ler. |
| CA-44 | RF-23, RNF-22 | invariante | Dado duas organizações e dois departamentos; o `agent` lê a resposta que inclui um departamento seu e não lê a que não inclui, o `manager` lê todas com o interruptor desligado, e ninguém liga departamento de outra organização. |
| CA-45 | RF-24 | unitário | A lista mostra o nome do departamento, ou "Toda a equipe". |
| CA-46 | RF-25 | unitário | Apagar departamento com duas respostas: 409 com a contagem, nada apagado. |
| CA-47 | RF-26 | unitário | Dado um token; a listagem não traz resposta de departamento fora do alcance, e preencher uma dessas pelo identificador responde 404. |
| CA-48 | RNF-21 | invariante | `pnpm test:db` aplica o `baseline.sql` em instalação e em atualização, e as respostas existentes seguem sem departamento. |
| CA-50 | RF-27 | invariante | Dado um departamento inválido entre os pedidos; então nem a resposta nem as ligações são gravadas. |
| CA-49 | RF-21, RF-22 | E2E | A gerência cria uma resposta de Vendas; o atendente de Vendas a escolhe com `/`; o de outro setor não a vê. |
| CA-51 | RF-23, RF-28 | invariante | Interruptor ligado, unidades A e B, `manager` só de A. Pela API de dados direta, não lê nem grava a resposta só de B. Lê a de A e B, mas não a edita, não a apaga nem muda os departamentos dela. Não cria resposta para B nem move para B uma de A ou de toda a equipe. Lê e edita a de A, a de departamento sem unidade e a de toda a equipe; o `admin` faz tudo. |
| CA-52 | RF-28 | unitário | O mesmo `manager` na API: criar, editar ou apagar o que lê mas não alcança responde 403; editar ou apagar o que não lê responde 404. |
| CA-53 | RF-26 | unitário | Dado um token só com departamentos da unidade A; as ferramentas MCP não listam nem preenchem (404) a resposta só da unidade B. |

## Perguntas em aberto
Nenhuma.
