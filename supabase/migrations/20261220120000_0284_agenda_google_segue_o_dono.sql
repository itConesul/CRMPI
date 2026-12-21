-- 0284: a agenda do Google segue o dono da conexão e, com o acesso por unidade ligado, a unidade dele.
-- Racional no bloco abaixo, que é idêntico ao apêndice do baseline.sql.
-- ---- Agenda do Google segue o dono da conexão e a unidade dele (migration 0284) ----
-- `calendar_external_events` guarda o TÍTULO de cada evento do Google de uma pessoa, e a policy dela abria a leitura para todo
-- membro da organização: pela API REST, um atendente lia o nome dos compromissos de todos. A tela nunca mostrou (só blocos
-- "Ocupado", e o join com `calendar_connections` já filtrava), mas a RLS é que é a regra. Agora o evento só abre se a conexão dona
-- é visível a quem pede. Com o acesso por unidade ligado, conexão e evento seguem o dono como os agendamentos manuais: o gerente vê
-- os da sua unidade, o admin vê todos. Desligado, a conexão fica como era (dono ou gerente). Workers e MCP usam service role e não
-- mudam. Restritivas: somam por E às permissivas. Sem função nova.
drop policy if exists agenda_google_segue_o_dono_connections_select on public.calendar_connections;
create policy agenda_google_segue_o_dono_connections_select on public.calendar_connections
  as restrictive for select to authenticated
  using (
    user_id = auth.uid()
    or not public.fn_unit_access_on(organization_id)
    or public.fn_can_view_task(organization_id, null, null, user_id, null)
  );
drop policy if exists agenda_google_segue_o_dono_events_select on public.calendar_external_events;
create policy agenda_google_segue_o_dono_events_select on public.calendar_external_events
  as restrictive for select to authenticated
  using (
    exists (
      select 1 from public.calendar_connections c
       where c.id = calendar_external_events.connection_id
         and c.organization_id = calendar_external_events.organization_id
    )
  );
