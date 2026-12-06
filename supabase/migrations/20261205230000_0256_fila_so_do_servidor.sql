-- PRD-01 / #67, T4b (PR 3 de 3; Q-7). A fila do motor é do servidor: a sessão deixa de ler job_queue, cujo payload carrega
-- conteúdo de conversa e não tem como seguir a visibilidade dela. Idempotente.
revoke all on public.job_queue from anon, authenticated;
