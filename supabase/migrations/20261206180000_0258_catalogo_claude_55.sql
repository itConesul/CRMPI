-- 0258 — catálogo Anthropic: Claude Haiku 5.5, Sonnet 5.5 e Opus 5.5
--
-- O catálogo da Anthropic parou no Opus 5 / Sonnet 5 (migration 0104) e o
-- único Haiku oferecido é o 4.5. Quem instala numa VPS escolhe modelo pelo que
-- este catálogo oferece, e a Anthropic é provedor SEM sincronização automática
-- (`catalogoSincronizavel: false` em lib/ai/pontos/provedores.ts): sem esta
-- migration, o modelo mais barato da geração atual nunca aparece na tela.
--
-- O que pesa: o Haiku 5.5 custa US$0,10 / US$0,50 por milhão de tokens, contra
-- US$1 / US$5 do Haiku 4.5 e US$2 / US$10 do Sonnet 5, que é o padrão. Para um
-- agente de atendimento de alto volume, é a diferença entre pagar 1 e pagar 20.
--
-- DE ONDE VÊM OS IDS E OS PREÇOS: documentação de modelos e preços da Anthropic
-- (tabela de modelos atuais). NÃO foram conferidos com `GET /v1/models` numa
-- chave real, como a 0104 fez — esta máquina não tem chave. A biblioteca que os
-- chama (`@ai-sdk/anthropic` 4.0.115, que este mesmo PR instala) conhece os três
-- ids pelo nome exato, o que é uma segunda fonte, mas não substitui a chamada.
--
-- PREÇOS em CENTAVOS por milhão de tokens (a unidade das duas tabelas):
--   claude-haiku-5-5   10 / 50     (até 100 mil tokens de entrada no pedido;
--                                   acima disso 50 / 250 — esta tabela tem um
--                                   preço só, o da faixa comum)
--   claude-sonnet-5-5  200 / 1000
--   claude-opus-5-5    400 / 2000  (mais barato que o Opus 5, 500 / 2500)
--
-- O PADRÃO DA ANTHROPIC NÃO MUDA (continua `claude-sonnet-5`): trocar o padrão
-- muda o que todo agente NOVO de todo clone recebe, e isso é decisão de produto,
-- não de catálogo. Mesma regra da 0233.
--
-- `context_window` e `released_at` ficam NULL, como nas migrations anteriores
-- de catálogo. Idempotente: `on conflict do update`, seguro em re-aplicação.

insert into public.ai_models
  (provider, model_id, display_name, description,
   input_price_per_million_cents, output_price_per_million_cents, supports_tools)
values
  ('anthropic', 'claude-haiku-5-5', 'Claude Haiku 5.5',
   'O mais barato da Anthropic, para atendimento de alto volume, triagem e classificação. Preço vale até 100 mil tokens de entrada por pedido; acima disso, US$0,50/US$2,50 por milhão.',
   10, 50, true),
  ('anthropic', 'claude-sonnet-5-5', 'Claude Sonnet 5.5',
   'Sucessor do Sonnet 5, pelo mesmo preço. Bom equilíbrio entre custo e capacidade para agentes.',
   200, 1000, true),
  ('anthropic', 'claude-opus-5-5', 'Claude Opus 5.5',
   'O Opus atual: o mais capaz desta lista para trabalho agêntico complexo, e mais barato que o Opus 5.',
   400, 2000, true)
on conflict (provider, model_id) do update set
  display_name = excluded.display_name,
  description = excluded.description,
  input_price_per_million_cents = excluded.input_price_per_million_cents,
  output_price_per_million_cents = excluded.output_price_per_million_cents,
  supports_tools = excluded.supports_tools;

-- A MESMA lista na contabilidade de custo, senão o gasto é calculado com o preço
-- de outro modelo — ou não é calculado, e o teto de orçamento nunca dispara.
insert into public.ai_pricing
  (model, prompt_cents_per_million_tokens, completion_cents_per_million_tokens, notes)
values
  ('claude-haiku-5-5',   10,   50, 'catálogo 0258 — acima de 100k tokens de entrada: 50/250'),
  ('claude-sonnet-5-5', 200, 1000, 'catálogo 0258'),
  ('claude-opus-5-5',   400, 2000, 'catálogo 0258')
on conflict (model) do update set
  prompt_cents_per_million_tokens = excluded.prompt_cents_per_million_tokens,
  completion_cents_per_million_tokens = excluded.completion_cents_per_million_tokens,
  notes = excluded.notes,
  superseded_at = null;
