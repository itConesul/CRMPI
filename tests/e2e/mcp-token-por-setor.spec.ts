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

async function emitirToken(
  nome: string,
  escopo: "organization" | "departments",
  setores: string[],
  papel: "agent" | "ai_operator" = "agent",
): Promise<string> {
  const prefixo = `dsk_e2es_${randomBytes(3).toString("hex")}`;
  const texto = `${prefixo}_${randomBytes(32).toString("base64url")}`;
  const hash = createHash("sha256").update(texto).digest();
  const validade = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  if (papel === "ai_operator") {
    // `role:ai_operator` NÃO é escopo de token de pessoa (P1c: lista fechada em `lib/mcp/escopos.ts`), então a função recusa.
    // Este caso precisa do papel do agente publicado por HTTP, e a linha é gravada direto, como o servidor faria.
    const { data, error } = await admin
      .from("api_tokens")
      .insert({
        organization_id: orgId,
        created_by: adminDaOrg,
        name: `e2e-mcp-setor-${nome}`,
        prefix: prefixo,
        token_hash: `\\x${hash.toString("hex")}`,
        scopes: ["mcp:read", "mcp:write", "role:ai_operator"],
        expires_at: validade,
        department_scope: escopo,
      })
      .select("id")
      .single();
    if (error || !data) throw new Error(`emitir token ${nome}: ${error?.message}`);
    if (setores.length > 0) {
      const { error: vErr } = await admin
        .from("api_token_departments")
        .insert(setores.map((d) => ({ organization_id: orgId, api_token_id: data.id, department_id: d })));
      if (vErr) throw new Error(`vincular setores do token ${nome}: ${vErr.message}`);
    }
    return texto;
  }
  // Pela MESMA função que o servidor usa na rota de tokens (T5): token e vínculos numa transação.
  const { error } = await admin.rpc("fn_criar_api_token", {
    p_organization_id: orgId,
    p_created_by: adminDaOrg,
    p_name: `e2e-mcp-setor-${nome}`,
    p_prefix: prefixo,
    p_token_hash: `\\x${hash.toString("hex")}`,
    p_scopes: ["mcp:read", "mcp:write", `role:${papel}`],
    p_expires_at: validade,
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

  /**
   * T4: o que está LIGADO a uma conversa segue a conversa. Fica no mesmo `describe` serial porque reusa a organização, os
   * setores e as conversas, e roda depois do RF-6, que devolve o isolamento ligado.
   */
  test.describe("T4 · o que está ligado à conversa", () => {
    const contatos = { a: "", b: "", s: "" };
    const compromissos = { a: "", b: "", s: "" };
    const casos = { a: "", b: "" };
    const retornos = { fora: "", a: "", semConversa: "", doContatoB: "" };
    const negocios = { a: "", b: "" };
    const horario = { fora: "", a: "", semConversa: "", doContatoB: "" };
    let operadorA = "";

    const daqui = (horas: number) => new Date(Date.now() + horas * 60 * 60 * 1000).toISOString();

    async function inserir(tabela: string, linha: Record<string, unknown>): Promise<string> {
      const { data, error } = await admin.from(tabela).insert(linha as never).select("id").single();
      if (error || !data) throw new Error(`criar em ${tabela}: ${error?.message}`);
      return (data as { id: string }).id;
    }

    const ids = (c: Chamada, campo: string): string[] => ((c.dados[campo] as Array<{ id: string }>) ?? []).map((x) => x.id);

    test.beforeAll(async () => {
      operadorA = await emitirToken("operador-a", "departments", [setorA], "ai_operator");

      for (const chave of ["a", "b", "s"] as const) {
        const { data, error } = await admin.from("conversations").select("contact_id").eq("id", conversas[chave]).single();
        if (error) throw new Error(`contato da conversa ${chave}: ${error.message}`);
        contatos[chave] = (data as { contact_id: string }).contact_id;
      }

      // O do B é o MAIS CEDO: se a lista cortasse antes de filtrar, o `limit` pequeno devolveria página curta.
      for (const [chave, horas] of [["b", 24], ["a", 48], ["s", 72]] as const) {
        compromissos[chave] = await inserir("calendar_appointments", {
          organization_id: orgId,
          title: `Compromisso ${chave}`,
          starts_at: daqui(horas),
          ends_at: daqui(horas + 1),
          contact_id: contatos[chave],
          conversation_id: chave === "s" ? null : conversas[chave],
          owner_user_id: adminDaOrg,
        });
      }

      for (const chave of ["a", "b"] as const) {
        casos[chave] = await inserir("agent_cases", {
          organization_id: orgId,
          conversation_id: conversas[chave],
          title: `Caso ${chave}`,
          summary: "resumo de teste",
          blocker: "bloqueio de teste",
        });
        const { error } = await admin.from("conversations").update({ tags: [`so-${chave}`] } as never).eq("id", conversas[chave]);
        if (error) throw new Error(`etiquetar ${chave}: ${error.message}`);
      }

      for (const [chave, contato, conversa, horas] of [
        ["fora", "a", "b", 24],
        ["a", "a", "a", 48],
        ["semConversa", "a", null, 72],
        ["doContatoB", "b", "b", 24],
      ] as const) {
        horario[chave] = daqui(horas);
        retornos[chave] = await inserir("cron_jobs", {
          organization_id: orgId,
          contact_id: contatos[contato],
          kind: "at",
          job_kind: "followup_turn",
          next_run_at: horario[chave],
          payload: { reason: `retorno ${chave}`, promise: "voltar", ...(conversa ? { conversation_id: conversas[conversa] } : {}) },
        });
      }

      const { data: funil, error: eFunil } = await admin
        .from("crm_pipelines")
        .select("id")
        .eq("organization_id", orgId)
        .eq("is_default", true)
        .single();
      if (eFunil || !funil) throw new Error(`funil padrão: ${eFunil?.message}`);
      const funilId = (funil as { id: string }).id;
      const { data: etapas, error: eEtapas } = await admin
        .from("crm_stages")
        .select("id")
        .eq("organization_id", orgId)
        .eq("pipeline_id", funilId)
        .eq("is_won", false)
        .eq("is_lost", false)
        .order("position")
        .limit(1);
      const etapaId = (etapas as Array<{ id: string }> | null)?.[0]?.id;
      if (eEtapas || !etapaId) throw new Error(`etapa aberta: ${eEtapas?.message}`);
      for (const chave of ["a", "b"] as const) {
        negocios[chave] = await inserir("crm_leads", {
          organization_id: orgId,
          pipeline_id: funilId,
          stage_id: etapaId,
          contact_id: contatos[chave],
          title: `Negócio ${chave}`,
          last_activity_at: daqui(-24 * 30),
        });
      }
    });

    test("compromissos: as duas consultas juntas trazem o do setor e o sem conversa, sem página curta", async () => {
      const a = await chama(tokens.a, "crm_list_appointments", { owner_user_id: adminDaOrg, limite: 2 });
      expect(a.ok, a.erro).toBe(true);
      expect(ids(a, "compromissos")).toEqual([compromissos.a, compromissos.s]);

      const vazio = await chama(tokens.vazio, "crm_list_appointments", { owner_user_id: adminDaOrg, limite: 2 });
      expect(ids(vazio, "compromissos")).toEqual([compromissos.s]);

      const todas = await chama(tokens.org, "crm_list_appointments", { owner_user_id: adminDaOrg });
      expect(ids(todas, "compromissos")).toEqual([compromissos.b, compromissos.a, compromissos.s]);
    });

    test("compromissos: escrever no de outro setor responde como inexistente e nada muda", async () => {
      const ler = async () => {
        const { data } = await admin.from("calendar_appointments").select("status, starts_at, revision").eq("id", compromissos.b).single();
        return JSON.stringify(data);
      };
      const antes = await ler();
      for (const [ferramenta, extra] of [
        ["crm_cancel_appointment", { reason: "teste de alcance" }],
        ["crm_reschedule_appointment", { new_starts_at: daqui(96) }],
        ["crm_confirm_appointment", {}],
      ] as const) {
        const fora = await chama(operadorA, ferramenta, { appointment_id: compromissos.b, ...extra });
        const inexistente = await chama(operadorA, ferramenta, { appointment_id: INEXISTENTE, ...extra });
        expect(fora.ok, fora.erro).toBe(true);
        expect(fora.dados, ferramenta).toEqual(inexistente.dados);
        expect(fora.dados.motivo, ferramenta).toBe("not_found");
      }
      expect(await ler()).toBe(antes);
    });

    test("retornos: o `or` sobre `payload->>conversation_id` filtra de verdade", async () => {
      const lista = async (bearer: string) => {
        const r = await chama(bearer, "crm_list_followups", { contact_id: contatos.a });
        expect(r.ok, r.erro).toBe(true);
        return ids(r, "retornos").sort();
      };
      expect(await lista(tokens.a)).toEqual([retornos.a, retornos.semConversa].sort());
      expect(await lista(tokens.vazio)).toEqual([retornos.semConversa]);
      expect(await lista(tokens.org)).toEqual([retornos.fora, retornos.a, retornos.semConversa].sort());
    });

    test("retornos: cancelar o de outro setor responde como inexistente e ele segue agendado", async () => {
      const fora = await chama(operadorA, "crm_cancel_followup", { followup_id: retornos.fora, reason: "teste" });
      const inexistente = await chama(operadorA, "crm_cancel_followup", { followup_id: INEXISTENTE, reason: "teste" });
      expect(fora.ok, fora.erro).toBe(true);
      expect(fora.dados).toEqual(inexistente.dados);
      const { data } = await admin.from("cron_jobs").select("enabled, cancelled_at").eq("id", retornos.fora).single();
      expect(data).toEqual({ enabled: true, cancelled_at: null });
    });

    test("casos: lista, contagem, leitura e nota respeitam o setor da conversa", async () => {
      const lista = await chama(tokens.a, "crm_list_human_cases", {});
      expect(lista.ok, lista.erro).toBe(true);
      expect(ids(lista, "cases")).toEqual([casos.a]);
      expect(lista.dados.open_count).toBe(1);
      expect((await chama(tokens.org, "crm_list_human_cases", {})).dados.open_count).toBe(2);

      expect((await chama(tokens.a, "crm_get_human_case", { case_id: casos.a })).ok).toBe(true);
      for (const [ferramenta, extra] of [
        ["crm_get_human_case", {}],
        ["crm_add_case_note", { note: "não deveria entrar" }],
      ] as const) {
        const fora = await chama(tokens.a, ferramenta, { case_id: casos.b, ...extra });
        const inexistente = await chama(tokens.a, ferramenta, { case_id: INEXISTENTE, ...extra });
        expect(fora.ok, ferramenta).toBe(false);
        expect(fora.erro, ferramenta).toBe(inexistente.erro);
      }
      const { count } = await admin.from("agent_case_events").select("id", { count: "exact", head: true }).eq("case_id", casos.b);
      expect(count).toBe(0);
    });

    test("marcadores: o que só existe em conversa de outro setor não aparece", async () => {
      const nomes = async (bearer: string) => {
        const r = await chama(bearer, "crm_list_tags", {});
        expect(r.ok, r.erro).toBe(true);
        return (r.dados.marcadores as Array<{ marcador: string; conversas: number }>).filter((m) => m.conversas > 0).map((m) => m.marcador);
      };
      expect(await nomes(tokens.a)).toContain("so-a");
      expect(await nomes(tokens.a)).not.toContain("so-b");
      expect(await nomes(tokens.org)).toContain("so-b");
    });

    test("radar: o negócio aparece, mas conversa, retorno e compromisso de outro setor não saem", async () => {
      type Item = { id: string; conversation_id: string | null; next_followup_at: string | null; agenda?: { appointment_id: string | null } };
      const radar = async (bearer: string) => {
        const r = await chama(bearer, "crm_list_at_risk_leads", {});
        expect(r.ok, r.erro).toBe(true);
        const itens = r.dados.items as Item[];
        return { a: itens.find((i) => i.id === negocios.a)!, b: itens.find((i) => i.id === negocios.b)! };
      };
      const instante = (v: string | null) => (v === null ? null : new Date(v).getTime());

      const restrito = await radar(tokens.a);
      // Controle positivo: no seu setor sai tudo, e o retorno devolvido é o visível mais próximo, não o mais próximo de todos.
      expect(restrito.a.conversation_id).toBe(conversas.a);
      expect(instante(restrito.a.next_followup_at)).toBe(instante(horario.a));
      expect(restrito.a.agenda?.appointment_id).toBe(compromissos.a);
      expect(restrito.b.conversation_id).toBeNull();
      expect(restrito.b.next_followup_at).toBeNull();
      expect(restrito.b.agenda?.appointment_id).toBeNull();

      const todas = await radar(tokens.org);
      expect(instante(todas.a.next_followup_at)).toBe(instante(horario.fora));
      expect(instante(todas.b.next_followup_at)).toBe(instante(horario.doContatoB));
      expect(todas.b.agenda?.appointment_id).toBe(compromissos.b);
    });
  });
});
