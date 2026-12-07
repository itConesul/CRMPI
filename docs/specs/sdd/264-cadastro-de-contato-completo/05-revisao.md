# 05 — Revisão e aprovação

**Estado:** `em-revisao` — **aguardando aprovação do dono**. Nenhuma migration nem código antes disso.

## Pedido original (dono do produto, 2026-12-07)
No cadastro do contato (pessoa física) poder registrar: (1) a empresa ou as empresas a que ele está ligado, **N:N**; (2) mais de um número de
telefone, sendo os extras **só de cadastro** (a conversa de WhatsApp fica no número por onde o contato chegou; extra não vincula conversa, não
recebe mensagem e não entra na deduplicação automática; contato que chegou pelo WhatsApp tem o número de chegada como principal; no cadastro manual
quem cadastra escolhe o principal); (3) data de nascimento; (4) CPF.
Referências do pedido: #171, migration 0247, `identity_resolution`, escopo `mcp:pii`, a spec `unidades-departamentos-funis`.

## Decisões desta spec (o que eu decidi pelas regras do pedido e do `CLAUDE.md`)
| # | Decisão | Por quê |
|---|---|---|
| Dc1 | Empresas: tabela de junção `contact_companies` é a **fonte**; `contacts.company_id` vira **espelho derivado** e **não é removido** | O `agent.sh` reverte a imagem e nunca o banco; remover a coluna quebra o rollback. Expand/contract |
| Dc2 | `papel` do vínculo é **CHECK** com lista pequena e fechada | A regra do `CLAUDE.md` só abre vocabulário aberto onde clone pode ter valor legado; a tabela é nova |
| Dc3 | Telefones: `contacts.phone_number` é a **única fonte** do principal; `contact_phones` guarda **só extras** | 127 leitores, índice único e ingestão dependem da coluna; evita duas fontes (DIRC). Torna o backfill do pedido desnecessário |
| Dc4 | Extra não é único por organização; a tela avisa (nunca bloqueia) quando o número está em outro contato visível | Famílias e empresas dividem número |
| Dc5 | Trocar o principal é recusado se o contato tem conversa ou veio do WhatsApp | Senão a próxima mensagem do número antigo cria um contato duplicado |
| Dc6 | CPF: cifra **no servidor** (AES-256-GCM, `CPF_ENCRYPTION_KEY`), hash **HMAC**, `cpf_hash` não sai mais nas respostas | O desenho em RPC de banco depende de parâmetro que o Supabase gerenciado não oferece de forma portátil; chave fora do banco |
| Dc7 | Revelar CPF é `POST` com motivo, audita sucesso e negação | Revelar tem efeito; `GET` não deve ter. Hoje a negação não deixa rastro |
| Dc8 | O MCP nunca devolve CPF completo; `mcp:pii` não é criado | Não existe; a tela tem papel, motivo e auditoria |
| Dc9 | Empresa desconhecida na importação **não** é criada | Evita poluir o cadastro; o relatório avisa |
| Dc10 | Nascimento: idade **calculada**, nunca gravada | DIRC |

## Respostas do dono (2026-12-07)

| # | Resposta |
|---|---|
| Q1 | **Confirmado o modelo A**: principal na coluna `phone_number` (número de comunicação), extras numa tabela à parte, só de cadastro, sem backfill |
| Q2 | **Sim, só sugestão**: número que é extra de outro contato cria contato novo para a conversa e abre uma sugestão na fila de mesclagem; nada é mesclado sozinho |
| Q3 | **Travado para todos**: contato com conversa não troca o principal, nem pelo admin. Troca de número da pessoa = contato novo + mesclagem pela fila |
| Q8 | **Sim**: na mesclagem, o principal do contato absorvido vira telefone extra do que fica (dentro do limite) |

Q4, Q5, Q7, Q9, Q10 e Q11: **recomendação da spec adotada** em 2026-12-07, sem objeção do dono até aqui; ele pode revertê-las na aprovação. Q6 continua dependendo da medição do P2.

## Perguntas em aberto (não inventei resposta)
| # | Pergunta | Recomendação | Bloqueia |
|---|---|---|---|
| **Q1** | Confirma o modelo **A** dos telefones (principal na coluna `phone_number`, extras numa tabela, **sem backfill**)? O pedido falava em copiar o `phone_number` atual para uma tabela de telefones; isso é o modelo B, que exige espelho e mexe na ingestão | A | P3 |
| **Q2** | Quando chega pelo WhatsApp um número que é **extra** de outro contato, a regra (D2) cria **outro** contato. Posso, **sem mesclar sozinho**, abrir uma **sugestão** na fila de mesclagem? Isso encosta na regra "não entra na deduplicação automática" | Sim, só sugestão | P3 |
| **Q3** | Contato que já tem conversa: o principal fica **travado** (nem o admin troca)? Ou o admin pode forçar, aceitando que o número antigo passa a criar contato novo? | Travado | P3 |
| **Q4** | Listas iniciais. Papéis: `funcionario`, `socio`, `representante_legal`, `financeiro`, `outro`. Tipos de telefone: `celular`, `fixo`, `comercial`, `outro`. Falta algum? | Como está | P3, P4 |
| **Q5** | Matriz de CPF (design §2.3): `viewer` não vê dígito; `agent` vê máscara e informa onde está vazio; só `manager`+ revela, troca e apaga. Quer **MFA** para revelar? | Matriz como está; MFA não (a política de MFA já é opcional) | P2 |
| **Q6** | Se a medição (T0 do P2) achar contatos com `cpf_hash` antigo, **re-hash por script** (com ação do operador, `exige_acao`) ou **pedir o CPF de novo**? Sem linha nenhuma, a pergunta some | Decidir depois da medição | P2 |
| **Q7** | Importação com empresa desconhecida: **não criar** e avisar, ou criar a empresa só com o nome? | Não criar | P6 |
| **Q8** | Mesclagem: o telefone principal do contato **absorvido** (hoje descartado quando o principal tem um) passa a virar **extra** do principal. É uma mudança de comportamento de quem já usa a mesclagem. Confirma? | Sim | P3 |
| **Q9** | Escopo `mcp:pii` (pedido antigo que não achei no repo): continua **fora**, com o CPF completo só na tela? | Fora | P2 |
| **Q10** | Limites: 10 telefones extras e 20 empresas por contato. Servem? | Sim | P3, P4 |
| **Q11** | O `agent` pode **desvincular** o contato de uma empresa e **trocar o papel**? (hoje `company_id` é `agent`+) | Sim, igual a hoje | P4 |

## Onde o código atual contradiz o pedido
1. **CPF cifrado nunca é gravado.** `encrypt_cpf` e `decrypt_cpf` não existem em `supabase/`; `CPF_ENCRYPTION_KEY` não é lida por nenhum código; o CHECK de consistência
   do banco exige cifrado e hash juntos. "Revelar o CPF completo, auditado" é impossível sem consertar (P2). **A conclusão de que criar contato com CPF falha numa instalação nova é de leitura, não executada (NV-1).**
2. **`identity_resolution` não existe em código.** Só em docs/specs/02 e no PRD-02. A deduplicação real é por índices únicos, `GET /contacts/duplicates`, `POST /contacts/merge` e a fila `merge_queue`. Não há configuração por funil para respeitar.
3. **`mcp:pii` não existe** (zero ocorrências no repo).
4. **O pedido de "backfill do telefone principal para uma tabela"** é desnecessário no modelo A (Dc3).
5. **`birthdate` já é aceito pela API, pela importação, pela exportação, pela anonimização e pela mescla.** Falta só tela e validação (hoje `2026-02-31` passa no regex e estoura no banco).
6. **CPF e nascimento já estão na importação CSV**, mas o CPF não funciona de ponta a ponta (item 1) e não entra na deduplicação.
7. **CPF editável na ficha:** `PATCH` já aceita `cpf`, mas CPF repetido vira `500` (estouro de `23505`) em vez de oferecer mesclagem, e não há campo na ficha.
8. **A revelação atual** audita como `contact.updated` e só se o papel passa; a tentativa negada não deixa rastro.
9. **`cpf_hash` é `sha256` sem chave e sai nas leituras da REST** (parte do achado 1; corrigido no P2 com HMAC e retirada da resposta).
10. **A mesclagem descarta o telefone do contato absorvido** quando o principal já tem um (Q8) e **não herda CPF** (de propósito; mantido).
11. **A #171 (concluída) declarou "um contato em várias empresas" fora de escopo.** Esta spec a substitui nesse ponto (RF-2 da #171); o P4 anota isso na #171.
12. **`contacts` não tem `unique (organization_id, id)`**, que as FKs compostas exigem. Entra no P3 (ou no P4, se este sair antes), com o precedente de `uq_api_tokens_id_org`.
13. **Rollback de imagem sem rollback de banco** impede remover `contacts.company_id` (Dc1).

## Relação com a spec 263 (unidades, departamentos e funis)
Lida em `origin/spec/unidades-departamentos-funis`. Sem contradição. A visibilidade de contato é **definida lá**. Pedidos a ela: incluir `contact_phones` e `contact_companies` nas políticas do PR5; incluir
`GET /companies/{id}/contacts` na varredura de alcance; alinhar o `409 cpf_in_use` ao contrato `fn_contact_exists_by_document`. Cada PR pega o próximo número de migration livre na hora de abrir.

## Aprovação
- [ ] Perguntas Q1 a Q11 respondidas
- [ ] Spec aprovada pelo dono (registrar aqui: data e quem)
- [ ] Issue aberta (a pasta usa o número do PR, 264; renomear se preferirem o da issue)
