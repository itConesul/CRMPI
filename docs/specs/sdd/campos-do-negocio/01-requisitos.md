# 01 — Requisitos

## Problema
Sem estes sete campos o dono não migra do Pipedrive. Hoje o negócio só tem `source` (canal técnico, `text default 'manual'`) e
`source_metadata jsonb` (payload bruto da captura, com as `utm_*`), e `custom_fields` (que é por funil, declarado em
`pipeline.settings.fields`).

## Requisitos
| ID | Requisito | Origem |
|---|---|---|
| RF-1 | Os sete campos existem em TODOS os funis, inclusive os criados depois. | Exigência do dono |
| RF-2 | Aparecem na criação e no detalhe do negócio. | Idem |
| RF-3 | Origem do Lead, Nome da Campanha Ads e Área de Interesse (e PF/PJ) filtram a lista. | Idem |
| RF-4 | Indicado Por aceita uma pessoa do CRM ou um nome fora dele. | Idem + anti-pattern 1 |
| RF-5 | Quando integrado ao RD Station, a Origem guarda também o link do formulário de onde veio. | Idem |
| RF-6 | A API valida (Zod), responde em `snake_case` e o MCP expõe os campos. | CLAUDE.md |
| RF-7 | A captura por webhook preenche os campos a partir do formulário, das UTM e da URL de origem. Sem RD Station configurado, tudo segue funcionando. | Idem |
| RF-8 | O Pipedrive entra por `POST /api/v1/leads/import`: o import também preenche os sete campos. | Migração |
| RNF-1 | Vocabulário aberto não tem `CHECK` na coluna (exceção da doutrina), com constante compartilhada no TypeScript. | CLAUDE.md |
| RNF-2 | `update.sh` de um clone antigo não quebra: toda coluna nova é nullable, sem constraint que dados antigos violem. | Doutrina de migrations |
| RNF-3 | Filtrar nunca amplia o que o usuário vê: os filtros rodam dentro do conjunto visível. | Spec 263 |

## Critérios de aceite
| ID | Critério | Cobre |
|---|---|---|
| CA-1 | Criar um negócio pela tela com os sete campos preenchidos e achá-lo pelos filtros de origem, campanha e área de interesse. | RF-2, RF-3 |
| CA-2 | Um funil criado depois já mostra os sete campos, sem configuração. | RF-1 |
| CA-3 | "Indicado Por" aceita uma pessoa do CRM e, separadamente, um texto; nunca os dois ao mesmo tempo. | RF-4 |
| CA-4 | Uma captura com `utm_campaign`, URL do formulário e área de interesse grava os campos; sem esses dados, grava nulos e o negócio entra. | RF-7 |
| CA-5 | Com `RD_STATION_*` ausente no `.env`, instalação, criação de negócio e captura genérica funcionam. | RF-7 |
| CA-6 | `POST` e `PATCH /api/v1/leads` recusam valor inválido com 422 (PF/PJ, URL, tamanho, área fora da lista). | RF-6 |
| CA-7 | O MCP lista e cria negócio com os campos. | RF-6 |
| CA-8 | O import grava os sete campos; linha com valor fora da lista cria a opção ou é reportada (conforme D4). | RF-8 |
| CA-9 | Aplicar o baseline em banco com negócios antigos (update) não falha nem altera dado existente. | RNF-2 |
| CA-10 | O filtro de origem não retorna negócio que o usuário não vê. | RNF-3 |

## Fora de escopo
- Tipos de atividade configuráveis, produtos no negócio, probabilidade manual, "visível para" por negócio, campos N00–N34 e
  Paralegal-* (irão como `custom_fields` por funil, numa frente própria). Registrados em `docs/testing/user-journey-map.md`.
- Relatórios por origem/campanha (os campos nascem filtráveis; o relatório é outra entrega).

## Decisões em aberto (cada uma com a recomendação)
| ID | Pergunta | Recomendação e porquê |
|---|---|---|
| D1 | Colunas de primeira classe em `crm_leads` ou `custom_fields` semeados em todo funil? | **Colunas.** Pela DIRC: o dado é *Duplicar-aqui* (vive no negócio) e universal; `custom_fields` é por funil, então o mesmo campo em N funis é N declarações que divergem (anti-pattern 2) e cada funil novo precisa semear. Coluna dá índice, filtro e relatório sem `jsonb` lock-in (anti-pattern 6). Custo: mais colunas numa tabela quente (6 a 7, todas nullable). |
| D2 | "Indicado Por": FK ou texto? | **Os dois, exclusivos.** `referred_by_contact_id` (FK composta para `contacts`, `on delete set null`) + `referred_by_text` para quem está fora do CRM, com `check (num_nonnulls(referred_by_contact_id, referred_by_text) <= 1)`, para nunca haver duas verdades. A tela tem um campo só ("buscar pessoa" ou "escrever o nome"). **Rodada 2 (recomendação do dono, 2026-12-13):** vale a FK quando houver; o texto só existe quando a pessoa está fora do CRM. A exclusão mútua já garante isso, e a tela preenche a FK sempre que a pessoa for achada. |
| D3 | "Origem do Lead": reaproveitar `source`? | **DECIDIDA em 2026-12-13 (rodada 2): (B) `origin` + `origin_url` à parte, sem tocar `source` nem a idempotência (Sciuba, dono do produto).** *Medido em `origin/develop`:* `crm_leads.source` é texto livre e hoje recebe o **canal técnico** (`webhook` em `app/api/v1/webhooks/in/[token]/route.ts:373,500`; `whatsapp` ou o rótulo do anúncio em `lib/leads/nascimento-do-lead.ts:286`; `reactivation`; e o que a planilha trouxer, ou o `ORIGEM_DA_PLANILHA`, em `lib/leads/planilha.ts:193`), e **compõe o índice de idempotência** `uniq_crm_leads_org_source_external (organization_id, source, external_id)`. Consequência de reaproveitar: se alguém trocar `source` de um negócio capturado para "Google Ads", o mesmo evento externo, reenviado, deixa de colidir e **cria um segundo negócio**; e a tela "Origem" passaria a misturar "webhook" com "Indicação". **(A) Dono:** `source` + `source_url`, vocabulário aberto (D4), com `source` **bloqueado para edição** em negócio que tem `external_id` e a lista de Configurações semeada com os valores medidos. **(B) Minha:** `origin` + `origin_url` à parte, sem tocar a idempotência. Em ambas `origin_comment` (Comentário da Origem, máx. 1000) é coluna própria e `origin_url` só `https`, máx. 2000. **Recomendo (B)**, pelo risco de duplicar negócio; se mantiver (A), a T de schema começa medindo os valores **reais** de `source` num banco existente (não só os do código). *Escolhida a (B): `source` continua sendo o canal técnico e segue na chave de idempotência; a tela "Origem" lê `origin`.* |
| D4 | "Área de Interesse": lista fechada ou aberta? | **Lista por organização, editável pelo administrador em Configurações, e coluna `interest_area text` SEM `CHECK`.** A API só aceita valor que esteja na lista no momento da escrita; a leitura aceita qualquer valor (legado). O mesmo mecanismo serve a `origin` (D3). O import cria a opção que faltar (avisando quantas criou), para a migração não travar em 400 linhas. Vocabulário na constante compartilhada e fora do invariante banco×TypeScript (que só cobre colunas com `CHECK`). A lista mora em `organizations.settings` (sem tabela nova). |
| D5 | "PF ou PJ": próprio ou derivado da empresa? | **Próprio**: `person_type text check (person_type is null or person_type in ('pf','pj'))`. É vocabulário fechado de 2 valores, então o `CHECK` cabe e entra no invariante. A tela sugere `pj` quando há empresa vinculada (Frente 8), sem sobrescrever. **Escopo (dono, 2026-12-13):** `person_type` é a **classificação comercial** que vem do Pipedrive. Ele **NÃO decide o tipo do pagador** (CPF ou CNPJ) do ganho: o pagador é o vínculo do negócio (`exigir-dados-no-ganho` §2.4, empresa se o negócio tem `company_id`, senão a pessoa). Um negócio `pj` sem empresa vinculada paga como pessoa, e a validação do ganho **não lê** `person_type`. |
| D6 | "Empresa Constituída?" | **`company_incorporated boolean` nullable** (null = não informado). Não confundir com a empresa vinculada: "não constituída" é justamente o cliente que ainda vai abrir empresa e por isso não tem `company_id`. |
| D7 | Formato do payload do RD Station | **Pedir ao dono uma amostra real** de um webhook de conversão antes da T de captura. O repositório não tem integração com o RD Station (só `inbound.ts` genérico com `field_map` e `respondi.ts`); não vou inventar os nomes de campo. Até lá, o mapeamento é configurável por `field_map`, e `utm_*` já entram em `source_metadata`. |
| D8 | O que acontece com `referred_by_text` na anonimização? | Dado pessoal de terceiro fora do CRM. **Recomendo** incluí-lo no export de LGPD do negócio e limpá-lo quando o contato do negócio for anonimizado. Não medido: o caminho exato de redact do negócio; a T de schema começa lendo `lib/lgpd/export-collector.ts`. |
