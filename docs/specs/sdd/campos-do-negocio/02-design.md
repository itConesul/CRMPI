# 02 — Design

## O que existe hoje (lido; nada foi executado)
| Peça | Onde | Estado |
|---|---|---|
| `crm_leads.source` | `supabase/baseline.sql` | `text not null default 'manual'`, sem `CHECK`. Valores escritos por código: `manual` (default de `createLeadSchema`), `automation` (`lib/automation/actions/create-or-move-lead.ts`) e a fonte do webhook. Entra no índice único `uniq_crm_leads_org_source_external`. |
| `crm_leads.source_metadata` | idem | `jsonb not null default '{}'`. A captura grava as `utm_*` aqui (`lib/webhooks/inbound.ts`, `mapInboundPayload`). |
| `crm_leads.custom_fields` | idem + `pipelines.settings.fields` | `jsonb`, declarado POR funil. |
| Mapeamento do formulário | `lib/webhooks/inbound.ts` | `FieldMap` só tem `name`, `phone`, `email`. |
| Outra integração de formulário | `lib/webhooks/respondi.ts` | Existe e tem teste. |
| RD Station | — | Nenhuma integração no repositório. |
| Schemas | `lib/schemas/leads.ts` | `createLeadSchema` e `updateLeadSchema` não têm nenhum dos sete campos. |
| Import | `app/api/v1/leads/import/route.ts` | Grava `source`, não conhece os campos. |
| Vocabulário em uso de `source` no banco de produção | — | **Não medido** (é dado, não código). Medir antes da T1: `select source, count(*) from crm_leads group by 1 order by 2 desc;` |

## O que muda

### Schema (tripla completa; tudo nullable, sem constraint que dado antigo viole: RNF-2)
`crm_leads` ganha: `referred_by_contact_id uuid` (FK composta `(organization_id, referred_by_contact_id)` → `contacts`,
`on delete set null (referred_by_contact_id)`, `not valid` + validação à parte), `referred_by_text text`, `origin text`,
`origin_url text`, `origin_comment text`, `ads_campaign text`, `interest_area text`, `person_type text`, `company_incorporated boolean`.
- `check (num_nonnulls(referred_by_contact_id, referred_by_text) <= 1)` e limites de tamanho nos textos, todos satisfeitos por
  linhas antigas (colunas novas são nulas). `person_type` com `CHECK in ('pf','pj')` (vocabulário fechado de 2 valores) e entra
  em `tests/invariants/vocabulario-banco-x-typescript.test.ts`. `origin` e `interest_area` **sem** `CHECK` (D3, D4).
- Índices parciais `(organization_id, origin)`, `(organization_id, ads_campaign)`, `(organization_id, interest_area)`, só os três
  filtrados na lista (RF-3).
- Sem backfill de valor: nenhum dado antigo mapeia com segurança para estes campos. O `source_metadata.utm_campaign` dos
  negócios já capturados **não** é copiado para `ads_campaign` automaticamente (seria inferência); fica como decisão futura.

### Vocabulário aberto (D3, D4)

`source` é o canal técnico de entrada e a tela não o edita; `origin` é a origem comercial (do vendedor, ou mapeada do RD Station). Os dois têm `comment on column` na migration 0269.
`organizations.settings.lead_vocabularies = { origin: string[], interest_area: string[] }`, lido por `lib/leads/vocabularios.ts`
(constante compartilhada, nunca string literal no emissor), editado em Configurações por `admin`. Escrita da coluna valida
contra a lista; leitura aceita qualquer valor. Mutação da lista gera audit.

### API
- `createLeadSchema` e `updateLeadSchema` ganham os campos (Zod, `snake_case`); `origin_url` só `https`; tamanhos limitados.
  Resposta devolve todos. Os filtros `origin`, `ads_campaign`, `interest_area`, `person_type` entram na query da lista,
  sempre DENTRO da visibilidade (cliente de sessão/RLS: RNF-3).
- MCP: os mesmos campos nas ferramentas de listar e criar negócio (a T começa localizando as ferramentas em `lib/mcp/`).
- Import: colunas do arquivo mapeiam para os campos; opção de vocabulário que falta é criada e contada no relatório (D4).

### Captura
`FieldMap` ganha chaves para os campos novos (origem, campanha, área de interesse, URL do formulário), com defaults razoáveis;
`utm_campaign` alimenta `ads_campaign`. **RD Station:** só depois da amostra real do payload (D7). Sem a integração
configurada nada muda para quem não a usa (CA-5).

### Telas
Criação e painel "Detalhes": bloco "Origem e perfil" com os sete campos; "Indicado Por" é um campo só (buscar pessoa ou texto).
Lista: três filtros (origem, campanha, área de interesse). Medidas por `getBoundingClientRect` no desktop e em 390×844.

## Living System Checklist
| Pergunta | Resposta |
|---|---|
| Entrada e saída | Entrada: tela, API, MCP, captura, import. Saída: detalhe, filtro da lista, `event_log` do negócio. |
| Atividade/log | `lead.updated` já existente lista os campos mudados; a edição das listas de vocabulário gera `settings.lead_vocabularies_changed`. |
| Aparece na tela | Criação, "Detalhes", filtros da lista, Configurações (listas). |
| Porta | Configurações › Atendimento ou CRM (registrar no `lib/navigation/registry.ts` quando a tela de listas nascer). |
| Anti-morte | Campos nullable; `on delete set null` no indicador; lista editável sem migration. |
| Laço de retorno | Origem ou área errada aparece no filtro e se corrige com `PATCH`; opção criada por import aparece contada para o admin revisar. |
| Mapa vivo | Nós/arestas em `docs/architecture/crm-vivo.architecture.json` para o vocabulário e o import. |
| LGPD | `referred_by_text` (D8) entra no export e na limpeza do negócio. |

## Riscos
- Mais colunas numa tabela quente: nulas custam pouco; os 3 índices são parciais.
- D3: `source` não é reaproveitado (decisão do dono, opção B, 2026-12-13): evita duplicar negócio capturado quando a origem é editada.
