-- ---- P1d-3 do piloto: recibos de idempotência só do servidor; contato do participante; avisos (migration 0280) ----
-- Decisões do dono de 2026-12-17 (docs/piloto/p1d-lista.md, hierarquia-e-acesso.md D-2, D-3, D-7 e a exceção C9). Idempotente.
--
-- ## 1. `idempotency_keys` só do servidor
-- A tabela guarda em `response_body` a resposta COMPLETA da criação (negócio, contato, empresa). Com a política por organização
-- (`idempotency_tenant`), qualquer membro, inclusive um leitor de outra unidade, lia o recibo de quem criou: vazamento entre
-- unidades. Nenhuma rota de SESSÃO precisa ler ou escrever aqui sem passar por `lib/api/recibo-de-idempotencia.ts`, que usa o
-- cliente de SERVIÇO, filtra a organização do `authz` e grava `created_by` (o recibo é DE QUEM criou).
--   - `created_by` (FK para `auth.users`, `on delete set null`): linha anterior fica com NULL e nunca é reproduzida (o TTL é de 24 h).
--   - some a política `idempotency_tenant` e `anon`/`authenticated` perdem o GRANT: sem política E sem GRANT, o PostgREST não alcança.
--   - a política RESTRITIVA `idempotency_platform_creation_server_only` (0219) FICA: se alguém recolocar uma permissiva, a criação de
--     organização continua fora do alcance da sessão.
alter table public.idempotency_keys
  add column if not exists created_by uuid references auth.users(id) on delete set null;

drop policy if exists idempotency_tenant on public.idempotency_keys;

revoke all on table public.idempotency_keys from anon, authenticated;
grant all on table public.idempotency_keys to service_role;
