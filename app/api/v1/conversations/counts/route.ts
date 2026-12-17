/**
 * GET /api/v1/conversations/counts — contagens por visão do inbox (G4-02).
 *
 * Usa o client user-scoped (cookie session) → toda contagem HERDA a RLS de
 * SELECT de `conversations` (fn_can_view_conversation, migration 0035). Um agent
 * em modo own* recebe a contagem do SEU escopo, NUNCA o total da org — a mesma
 * garantia do listing. Head count (count:'exact', head:true) não devolve linhas.
 */

import { requestIdDe } from "@/lib/api/request-id";
import { fail, ok } from "@/lib/api/wrappers";
import { loadAuthUser, resolveActiveOrg } from "@/lib/auth/server";
import { traduzir } from "@/lib/i18n/dicionario";
import { CONVERSATION_TERMINAL_STATUSES } from "@/lib/schemas";
import { orgTemAutomatico } from "@/lib/ai/agents/org-tem-automatico";
import { comandosDaFila } from "@/lib/inbox/comando-da-conversa";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(req?: Request): Promise<Response> {
  const requestId = requestIdDe(req);
  const supabase = await createClient();

  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    return fail("unauthenticated", "Auth required.", 401, { requestId });
  }

  const authUser = await loadAuthUser();
  const activeOrg = authUser ? await resolveActiveOrg(authUser) : null;
  if (!activeOrg) {
    return fail(
      "no_active_org",
      traduzir("No active organization.", authUser?.idioma ?? "pt-BR"),
      403,
      { requestId },
    );
  }

  const org = activeOrg.orgId;
  const countExact = () =>
    supabase
      .from("conversations")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", org);

  // Espelha tabToFilter (InboxLayout): unassigned = fila aberta sem dono;
  // mine = atribuídas a mim e ainda ABERTAS; all = tudo que o usuário VÊ.
  //
  // O `not in (terminais)` do `mine` espelha o `exclude_finished` da aba, e o
  // espelhamento é o ponto: um badge que conta o que a aba não mostra é pior
  // que badge nenhum — manda o atendente procurar um trabalho que não existe.
  // O fato ORG-WIDE resolvido ANTES das contagens, porque ele escolhe QUAL
  // conjunto de comandos a Fila pede. `undefined` (não deu para saber) segue a
  // convenção da regra: assume que há automático.
  const automaticoDaOrg = await orgTemAutomatico(supabase, org);

  const [porComando, mine, all] = await Promise.all([
    // FILA, AUTOMÁTICO E EM ATENDIMENTO: UMA PASSADA, NO BANCO.
    //
    // Antes eram três `count` filtrando por `comando_da_conversa`, o campo
    // calculado que lê `contacts` duas vezes POR CONVERSA sob a RLS. Medido com a
    // matriz do piloto (interruptor de unidades ligado, agente): 9,7 a 14,7 s com
    // 5 000 conversas e até 37,9 s com 12 000 — acima dos 8 s do statement_timeout.
    // `fn_contadores_por_comando` (migration 0275) lê o contato por `left join` e
    // devolve os três juntos. A regra do comando segue sendo UMA
    // (`fn_comando_da_conversa`) e o conjunto da Fila segue vindo de
    // `comandosDaFila`: a função não ganha segunda cópia de nenhum dos dois.
    //
    // A FILA DEIXOU DE SER "sem dono + status de espera": aquele par contava como
    // trabalho humano pendente tudo que o robô estava atendendo (medido na VPS em
    // 2026-08-30: badge 83, 47 delas com o automático no comando). O espelhamento
    // entre badge e aba é o que `tests/invariants/contadores-por-comando.test.ts` prende.
    // "Em atendimento" exclui as terminais, como a aba (`tabToFilter`).
    supabase.rpc("fn_contadores_por_comando", {
      p_org: org,
      p_comandos_fila: comandosDaFila(automaticoDaOrg),
    }),
    countExact()
      .eq("assigned_to_user_id", user.id)
      .not("status", "in", `(${CONVERSATION_TERMINAL_STATUSES.join(",")})`),
    countExact(),
  ]);

  const firstErr = porComando.error ?? mine.error ?? all.error;
  if (firstErr) {
    return fail("internal_error", firstErr.message, 500, { requestId });
  }

  const contadores = (porComando.data ?? {}) as { fila?: number; automatico?: number; attending?: number };
  const fila = contadores.fila ?? 0;

  return ok(
    {
      fila,
      automatico: contadores.automatico ?? 0,
      // `unassigned` continua respondendo, com o MESMO valor de `fila`. É rota
      // `/api/v1/` versionada: campo não some de uma versão para outra, e um
      // cliente com a página aberta desde antes do deploy segue lendo o nome
      // velho até recarregar.
      unassigned: fila,
      mine: mine.count ?? 0,
      attending: contadores.attending ?? 0,
      all: all.count ?? 0,
    },
    { requestId },
  );
}
