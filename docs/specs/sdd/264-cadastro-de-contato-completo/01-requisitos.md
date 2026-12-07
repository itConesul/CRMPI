# 01 — Requisitos

## Problema
O cadastro do contato guarda **uma** empresa (`contacts.company_id`, migration 0247), **um** telefone (`contacts.phone_number`), e um CPF que só
se informa na criação. A data de nascimento existe na coluna `birthdate` e na API, mas **nenhuma tela a mostra**. Quem atende pessoas
reais precisa de: sócio de duas empresas, pessoa com celular e telefone comercial, nascimento e CPF corrigíveis depois do cadastro.

## Decisões do dono (2026-12-07, resumidas)
| ID | Decisão |
|---|---|
| D1 | Empresas **N:N**: um contato tem N empresas e uma empresa tem N contatos. |
| D2 | Telefones extras são **só de cadastro**. A conversa de WhatsApp continua no número por onde o contato chegou; a ingestão acha o contato só por ele; extra **não** vincula conversa, **não** recebe mensagem do CRM nem do agente e **não** entra na deduplicação automática. |
| D3 | Contato que chegou pelo WhatsApp: o número de chegada é o principal, automaticamente. No cadastro manual, quem cadastra escolhe o principal. |
| D4 | CPF editável na ficha, com validação de dígito, máscara, revelação completa só para quem pode e **auditada**; CPF de outro contato da organização oferece mesclagem e nunca grava duplicado. |
| D5 | Data de nascimento na criação e na ficha, com validação e idade exibida. |

## Requisitos
### Empresas
| ID | Requisito | Origem |
|---|---|---|
| RF-1 | Existe o vínculo contato↔empresa (N:N) com **papel** e **empresa principal** (no máximo uma por contato; se há vínculo, há exatamente uma). Contato e empresa de outra organização são recusados **pelo banco**. | D1 |
| RF-2 | O contato que já tinha `company_id` passa a ter esse vínculo como principal, sem perder dado, e o `update.sh` de quem já instalou chega ao mesmo estado. | D1 |
| RF-3 | Mesclar contatos **soma** os vínculos dos dois, sem duplicar. | D1 |
| RF-4 | A ficha do contato lista todas as empresas; a ficha da empresa lista todos os contatos ligados, cada um com o papel. | D1 |
| RF-5 | Anonimizar o contato remove **todos** os vínculos e avisa a Central uma vez por empresa afetada (generaliza a Q1 e a Q7 da #171). | #171 |
| RF-6 | `agent`+ cria, edita e remove vínculo; `viewer` só lê. (Mesma régua de hoje para `company_id`.) | #171 RF-6 |
### Telefones
| ID | Requisito | Origem |
|---|---|---|
| RF-7 | O contato tem **telefones extras** (E.164, tipo `celular`/`fixo`/`comercial`/`outro`), no máximo 10, sem repetir dentro do contato nem repetir o principal. | D2 |
| RF-8 | `contacts.phone_number` continua sendo o número de comunicação e a **única fonte** do principal. Nenhuma duplicata dele na tabela de extras. | D2, D3 |
| RF-9 | A ingestão do WhatsApp, o envio do CRM e o do agente **não mudam**: só leem `phone_number`. | D2 |
| RF-10 | No cadastro manual, a tela deixa escolher qual dos telefones digitados é o principal. Trocar o principal de contato que **já tem conversa** é recusado. | D3 |
| RF-11 | Mesclar contatos soma os extras; o telefone principal do contato absorvido, se diferente, vira **extra** do principal (não se perde). | D2 |
| RF-12 | A busca de contatos acha também por telefone extra. | pedido |
| RF-13 | Anonimizar apaga **todos** os telefones. A exportação LGPD os inclui. | LGPD |
### CPF
| ID | Requisito | Origem |
|---|---|---|
| RF-14 | O CPF cifrado passa a ser **realmente gravado e legível pelo servidor** (hoje não é). | D4 |
| RF-15 | CPF editável na ficha, com validação de dígito, e exibido **mascarado** (últimos 2 dígitos). | D4 |
| RF-16 | Revelar o CPF completo exige papel `manager`+ e um **motivo**, e grava `api_audit_log` (também a tentativa negada). | D4 |
| RF-17 | CPF que já pertence a outro contato vivo da organização responde `409 cpf_in_use`; a tela oferece a mesclagem. Nunca grava duplicado, nunca devolve 500. | D4 |
| RF-18 | Quem edita: `agent`+ informa CPF vazio; trocar ou apagar CPF existente é `manager`+. Todo cadastro, troca e remoção audita, sem nunca gravar o CPF em claro no log. | D4 |
### Nascimento
| ID | Requisito | Origem |
|---|---|---|
| RF-19 | Campo na criação e na ficha. Valida: data real, não futura, a partir de 1900. A **idade** é calculada na exibição (não é gravada). | D5 |
| RF-20 | Mudança de nascimento audita antes/depois. Exportação e anonimização já cobrem a coluna e continuam cobrindo. | D5, LGPD |
### Telas, API, importação
| ID | Requisito | Origem |
|---|---|---|
| RF-21 | Telas: criação, ficha (edição), ficha da empresa, importação. Cada uma com prova pela tela. | pedido |
| RF-22 | REST `/api/v1` e MCP ganham os campos novos na leitura e na escrita. O MCP **nunca** devolve CPF completo. | pedido |
| RF-23 | A importação CSV aceita vários telefones e várias empresas; CPF e nascimento (já aceitos) passam a funcionar de ponta a ponta. | pedido |
| RNF-1 | Segurança: a regra é do BANCO (FK composta, RLS, funções `security definer`); a API a repete. Rota com client admin filtra por `organization_id` de fonte confiável. | CLAUDE.md |
| RNF-2 | Quem já instalou atualiza sem editar `.env`, compose ou arquivo; **rollback de imagem** (`agent.sh`) continua funcionando com o banco já migrado (expand/contract, ver `02-design.md` §2.1). | doutrina de packaging |
| RNF-3 | Cada PR é pequeno, independente e deixa o repo verde (tripla de migration). | CLAUDE.md |

## Critérios de aceite
| ID | Critério | Cobre |
|---|---|---|
| CA-1 | Um contato ligado a duas empresas aparece na ficha de **cada** uma, com o papel; e a ficha dele mostra as duas, uma marcada principal. | RF-1, RF-4 |
| CA-2 | Vincular contato de uma organização a empresa de outra é recusado pelo **banco** (FK composta), não por teste de aplicação. Idem para telefone. | RF-1, RF-7, RNF-1 |
| CA-3 | Dois vínculos principais para o mesmo contato são impossíveis (índice único parcial). Remover o principal promove o vínculo mais antigo. | RF-1 |
| CA-4 | Contato existente com `company_id` preenchido ganha o vínculo principal; reaplicar o baseline não duplica; `company_id` segue igual ao principal. | RF-2 |
| CA-5 | Mesclar A e B (A com empresa X, B com X e Y) deixa o principal com X e Y, uma vez cada. | RF-3 |
| CA-6 | Anonimizar um contato com 3 empresas remove os 3 vínculos e abre **3** avisos (um por empresa), sem repetir dado da pessoa. | RF-5 |
| CA-7 | Um contato com principal `+5532…` e dois extras: mensagem que chega do número principal cai na conversa dele; mensagem que chega de um extra **não** acha esse contato (nasce outro). Nenhuma mensagem do CRM ou do agente sai para o extra. | RF-8, RF-9 |
| CA-8 | Trocar o principal de contato com conversa → `409 primary_phone_locked`. Sem conversa e sem origem WhatsApp, a troca move o antigo para extra e o novo para `phone_number`, na mesma transação. | RF-10 |
| CA-9 | Mesclar: extras dos dois somam sem repetir; o principal do absorvido, se diferente do principal, vira extra. | RF-11 |
| CA-10 | Buscar pelo número de um extra devolve o contato. | RF-12 |
| CA-11 | Anonimizar apaga os extras. A exportação LGPD lista principal e extras. | RF-13 |
| CA-12 | Contato novo com CPF **funciona numa instalação nova** (banco do `baseline.sql`, sem RPC manual): grava cifrado e hash; a leitura devolve CPF mascarado; `manager` revela com motivo e o `api_audit_log` ganha `contact.cpf_revealed`; `agent` não revela e a tentativa é auditada. | RF-14, RF-15, RF-16 |
| CA-13 | Gravar CPF de outro contato vivo da organização → `409 cpf_in_use`, e a tela mostra "Já existe este CPF" com a ação de mesclar (para `manager`+) ou de pedir a mesclagem (`agent`). Nada é gravado. | RF-17 |
| CA-14 | `agent` informa CPF num contato sem CPF; tenta trocá-lo → 403; `manager` troca; o audit guarda só a forma mascarada antes/depois. | RF-18 |
| CA-15 | Nascimento futuro, anterior a 1900 ou inexistente (`2026-02-31`) é recusado com mensagem clara (400, não 500). A ficha mostra a idade. | RF-19 |
| CA-16 | Nenhuma resposta da REST traz CPF em claro, nem o `cpf_hash`; o MCP traz só `cpf_available` e a máscara. | RF-22 |
| CA-17 | Importar um CSV com 2 telefones e 2 empresas por linha cria o contato com o principal, 1 extra e 2 vínculos; empresa desconhecida não é criada: a linha entra sem o vínculo e o relatório avisa. | RF-23 |
| CA-18 | Uma organização não lê nem escreve telefone, vínculo ou CPF de outra: pelo banco, pela API e pelo MCP. | RNF-1 |
| CA-19 | Depois de migrado, a imagem **anterior** (que só conhece `company_id` e `phone_number`) continua criando, editando e listando contatos sem erro. | RNF-2 |

## Fora de escopo
- **CNPJ do contato.** O contato é pessoa física; CNPJ continua na empresa (#171).
- **Telefone extra recebendo mensagem**, vinculando conversa ou entrando na dedup automática (D2). Ver Q2 sobre a *sugestão* de mesclagem.
- **Dados de menor de idade** e regras de aniversário (automação de felicitação): outra issue.
- **Visibilidade do contato por unidade/funil**: é da spec `263-unidades-departamentos-funis` (D7, PR5). Esta spec só registra que as tabelas novas herdam a regra do contato.
- **Remover a coluna `contacts.company_id`**: fica como espelho derivado. Retirá-la é uma major (ver §2.1).
- **Escopo `mcp:pii` e CPF completo via MCP.** Não existe no repo e não é criado aqui (Q9).
- **Backfill de telefone**: desnecessário no modelo escolhido (ver Q1).
- RG, estado civil, nacionalidade, profissão (já recusados na #171).

## Perguntas em aberto
Estão em [`05-revisao.md`](05-revisao.md), seção "Perguntas em aberto" (Q1 a Q11). As que bloqueiam um PR dizem qual.
