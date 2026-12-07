/**
 * Gravar CPF com a CPF_ENCRYPTION_KEY curta (< 32 caracteres) — revisão do #266, ponto 3 e pedido do dono.
 * O app sobe (só avisa no boot), mas gravar ou abrir CPF responde `422 cpf_key_invalid` com a instrução ao administrador, NUNCA
 * `500`, e NADA é gravado: o contato não nasce sem o CPF que a pessoa digitou.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: { CPF_ENCRYPTION_KEY: "curta" } }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: async () => ({ error: null }) }) }));
vi.mock("@/lib/atendimento/origem", () => ({ observeServiceOrigin: async () => null }));
vi.mock("@/lib/automation/start-conversation", () => ({ ensureConversation: async () => null, sessaoProntaParaEnvio: async () => null }));

import { ApiError } from "@/lib/api/types";

import { createContactHandler, patchContactHandler } from "./_handler";

const ORG = "11111111-1111-4111-8111-111111111111";
const ID = "33333333-3333-4333-8333-333333333333";
const ctx = { organization_id: ORG, requestId: "req-1", actor: { type: "user", id: "u1", role: "manager" } } as never;

/** Cliente que REGISTRA toda escrita: a prova de "nada gravado" é esta lista vazia, não a ausência de erro. */
function cliente() {
  const escritas: string[] = [];
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "in", "or", "limit", "neq"]) q[m] = () => q;
  q.insert = () => (escritas.push("insert"), q);
  q.update = () => (escritas.push("update"), q);
  q.single = async () => ({ data: null, error: null });
  q.maybeSingle = async () => ({ data: { id: ID, organization_id: ORG, cpf_hash: null, cpf_encrypted: null, consent: {} }, error: null });
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(ok);
  return { db: { from: () => q, rpc: async () => ({ data: null, error: null }) } as never, escritas };
}

async function erro(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("não lançou");
}

describe("CPF com a chave de cifra curta", () => {
  it("cadastrar com CPF → 422 cpf_key_invalid, mensagem para o administrador, nada gravado", async () => {
    const { db, escritas } = cliente();
    const e = await erro(createContactHandler(db, ctx, { name: "Fulano", cpf: "52998224725", source: "manual" } as never));
    expect(e.status).toBe(422);
    expect(e.code).toBe("cpf_key_invalid");
    expect(e.message).toMatch(/CPF_ENCRYPTION_KEY/);
    expect(e.message).not.toMatch(/52998224725/);
    expect(escritas).toEqual([]);
  });

  it("trocar o CPF de um contato → 422 cpf_key_invalid e nada gravado", async () => {
    const { db, escritas } = cliente();
    const e = await erro(patchContactHandler(db, ctx, ID, { cpf: "52998224725" } as never));
    expect(e.status).toBe(422);
    expect(e.code).toBe("cpf_key_invalid");
    expect(escritas).toEqual([]);
  });

  it("cadastrar SEM CPF segue funcionando: a chave curta só afeta o CPF", async () => {
    const { db } = cliente();
    const e = await erro(createContactHandler(db, ctx, { name: "Fulano", source: "manual" } as never));
    expect(e.code).not.toBe("cpf_key_invalid");
  });
});
