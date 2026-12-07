# Cadastro de contato completo: várias empresas, vários telefones, nascimento e CPF

**Issue:** ainda não aberta. `264` é o número deste PR (PR e issue dividem a numeração), não o da issue. Abrir a issue e, se quiserem a pasta com o número dela, renomear.
**Origem:** pedido do dono do produto em 2026-12-07 (texto integral em [`05-revisao.md`](05-revisao.md)). Estende a #171 (empresas dos contatos) e **substitui** a decisão "um contato, uma empresa" dela.
**Estado:** `em-revisao` — **aguardando aprovação do dono**
**Autor:** Sciuba (com Claude)
**Medido em:** `7e194be6d` (develop). Leitura de código e do `baseline.sql`. **Nada foi executado.**

## Resumo
A ficha do contato (pessoa física) passa a registrar: **várias empresas** (N:N, cada vínculo com um papel e uma empresa principal),
**vários telefones** (os extras são **só de cadastro**: a comunicação continua no número por onde o contato chegou),
**data de nascimento** (a coluna já existe; falta tela e validação) e **CPF** (editável na ficha, com máscara, revelação auditada e
recusa de CPF repetido).

⚠️ **Achado que muda o plano:** o CPF cifrado **nunca é gravado** hoje. As funções `encrypt_cpf` e `decrypt_cpf` que o código chama não
existem no `baseline.sql` nem em nenhuma migration, e nenhum código lê `CPF_ENCRYPTION_KEY`. "Revelar o CPF completo, de forma
auditada" é impossível sem consertar isso primeiro. Detalhe em `02-design.md` §1.

🔒 Toca o banco. **Nenhuma migration antes da aprovação do dono.**

## Documentos
| Arquivo | Conteúdo |
|---|---|
| [`01-requisitos.md`](01-requisitos.md) | O quê, critérios de aceite, fora de escopo |
| [`02-design.md`](02-design.md) | O que existe (medido), modelo de dados, regras, API/MCP, telas, Sistema Vivo |
| [`03-testes.md`](03-testes.md) | Critério → prova |
| [`04-tarefas.md`](04-tarefas.md) | Divisão em PRs, na ordem de entrega |
| [`05-revisao.md`](05-revisao.md) | Pedido original, perguntas em aberto, onde o código contradiz o pedido, aprovação |

## Checklist de aprovação
- [x] Cada requisito rastreia para um trecho do pedido do dono
- [x] Afirmações sobre o código citam arquivo; o que não foi medido está em "NÃO VERIFICADO"
- [x] Todo critério de aceite tem dono de prova
- [x] Fora de escopo explícito
- [x] Impacto em schema, RLS, API, MCP e `.changes/` declarado
- [x] Living System Checklist respondido
- [ ] Perguntas em aberto (Q1 a Q11) respondidas pelo dono
- [ ] Aprovação registrada em `05-revisao.md`

**Nenhum código é escrito antes da aprovação.**
