# 06 — TME no expediente (CA-16, DT-03)

**Origem:** decisão do dono na #72 em 2026-12-18 (item 3): no piloto o TME **corrido** segue, identificado como tal; para o CA-16, o TME conta a **interseção** entre o intervalo (abertura da sessão → primeira resposta humana) e o **expediente aplicável ao setor da sessão**, no **fuso da organização**. O desenho define feriados e setor sem expediente.

## 1. O que existe hoje (medido no código e no baseline)

| Peça | Estado |
|---|---|
| Expediente da organização | `organizations.settings.business_hours` = `{ timezone, windows: [{ dow, start, end }] }`, com virada de dia (`22:00–06:00`, a janela pertence ao `dow` em que COMEÇA). Regra em `lib/expediente/expediente.ts`. **Falha aberta:** ausente, torto ou `windows` vazio = sem expediente = "sempre dentro". |
| Expediente por setor | **Não existe.** `departments` não tem coluna de horário. A DT-03 já diz: até existir, onde se lê "expediente do departamento" vale o da organização. |
| Feriados | **Não existe** calendário de feriados da organização. `calendar_availability_exceptions` é por atendente (`user_id`), não por setor nem organização. |
| TME no painel | `fn_painel_supervisao` (0277/0281) devolve o TME **corrido**, por sessão (`demandas.aberta_em` → primeira mensagem `outbound` de pessoa, dentro da janela da sessão), média no dia e por operador. |

## 2. Decisões do desenho

1. **O que se mede.** Para cada sessão com resposta: `segundos_no_expediente = Σ |[aberta_em, respondeu_em] ∩ janelas do expediente|`, janela por janela, dia por dia, no fuso do próprio expediente. O TME corrido continua sendo devolvido **ao lado** (a DT-03 pede os dois). A média é a das sessões com resposta, como hoje.
2. **Expediente aplicável.** (a) o do setor da sessão, **quando existir** — hoje nunca existe, então a ordem prevista fica pronta mas sem efeito; (b) senão o da organização; (c) senão (ausente ou inválido) **não há expediente**: o TME no expediente é igual ao corrido e o painel o rotula assim. É a mesma falha aberta de `lib/expediente`, e é o que mantém o painel igual ao de hoje numa instalação sem expediente configurado.
3. **Setor da sessão.** O `department_id` da conversa da sessão no momento da consulta (`conversations.department_id`). Sessão com várias conversas de setores diferentes: vale o da conversa que respondeu primeiro (a mesma que define o TME). Conversa sem setor cai em (b).
4. **Feriados: fora desta entrega, declarado.** Não há fonte (item 1). Inventar uma tabela de feriados é schema novo e decisão de produto própria (spec 67 §4.1 prevê o expediente por departamento como evolução). Efeito conhecido: uma sessão aberta num feriado conta como dia útil se o expediente semanal diz que aquele dia tem janela. O painel **não esconde isso**: a legenda do cartão diz "no expediente semanal, sem feriados". Quando existir calendário, a função de interseção passa a subtrair os intervalos dele; a assinatura já recebe só `jsonb` de janelas e dois instantes, então a mudança fica num lugar.
5. **Setor sem expediente configurado.** É o item 2(b)/(c): cai no da organização; se a organização também não tem, é corrido, rotulado. Nunca erro, nunca zero.
6. **Fuso.** O do expediente (`business_hours.timezone`); se faltar, o da organização (`organizations.timezone`, padrão `America/Sao_Paulo`), o mesmo que o painel já usa para "hoje". O Brasil não tem horário de verão; a função trabalha em hora local civil por dia, então uma transição de horário de verão não duplica nem perde minutos de janela, só desloca onde ela cai.

## 3. Forma da implementação (para a migration 0282)

- **`fn_segundos_no_expediente(p_horario jsonb, p_de timestamptz, p_ate timestamptz) returns numeric`**: `language plpgsql stable` (a base de fusos do Postgres pode mudar, então não é `immutable`), `search_path` fixo, sem acesso a tabela (só `jsonb` e dois instantes), as duas origens de EXECUTE revogadas. Expande os dias entre `p_de` e `p_ate` no fuso do `p_horario`, aplica cada janela (com virada de dia) e soma a interseção em segundos. Entrada torta ou sem janelas devolve `null` (= "sem expediente"), e o chamador usa o corrido.
- **`fn_painel_supervisao`**: só o CORPO muda (mesma assinatura e grant, ainda `SECURITY INVOKER`). A CTE `tme` ganha `segundos_expediente` por sessão; o JSON ganha `tme_expediente_medio_segundos` e, por operador, o mesmo campo. Os campos antigos (`tme_medio_segundos`, corrido) **não mudam de nome nem de valor**: quem lê o contrato atual não quebra.
- Nenhuma tabela, coluna, índice, política ou publicação. `create or replace`, idempotente. Migration + apêndice no `baseline.sql` (antes da VARREDURA anon) + MANIFEST + `lib/database.types.ts` se o contrato de retorno o exigir.
- **Rota e tela.** A rota repassa o campo novo; a tela mostra o TME no expediente como valor principal **quando há expediente** e o corrido ao lado, com o rótulo "corrido" sempre presente. Sem expediente, mostra só o corrido, rotulado.

## 4. Provas (todas obrigatórias antes do PR)

| ID | Prova |
|---|---|
| CA-16 | Expediente 08–18, sessão aberta às 17:50 e primeira resposta às 08:10 do dia seguinte: **20 min** no expediente, **14 h 20 min** corrido (o exemplo da spec). |
| CA-16b | Fim de semana: sessão aberta sexta 17:50, resposta segunda 08:10, janelas só de segunda a sexta: 20 min. |
| CA-16c | Janela com virada de dia (22:00–06:00): sessão 23:00 → 01:00 conta 2 h; sessão 07:00 → 08:00 conta 0. |
| CA-16d | Sem expediente, expediente torto ou `windows` vazio: no expediente = corrido. |
| CA-16e | Fuso: o mesmo par de instantes dá resultados diferentes em `America/Sao_Paulo` e `America/Manaus`, e o resultado segue o fuso do expediente, não o do servidor. |
| CA-16f | Equivalência: os campos antigos do painel (corrido) são idênticos aos de antes, por papel (a fixture do `painel-supervisao-left-join.test.ts`). |
| Sabotagem | Cópias com (1) fuso do servidor em vez do do expediente, (2) janela sem a virada de dia, (3) soma do intervalo inteiro sem interseção: cada uma diverge do esperado. |
| Pura | A função não lê tabela: `prosrc` sem `public.` nem `from`, e `stable`. |

## 5. O que fica explicitamente de fora

- Calendário de feriados da organização e expediente por departamento (evoluções previstas, com schema e decisão próprios).
- Mudar o que "primeira resposta humana" significa (Q-2 segue como está).
- A meta de 30 000 conversas (CA-18): esta mudança acrescenta custo por sessão ao painel e **a medição de volume precisa incluí-la** antes de qualquer afirmação de p95.
