-- 0264 — Funil de entrada no número (spec 263, PR6; decisão D9)
--
-- `channel_sessions.entry_pipeline_id` / `entry_stage_id`: onde nasce o lead que chega por ESTE número. O funil tem de ser do
-- departamento do número, e isso é CONSTRAINT, não teste:
--   * `(entry_pipeline_id, department_id) -> crm_pipelines (id, department_id)` — MATCH SIMPLE: número sem departamento não é
--     checado pela FK, mas o CHECK abaixo proíbe entrada sem departamento.
--   * `(entry_stage_id, entry_pipeline_id) -> crm_stages (id, pipeline_id)` — a etapa é do funil.
--   * `check (entry_pipeline_id is null or department_id is not null)`.
-- Ausente (todo número já instalado), vale o `is_default` da organização, como hoje. NO ACTION: apagar funil ou etapa que é
-- entrada de um número falha; a API devolve 409 antes (`pipeline_is_entry_of_channel`).
-- Em `channel_sessions` (tráfego ao vivo) as FKs nascem NOT VALID + VALIDATE; as colunas são novas e nulas.

alter table public.channel_sessions add column if not exists entry_pipeline_id uuid;
alter table public.channel_sessions add column if not exists entry_stage_id uuid;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'crm_stages_id_pipeline_key' and conrelid = 'public.crm_stages'::regclass) then
    alter table public.crm_stages add constraint crm_stages_id_pipeline_key unique (id, pipeline_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'channel_sessions_entry_pipeline_fk' and conrelid = 'public.channel_sessions'::regclass) then
    alter table public.channel_sessions add constraint channel_sessions_entry_pipeline_fk
      foreign key (entry_pipeline_id, department_id) references public.crm_pipelines (id, department_id) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'channel_sessions_entry_stage_fk' and conrelid = 'public.channel_sessions'::regclass) then
    alter table public.channel_sessions add constraint channel_sessions_entry_stage_fk
      foreign key (entry_stage_id, entry_pipeline_id) references public.crm_stages (id, pipeline_id) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'channel_sessions_entry_needs_department' and conrelid = 'public.channel_sessions'::regclass) then
    alter table public.channel_sessions add constraint channel_sessions_entry_needs_department
      check (entry_pipeline_id is null or department_id is not null) not valid;
  end if;
end $$;
alter table public.channel_sessions validate constraint channel_sessions_entry_pipeline_fk;
alter table public.channel_sessions validate constraint channel_sessions_entry_stage_fk;
alter table public.channel_sessions validate constraint channel_sessions_entry_needs_department;

create index if not exists idx_channel_sessions_entry_pipeline
  on public.channel_sessions (organization_id, entry_pipeline_id) where entry_pipeline_id is not null;
