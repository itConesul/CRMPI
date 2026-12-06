/**
 * Duas equipes numa ORGANIZAÇÃO PRÓPRIA, para as specs de isolamento por setor (PRD-01 / #67, T8).
 *
 * Organização própria porque ligar `department_isolation` na organização compartilhada da suíte mudaria o
 * que as outras specs enxergam. `visibility_mode = all` porque assim o setor é a ÚNICA coisa que esconde
 * uma conversa de um `agent`: se o teste passasse com o modo `own`, não saberíamos se foi o dono ou o setor.
 */
import { randomUUID } from "node:crypto";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Page } from "@playwright/test";

import { credenciaisSupabaseDeTeste } from "../../../scripts/lib/env-de-teste";

export type Pessoa = "suporte" | "comercial" | "gerente";

export interface Equipes {
  admin: SupabaseClient;
  orgId: string;
  sessaoId: string;
  rodada: string;
  senha: string;
  setor: { suporte: string; comercial: string };
  email: Record<Pessoa, string>;
  usuarios: string[];
}

export function clienteDeServico(): SupabaseClient {
  const c = credenciaisSupabaseDeTeste();
  return createClient(c.url, c.serviceRole, { auth: { autoRefreshToken: false, persistSession: false } });
}

async function inserir(admin: SupabaseClient, tabela: string, linha: Record<string, unknown>): Promise<string> {
  const { data, error } = await admin.from(tabela).insert(linha as never).select("id").single();
  if (error) throw new Error(`${tabela}: ${error.message}`);
  return (data as { id: string }).id;
}

export async function montarEquipes(prefixo: string): Promise<Equipes> {
  const admin = clienteDeServico();
  const rodada = `${prefixo}-${randomUUID().slice(0, 8)}`;
  const senha = `Eq-${randomUUID()}`;

  const orgId = await inserir(admin, "organizations", {
    slug: `eq-${rodada}`,
    display_name: `Empresa ${rodada}`,
    legal_name: `Empresa ${rodada}`,
    timezone: "America/Sao_Paulo",
    locale: "pt-BR",
    status: "active",
    onboarded_at: new Date().toISOString(),
    settings: { visibility_mode: "all", department_isolation: { enabled: true } },
  });
  const sessaoId = await inserir(admin, "channel_sessions", {
    organization_id: orgId,
    waha_session_name: `e2e-eq-${rodada}`,
    webhook_secret_encrypted: "e2e",
  });
  const setor = {
    suporte: await inserir(admin, "departments", { organization_id: orgId, name: "Suporte" }),
    comercial: await inserir(admin, "departments", { organization_id: orgId, name: "Comercial" }),
  };

  const papel: Record<Pessoa, "agent" | "manager"> = { suporte: "agent", comercial: "agent", gerente: "manager" };
  const email = {} as Record<Pessoa, string>;
  const usuarios: string[] = [];
  for (const quem of ["suporte", "comercial", "gerente"] as Pessoa[]) {
    email[quem] = `eq-${rodada}-${quem}@deskcomm.test`;
    const { data, error } = await admin.auth.admin.createUser({ email: email[quem], password: senha, email_confirm: true });
    if (error || !data.user) throw new Error(`createUser ${quem}: ${error?.message}`);
    usuarios.push(data.user.id);
    const { error: eVinculo } = await admin.from("user_organizations").insert({
      user_id: data.user.id,
      organization_id: orgId,
      role: papel[quem],
      accepted_at: new Date().toISOString(),
    } as never);
    if (eVinculo) throw new Error(`user_organizations ${quem}: ${eVinculo.message}`);
    if (quem !== "gerente") {
      const { error: eSetor } = await admin.from("department_members").insert({
        organization_id: orgId,
        department_id: setor[quem],
        user_id: data.user.id,
      } as never);
      if (eSetor) throw new Error(`department_members ${quem}: ${eSetor.message}`);
    }
  }
  return { admin, orgId, sessaoId, rodada, senha, setor, email, usuarios };
}

/** Uma conversa aberta, sem dono, com um contato de nome conhecido — o nome é o que a tela mostra. */
export async function criarConversa(eq: Equipes, nome: string, departmentId: string | null): Promise<string> {
  const agora = new Date().toISOString();
  const contatoId = await inserir(eq.admin, "contacts", {
    organization_id: eq.orgId,
    display_name: nome,
    phone_number: `+55119${String(Date.now()).slice(-8)}${Math.floor(Math.random() * 10)}`,
  });
  const conversaId = await inserir(eq.admin, "conversations", {
    organization_id: eq.orgId,
    contact_id: contatoId,
    channel_session_id: eq.sessaoId,
    status: "open",
    department_id: departmentId,
    last_message_preview: "Oi, preciso de ajuda",
    last_message_at: agora,
    last_inbound_at: agora,
  });
  await inserir(eq.admin, "messages", {
    organization_id: eq.orgId,
    conversation_id: conversaId,
    channel_session_id: eq.sessaoId,
    contact_id: contatoId,
    type: "text",
    direction: "inbound",
    status: "received",
    body: "Oi, preciso de ajuda",
    external_id: `e2e-eq-${randomUUID()}`,
  });
  return conversaId;
}

export async function desmontarEquipes(eq: Equipes | undefined): Promise<void> {
  if (!eq) return;
  await eq.admin.from("organizations").delete().eq("id", eq.orgId);
  for (const id of eq.usuarios) await eq.admin.auth.admin.deleteUser(id);
}

export async function entrar(page: Page, eq: Equipes, quem: Pessoa): Promise<void> {
  await page.goto("/login");
  await page.locator("#email").fill(eq.email[quem]);
  await page.locator("#password").fill(eq.senha);
  await page.getByRole("button", { name: /entrar/i }).click();
  await page.waitForURL(/\/app\//);
}
