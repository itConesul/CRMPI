# 04 — Tarefas e divisão em PRs

Cada PR é pequeno e deixa o repo verde. Só começa com a spec `aprovada`. PR de schema leva a **tripla**, funções novas com **os dois revokes**, teste de
isolamento, fragmento `.changes/` (`capacidade_nova`) e prova pela tela quando toca UI. Antes de abrir: `git fetch origin && git merge origin/develop`.
O número de migration é o próximo livre **na hora de abrir**.

| PR | Conteúdo | Schema |
|---|---|---|
| **G1 — Regra pura e campos** | `required_on_won`/`placeholder`/`help` no Zod; `placeholder` e `help` no editor e no formulário do negócio; `lib/crm/validar-ganho.ts`, `pagador.ts`, `parcelas.ts`, `faltas.ts`; testes unitários completos. **O controle "exigir ao ganhar" no editor de campos fica para o G3**, junto com a cobrança: antes disso ele não faria nada e enganaria quem o ligasse | não |
| **G2 — Chave, catálogo e semeadura** | `settings.faturamento.*`, guarda, `fn_semear_campos_de_faturamento`, rotas `settings/faturamento`, tela em Configurações › Organização, aviso de colisão, `POST /pipelines` semeia | sim |
| **G3 — Portão e caminhos** | `lead_won_checks` (com `estado_hash`), `fn_ganho_estado_hash(crm_leads)` calculada sobre `NEW`, `fn_ganho_estado_hash_atual`, `fn_lead_won_selar`, trigger `BEFORE INSERT OR UPDATE OF stage_id, status` (as três portas: etapa de ganho, `status='won'` direto e `INSERT` já ganho, que **recusa sempre**; criação e importação inserem aberto, selam e movem, validando antes de gravar); **ler o #265 antes (obrigatório)**; todos os caminhos de RF-10 passam pela função; varredura "nenhum escapa"; `422` | sim |
| **G4 — Recusa sem pessoa** | `lead.won_refused`, atividade na timeline, tipo `won_requirements_missing` na Central (4 lugares de TS + baseline), item idempotente | sim |
| **G5 — Diálogo** | `fn_ganhar_com_dados` (`security definer`, só `service_role`, com `fn_ganho_estado_hash_proposto`, que sela por dentro o estado que gravou), rota (lê negócio e pagador com o **cliente de sessão** e responde `404`/`403` antes de chamar; pede o hash proposto **antes** de ler os dados), trava de acesso no corpo da função (mesmo predicado da política `crm_leads_update`), diálogo com CPF do P2, quadro e ficha; e2e pela tela | sim |
| **G6 — Webhook e fechamento** | bloco `faturamento` no `lead.won`, contrato em `docs/`, mapa vivo, jornada, `current-state.md` | não |

### Dívida que o G1 deixa para o G3 (Living System Checklist do #291)

O G1 entrega a regra pura e os campos com exemplo e ajuda, e **não fecha** o que segue. O G3 não está pronto enquanto não pagar os quatro itens:

1. **Consumidor da regra pura.** `lib/crm/validar-ganho.ts`, `pagador.ts`, `parcelas.ts` e `faltas.ts` têm zero importadores fora dos testes. O G3 liga `validarGanho` ao caminho que ganha o negócio (`encerraDemanda` e o gatilho); sem isso o G1 é código morto e o ganho continua sem exigir dados.
2. **Laço de retorno (invariante 7).** Hoje, se a regra errar, nada muda no sistema. O G3 fecha o laço: a recusa grava `lead.won_refused` no `api_audit_log` e abre 1 item na Central (CA-8).
3. **Aresta no mapa vivo.** `docs/architecture/crm-vivo.architecture.json` não tem a regra de ganho. O G3 acrescenta o nó com pelo menos 2 arestas (a de entrada e a do gatilho), conforme a lei do mapa vivo.
4. **Tela que liga o `required_on_won`.** O campo existe no schema Zod e nenhuma tela o liga. O G3 traz o controle «exigir ao ganhar» no editor de campos, junto com a cobrança no servidor, para ele nunca existir sem efeito.

Ordem: G1 → G2 → G3 → G4 → G5 → G6. G3 é o PR de risco (toca o gatilho de todo negócio ganho): com a chave desligada o trigger sai cedo, e isso tem prova própria (CA-1).

## Definition of Done de cada PR
`typecheck`, `lint`, `pnpm test:unit` (sem caminho), `pnpm test:db` local, RLS provada, audit emitido, Zod em todo input, sem `console.log`, doc atualizada, migration
tripla, prova pela tela, Living System respondido, fragmento em `.changes/`.

## Revisão 2 do dono (2026-12-09): o que cada PR ganha
Quatro ajustes de contrato (`05-revisao.md`). **Esta seção só acrescenta**; as linhas da tabela acima ficam como estão (o #291 altera a do G1, e editar linhas vizinhas geraria conflito no merge). **A tabela acima será reconciliada com esta seção depois do merge do #291**: as linhas de G1, G2, G3 e G6 passam a conter o que está aqui e esta seção sai.

| PR | Ganha |
|---|---|
| **G1 (#291, já aberto)** | Catálogo **aninhado** na entrada de `validar-ganho` (`empresas[].servicos`, sai a lista plana `servicos`); falta nova **`servico_fora_da_empresa`** em `lib/crm/faltas.ts` e a regra que a gera; teste de que o `id` do serviço é o valor validado (não o nome); o tipo `Parcela` já tem `data` ISO e `centavos`, o G6 só os renomeia na saída (`vencimento`, `valor_cents`). **Onde entra (decidido pelo dono em 2026-12-09, Q12): num PR separado, o "G1b", depois do merge do #291.** O #291 já está aprovado e um commit novo pediria nova aprovação |
| **G2 — Chave, catálogo e semeadura** | Zod do catálogo **por empresa**: ids de empresa e de serviço **únicos no catálogo**, `id` de serviço não editável depois de criado, `formas` por empresa; `PUT /settings/faturamento/catalogo` com esse formato; a tela de catálogo cadastra serviços **dentro** da empresa; o select de serviço no negócio **filtra pela empresa** e limpa a escolha ao trocar a empresa; `faturamento_servico` guarda o id |
| **G3 — Portão e caminhos** | O selo **consumido não é apagado na transição**: guarda `consumido_em` (a busca do documento prova "ganho com selo" por ele). **Quem o expurga depois:** `fn_expurgar_selos_de_ganho` (`security definer`, só `service_role`, as duas revogações, **piso de 30 dias no corpo**), chamada em lotes pelo cron **`data-retention`** já existente, que apaga o selo **consumido há mais de 90 dias** (padrão; piso de 30 no corpo) e o **nunca consumido há mais de 7 dias** (padrão; piso de 1 no corpo); knobs `RETENCAO_SELO_GANHO_DIAS_*` e `RETENCAO_SELO_NAO_CONSUMIDO_DIAS_*` em `lib/retencao/politica.ts`; rodada vazia não audita (`cron-audita-so-quando-ha-efeito`). Testes: o consumo marca e não remove; o expurgo respeita o prazo, o piso e a organização (CA-13x) |
| **G6 — Webhook e fechamento** | `faturamento.servico_id` e `faturamento.parcelas` estruturadas no payload; **`GET /api/v1/leads/{id}/faturamento`** (§2.9): helper de autenticação **por bearer token em REST** (hoje só o MCP o aceita), escopo `faturamento:read` com lista de escopos **fechada** (enum), alcance de departamento do token (NV-11), audit `lead.faturamento_revealed` / `lead.faturamento_reveal_denied` (ações em `lib/audit/actions.ts`), rate limit por token; testes CA-13, CA-13e, CA-14, CA-16 e o isolamento entre 2 organizações; o contrato `docs/integrations/webhook-ganho-agents-law.md` **com o payload de exemplo** do `02-design.md` §2.8. **No `call_webhook` (NV-9, medido):** incluir `data.event_id` e o cabeçalho `X-Deskcomm-Event-Id` (hoje não existem), e o bloco `faturamento` **só** para `lead.won` com a chave ligada, por `lib/webhooks/ganho-faturamento.ts`; outro evento ou chave desligada: corpo idêntico ao de hoje. O **guia de ativação** (em `docs/integrations/webhook-ganho-agents-law.md`) diz que **(a) é preciso criar a regra `lead.won` → `call_webhook`** (o G6 não a cria) e que **(b) a deduplicação é pelo `X-Deskcomm-Event-Id`, nunca pelo `occurred_at`**. O enum fechado de escopos de token (`faturamento:read`) e a rejeição de token em query string entram aqui (CA-13b) |

**Para depois (fora destes PRs):** importar o catálogo de serviços de uma fonte externa (ex.: `listar_servicos` do `agents_law`). Não muda o contrato do webhook.
