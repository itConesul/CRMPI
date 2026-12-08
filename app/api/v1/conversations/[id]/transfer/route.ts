import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * POST /api/v1/conversations/[id]/transfer — reatribui a conversa a outro
 * atendente. Decisão G1-06d (spec 13 §5): transferência é IMEDIATA, sem etapa
 * de aceite do destino.
 *
 * G3-01: a mudança de dono acontece via rpc `fn_conversation_assign`
 * (migration 0031) — UPDATE de assigned_to_user_id + INSERT do evento
 * `reason='transfer'` em `conversation_assignment_events` na MESMA transação,
 * com `unread_count_for_assignee` re-zerado pro novo dono.
 */
import { type NextRequest } from "next/server";

import { audit, isServiceRoleConfigured } from "@/lib/audit";
import { registrarTrocaDeComando } from "@/lib/inbox/atividade-de-comando";
import { requestIdDe } from "@/lib/api/request-id";
import { ApiError } from "@/lib/api/types";
import { ok, fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { roleAtLeast, type Role } from "@/lib/auth/types";
import { decidirTransferenciaEntreSetores } from "@/lib/departamentos/transferencia-entre-setores";
import { logger } from "@/lib/logger";
import { transferConversationSchema, validateRequest } from "@/lib/schemas";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Conversation } from "@/lib/types/messaging";
import { traduzir } from "@/lib/i18n/dicionario";
import { carregarAtores, carregarContexto } from "@/lib/visibilidade/carregar";
import { podeVerConversa } from "@/lib/visibilidade/regra";

export const dynamic = "force-dynamic";

interface RouteCtx {
  params: Promise<{ id: string }>;
}

export async function POST(req: NextRequest, ctx: RouteCtx): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = requestIdDe(req);
  const { id } = await ctx.params;
  const supabase = await createClient();

  // spec 13 §4: escrita é agent+ (viewer é read-only).
  const authz = await requireRole("agent", { requestId, resource: "conversations" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const user = authz.user;
  const orgId = authz.org.orgId; // fonte confiável (cookie validado), nunca o body

  let input;
  try {
    input = await validateRequest(transferConversationSchema, req);
  } catch (err) {
    if (err instanceof ApiError) {
      return fail(err.code, err.message, err.status, {
        details: err.details as Record<string, unknown> | undefined,
        requestId,
      });
    }
    throw err;
  }

  // Destino tem que ser membro ativo agent+ da MESMA org (a RLS de
  // user_organizations só mostra o próprio membership a um agent — por isso o
  // admin client, filtrado pela org resolvida acima).
  const erro500 = (mensagem: string, detalhe: string) => {
    logger.error("[transfer] falha", { requestId, organizationId: orgId, detalhe });
    return fail("internal_error", t(mensagem), 500, { requestId });
  };
  const admin = isServiceRoleConfigured() ? createAdminClient() : null;
  let papelDoDestino: Role | null = null;
  if (admin) {
    const { data: member, error: memberErr } = await admin
      .from("user_organizations")
      .select("role")
      .eq("organization_id", orgId)
      .eq("user_id", input.to_user_id)
      .is("revoked_at", null)
      .maybeSingle();
    if (memberErr) {
      return erro500("Não foi possível transferir a conversa.", memberErr.message);
    }
    if (!member || member.role === "viewer") {
      return fail("unprocessable_entity", t("Destino não é um atendente desta organização."), 422, {
        requestId,
      });
    }

    papelDoDestino = member.role as Role;
  }

  // REGRA B do dono (RF-15, #67, T5c-2): o `agent` não passa conversa para quem é de FORA do setor dela. `manager` e
  // `admin` passam para qualquer um e nem chegam a ler os setores. FALHA FECHADA: se o `agent` não consegue ser decidido
  // (conversa, interruptor ou setores ilegíveis), a conversa NÃO é transferida. A leitura da conversa é inline, com o
  // client de sessão criado aqui (`tests/unit/visibilidade-varredura.test.ts` só aceita esse); a trava no banco é da T4b.
  // Sem a chave de serviço o papel do destino é desconhecido: a regra segue valendo, e conversa com setor dá 500.
  if (!roleAtLeast(authz.org.role, "manager")) {
    // Vale para QUALQUER destino: o `agent` só transfere conversa que ele enxerga.
    const { data: conv, error: convErr } = await supabase
      .from("conversations")
      .select("department_id")
      .eq("organization_id", orgId)
      .eq("id", id)
      .maybeSingle();
    const erroDoSetor = (detalhe: string) => erro500("Não foi possível verificar o setor da conversa.", detalhe);
    if (convErr) return erroDoSetor(convErr.message);
    // A RLS devolve vazio para a conversa que o `agent` não enxerga: não há o que transferir.
    if (!conv) return fail("not_found", t("Conversa não encontrada."), 404, { requestId });
    const setorDaConversa = (conv as { department_id: string | null }).department_id;

    // Destino `manager`/`admin` recebe de qualquer setor (dono, 2026-12-02): não há setores a ler.
    if (!(papelDoDestino && roleAtLeast(papelDoDestino, "manager"))) {
      let setorLigado = false;
      let setoresDoDestino: readonly string[] = [];
      try {
        // Sem setor na conversa não há "fora do setor": nada mais a ler.
        if (setorDaConversa !== null) {
          // Falha fechada também sem a chave de serviço: não há como ler o interruptor nem os setores do destino.
          if (!admin || !papelDoDestino) return erroDoSetor("sem SUPABASE_SERVICE_ROLE_KEY");
          const contexto = await carregarContexto(admin, orgId);
          setorLigado = contexto.setorLigado;
          if (setorLigado) {
            const ator = (await carregarAtores(admin, orgId, [input.to_user_id], contexto)).get(input.to_user_id);
            setoresDoDestino = ator?.tipo === "usuario" ? ator.setores : [];
          }
        }
      } catch (err) {
        return erroDoSetor(err instanceof Error ? err.message : String(err));
      }

      const decisao = decidirTransferenciaEntreSetores({
        papel: authz.org.role,
        setorLigado,
        setorDaConversa,
        setoresDoDestino,
        papelDoDestino: papelDoDestino ?? "viewer",
      });
      if (!decisao.permitida) {
        return fail("forbidden_role", t("Só gerente ou administrador passa a conversa para fora do setor."), 403, {
          requestId,
        });
      }
    }
  }

  // Acesso por unidade ligado (spec 263, decisão do dono: recusar): o gerente de OUTRA unidade não enxerga a conversa
  // que receberia, e ela some para ele. Quem transfere é avisado em vez de perder a conversa em silêncio. Falha fechada.
  if (admin && papelDoDestino && roleAtLeast(papelDoDestino, "manager") && papelDoDestino !== "admin") {
    try {
      const contexto = await carregarContexto(admin, orgId);
      if (contexto.unidadesLigado === true) {
        const { data: alvo, error: alvoErr } = await supabase
          .from("conversations")
          .select("department_id")
          .eq("organization_id", orgId)
          .eq("id", id)
          .maybeSingle();
        if (alvoErr) throw new Error(alvoErr.message);
        if (!alvo) return fail("not_found", t("Conversa não encontrada."), 404, { requestId });
        const ator = (await carregarAtores(admin, orgId, [input.to_user_id], contexto)).get(input.to_user_id);
        const departmentId = (alvo as { department_id: string | null }).department_id;
        if (!ator || !podeVerConversa(ator, contexto, { assignedToUserId: input.to_user_id, departmentId })) {
          return fail(
            "unprocessable_entity",
            t("Esse gerente não tem acesso à unidade desta conversa. Escolha quem a enxerga ou peça ao administrador para liberar a unidade."),
            422,
            { requestId },
          );
        }
      }
    } catch (err) {
      return erro500("Não foi possível verificar o alcance do destino.", err instanceof Error ? err.message : String(err));
    }
  }

  const { data, error } = await supabase.rpc("fn_conversation_assign", {
    p_organization_id: orgId,
    p_conversation_id: id,
    p_to_user_id: input.to_user_id,
    p_reason: "transfer",
    // Imediata (G1-06d): sem optimistic lock — reatribui qualquer que seja o dono atual.
    p_enforce_expected: false,
  });

  if (error) {
    return erro500("Não foi possível transferir a conversa.", error.message);
  }
  const row = data?.[0];
  if (!row) {
    return fail("not_found", t("Conversa não encontrada."), 404, { requestId });
  }

  const conv = row as unknown as Conversation;

  await audit({
    action: "conversation.transferred",
    actorUserId: user.id,
    organizationId: conv.organization_id,
    resourceType: "conversation",
    resourceId: conv.id,
    requestId,
    metadata: {
      to_user_id: input.to_user_id,
      ...(input.reason ? { note: input.reason } : {}),
    },
  });

  // Notificação ao destino (G1-06d): evento no bus; worker/Realtime consome.
  await supabase
    .rpc("emit_event", {
      p_event_type: "conversation.transferred",
      p_entity_kind: "conversation",
      p_entity_id: conv.id,
      p_payload: { assigned_to_user_id: input.to_user_id, transferred_by: user.id },
      p_metadata: { request_id: requestId },
      p_organization_id: conv.organization_id,
    })
    .then(({ error: emitErr }) => {
      if (emitErr) console.error("[conversation.transfer] emit_event failed", emitErr.message);
    });

  // O motivo que a pessoa escreveu ao transferir chega à TELA por aqui. Antes ele
  // ia só para `metadata` do audit log, cuja policy exige `admin` — ou seja,
  // sumia justamente para quem vai continuar o atendimento. O `reason` da
  // atividade é coberto pela cascata de anonimização da LGPD, que é o que
  // permite texto escrito por humano sobre um cliente morar ali.
  await registrarTrocaDeComando({
    supabase,
    organizationId: conv.organization_id,
    conversationId: conv.id,
    contactId: conv.contact_id,
    tipo: "conversation_transferred",
    actor: { type: "user", id: user.id, role: authz.org.role },
    // Canônico em português: quem traduz é a LEITURA (`t(item.reason)`). Ver o
    // bloco "vocabulario de dominio persistido" em `lib/i18n/dicionario.ts`.
    motivo: input.reason?.trim()
      ? `Transferiu a conversa: ${input.reason.trim()}`
      : "Transferiu a conversa para outro atendente",
    payload: { to_user_id: input.to_user_id },
  });

  return ok(conv, { requestId });
}
