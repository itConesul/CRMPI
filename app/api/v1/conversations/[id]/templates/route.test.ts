/**
 * `GET /conversations/[id]/templates` (spec #71, RF-03, RNF-01, CA-07): quem atende vê os modelos aprovados do número
 * DAQUELA conversa, e só deles. A conversa é lida com o cliente de sessão, então organização e setor vêm da RLS.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "22222222-2222-4222-8222-222222222222";
const CONVERSA = "44444444-4444-4444-8444-444444444444";
const NUMERO = "55555555-5555-4555-8555-555555555555";
const OUTRO_NUMERO = "66666666-6666-4666-8666-666666666666";

const ORDEM = ["viewer", "agent", "manager", "admin"];
let papel = "agent";
let conversaVisivel = true;
let canalTemModelos = true;
const tabelasLidas: string[] = [];

const modelo = (name: string, status: string, numero: string | null, org = ORG) => ({
  organization_id: org,
  channel_session_id: numero,
  name,
  language: "pt_BR",
  status,
  parameter_format: "POSITIONAL",
  components: [{ type: "BODY", text: "Olá {{1}}" }],
});

const MODELOS = [
  modelo("aprovado_do_numero", "APPROVED", NUMERO),
  modelo("aprovado_antigo_sem_numero", "APPROVED", null),
  modelo("em_revisao", "PENDING", NUMERO),
  modelo("de_outro_numero", "APPROVED", OUTRO_NUMERO),
  modelo("de_outra_empresa", "APPROVED", NUMERO, "99999999-9999-4999-8999-999999999999"),
];

vi.mock("@/lib/auth/require-role", () => ({
  requireRole: vi.fn(async (minimo: string) =>
    ORDEM.indexOf(papel) >= ORDEM.indexOf(minimo)
      ? { ok: true, user: { id: "u", idioma: "pt-BR" }, org: { orgId: ORG, role: papel } }
      : { ok: false, response: new Response(null, { status: 403 }) },
  ),
}));
// Quais canais têm modelos é assunto do seam (testado em `templates-do-parceiro`); aqui só importa o sim ou não.
vi.mock("@/lib/channels/templates-fonte", () => ({
  fonteDeTemplates: () => (canalTemModelos ? "oficial" : null),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    throw new Error("a rota não pode passar por cima da RLS");
  },
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => clienteFalso() }));

/** Cliente que APLICA os filtros: um filtro esquecido na rota vaza linha aqui, como vazaria no banco. */
function clienteFalso() {
  return {
    from(tabela: string) {
      tabelasLidas.push(tabela);
      const iguais: Array<[string, unknown]> = [];
      let ou: string | null = null;
      let unica = false;
      const linhas = (): Record<string, unknown>[] => {
        if (tabela === "conversations") {
          return conversaVisivel
            ? [{ id: CONVERSA, organization_id: ORG, channel_session_id: NUMERO, channel_sessions: { provider: "o-canal" } }]
            : [];
        }
        return MODELOS.filter((linha) =>
          ou === null
            ? true
            : ou.split(",").some((cond) => {
                const [coluna, op, valor] = cond.split(".") as [keyof typeof linha, string, string];
                return op === "is" ? linha[coluna] === null : linha[coluna] === valor;
              }),
        );
      };
      const resposta = () => {
        const filtradas = linhas().filter((l) => iguais.every(([c, v]) => l[c] === v));
        return { data: unica ? (filtradas[0] ?? null) : filtradas, error: null };
      };
      const cadeia: Record<string, unknown> = new Proxy(
        {},
        {
          get(_alvo, metodo: string) {
            if (metodo === "then") return (r: (v: unknown) => unknown) => Promise.resolve(resposta()).then(r);
            return (...args: unknown[]) => {
              if (metodo === "eq") iguais.push([args[0] as string, args[1]]);
              if (metodo === "or") ou = args[0] as string;
              if (metodo === "maybeSingle") unica = true;
              return cadeia;
            };
          },
        },
      );
      return cadeia;
    },
  };
}

import { GET } from "./route";

const pedir = (id = CONVERSA) =>
  GET(new NextRequest(`http://localhost/api/v1/conversations/${id}/templates`), {
    params: Promise.resolve({ id }),
  });

beforeEach(() => {
  papel = "agent";
  conversaVisivel = true;
  canalTemModelos = true;
  tabelasLidas.length = 0;
});

describe("modelos da conversa", () => {
  it("CA-07: o agent recebe só os aprovados do número da conversa, com os campos a preencher", async () => {
    const res = await pedir();
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as { data: { templates: Array<{ name: string; slots: unknown[] }> } };
    expect(data.templates.map((t) => t.name).sort()).toEqual(["aprovado_antigo_sem_numero", "aprovado_do_numero"]);
    expect(data.templates[0]!.slots).toEqual([expect.objectContaining({ field: "1", expects: "text" })]);
  });

  it("CA-07: viewer recebe 403", async () => {
    papel = "viewer";
    expect((await pedir()).status).toBe(403);
    expect(tabelasLidas).toEqual([]);
  });

  it("CA-07: conversa que a pessoa não vê dá 404, sem ler modelo nenhum", async () => {
    conversaVisivel = false;
    expect((await pedir()).status).toBe(404);
    expect(tabelasLidas).toEqual(["conversations"]);
  });

  it("CA-07: id que não é uuid dá 404, sem consultar", async () => {
    expect((await pedir("x")).status).toBe(404);
    expect(tabelasLidas).toEqual([]);
  });

  it("CA-07: canal sem modelos devolve lista vazia, mesmo havendo linha antiga sem número", async () => {
    canalTemModelos = false;
    const { data } = (await (await pedir()).json()) as { data: { templates: unknown[] } };
    expect(data.templates).toEqual([]);
  });
});
