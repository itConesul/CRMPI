
-- ---- negócio como centro: criação atômica de pessoa, empresa, negócio e participantes (migration 0270) ----
-- Spec docs/specs/sdd/negocio-como-centro/ (T2b, D5), aprovada pelo dono em 2026-12-13.
-- Uma função, uma transação: criar pessoa nova + empresa nova + negócio (+ participantes) ou NADA. Uma falha no meio não
-- deixa pessoa com CPF nem empresa para trás (RNF-3, CA-8). Só ADICIONA uma função; nenhuma tabela muda. Idempotente.
--
-- `security definer`, e por que NÃO `invoker` (a preferência): participantes são escrita só do servidor por desenho da T1
-- (`crm_lead_participants` não tem política de escrita para `authenticated`, e um invariante vigia isso). Um invoker com o
-- cliente de sessão não conseguiria inserir o participante na mesma transação.
-- O que contém o raio da definer: só `service_role` executa; NÃO lê organização nem ator de lugar nenhum além dos dois
-- argumentos, que a rota resolve da SESSÃO (cookie/JWT) e nunca do corpo; e tudo que ela referencia é conferido contra
-- `p_org` aqui dentro, porque a RLS não se aplica a uma definer. A autorização (papel e visibilidade do funil) é da rota,
-- que roda antes com o cliente de sessão.

create or replace function public.fn_criar_negocio(
  p_org           uuid,
  p_actor         uuid,
  p_negocio       jsonb,
  p_pessoa        jsonb default null,
  p_empresa       jsonb default null,
  p_participantes jsonb default '[]'::jsonb
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_contact       uuid;
  v_company       uuid;
  v_lead          uuid;
  v_contact_novo  boolean := false;
  v_company_novo  boolean := false;
  v_part          jsonb;
  v_part_contact  uuid;
  v_part_id       uuid;
  v_part_ids      uuid[] := '{}';
  v_pipeline      uuid := (p_negocio->>'pipeline_id')::uuid;
  v_stage         uuid := (p_negocio->>'stage_id')::uuid;
begin
  if p_org is null or p_actor is null or p_negocio is null then
    raise exception 'criar_negocio_argumentos_obrigatorios' using errcode = '22023';
  end if;

  -- Funil e etapa: DA organização e um DENTRO do outro (a definer não passa pela RLS).
  if not exists (
    select 1 from public.crm_stages s
     where s.id = v_stage and s.pipeline_id = v_pipeline and s.organization_id = p_org
  ) then
    raise exception 'stage_pipeline_mismatch' using errcode = 'P0002';
  end if;

  -- Pessoa: existente (da MESMA organização, viva) ou nova.
  if p_pessoa ? 'contact_id' then
    v_contact := (p_pessoa->>'contact_id')::uuid;
    if not exists (
      select 1 from public.contacts c
       where c.id = v_contact and c.organization_id = p_org and c.is_merged_into is null and not c.is_anonymized
    ) then
      raise exception 'contact_not_found' using errcode = 'P0002';
    end if;
  elsif p_pessoa ? 'new' then
    insert into public.contacts (organization_id, name, display_name, email, phone_number, cpf_hash, cpf_encrypted, source, created_by_user_id)
    values (
      p_org,
      p_pessoa->'new'->>'name',
      coalesce(p_pessoa->'new'->>'display_name', p_pessoa->'new'->>'name'),
      p_pessoa->'new'->>'email',
      p_pessoa->'new'->>'phone_number',
      p_pessoa->'new'->>'cpf_hash',
      (p_pessoa->'new'->>'cpf_encrypted')::bytea,
      coalesce(p_pessoa->'new'->>'source', 'manual'),
      p_actor
    ) returning id into v_contact;
    v_contact_novo := true;
  end if;

  -- Empresa: existente (a FK composta do negócio recusa a de outra organização) ou nova.
  if p_empresa ? 'company_id' then
    v_company := (p_empresa->>'company_id')::uuid;
    if not exists (select 1 from public.crm_companies e where e.id = v_company and e.organization_id = p_org) then
      raise exception 'company_not_found' using errcode = 'P0002';
    end if;
  elsif p_empresa ? 'new' then
    insert into public.crm_companies (organization_id, name, legal_name, cnpj, phone, email, created_by_user_id)
    values (
      p_org,
      p_empresa->'new'->>'name',
      p_empresa->'new'->>'legal_name',
      nullif(p_empresa->'new'->>'cnpj', ''),
      p_empresa->'new'->>'phone',
      p_empresa->'new'->>'email',
      p_actor
    ) returning id into v_company;
    v_company_novo := true;
  end if;

  -- Negócio: SEMPRE novo (RF-3). O dono, a posição e a idempotência (`external_id`) já vêm resolvidos pela rota.
  insert into public.crm_leads (
    organization_id, pipeline_id, stage_id, title, description, contact_id, company_id, value_cents, currency,
    owner_user_id, owner_agent_id, owner_kind, assigned_at, expected_close_date, tags, source, source_metadata,
    external_id, custom_fields, status, position_in_stage, created_by_user_id
  ) values (
    p_org, v_pipeline, v_stage,
    p_negocio->>'title',
    p_negocio->>'description',
    v_contact, v_company,
    (p_negocio->>'value_cents')::bigint,
    coalesce(p_negocio->>'currency', 'BRL'),
    (p_negocio->>'owner_user_id')::uuid,
    (p_negocio->>'owner_agent_id')::uuid,
    p_negocio->>'owner_kind',
    (p_negocio->>'assigned_at')::timestamptz,
    (p_negocio->>'expected_close_date')::date,
    coalesce(array(select jsonb_array_elements_text(coalesce(p_negocio->'tags', '[]'::jsonb))), '{}'::text[]),
    coalesce(p_negocio->>'source', 'manual'),
    coalesce(p_negocio->'source_metadata', '{}'::jsonb),
    p_negocio->>'external_id',
    coalesce(p_negocio->'custom_fields', '{}'::jsonb),
    'open',
    coalesce((p_negocio->>'position_in_stage')::numeric, 1000),
    p_actor
  ) returning id into v_lead;

  -- Participantes: pessoas ALÉM da principal (que fica em `crm_leads.contact_id`). As FKs compostas recusam a de outra
  -- organização; a principal como participante é recusada aqui.
  for v_part in select * from jsonb_array_elements(coalesce(p_participantes, '[]'::jsonb)) loop
    v_part_contact := (v_part->>'contact_id')::uuid;
    if v_part_contact is not distinct from v_contact then
      raise exception 'participant_is_principal' using errcode = '23514';
    end if;
    insert into public.crm_lead_participants (organization_id, lead_id, contact_id, role, created_by_user_id)
    values (p_org, v_lead, v_part_contact, nullif(btrim(v_part->>'role'), ''), p_actor)
    returning id into v_part_id;
    v_part_ids := v_part_ids || v_part_id;
  end loop;

  return jsonb_build_object(
    'lead_id', v_lead,
    'contact_id', v_contact,
    'company_id', v_company,
    'contact_created', v_contact_novo,
    'company_created', v_company_novo,
    'participant_ids', to_jsonb(v_part_ids)
  );
end $$;

-- As DUAS origens de EXECUTE (A: grant direto a anon do ALTER DEFAULT PRIVILEGES; B: PUBLIC do próprio Postgres).
revoke all on function public.fn_criar_negocio(uuid, uuid, jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.fn_criar_negocio(uuid, uuid, jsonb, jsonb, jsonb, jsonb) to service_role;
