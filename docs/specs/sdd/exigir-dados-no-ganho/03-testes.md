# 03 — Testes

Regra: teste que falha primeiro, depois o código. Schema se prova com `pnpm test:db`; tela se prova dirigindo o browser. `pnpm gov:verify` **não** cobre
`test:db` nem `test:e2e`.

| CA | Prova | Onde |
|---|---|---|
| CA-1 | unit/invariante: chave ausente → `validarGanho` devolve `[]`; trigger não recusa; nenhum fluxo muda | `lib/crm/validar-ganho.test.ts`, `tests/invariants/ganho-chave-desligada.test.ts` |
| CA-2 | **varredura**: lista os escritores de `crm_leads` que movem `stage_id`/inserem em etapa de ganho e exige que cada um passe pela função **ou** por `fn_lead_won_selar`; escritor novo reprova. **Invariante de banco**: com a chave ligada, `update crm_leads set stage_id = <ganho>` sem selo é recusado, para `authenticated` (REST) e para `service_role` | `tests/unit/ganho-nenhum-caminho-escapa.test.ts`, `tests/invariants/ganho-sem-selo-e-recusado.test.ts` |
| CA-2c | **três portas do selo**: com a chave ligada, recusa (i) `update … set stage_id = <ganho>`, (ii) `update … set status='won', closed_at=now()` **sem** mudar a etapa e (iii) `insert` já em etapa de ganho ou com `status='won'`; aceita (i) e (ii) com selo válido; a porta (iii) **recusa sempre**, mesmo com selo de outro negócio, e o caminho aprovado é inserir aberto, selar e mover. **Selo amarrado:** selar, editar `value_cents`, um campo do negócio ou o e-mail/endereço do pagador, e tentar ganhar → recusa; **comando combinado** (selo válido para o estado antigo e um único `update … set stage_id = <ganho>, value_cents = <outro>` — idem com `custom_fields` e com `contact_id`) → recusa `won_state_changed`, porque o hash sai de `NEW`; **ordem do hash em `dados`** (hash proposto pedido **antes** de ler os dados): uma edição de `value_cents`, de campo ou do e-mail do pagador feita entre o pedido do hash e a chamada de `fn_ganhar_com_dados` → `won_state_changed`, nada gravado; selo vencido (>60 s) e selo reutilizado → recusa; `fn_lead_won_selar` com hash desatualizado → `won_state_changed`. **Cobertura do hash:** as colunas do pagador lidas por `lib/crm/pagador.ts` estão todas no `fn_ganho_estado_hash` | `tests/invariants/ganho-sem-selo-e-recusado.test.ts`, `tests/invariants/ganho-selo-amarrado-ao-estado.test.ts`, `tests/unit/ganho-hash-cobre-o-que-a-regra-le.test.ts` |
| CA-2d | **quando o trigger NÃO exige selo** (um teste para cada, chave ligada e sem selo): (i) reabrir `won → open`; (ii) perder (`open → lost`, com `lost_reason`); (iii) editar um negócio já ganho (`title`, `value_cents`, `custom_fields`); (iv) mover um negócio já ganho para outra etapa `is_won`; (v) mudar `status` sem virar ganho (`open → lost`/`lost → open`); e o contraponto: `open → won` e `lost → won` **exigem** selo | `tests/invariants/ganho-selo-so-na-entrada.test.ts` |
| CA-2b | por caminho (API win, move, bulk, import, MCP, automação, agente, webhook de entrada): mesma lista de faltas | `app/api/v1/leads/ganho-exige-dados.test.ts` (+ um por rota) |
| CA-3 | negócio completo ganha; atividade, audit e `lead.won` como hoje | `app/api/v1/leads/[id]/win/route.test.ts` |
| CA-4 | funil sem etapa de ganho não é afetado; funil criado depois nasce com os campos | `tests/invariants/ganho-semeadura.test.ts` |
| CA-5 | semeadura idempotente: segunda chamada não duplica; colisão de `key` não sobrescreve e é devolvida em `colisoes[]` | idem |
| CA-6 | unit: parcelas (soma ≠ total, vencimento passado, forma não aceita pela empresa, linha malformada); centavos sem float (`0,1+0,2`) | `lib/crm/validar-ganho-parcelas.test.ts` |
| CA-12 | webhook de saída: o payload leva `event_id` estável entre dois reenvios do mesmo evento e `empresa_emissora_id` igual ao `id` do catálogo (renomear a empresa não muda o id) | `lib/webhooks/ganho-faturamento.test.ts` |
| CA-7 | busca de 11 e 14 dígitos no JSON de log, audit, resposta 422, item da Central e payload do webhook | `tests/unit/ganho-sem-documento-em-claro.test.ts` |
| CA-8 | automação/agente/webhook: negócio segue aberto, `api_audit_log` ganha `lead.won_refused`, Central ganha 1 item (e **não** mil em 1000 tentativas); item fecha ao ganhar | `tests/invariants/ganho-recusa-abre-aviso.test.ts` |
| CA-9 | `fn_ganhar_com_dados` **fecha com o selo**: salvar e ganhar num passo é aceito quando o hash do estado gravado é igual ao `p_hash_validado`; recusado (`won_state_changed`, nada gravado) quando difere; falha no último passo desfaz pagador e campos; `authenticated` e `anon` não têm `execute`; papel/organização trocados no corpo → recusa; **atendente sem acesso ao funil** do negócio → recusa **nas duas camadas** (a rota responde `404` com o cliente de sessão; chamando a função direto como `service_role` com o `p_actor` dele, ela recusa); **atendente sem permissão de editar o pagador** → rota `403` e função recusa; dentro da função `auth.uid() = p_actor`; o valor dura até o **FIM DA TRANSAÇÃO** (`set_config` com `is_local=true`) e não vaza para a transação seguinte (NV-8) | `tests/invariants/ganho-com-dados-atomico.test.ts`, `tests/invariants/ganho-com-dados-sela.test.ts` |
| CA-10 | negócio já ganho não é revalidado nem reaberto ao ligar a chave | `tests/invariants/ganho-nao-revalida-legado.test.ts` |
| CA-11 | `manager` recebe 403 ao ligar; `admin` liga e o audit tem antes/depois | `app/api/v1/settings/faturamento/route.test.ts` |

**Invariante do ator fixado (G5, NV-8)** — `tests/invariants/ganho-com-dados-ator-local.test.ts`, com a mesma cópia de `auth.uid()` do `scripts/test-db.sh`:
(i) dentro de `fn_ganhar_com_dados`, `auth.uid() = p_actor` (a função expõe o valor visto num teste de fumaça ou o teste lê o `created_by`/ator gravado pelos gatilhos);
(ii) o `set_config` só acontece **depois** da conferência de identidade: com `p_actor` que não é membro de `p_org` (ou sem papel ≥ `agent`) a função recusa e `auth.uid()` **não** foi alterado;
(iii) o valor dura até o **fim da transação**, não só até o retorno da função (`set_config` com `is_local=true`): depois de a função retornar e **antes** do `commit`, `auth.uid()` ainda é `p_actor`; depois do `commit` (e também do `rollback` por `won_state_changed`), `current_setting('request.jwt.claim.sub', true)` volta ao valor anterior (nulo ou vazio) e `auth.uid()` na **transação seguinte da mesma conexão** **não** é `p_actor`;
(iv) funciona com o JWT da `service_role` trazendo `request.jwt.claims` **com** e **sem** `sub` (o `claim.sub` prevalece nos dois);
(v) os gatilhos de atividade e de `event_log` disparados pela transação gravam o `p_actor` como autor.

**Isolamento entre organizações** (obrigatório): 2 organizações; `lead_won_checks` e o catálogo de uma não aparecem nem servem a outra; selo da org A não libera
negócio da org B (`tests/invariants/ganho-isolamento.test.ts`). `anon` sem `execute` em nenhuma função nova; `hardening-definer-varredura` verde.

**Prova pela tela** (ambiente fresco, banco do `baseline.sql` pg15, sem `RESEND_API_KEY`, `CPF_ENCRYPTION_KEY` como o instalador gera): ligar a chave;
arrastar negócio incompleto para "Ganho" e ver o diálogo; preencher o CPF pelo componente do P2 e ganhar num passo; automação recusada abre o item na Central;
`manager` não vê o interruptor. Medidas por `getBoundingClientRect`, evidência em `.superpowers/evidence/`; entra em `docs/testing/user-journey-map.md`.
`pnpm test:unit` **sem caminho**, `typecheck`, `lint`, `pnpm test:db` local.
