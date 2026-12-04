import { createHash, randomBytes } from "node:crypto";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";

import { credenciaisSupabaseDeTeste } from "../../scripts/lib/env-de-teste";

/**
 * O TOKEN DO MCP SÓ ALCANÇA O SEU SETOR — a prova contra Postgres e PostgREST de verdade (PRD-01 / #67, T3.6, T3, CA-1 e CA-2).
 *
 * ## Por que esta spec existe, e por que os testes de unidade não bastam
 *
 * Os testes de `lib/mcp/tools/*.alcance.test.ts` provam a ORDEM e o CORPO das chamadas, mas com cliente falso e handler
 * simulado: não provam que o `.or(department_id.is.null,department_id.in.(...))` é uma sintaxe que o PostgREST aceita, nem
 * que a consulta devolve só o que o token alcança, nem as leituras da regra B (`user_organizations` com `.in` e `.is`,
 * `department_members`). `test:db` não tem PostgREST (sobe só o Postgres). Esta spec fecha a lacuna: chama `/api/mcp`
 * como um cliente externo, com o Bearer de um token REAL, contra o Supabase local do job `e2e`.
 *
 * ## ⚠️ ORGANIZAÇÃO PRÓPRIA
 *
 * Ligar o isolamento por setor muda o que TODO o resto da organização enxerga. Por isso a spec cria a sua organização, os
 * seus usuários, setores e conversas, e a apaga no fim: a organização compartilhada de E2E não é tocada, e o isolamento só
 * fica ligado aqui.
 *
 * ## ⚠️ O QUE UM PASSE VAZIO PARECERIA
 *
 * Um token que não vê NADA também "não vê a conversa do outro setor". Por isso cada negativa tem o seu controle positivo no
 * mesmo teste (o token VÊ a do seu setor e a sem setor), e "fora do alcance" é comparado com o erro de um id que NÃO existe:
 * têm de ser idênticos, para o token não descobrir pelo erro que a conversa existe em outro setor.
 *
 * Escritas fora do alcance são provadas pelo BANCO: um retrato da linha antes e depois, igual.
 */
const APP_URL = `http://localhost:${process.env.E2E_PORT ?? "3001"}`;
const SUFIXO = `${Date.now()}`;
const SENHA = "Teste!Senha-E2E-2026";
const INEXISTENTE = "c0ffee00-0000-4000-8000-000000000000";

interface Chamada {
  ok: boolean;
  dados: Record<string, unknown>;
  erro: string;
}

let admin: SupabaseClient;
let orgId = "";
const usuarios: string[] = [];
let setorA = "";
let setorB = "";
let usuarioDoSetorA = "";
let usuarioDoSetorB = "";
let adminDaOrg = "";
const conversas = { a: "", b: "", s: "" };
const tokens = { a: "", vazio: "", org: "" };

async function criarUsuario(nome: string): Promise<string> {
  const { data, error } = await admin.auth.admin.createUser({
    email: `mcp-setor-${nome}-${SUFIXO}@descartavel.test`,
    password: SENHA,
    email_confirm: true,
    user_metadata: { full_name: `MCP setor ${nome}` },
  });
  if (error || !data?.user) throw new Error(`criar usuário ${nome}: ${error?.message}`);
  usuarios.push(data.user.id);
  return data.user.id;
}

async function emitirToken(nome: string, escopo: "organization" | "departments", setores: string[]): Promise<string> {
  const prefixo = `dsk_e2es_${randomBytes(3).toString("hex")}`;
  const texto = `${prefixo}_${randomBytes(32).toString("base64url")}`;
  const hash = createHash("sha256").update(texto).digest();
  // Pela MESMA função que o servidor usa na rota de tokens (T5): token e vínculos numa transação.
  const { error } = await admin.rpc("fn_criar_api_token", {
    p_organization_id: orgId,
    p_created_by: adminDaOrg,
    p_name: `e2e-mcp-setor-${nome}`,
    p_prefix: prefixo,
    p_token_hash: `\\x${hash.toString("hex")}`,
    p_scopes: ["mcp:read", "mcp:write", "role:agent"],
    p_expires_at: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
    p_department_scope: escopo,
    p_department_ids: setores,
  });
  if (error) throw new Error(`emitir token ${nome}: ${error.message}`);
  return texto;
}

/** Chama uma ferramenta pelo MCP como um cliente externo faria. Erro de ferramenta NÃO lança: devolve `erro`. */
async function chama(bearer: string, tool: string, args: Record<string, unknown>): Promise<Chamada> {
  const res = await fetch(`${APP_URL}/api/mcp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${bearer}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: Math.floor(Math.random() * 1e6), method: "tools/call", params: { name: tool, arguments: args } }),
  });
  const texto = await res.text();
  if (!res.ok) throw new Error(`MCP ${tool} → HTTP ${res.status}: ${texto.slice(0, 400)}`);
  // JSON puro OU SSE conforme o Accept negociado: procurar a linha `data:` funciona nos dois.
  const linha = texto.split("\n").find((l) => l.startsWith("data:"));
  const json = JSON.parse(linha ? linha.slice(5).trim() : texto);
  if (json.error) throw new Error(`MCP ${tool} → ${JSON.stringify(json.error)}`);
  const conteudo: string = json.result?.content?.[0]?.text ?? "";
  if (json.result?.isError) return { ok: false, dados: {}, erro: conteudo };
  return { ok: true, dados: conteudo ? (JSON.parse(conteudo) as Record<string, unknown>) : {}, erro: "" };
}

async function ligarIsolamento(ligado: boolean): Promise<void> {
  const { error } = await admin
    .from("organizations")
    .update({ settings: { department_isolation: { enabled: ligado } } } as never)
    .eq("id", orgId);
  if (error) throw new Error(`isolamento ${ligado}: ${error.message}`);
}

const COLUNAS_DO_RETRATO = "status, assigned_to_user_id, bot_silenced_until, tags, last_handoff_at, service_revision";
async function retrato(conversationId: string): Promise<string> {
  const { data, error } = await admin.from("conversations").select(COLUNAS_DO_RETRATO).eq("id", conversationId).single();
  if (error) throw new Error(`retrato ${conversationId}: ${error.message}`);
  return JSON.stringify(data);
}

async function mensagensDe(conversationId: string): Promise<number> {
  const { count, error } = await admin.from("messages").select("id", { count: "exact", head: true }).eq("conversation_id", conversationId);
  if (error) throw new Error(`mensagens ${conversationId}: ${error.message}`);
  return count ?? 0;
}

const idsDaLista = (c: Chamada): string[] => ((c.dados.conversations as Array<{ id: string }>) ?? []).map((x) => x.id).sort();

test.describe("o token do MCP só alcança o seu setor", () => {
  test.describe.configure({ mode: "serial", timeout: 120_000 });

  test.beforeAll(async () => {
    const c = credenciaisSupabaseDeTeste();
    admin = createClient(c.url, c.serviceRole, { auth: { persistSession: false } });

    const { data: org, error: eOrg } = await admin
      .from("organizations")
      .insert({
        slug: `e2e-mcp-setor-${SUFIXO}`,
        display_name: "E2E MCP por setor",
        legal_name: "E2E MCP por setor",
        timezone: "America/Sao_Paulo",
        locale: "pt-BR",
        onboarded_at: new Date().toISOString(),
        settings: { department_isolation: { enabled: true } },
      } as never)
      .select("id")
      .single();
    if (eOrg || !org) throw new Error(`criar organização: ${eOrg?.message}`);
    orgId = (org as { id: string }).id;

    adminDaOrg = await criarUsuario("admin");
    usuarioDoSetorA = await criarUsuario("setor-a");
    usuarioDoSetorB = await criarUsuario("setor-b");
    const { error: eMembros } = await admin.from("user_organizations").insert([
      { user_id: adminDaOrg, organization_id: orgId, role: "admin", accepted_at: new Date().toISOString() },
      { user_id: usuarioDoSetorA, organization_id: orgId, role: "agent", accepted_at: new Date().toISOString() },
      { user_id: usuarioDoSetorB, organization_id: orgId, role: "agent", accepted_at: new Date().toISOString() },
    ] as never);
    if (eMembros) throw new Error(`criar membros: ${eMembros.message}`);

    const { data: setores, error: eSetores } = await admin
      .from("departments")
      .insert([
        { organization_id: orgId, name: "Setor A" },
        { organization_id: orgId, name: "Setor B" },
      ] as never)
      .select("id, name");
    if (eSetores || !setores) throw new Error(`criar setores: ${eSetores?.message}`);
    setorA = (setores as Array<{ id: string; name: string }>).find((s) => s.name === "Setor A")!.id;
    setorB = (setores as Array<{ id: string; name: string }>).find((s) => s.name === "Setor B")!.id;
    const { error: eVinculos } = await admin.from("department_members").insert([
      { organization_id: orgId, department_id: setorA, user_id: usuarioDoSetorA },
      { organization_id: orgId, department_id: setorB, user_id: usuarioDoSetorB },
    ] as never);
    if (eVinculos) throw new Error(`vincular operadores: ${eVinculos.message}`);

    const { data: sessao, error: eSessao } = await admin
      .from("channel_sessions")
      .insert({
        organization_id: orgId,
        waha_session_name: `e2e-mcp-setor-${SUFIXO}`,
        webhook_secret_encrypted: "\\x00",
        status: "WORKING",
      } as never)
      .select("id")
      .single();
    if (eSessao || !sessao) throw new Error(`criar canal: ${eSessao?.message}`);
    const sessaoId = (sessao as { id: string }).id;

    // Todas aguardando uma pessoa (silêncio infinito): é o que as põe na FILA, nas duas formas de organização.
    const agora = new Date().toISOString();
    for (const [chave, nome, setor] of [
      ["a", "Cliente do Setor A", setorA],
      ["b", "Cliente do Setor B", setorB],
      ["s", "Cliente sem setor", null],
    ] as const) {
      const { data: contato, error: eContato } = await admin
        .from("contacts")
        .insert({ organization_id: orgId, display_name: nome })
        .select("id")
        .single();
      if (eContato || !contato) throw new Error(`criar contato ${nome}: ${eContato?.message}`);
      const { data: conversa, error: eConversa } = await admin
        .from("conversations")
        .insert({
          organization_id: orgId,
          contact_id: (contato as { id: string }).id,
          channel_session_id: sessaoId,
          department_id: setor,
          status: "open",
          assigned_to_user_id: null,
          bot_silenced_until: "infinity",
          last_inbound_at: agora,
          last_message_at: agora,
          last_message_preview: "mensagem de teste",
        } as never)
        .select("id")
        .single();
      if (eConversa || !conversa) throw new Error(`criar conversa ${nome}: ${eConversa?.message}`);
      conversas[chave] = (conversa as { id: string }).id;
    }

    tokens.a = await emitirToken("a", "departments", [setorA]);
    tokens.vazio = await emitirToken("vazio", "departments", []);
    tokens.org = await emitirToken("org", "organization", []);
  });

  test.afterAll(async () => {
    if (!admin) return;
    // Apagar a organização leva setores, conversas, tokens e vínculos (cascata); os usuários de autenticação ficam à parte.
    if (orgId) await admin.from("organizations").delete().eq("id", orgId);
    for (const id of usuarios) await admin.auth.admin.deleteUser(id);
  });

  test("CA-1 · listar: o token do setor A vê a do A e a sem setor, e NÃO a do B; lista vazia vê só a sem setor; empresa inteira vê tudo", async () => {
    const a = await chama(tokens.a, "crm_list_conversations", { limit: 50 });
    expect(a.ok, a.erro).toBe(true);
    expect(idsDaLista(a)).toEqual([conversas.a, conversas.s].sort());

    const vazio = await chama(tokens.vazio, "crm_list_conversations", { limit: 50 });
    expect(idsDaLista(vazio)).toEqual([conversas.s]);

    const todas = await chama(tokens.org, "crm_list_conversations", { limit: 50 });
    expect(idsDaLista(todas)).toEqual([conversas.a, conversas.b, conversas.s].sort());
  });

  test("CA-1 · a página não fica curta: com `limit` 1 o token restrito ainda recebe uma conversa do seu alcance", async () => {
    // Com filtro DEPOIS da página, `limit: 1` poderia devolver só a conversa do B (a mais recente) e depois descartá-la.
    for (const bearer of [tokens.a, tokens.vazio]) {
      const pagina = await chama(bearer, "crm_list_conversations", { limit: 1 });
      expect(pagina.ok, pagina.erro).toBe(true);
      const ids = idsDaLista(pagina);
      expect(ids).toHaveLength(1);
      expect(ids[0]).not.toBe(conversas.b);
    }
  });

  test("CA-1 · abrir e ler o histórico: a do A abre; a do B responde IGUAL a um id que não existe", async () => {
    const abre = await chama(tokens.a, "crm_get_conversation", { conversation_id: conversas.a });
    expect(abre.ok, abre.erro).toBe(true);
    expect(abre.dados.id).toBe(conversas.a);
    expect((await chama(tokens.a, "crm_get_conversation", { conversation_id: conversas.s })).ok).toBe(true);

    const fora = await chama(tokens.a, "crm_get_conversation", { conversation_id: conversas.b });
    const inexistente = await chama(tokens.a, "crm_get_conversation", { conversation_id: INEXISTENTE });
    expect(fora.ok).toBe(false);
    expect(fora.erro).toBe(inexistente.erro);

    const historicoA = await chama(tokens.a, "crm_get_conversation_history", { conversation_id: conversas.a, limit: 20 });
    expect(historicoA.ok, historicoA.erro).toBe(true);
    const historicoFora = await chama(tokens.a, "crm_get_conversation_history", { conversation_id: conversas.b, limit: 20 });
    const historicoInexistente = await chama(tokens.a, "crm_get_conversation_history", { conversation_id: INEXISTENTE, limit: 20 });
    expect(historicoFora.ok).toBe(false);
    expect(historicoFora.erro).toBe(historicoInexistente.erro);

    // O token de empresa inteira abre a do B.
    expect((await chama(tokens.org, "crm_get_conversation", { conversation_id: conversas.b })).ok).toBe(true);
  });

  test("CA-1 · a fila: tamanho e espera contam só o alcance; o agregado de equipe não é filtrado", async () => {
    const todas = await chama(tokens.org, "crm_get_queue_status", {});
    const a = await chama(tokens.a, "crm_get_queue_status", {});
    const vazio = await chama(tokens.vazio, "crm_get_queue_status", {});
    expect(todas.ok, todas.erro).toBe(true);
    expect(todas.dados.queue_size).toBe(3);
    expect(a.dados.queue_size).toBe(2);
    expect(vazio.dados.queue_size).toBe(1);
    expect(a.dados.online_eligible_count).toBe(todas.dados.online_eligible_count);
  });

  test("CA-2 · escrever fora do alcance responde como inexistente e NADA muda no banco", async () => {
    const antes = await retrato(conversas.b);
    const mensagensAntes = await mensagensDe(conversas.b);
    const bearer = tokens.a;

    const casos: Array<[string, Record<string, unknown>, Record<string, unknown>]> = [
      ["crm_assign_conversation", { conversation_id: conversas.b, to_user_id: usuarioDoSetorB, reason: "transfer" }, { conversation_id: INEXISTENTE, to_user_id: usuarioDoSetorB, reason: "transfer" }],
      ["crm_request_human_handoff", { conversation_id: conversas.b, reason: "teste" }, { conversation_id: INEXISTENTE, reason: "teste" }],
      ["crm_resume_ai_attendance", { conversation_id: conversas.b }, { conversation_id: INEXISTENTE }],
      ["crm_send_whatsapp_message", { conversation_id: conversas.b, body: "oi", type: "text" }, { conversation_id: INEXISTENTE, body: "oi", type: "text" }],
      ["crm_manage_tags", { target_kind: "conversation", target_id: conversas.b, add: ["vip"] }, { target_kind: "conversation", target_id: INEXISTENTE, add: ["vip"] }],
    ];
    for (const [ferramenta, fora, inexistente] of casos) {
      const r = await chama(bearer, ferramenta, fora);
      const i = await chama(bearer, ferramenta, inexistente);
      expect(r.ok, `${ferramenta} fora do alcance deveria recusar`).toBe(false);
      expect(r.erro, `${ferramenta}: o erro de fora do alcance deve ser idêntico ao do inexistente`).toBe(i.erro);
    }

    expect(await retrato(conversas.b)).toBe(antes);
    expect(await mensagensDe(conversas.b)).toBe(mensagensAntes);
  });

  test("CA-2 · controle positivo: no seu alcance o token escreve (atribui e etiqueta a do setor A)", async () => {
    const etiqueta = await chama(tokens.a, "crm_manage_tags", { target_kind: "conversation", target_id: conversas.a, add: ["vip"] });
    expect(etiqueta.ok, etiqueta.erro).toBe(true);
    const { data } = await admin.from("conversations").select("tags").eq("id", conversas.a).single();
    expect((data as { tags: string[] }).tags).toContain("vip");

    // Atribuir a quem é do MESMO setor passa na regra B.
    const atribui = await chama(tokens.a, "crm_assign_conversation", { conversation_id: conversas.a, to_user_id: usuarioDoSetorA, reason: "transfer" });
    expect(atribui.ok, atribui.erro).toBe(true);
    const { data: depois } = await admin.from("conversations").select("assigned_to_user_id").eq("id", conversas.a).single();
    expect((depois as { assigned_to_user_id: string }).assigned_to_user_id).toBe(usuarioDoSetorA);
  });

  test("regra B · token `agent` não passa a conversa de um setor a quem é de OUTRO setor; o de empresa inteira também não", async () => {
    // A conversa A está com o operador do A (teste anterior); devolver à fila e tentar passar ao operador do B.
    await admin.from("conversations").update({ assigned_to_user_id: null } as never).eq("id", conversas.a);
    const antes = await retrato(conversas.a);
    for (const bearer of [tokens.a, tokens.org]) {
      const r = await chama(bearer, "crm_assign_conversation", { conversation_id: conversas.a, to_user_id: usuarioDoSetorB, reason: "transfer" });
      expect(r.ok).toBe(false);
      expect(r.erro).toMatch(/forbidden_role/);
    }
    expect(await retrato(conversas.a)).toBe(antes);
  });

  test("RF-6 · com o isolamento DESLIGADO o token do setor A vê e abre a do B, como hoje", async () => {
    await ligarIsolamento(false);
    try {
      const lista = await chama(tokens.a, "crm_list_conversations", { limit: 50 });
      expect(idsDaLista(lista)).toEqual([conversas.a, conversas.b, conversas.s].sort());
      expect((await chama(tokens.a, "crm_get_conversation", { conversation_id: conversas.b })).ok).toBe(true);
      // E a regra B também deixa de valer.
      await admin.from("conversations").update({ assigned_to_user_id: null } as never).eq("id", conversas.a);
      const r = await chama(tokens.a, "crm_assign_conversation", { conversation_id: conversas.a, to_user_id: usuarioDoSetorB, reason: "transfer" });
      expect(r.ok, r.erro).toBe(true);
    } finally {
      await ligarIsolamento(true);
    }
  });
});
