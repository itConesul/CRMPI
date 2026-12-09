/**
 * Contrato do CPF fora do alcance (spec 263, PR5 / D7, CA-5): busca ou cadastro por um CPF que já existe e que a pessoa NÃO vê
 * respondem `409 cpf_in_use` (o contrato único do #266), e o corpo é só `{ code, message }`: nenhum id, nome ou detalhe do contato. Se a
 * pessoa vê o contato, o mesmo 409 leva `details.contact_id`. Provado comparando o JSON INTEIRO do erro contra um contato
 * com campos reconhecíveis, e não por ausência de uma chave que o autor lembrou de checar.
 */
import { describe, expect, it, vi } from "vitest";

import { createContactHandler, listContactsHandler } from "@/app/api/v1/contacts/_handler";
import { ApiError } from "@/lib/api/types";
import { hashCpf } from "@/lib/contacts/cpf";

vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/env", () => ({ env: { CPF_ENCRYPTION_KEY: "k3y-de-teste-com-mais-de-trinta-e-dois-caracteres==" } }));
vi.mock("@/lib/automation/start-conversation", () => ({ ensureConversation: vi.fn(), sessaoProntaParaEnvio: vi.fn(async () => null) }));

const ORG = "11111111-1111-4111-8111-111111111111";
const ctx = { organization_id: ORG, requestId: "req-1", actor: { type: "user", id: "u1", role: "manager" } } as never;
const CPF = "52998224725";
const SEGREDO = { id: "c-secreto", display_name: "Fulano Secreto", email: "fulano@secreto.test", phone_number: "+5511999990000" };

type R = { data: unknown; error: unknown };
/** Dublê encadeável: toda chamada devolve ele mesmo; `await` resolve para a resposta da TABELA ou do RPC. */
function banco(opts: { lista?: unknown[]; insertError?: unknown; visivel?: unknown; existeRpc?: boolean }) {
  const rpcs: Array<{ fn: string; args: unknown }> = [];
  const from = (tabela: string) => {
    let insertendo = false;
    const resp = (): R => {
      if (tabela === "contacts" && insertendo) return { data: null, error: opts.insertError ?? null };
      if (opts.lista === undefined && opts.visivel) return { data: [opts.visivel], error: null };
      return { data: opts.lista ?? [], error: null };
    };
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "is", "or", "order", "limit", "contains", "gt", "lt", "in"]) q[m] = () => q;
    q.insert = () => ((insertendo = true), q);
    q.single = async () => resp();
    q.maybeSingle = async () => ({ data: opts.visivel ?? null, error: null });
    q.then = (ok: (v: R) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(resp()).then(ok, ko);
    return q;
  };
  const rpc = async (fn: string, args: unknown) => {
    rpcs.push({ fn, args });
    return { data: fn === "fn_contact_exists_by_document" ? (opts.existeRpc ?? false) : null, error: null };
  };
  return { client: { from, rpc } as never, rpcs };
}

async function erroDe(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("não lançou");
}

describe("busca por CPF fora do alcance", () => {
  it("zero resultados + o CPF existe → 409 cpf_in_use SEM nenhum campo do contato", async () => {
    const db = banco({ lista: [], existeRpc: true });
    const e = await erroDe(listContactsHandler(db.client, ctx, { search: CPF } as never));
    expect(e.status).toBe(409);
    expect(e.code).toBe("cpf_in_use");
    expect(e.details).toBeUndefined();
    const corpo = JSON.stringify({ code: e.code, message: e.message, details: e.details });
    for (const v of Object.values(SEGREDO)) expect(corpo).not.toContain(v);
    expect(db.rpcs).toEqual([{ fn: "fn_contact_exists_by_document", args: { p_org: ORG, p_cpf_hash: hashCpf(CPF) } }]);
  });

  it("zero resultados e o CPF NÃO existe → lista vazia, como sempre", async () => {
    const db = banco({ lista: [], existeRpc: false });
    const r = await listContactsHandler(db.client, ctx, { search: CPF } as never);
    expect(r.contacts).toEqual([]);
  });

  it("achou o contato (dentro do alcance) → lista normal e nenhuma consulta de existência", async () => {
    const db = banco({ lista: [{ ...SEGREDO, organization_id: ORG }] });
    await listContactsHandler(db.client, ctx, { search: CPF } as never);
    expect(db.rpcs).toEqual([]);
  });

  it("CPF inteiro COM filtro de tag ou origem: lista vazia, não 409 (o contato pode ser visível e só estar excluído pelo filtro)", async () => {
    const db = banco({ lista: [], existeRpc: true });
    const comTag = await listContactsHandler(db.client, ctx, { search: CPF, tag: "vip" } as never);
    const comOrigem = await listContactsHandler(db.client, ctx, { search: CPF, source: "manual" } as never);
    expect(comTag.contacts).toEqual([]);
    expect(comOrigem.contacts).toEqual([]);
    expect(db.rpcs).toEqual([]);
  });

  it("busca que não é um CPF inteiro nunca pergunta por existência", async () => {
    const db = banco({ lista: [], existeRpc: true });
    await listContactsHandler(db.client, ctx, { search: "Maria" } as never);
    await listContactsHandler(db.client, ctx, { search: "1234" } as never);
    expect(db.rpcs).toEqual([]);
  });
});

describe("cadastro com CPF que já existe", () => {
  const dup = { code: "23505", message: 'duplicate key value violates unique constraint "uniq_contacts_org_cpf"' };

  it("fora do alcance → 409 cpf_in_use, sem id", async () => {
    const db = banco({ insertError: dup, visivel: null });
    const e = await erroDe(createContactHandler(db.client, ctx, { name: "X", cpf: CPF, source: "manual" } as never));
    expect(e.status).toBe(409);
    expect(e.code).toBe("cpf_in_use");
    expect(e.details).toBeUndefined();
    expect(e.message).not.toMatch(/uniq_contacts_org_cpf|duplicate/);
  });

  it("dentro do alcance → 409 cpf_in_use com o id que ele já pode ver", async () => {
    const db = banco({ insertError: dup, visivel: { id: SEGREDO.id } });
    const e = await erroDe(createContactHandler(db.client, ctx, { name: "X", cpf: CPF, source: "manual" } as never));
    expect(e.status).toBe(409);
    expect(e.code).toBe("cpf_in_use");
    expect(e.details).toEqual({ contact_id: SEGREDO.id });
  });
});
