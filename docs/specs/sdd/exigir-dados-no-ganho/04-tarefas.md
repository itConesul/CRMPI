# 04 — Tarefas e divisão em PRs

Cada PR é pequeno e deixa o repo verde. Só começa com a spec `aprovada`. PR de schema leva a **tripla**, funções novas com **os dois revokes**, teste de
isolamento, fragmento `.changes/` (`capacidade_nova`) e prova pela tela quando toca UI. Antes de abrir: `git fetch origin && git merge origin/develop`.
O número de migration é o próximo livre **na hora de abrir**.

| PR | Conteúdo | Schema |
|---|---|---|
<<<<<<< HEAD
| **G1 — Regra pura e campos** | `required_on_won`/`placeholder`/`help` no Zod; `placeholder` e `help` no editor e no formulário do negócio; `lib/crm/validar-ganho.ts`, `pagador.ts`, `parcelas.ts`, `faltas.ts`; testes unitários completos. **O controle "exigir ao ganhar" no editor de campos fica para o G3**, junto com a cobrança: antes disso ele não faria nada e enganaria quem o ligasse | não |
| **G2 — Chave, catálogo e semeadura** | `settings.billing.*`, guarda, `fn_semear_campos_de_faturamento`, rotas `settings/billing-requirements`, tela em Configurações › Organização, aviso de colisão, `POST /pipelines` semeia | sim |
| **G3 — Portão e caminhos** | `lead_won_checks`, `fn_lead_won_selar`, trigger de transição; todos os caminhos de RF-10 passam pela função; varredura "nenhum escapa"; `422` | sim |
=======
| **G1 — Regra pura e campos** | `required_on_won`/`placeholder`/`help` no Zod e no editor de campos; `lib/crm/validar-ganho.ts`, `pagador.ts`, parcelas; testes unitários completos | não |
| **G2 — Chave, catálogo e semeadura** | `settings.faturamento.*`, guarda, `fn_semear_campos_de_faturamento`, rotas `settings/faturamento`, tela em Configurações › Organização, aviso de colisão, `POST /pipelines` semeia | sim |
| **G3 — Portão e caminhos** | `lead_won_checks` (com `estado_hash`), `fn_ganho_estado_hash`, `fn_lead_won_selar`, trigger `BEFORE INSERT OR UPDATE OF stage_id, status` (as três portas: etapa de ganho, `status='won'` direto e `INSERT` já ganho); **ler o #265 antes (obrigatório)**; todos os caminhos de RF-10 passam pela função; varredura "nenhum escapa"; `422` | sim |
>>>>>>> spec/exigir-dados-no-ganho
| **G4 — Recusa sem pessoa** | `lead.won_refused`, atividade na timeline, tipo `won_requirements_missing` na Central (4 lugares de TS + baseline), item idempotente | sim |
| **G5 — Diálogo** | `fn_ganhar_com_dados`, rota, diálogo com CPF do P2, quadro e ficha; e2e pela tela | sim |
| **G6 — Webhook e fechamento** | bloco `faturamento` no `lead.won`, contrato em `docs/`, mapa vivo, jornada, `current-state.md` | não |

Ordem: G1 → G2 → G3 → G4 → G5 → G6. G3 é o PR de risco (toca o gatilho de todo negócio ganho): com a chave desligada o trigger sai cedo, e isso tem prova própria (CA-1).

## Definition of Done de cada PR
`typecheck`, `lint`, `pnpm test:unit` (sem caminho), `pnpm test:db` local, RLS provada, audit emitido, Zod em todo input, sem `console.log`, doc atualizada, migration
tripla, prova pela tela, Living System respondido, fragmento em `.changes/`.
