/**
 * `crm_list_tags` respeita o alcance do token (#67, T3.6, T4): o filtro entra na CONSULTA de `listarMarcadores`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as MarcadoresETime from "@/lib/operacao/marcadores-e-time";
import type { AtorDeVisibilidade } from "@/lib/visibilidade/regra";

const ORG = "22222222-2222-4222-8222-222222222222";
const SETOR_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const listarMarcadores = vi.fn(async (..._a: unknown[]) => []);
vi.mock("@/lib/operacao/marcadores-e-time", async (original) => ({
  ...(await original<typeof MarcadoresETime>()),
  listarMarcadores: (...a: unknown[]) => listarMarcadores(...a),
}));

let isolamentoLigado = true;
let falhaNaOrganizacao = false;
const supabaseFalso = () => ({
  from: () => ({
    select: () => ({
      eq: () => ({
        maybeSingle: async () =>
          falhaNaOrganizacao
            ? { data: null, error: { message: "detalhe interno do banco" } }
            : { data: { settings: { department_isolation: { enabled: isolamentoLigado } } }, error: null },
      }),
    }),
  }),
});
const ctxCom = (visibilidade: AtorDeVisibilidade) =>
  ({ organizationId: ORG, role: "agent", actor: { type: "ai_agent", id: "r1", agent_id: "a1" }, apiTokenId: "t", requestId: "r", visibilidade, supabase: supabaseFalso() }) as never;
const restrito = (setores: string[]): AtorDeVisibilidade => ({ tipo: "token", tokenId: "t1", organizationId: ORG, alcance: { setores } });
const empresaInteira: AtorDeVisibilidade = { tipo: "token", tokenId: "t1", organizationId: ORG, alcance: "organizacao" };
const nativo: AtorDeVisibilidade = { tipo: "sistema", motivo: "runtime nativo em processo" };
const filtroDe = () => (listarMarcadores.mock.calls.at(-1)![1] as { filtroDeAlcance: string | null }).filtroDeAlcance;

beforeEach(() => {
  listarMarcadores.mockClear();
  isolamentoLigado = true;
  falhaNaOrganizacao = false;
});

describe("crm_list_tags: o alcance", () => {
  it("token restrito: o filtro do alcance vai para a CONSULTA; lista de setores vazia: só as conversas sem setor", async () => {
    const { crmListTags } = await import("./operacao");
    await crmListTags.handler({ limit: 60 }, ctxCom(restrito([SETOR_A])));
    expect(filtroDe()).toBe(`department_id.is.null,department_id.in.(${SETOR_A})`);
    await crmListTags.handler({ limit: 60 }, ctxCom(restrito([])));
    expect(filtroDe()).toBe("department_id.is.null");
  });

  it("isolamento desligado, empresa inteira e runtime nativo: sem filtro", async () => {
    const { crmListTags } = await import("./operacao");
    isolamentoLigado = false;
    await crmListTags.handler({ limit: 60 }, ctxCom(restrito([SETOR_A])));
    await crmListTags.handler({ limit: 60 }, ctxCom(empresaInteira));
    await crmListTags.handler({ limit: 60 }, ctxCom(nativo));
    expect(listarMarcadores.mock.calls.map((c) => (c[1] as { filtroDeAlcance: string | null }).filtroDeAlcance)).toEqual([null, null, null]);
  });

  it("FALHA FECHADA: organização ilegível recusa, e a contagem nem é lida", async () => {
    const { crmListTags } = await import("./operacao");
    falhaNaOrganizacao = true;
    await expect(crmListTags.handler({ limit: 60 }, ctxCom(restrito([SETOR_A])))).rejects.toThrow();
    expect(listarMarcadores).not.toHaveBeenCalled();
  });
});
