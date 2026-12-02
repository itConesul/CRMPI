/**
 * E2E — O PUSH DE MENSAGEM RECEBIDA SÓ CHEGA A QUEM PODE VER A CONVERSA (#120, #154; CA-6 da spec).
 *
 * O que este arquivo prova, e o que NÃO prova:
 *  - Prova o que o SERVIDOR pediu ao serviço de push. Um serviço de push de mentira (HTTPS de verdade,
 *    certificado autoassinado que o processo do app aceita via `NODE_EXTRA_CA_CERTS`) registra cada
 *    requisição que o `web-push` faz, e a spec compara o conjunto de endpoints que a receberam com o conjunto
 *    esperado de CA-1: nem a mais (quem não vê a conversa, o membro revogado), nem a menos.
 *  - NÃO prova que um navegador exibiu o aviso: isso depende do FCM e de um aparelho real, e não cabe num runner.
 *
 * Por que a spec não usa a tela: o comportamento sob teste é a decisão de DESTINATÁRIO no servidor, e a
 * tela de notificações já tem a própria spec (`notificacoes-diz-o-que-falta`). Esta semeia direto pelo banco
 * e dispara o caminho real do produto: inserir a mensagem inbound faz o gatilho gravar `message.received` no
 * `event_log`, e o dreno do cron (o mesmo endpoint que o `scheduler` chama em produção) roda o consumidor.
 *
 * Ela usa uma ORGANIZAÇÃO PRÓPRIA: ligar `visibility_mode` e o interruptor de setor na organização
 * compartilhada da suíte mudaria o que as outras specs enxergam.
 *
 * Roda no SEGUNDO servidor do app (porta `E2E_PUSH_PORT`, default 3002), o único com VAPID: ver o comentário
 * de `comServidorDePush` em `playwright.config.ts`.
 */
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:https";

import { createClient } from "@supabase/supabase-js";
import { expect, test, type APIRequestContext } from "@playwright/test";

import { carregarEnvLocal } from "../../scripts/lib/env-de-teste";
import {
  PORTA_DO_APP_DE_PUSH,
  PORTA_DO_RECEIVER,
  chavesDeInscricaoFalsa,
  lerCertificado,
} from "./helpers/push-https";

const env = carregarEnvLocal();
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const APP_DE_PUSH = `http://localhost:${PORTA_DO_APP_DE_PUSH}`;

type Quem = "dono" | "outroAgent" | "manager" | "viewer" | "revogado";
const PAPEL: Record<Quem, "agent" | "manager" | "viewer"> = {
  dono: "agent",
  outroAgent: "agent",
  manager: "manager",
  viewer: "viewer",
  revogado: "agent",
};
const QUEM: Quem[] = ["dono", "outroAgent", "manager", "viewer", "revogado"];

const rodada = randomUUID().slice(0, 8);
let orgId = "";
let sessaoId = "";
const usuarios = {} as Record<Quem, string>;
const usuariosCriados: string[] = [];

/** Cada requisição que o serviço de push de mentira recebeu: o caminho carrega quem era o destinatário. */
const recebidos: string[] = [];
let receiver: Server;

const caminhoDe = (quem: Quem): string => `/push/${rodada}-${quem}`;
const quemRecebeu = (): Quem[] =>
  QUEM.filter((q) => recebidos.includes(caminhoDe(q))).sort();

function segredoInterno(): string {
  const s = env.INTERNAL_SECRET?.trim();
  if (!s) throw new Error("INTERNAL_SECRET não encontrado no ambiente de teste");
  return s;
}

async function inserir<T>(tabela: string, linha: Record<string, unknown>): Promise<T> {
  const { data, error } = await admin.from(tabela).insert(linha as never).select("id").single();
  if (error) throw new Error(`${tabela}: ${error.message}`);
  return (data as { id: string }).id as T;
}

/** Uma conversa com dono, uma mensagem inbound, e o dreno que roda o consumidor de push. */
async function chegaMensagem(
  request: APIRequestContext,
  opcoes: { departmentId?: string },
): Promise<void> {
  const contatoId = await inserir<string>("contacts", {
    organization_id: orgId,
    display_name: `Contato Push ${rodada}-${randomUUID().slice(0, 4)}`,
    phone_number: `+55119${String(Date.now()).slice(-8)}`,
  });
  const conversaId = await inserir<string>("conversations", {
    organization_id: orgId,
    contact_id: contatoId,
    channel_session_id: sessaoId,
    status: "open",
    assigned_to_user_id: usuarios.dono,
    department_id: opcoes.departmentId ?? null,
    last_message_preview: "Oi, queria saber o preço",
    last_message_at: new Date().toISOString(),
    last_inbound_at: new Date().toISOString(),
  });
  await inserir<string>("messages", {
    organization_id: orgId,
    conversation_id: conversaId,
    channel_session_id: sessaoId,
    contact_id: contatoId,
    type: "text",
    direction: "inbound",
    status: "received",
    body: "Oi, queria saber o preço",
    external_id: `e2e-push-${randomUUID()}`,
  });

  // O mesmo dreno que o `scheduler` chama em produção. O consumidor de push envia ANTES de responder.
  for (let i = 0; i < 3; i++) {
    const r = await request.post(`${APP_DE_PUSH}/api/v1/cron/event-log-drain`, {
      headers: { Authorization: `Bearer ${segredoInterno()}` },
      timeout: 60_000,
    });
    expect(r.ok()).toBeTruthy();
  }
}

test.describe("push de mensagem recebida: só a quem vê a conversa (CA-6)", () => {
  test.setTimeout(180_000);

  test.beforeAll(async () => {
    // O serviço de push de mentira: HTTPS real, 201 para tudo, e anota o caminho.
    const { cert, key } = lerCertificado();
    receiver = createServer({ cert, key }, (req, res) => {
      recebidos.push(req.url ?? "");
      req.resume();
      res.writeHead(201).end();
    });
    await new Promise<void>((ok, falha) => {
      receiver.once("error", falha);
      receiver.listen(PORTA_DO_RECEIVER, "127.0.0.1", ok);
    });

    orgId = await inserir<string>("organizations", {
      slug: `push-${rodada}`,
      display_name: `Empresa Push ${rodada}`,
      legal_name: `Empresa Push ${rodada}`,
      status: "active",
      settings: { visibility_mode: "own" },
    });
    sessaoId = await inserir<string>("channel_sessions", {
      organization_id: orgId,
      waha_session_name: `e2e-push-${rodada}`,
      webhook_secret_encrypted: "e2e",
    });

    for (const quem of QUEM) {
      const { data, error } = await admin.auth.admin.createUser({
        email: `push-${rodada}-${quem}@deskcomm.test`,
        password: randomUUID(),
        email_confirm: true,
      });
      if (error || !data.user) throw new Error(`createUser ${quem}: ${error?.message}`);
      usuarios[quem] = data.user.id;
      usuariosCriados.push(data.user.id);

      const { error: erroVinculo } = await admin.from("user_organizations").insert({
        user_id: data.user.id,
        organization_id: orgId,
        role: PAPEL[quem],
        accepted_at: new Date().toISOString(),
        // O revogado TEM inscrição guardada e perdeu o acesso: é o caso que o #120 existe para barrar.
        revoked_at: quem === "revogado" ? new Date().toISOString() : null,
      } as never);
      if (erroVinculo) throw new Error(`user_organizations ${quem}: ${erroVinculo.message}`);

      const { error: erroInscricao } = await admin.from("push_subscriptions").insert({
        organization_id: orgId,
        user_id: data.user.id,
        endpoint: `https://127.0.0.1:${PORTA_DO_RECEIVER}${caminhoDe(quem)}`,
        ...chavesDeInscricaoFalsa(),
      });
      if (erroInscricao) throw new Error(`push_subscriptions ${quem}: ${erroInscricao.message}`);
    }
  });

  test.afterAll(async () => {
    if (orgId) await admin.from("organizations").delete().eq("id", orgId);
    for (const id of usuariosCriados) await admin.auth.admin.deleteUser(id);
    await new Promise<void>((ok) => (receiver ? receiver.close(() => ok()) : ok()));
  });

  test("interruptor de setor desligado: dono, manager e viewer; nunca o outro agent nem o revogado", async ({
    request,
  }) => {
    recebidos.length = 0;
    await chegaMensagem(request, {});
    // O envio é feito antes de o dreno responder; o `poll` só cobre o intervalo de rede até o receiver.
    await expect.poll(() => quemRecebeu().length, { timeout: 15_000 }).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 1500)); // quem não deveria receber teria chegado agora
    expect(quemRecebeu()).toEqual(["dono", "manager", "viewer"].sort());
  });

  test("interruptor ligado, conversa de um setor a que o viewer não pertence: só dono e manager", async ({
    request,
  }) => {
    await admin
      .from("organizations")
      .update({
        settings: { visibility_mode: "own", department_isolation: { enabled: true } },
      } as never)
      .eq("id", orgId);
    const setor = await inserir<string>("departments", { organization_id: orgId, name: `Comercial ${rodada}` });
    const { error } = await admin
      .from("department_members")
      .insert({ organization_id: orgId, department_id: setor, user_id: usuarios.dono } as never);
    if (error) throw new Error(`department_members: ${error.message}`);

    recebidos.length = 0;
    await chegaMensagem(request, { departmentId: setor });
    await expect.poll(() => quemRecebeu().length, { timeout: 15_000 }).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 1500));
    expect(quemRecebeu()).toEqual(["dono", "manager"].sort());
  });
});
