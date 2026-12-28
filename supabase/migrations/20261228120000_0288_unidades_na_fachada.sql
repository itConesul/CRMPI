-- ---- Unidades de negócio na tela de entrada (migration 0288) ----
-- Decisão do dono (2026-12-28): o escritório tem duas unidades de negócio e a tela de entrada mostra as duas. De fábrica o logo de
-- uma organização não aparece antes do login; quem administra a INSTALAÇÃO escolhe, em /admin/marca, quais aparecem. Vazio = nada muda.
-- Sem FK (array): organização apagada ou inativa é ignorada na leitura (lib/branding/fachada.ts). A tabela segue só de service_role.
alter table public.platform_branding
  add column if not exists unidades_na_fachada uuid[] not null default '{}'::uuid[];
comment on column public.platform_branding.unidades_na_fachada is
  'Organizações cujo nome e logo aparecem na tela de entrada, na ordem da escolha. Só o administrador da plataforma grava (updateBranding).';
