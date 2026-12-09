# Exigir dados de faturamento e do pagador no ganho

**Issue:** ainda não aberta (a pasta ganha o número do PR/issue quando existir; renomear então).
**Origem:** pedido do dono do produto em 2026-12-08 (brief e respostas na íntegra em [`05-revisao.md`](05-revisao.md)).
**Estado:** `aprovada` (2026-12-08); **revisão 2 do dono incorporada em 2026-12-09** (contrato com o `agents_law`, só documentação)
**Autor:** Sciuba (com Claude)
**Medido em:** `5bb85de7d` (develop). Leitura de código, `baseline.sql` e migrations. **Nada foi executado.**

## Resumo
Uma chave da organização (`organizations.settings.faturamento.exigir_dados_no_ganho`, padrão **desligada**) faz todo funil com etapa de ganho
exigir, para o negócio ser ganho, (a) os campos de faturamento do negócio e (b) os dados do **pagador** (a empresa, se o negócio tem; senão o
contato), incluindo CPF/CNPJ pelo fluxo cifrado do P2. A exigência é **regra de servidor**: uma função pura decide e todo caminho que leva
o negócio a ganho a obedece. Recusa = `422 won_requirements_missing` com a lista; quando quem tentou foi automação, agente ou webhook, o
negócio não é ganho, a recusa é auditada e abre um item na Central para o responsável.

⚠️ **O achado que muda o plano (detalhe em `02-design.md` §1):** "ganhar" no sistema **não é uma ação**, é um efeito colateral: o negócio vira
`won` quando seu `stage_id` passa a ser uma etapa `is_won`, por um trigger de banco. Há ~40 arquivos que escrevem em `crm_leads`, e a RLS
deixa `agent`+ escrever direto pela REST. Uma função TypeScript chamada "em todos os caminhos" **não alcança** quem escreve direto. A spec
propõe um desenho para isso e faz dele a **Q1, que bloqueia**.

🔒 Toca o banco (G2 em diante).

**Revisão 2 (2026-12-09):** o consumidor do webhook `lead.won` é o `agents_law` (Gringotts, emite OS e boletos no Omie). Entram: busca autenticada do documento do pagador (`GET /api/v1/leads/{id}/faturamento`, escopo `faturamento:read`), serviço por **id** (chave de integração), catálogo de serviços **por empresa** e parcelas estruturadas no webhook. Detalhe em [`05-revisao.md`](05-revisao.md).

## Documentos
| Arquivo | Conteúdo |
|---|---|
| [`01-requisitos.md`](01-requisitos.md) | O quê, critérios de aceite, fora de escopo |
| [`02-design.md`](02-design.md) | O que existe (medido), desenho, regras, telas, Sistema Vivo |
| [`03-testes.md`](03-testes.md) | Critério → prova |
| [`04-tarefas.md`](04-tarefas.md) | Divisão em PRs |
| [`05-revisao.md`](05-revisao.md) | Brief, respostas do dono, perguntas em aberto, aprovação |

## Checklist de aprovação
- [x] Cada requisito rastreia para um trecho do brief
- [x] Afirmações sobre o código citam arquivo; o que não foi medido está em "NÃO VERIFICADO"
- [x] Todo critério de aceite tem dono de prova
- [x] Fora de escopo explícito
- [x] Impacto em schema, RLS, API, MCP e `.changes/` declarado
- [x] Living System Checklist respondido
- [x] Perguntas em aberto (Q1 a Q9) respondidas pelo dono (2026-12-08)
- [x] Aprovação registrada em `05-revisao.md`


