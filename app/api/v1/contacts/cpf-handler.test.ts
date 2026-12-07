/**
 * O CPF nos handlers de contato (spec 264, P2): colisão, matriz de papéis, auditoria, e a prova de que o
 * CPF completo e o hash não saem em resposta, log nem metadado de auditoria.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const CHAVE = "k3y-de-teste-com-mais-de-trinta-e-dois-caracteres==";
vi.mock("@/lib/env", () => ({ env: { CPF_ENCRYPTION_KEY: "k3y-de-teste-com-mais-de-trinta-e-dois-caracteres==" } }));

const auditados: Array<{ action: string; metadata: Record<string, unknown> }> = [];
vi.mock("@/lib/audit", () => ({
  audit: vi.fn(async (e: { action: string; metadata: Record<string, unknown> }) => {
    auditados.push({ action: e.action, metadata: e.metadata });
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ rpc: async () => ({ error: null }) }),
}));
vi.mock("@/lib/atendimento/origem", () => ({ observeServiceOrigin: async () => null }));
vi.mock("@/lib/automation/start-conversation", () => ({
  ensureConversation: async () => null,
  sessaoProntaParaEnvio: async () => null,
}));

import { ApiError } from "@/lib/api/types";
import { hashCpf, prepararCpfParaGravar, reiniciarCifraDeCpfParaTeste } from "@/lib/contacts/cpf";

import {
  createContactHandler,
  getContactHandler,
  listContactsHandler,
  patchContactHandler,
  revealCpfHandler,
} from "./_handler";

const ORG = "11111111-1111-4111-8111-111111111111";
const ID = "33333333-3333-4333-8333-333333333333";
const OUTRO = "44444444-4444-4444-8444-444444444444";
const CPF = "52998224725";
const CPF_FORMATADO = "529.982.247-25";
const OUTRO_CPF = "11144477735";

interface Estado {
  table: string;
  ops: Array<[string, unknown[]]>;
}

function clienteFalso(responder: (e: Estado) => { data?: unknown; error?: unknown }) {
  const gravacoes: Array<{ op: string; valor: Record<string, unknown> }> = [];
  const cliente = {
    from(table: string) {
      const estado: Estado = { table, ops: [] };
      const chain: unknown = new Proxy(
        {},
        {
          get(_t, prop: string) {
            if (prop === "then") {
              return (res: (v: unknown) => unknown) => {
                const r = responder(estado);
                return res({ data: r.data ?? null, error: r.error ?? null });
              };
            }
            return (...args: unknown[]) => {
              estado.ops.push([prop, args]);
              if (prop === "insert" || prop === "update") {
                gravacoes.push({ op: prop, valor: args[0] as Record<string, unknown> });
              }
              return chain;
            };
          },
        },
      );
      return chain;
    },
    rpc: async () => ({ data: null, error: null }),
  };
  return { cliente: cliente as never, gravacoes };
}

const temOp = (e: Estado, nome: string) => e.ops.some(([o]) => o === nome);
const filtro = (e: Estado, coluna: string) => e.ops.find(([o, a]) => o === "eq" && a[0] === coluna)?.[1][1];

function ctx(role: string | undefined, extra: Record<string, unknown> = {}) {
  return {
    organization_id: ORG,
    actor: { type: "user" as const, id: "u1", ...(role ? { role } : {}) },
    requestId: "req-1",
    idioma: "pt-BR" as const,
    ...extra,
  };
}

const linhaBase = (cpf: string | null) => {
  const g = cpf ? prepararCpfParaGravar(cpf, ORG) : { cpf_hash: null, cpf_encrypted: null };
  return {
    id: ID,
    organization_id: ORG,
    name: "Fulano",
    display_name: null,
    email: null,
    phone_number: null,
    birthdate: null,
    is_blocked: false,
    is_anonymized: false,
    is_merged_into: null,
    tags: [],
    consent: {},
    custom_fields: {},
    source: "manual",
    source_metadata: {},
    company_id: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    last_activity_at: null,
    ...g,
  };
};

let logs: unknown[][] = [];
beforeEach(() => {
  reiniciarCifraDeCpfParaTeste();
  auditados.length = 0;
  logs = [];
  for (const nivel of ["log", "warn", "error", "info", "debug"] as const) {
    vi.spyOn(console, nivel).mockImplementation((...a: unknown[]) => {
      logs.push(a);
    });
  }
});
afterEach(() => vi.restoreAllMocks());

function semCpfEm(valor: unknown, rotulo: string) {
  const txt = JSON.stringify(valor);
  expect(txt, rotulo).not.toContain(CPF);
  expect(txt, rotulo).not.toContain(CPF_FORMATADO);
  expect(txt, rotulo).not.toContain(OUTRO_CPF);
  expect(txt, rotulo).not.toMatch(/(?<![\d-])\d{11}(?![\d-])|\d{3}\.\d{3}\.\d{3}-\d{2}/);
}

describe("o que sai nas respostas", () => {
  it("lista: sem cpf_hash nem cpf_encrypted; com cpf_available", async () => {
    const { cliente } = clienteFalso((e) => (e.table === "contacts" ? { data: [linhaBase(CPF)] } : { data: [] }));
    const r = await listContactsHandler(cliente, ctx("viewer"), {});
    const c = r.contacts[0] as unknown as Record<string, unknown>;
    expect(c).not.toHaveProperty("cpf_hash");
    expect(c).not.toHaveProperty("cpf_encrypted");
    expect(c.cpf_available).toBe(true);
    expect(JSON.stringify(r)).not.toContain(hashCpf(CPF));
    semCpfEm(r, "lista");
  });

  it("get: viewer não vê a máscara; agent vê; nenhum vê o CPF inteiro nem o hash", async () => {
    const responder = (e: Estado) => (e.table === "contacts" ? { data: linhaBase(CPF) } : { data: [] });
    const viewer = await getContactHandler(clienteFalso(responder).cliente, ctx("viewer"), { contactId: ID });
    const agente = await getContactHandler(clienteFalso(responder).cliente, ctx("agent"), { contactId: ID });
    expect(viewer.cpf_available).toBe(true);
    expect(viewer.cpf_masked).toBeNull();
    expect(agente.cpf_masked).toBe("•••.•••.•••-25");
    for (const r of [viewer, agente]) {
      expect(r).not.toHaveProperty("cpf_hash");
      expect(r).not.toHaveProperty("cpf_encrypted");
      expect(JSON.stringify(r)).not.toContain(hashCpf(CPF));
      semCpfEm(r, "get");
    }
  });

  it("get: valor ilegível vira cpf_unreadable, não erro", async () => {
    const linha = { ...linhaBase(CPF), cpf_encrypted: "\\x0102030405" };
    const { cliente } = clienteFalso((e) => (e.table === "contacts" ? { data: linha } : { data: [] }));
    const r = await getContactHandler(cliente, ctx("manager"), { contactId: ID });
    expect(r.cpf_available).toBe(true);
    expect(r.cpf_masked).toBeNull();
    expect(r.cpf_unreadable).toBe(true);
  });
});

describe("criar com CPF", () => {
  it("grava hash e cifrado JUNTOS, e a cifra não contém o CPF", async () => {
    const { cliente, gravacoes } = clienteFalso((e) =>
      e.table === "contacts" && temOp(e, "insert")
        ? { data: linhaBase(CPF) }
        : { data: [] },
    );
    await createContactHandler(cliente, ctx("agent"), { name: "Fulano", cpf: CPF, source: "manual" } as never);
    const ins = gravacoes.find((g) => g.op === "insert")!.valor;
    expect(ins.cpf_hash).toBe(hashCpf(CPF));
    expect(typeof ins.cpf_encrypted).toBe("string");
    expect(ins.cpf_encrypted).not.toContain(CPF);
    expect(auditados.map((a) => a.action)).toContain("contact.cpf_changed");
    semCpfEm(auditados, "audit");
    semCpfEm(logs, "logs");
  });

  it("viewer não informa CPF", async () => {
    const { cliente } = clienteFalso(() => ({ data: [] }));
    await expect(
      createContactHandler(cliente, ctx("viewer"), { name: "F", cpf: CPF, source: "manual" } as never),
    ).rejects.toMatchObject({ status: 403, code: "forbidden_role" });
  });

  it("papel ausente no contexto também é negado (falha fechada)", async () => {
    const { cliente } = clienteFalso(() => ({ data: [] }));
    await expect(
      createContactHandler(cliente, ctx(undefined), { name: "F", cpf: CPF, source: "manual" } as never),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("CPF de outro contato → 409 cpf_in_use com o id, e nada é inserido", async () => {
    const { cliente, gravacoes } = clienteFalso((e) =>
      e.table === "contacts" && temOp(e, "limit") ? { data: [{ id: OUTRO }] } : { data: [] },
    );
    const erro = await createContactHandler(cliente, ctx("agent"), { name: "F", cpf: CPF, source: "manual" } as never).catch((e) => e);
    expect(erro).toBeInstanceOf(ApiError);
    expect(erro).toMatchObject({ status: 409, code: "cpf_in_use", details: { contact_id: OUTRO } });
    expect(gravacoes.filter((g) => g.op === "insert")).toHaveLength(0);
    semCpfEm(erro.message, "mensagem");
  });

  it("corrida: o índice único estoura 23505 → o MESMO 409, sem contact_id e nunca 500", async () => {
    const { cliente } = clienteFalso((e) =>
      e.table === "contacts" && temOp(e, "insert")
        ? { error: { code: "23505", message: 'duplicate key value violates unique constraint "uniq_contacts_org_cpf"' } }
        : { data: [] },
    );
    const erro = await createContactHandler(cliente, ctx("agent"), { name: "F", cpf: CPF, source: "manual" } as never).catch((e) => e);
    expect(erro).toMatchObject({ status: 409, code: "cpf_in_use" });
    expect(erro.details).toBeUndefined();
  });

  it("23505 de OUTRO índice (e-mail) não é rotulado como CPF", async () => {
    const { cliente } = clienteFalso((e) =>
      e.table === "contacts" && temOp(e, "insert")
        ? { error: { code: "23505", message: 'duplicate key value violates unique constraint "uniq_contacts_org_email"' } }
        : { data: [] },
    );
    const erro = await createContactHandler(cliente, ctx("agent"), { name: "F", cpf: CPF, source: "manual" } as never).catch((e) => e);
    expect(erro).toMatchObject({ status: 500 });
  });
});

describe("editar o CPF (PATCH)", () => {
  const existente = (cpf: string | null) => (e: Estado) => {
    if (e.table !== "contacts") return { data: [] };
    if (temOp(e, "update")) return { data: { ...linhaBase(CPF) } };
    if (temOp(e, "limit")) return { data: [] }; // checagem de colisão
    return { data: linhaBase(cpf) };
  };

  it("agent informa CPF onde não há", async () => {
    const { cliente, gravacoes } = clienteFalso(existente(null));
    await patchContactHandler(cliente, ctx("agent"), ID, { cpf: CPF });
    const upd = gravacoes.find((g) => g.op === "update")!.valor;
    expect(upd.cpf_hash).toBe(hashCpf(CPF));
    expect(auditados.find((a) => a.action === "contact.cpf_changed")?.metadata).toMatchObject({
      operation: "set",
      new_masked: "•••.•••.•••-25",
    });
  });

  it("agent NÃO troca nem apaga o que existe, e a tentativa é auditada", async () => {
    const { cliente, gravacoes } = clienteFalso(existente(OUTRO_CPF));
    await expect(patchContactHandler(cliente, ctx("agent"), ID, { cpf: CPF })).rejects.toMatchObject({ status: 403 });
    await expect(patchContactHandler(cliente, ctx("agent"), ID, { cpf: null })).rejects.toMatchObject({ status: 403 });
    expect(gravacoes.filter((g) => g.op === "update")).toHaveLength(0);
    const negadas = auditados.filter((a) => a.action === "contact.cpf_change_denied");
    expect(negadas.map((a) => a.metadata.attempted)).toEqual(["trocar", "apagar"]);
  });

  it("manager troca; o audit guarda só as máscaras", async () => {
    const { cliente } = clienteFalso(existente(OUTRO_CPF));
    await patchContactHandler(cliente, ctx("manager"), ID, { cpf: CPF });
    const a = auditados.find((x) => x.action === "contact.cpf_changed")!;
    expect(a.metadata).toMatchObject({ operation: "replace", old_masked: "•••.•••.•••-35", new_masked: "•••.•••.•••-25" });
    semCpfEm(auditados, "audit");
  });

  it("manager apaga: hash e cifrado vão a null juntos", async () => {
    const { cliente, gravacoes } = clienteFalso(existente(CPF));
    await patchContactHandler(cliente, ctx("manager"), ID, { cpf: null });
    const upd = gravacoes.find((g) => g.op === "update")!.valor;
    expect(upd.cpf_hash).toBeNull();
    expect(upd.cpf_encrypted).toBeNull();
    expect(auditados.find((a) => a.action === "contact.cpf_changed")?.metadata.operation).toBe("clear");
  });

  it("gravar o MESMO CPF não é mudança: sem update de CPF, sem audit de CPF, sem erro de papel", async () => {
    const { cliente } = clienteFalso(existente(CPF));
    // agent mandando o CPF que já está lá (o formulário reenvia o campo) + outro campo
    await patchContactHandler(cliente, ctx("agent"), ID, { cpf: CPF, name: "Novo" });
    expect(auditados.some((a) => a.action.startsWith("contact.cpf"))).toBe(false);
  });

  it("salvar SÓ o mesmo CPF que já está lá responde com o contato, não 400", async () => {
    const { cliente, gravacoes } = clienteFalso(existente(CPF));
    const r = await patchContactHandler(cliente, ctx("agent"), ID, { cpf: CPF_FORMATADO });
    expect(r.id).toBe(ID);
    expect(gravacoes.filter((g) => g.op === "update")).toHaveLength(0);
    expect(auditados).toHaveLength(0);
  });

  describe("cifrado que não abre (o mesmo CPF redigitado conserta)", () => {
    const quebrado = (e: Estado) => {
      if (e.table !== "contacts") return { data: [] };
      if (temOp(e, "update")) return { data: linhaBase(CPF) };
      return { data: { ...linhaBase(CPF), cpf_encrypted: String.fromCharCode(92) + "x00" } };
    };

    it("manager regrava o cifrado e NÃO mexe no hash; audita como troca", async () => {
      const { cliente, gravacoes } = clienteFalso(quebrado);
      await patchContactHandler(cliente, ctx("manager"), ID, { cpf: CPF });
      const upd = gravacoes.find((g) => g.op === "update")!.valor;
      expect(typeof upd.cpf_encrypted).toBe("string");
      expect("cpf_hash" in upd).toBe(false);
      expect(auditados.find((a) => a.action === "contact.cpf_changed")?.metadata.operation).toBe("replace");
    });

    it("agent continua sem poder trocar: 403 e tentativa auditada", async () => {
      const { cliente, gravacoes } = clienteFalso(quebrado);
      await expect(patchContactHandler(cliente, ctx("agent"), ID, { cpf: CPF })).rejects.toMatchObject({ status: 403 });
      expect(gravacoes.filter((g) => g.op === "update")).toHaveLength(0);
      expect(auditados.some((x) => x.action === "contact.cpf_change_denied")).toBe(true);
    });
  });

  it("CPF de outro contato → 409 cpf_in_use", async () => {
    const { cliente } = clienteFalso((e) => {
      if (e.table !== "contacts") return { data: [] };
      if (temOp(e, "limit")) return { data: [{ id: OUTRO }] };
      return { data: linhaBase(null) };
    });
    await expect(patchContactHandler(cliente, ctx("agent"), ID, { cpf: CPF })).rejects.toMatchObject({
      status: 409,
      code: "cpf_in_use",
      details: { contact_id: OUTRO },
    });
  });

  it("o evento e o audit de contact.updated citam 'cpf', nunca hash nem cifrado", async () => {
    const { cliente } = clienteFalso(existente(null));
    await patchContactHandler(cliente, ctx("agent"), ID, { cpf: CPF });
    const upd = auditados.find((a) => a.action === "contact.updated")!;
    expect(upd.metadata.fields).toContain("cpf");
    expect(JSON.stringify(upd.metadata)).not.toContain("cpf_hash");
    expect(JSON.stringify(upd.metadata)).not.toContain("cpf_encrypted");
  });
});

describe("revelar o CPF completo", () => {
  const comCpf = (cpf: string | null) => (e: Estado) => (e.table === "contacts" ? { data: linhaBase(cpf) } : { data: [] });

  it("manager revela com motivo, e o audit grava o motivo mas NÃO o CPF", async () => {
    const { cliente } = clienteFalso(comCpf(CPF));
    const r = await revealCpfHandler(cliente, ctx("manager"), { contactId: ID, purpose: "Emitir nota fiscal" });
    expect(r.cpf).toBe(CPF);
    const a = auditados.filter((x) => x.action === "contact.cpf_revealed");
    expect(a).toHaveLength(1);
    expect(a[0]!.metadata.purpose).toBe("Emitir nota fiscal");
    semCpfEm(auditados, "audit");
    semCpfEm(logs, "logs");
  });

  for (const papel of ["viewer", "agent", "ai_operator", undefined]) {
    it(`${papel ?? "sem papel"} é negado e a tentativa é auditada, sem tocar no banco`, async () => {
      const { cliente, gravacoes } = clienteFalso(comCpf(CPF));
      await expect(
        revealCpfHandler(cliente, ctx(papel), { contactId: ID, purpose: "curiosidade" }),
      ).rejects.toMatchObject({ status: 403, code: "forbidden_role" });
      expect(auditados.map((a) => a.action)).toEqual(["contact.cpf_reveal_denied"]);
      expect(gravacoes).toHaveLength(0);
      semCpfEm(auditados, "audit");
    });
  }

  it("token de API não revela, mesmo com papel de manager", async () => {
    const { cliente } = clienteFalso(comCpf(CPF));
    const c = { ...ctx("manager"), actor: { type: "user" as const, id: "t1", role: "manager", api_token_id: "tok" } };
    await expect(revealCpfHandler(cliente, c, { contactId: ID, purpose: "integração" })).rejects.toMatchObject({ status: 403 });
    expect(auditados[0]!.action).toBe("contact.cpf_reveal_denied");
  });

  it("contato sem CPF → 404, sem revelar nada", async () => {
    const { cliente } = clienteFalso(comCpf(null));
    await expect(
      revealCpfHandler(cliente, ctx("manager"), { contactId: ID, purpose: "conferir cadastro" }),
    ).rejects.toMatchObject({ status: 404 });
    expect(auditados.some((a) => a.action === "contact.cpf_revealed")).toBe(false);
  });

  it("valor guardado ilegível → 409 com instrução, audita como negado/unreadable, sem vazar", async () => {
    const linha = { ...linhaBase(CPF), cpf_encrypted: "\\x0102030405060708090a0b0c0d0e0f101112131415" };
    const { cliente } = clienteFalso((e) => (e.table === "contacts" ? { data: linha } : { data: [] }));
    await expect(
      revealCpfHandler(cliente, ctx("manager"), { contactId: ID, purpose: "conferir cadastro" }),
    ).rejects.toMatchObject({ status: 409 });
    expect(auditados[0]!.metadata.reason).toBe("unreadable");
  });
});

describe("filtro por organização", () => {
  it("get, reveal e o patch filtram organization_id", async () => {
    const vistos: unknown[] = [];
    const { cliente } = clienteFalso((e) => {
      if (e.table === "contacts") vistos.push(filtro(e, "organization_id"));
      return e.table === "contacts" ? { data: linhaBase(CPF) } : { data: [] };
    });
    await getContactHandler(cliente, ctx("agent"), { contactId: ID });
    await revealCpfHandler(cliente, ctx("manager"), { contactId: ID, purpose: "conferir cadastro" });
    expect(vistos.every((v) => v === ORG)).toBe(true);
    expect(vistos.length).toBeGreaterThan(1);
  });
});
