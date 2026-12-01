import { describe, expect, it } from "vitest";

import type { SupabaseClient } from "@supabase/supabase-js";

import { carregarAtor, carregarAtores, carregarContexto } from "./carregar";

/**
 * T3.4 / CA-5: a leitura do ator FALHA FECHADA. Se o contexto ou o ator não puderem ser resolvidos,
 * `carregar*` LANÇA e a rota responde erro; nunca devolve "sem restrição". É o contrário de
 * `lib/expediente/carregar.ts`, que falha aberta de propósito (um erro de banco não pode virar
 * "ninguém atende"); aqui, um erro de banco não pode virar "todos veem tudo".
 */

type Resposta = { data: unknown; error: { message: string } | null };

/** Cliente falso: uma resposta por tabela, e o registro de cada chamada (para provar o lote). */
function falso(respostas: Record<string, Resposta>) {
  const chamadas: Array<{ tabela: string; filtros: string[] }> = [];
  const db = {
    from(tabela: string) {
      const reg = { tabela, filtros: [] as string[] };
      chamadas.push(reg);
      const resp = respostas[tabela] ?? { data: null, error: { message: `tabela inesperada: ${tabela}` } };
      const q: Record<string, unknown> = {};
      const encadeia = (nome: string) => (...args: unknown[]) => {
        reg.filtros.push(`${nome}(${args.map((a) => JSON.stringify(a)).join(",")})`);
        return q;
      };
      for (const m of ["select", "eq", "in", "is"]) q[m] = encadeia(m);
      q.maybeSingle = () => Promise.resolve(resp);
      q.then = (ok: (v: Resposta) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(resp).then(ok, ko);
      return q;
    },
  } as unknown as SupabaseClient;
  return { db, chamadas };
}

const ORG = "11111111-1111-4111-8111-111111111111";
const U1 = "22222222-2222-4222-8222-222222222222";
const U2 = "33333333-3333-4333-8333-333333333333";
const S1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

describe("carregarContexto", () => {
  it("lê o modo e o interruptor de setor", async () => {
    const { db } = falso({
      organizations: { data: { settings: { visibility_mode: "all", department_isolation: { enabled: true } } }, error: null },
    });
    await expect(carregarContexto(db, ORG)).resolves.toEqual({ modo: "all", setorLigado: true });
  });

  it("ausente: modo own_and_unassigned (o default do banco) e setor DESLIGADO", async () => {
    const { db } = falso({ organizations: { data: { settings: {} }, error: null } });
    await expect(carregarContexto(db, ORG)).resolves.toEqual({ modo: "own_and_unassigned", setorLigado: false });
  });

  it("settings nulo (coluna nula) também cai nos defaults", async () => {
    const { db } = falso({ organizations: { data: { settings: null }, error: null } });
    await expect(carregarContexto(db, ORG)).resolves.toEqual({ modo: "own_and_unassigned", setorLigado: false });
  });

  it("modo desconhecido vira `own`, o ramo `else false` do SQL (nega, não libera)", async () => {
    const { db } = falso({ organizations: { data: { settings: { visibility_mode: "lixo" } }, error: null } });
    await expect(carregarContexto(db, ORG)).resolves.toMatchObject({ modo: "own" });
  });

  it("só `enabled === true` liga o setor ('true', 1 e {} não ligam)", async () => {
    for (const enabled of ["true", 1, {}, null, "sim"]) {
      const { db } = falso({ organizations: { data: { settings: { department_isolation: { enabled } } }, error: null } });
      await expect(carregarContexto(db, ORG)).resolves.toMatchObject({ setorLigado: false });
    }
  });

  it("FALHA FECHADA: erro de leitura lança", async () => {
    const { db } = falso({ organizations: { data: null, error: { message: "boom" } } });
    await expect(carregarContexto(db, ORG)).rejects.toThrow(/boom|contexto/i);
  });

  it("FALHA FECHADA: organização ausente (a RLS escondendo, ou id errado) lança, não vira default", async () => {
    const { db } = falso({ organizations: { data: null, error: null } });
    await expect(carregarContexto(db, ORG)).rejects.toThrow(/organiza/i);
  });
});

describe("carregarAtor", () => {
  it("devolve o usuário com o papel recebido e os setores lidos", async () => {
    const { db, chamadas } = falso({ department_members: { data: [{ department_id: S1 }], error: null } });
    const ator = await carregarAtor(db, { organizationId: ORG, userId: U1, papel: "agent" });
    expect(ator).toEqual({ tipo: "usuario", userId: U1, organizationId: ORG, papel: "agent", setores: [S1] });
    // sempre escopado pela organização E pelo usuário
    expect(chamadas[0]?.filtros).toContain(`eq("organization_id","${ORG}")`);
    expect(chamadas[0]?.filtros).toContain(`eq("user_id","${U1}")`);
  });

  it("sem vínculo com setor: lista vazia, não erro", async () => {
    const { db } = falso({ department_members: { data: [], error: null } });
    expect(await carregarAtor(db, { organizationId: ORG, userId: U1, papel: "viewer" })).toMatchObject({ tipo: "usuario", setores: [] });
  });

  it("FALHA FECHADA: erro de leitura lança", async () => {
    const { db } = falso({ department_members: { data: null, error: { message: "boom" } } });
    await expect(carregarAtor(db, { organizationId: ORG, userId: U1, papel: "agent" })).rejects.toThrow(/boom|setores/i);
  });

  it("FALHA FECHADA: papel ausente em tempo de execução lança (forçado com `as never`)", async () => {
    const { db } = falso({ department_members: { data: [], error: null } });
    await expect(carregarAtor(db, { organizationId: ORG, userId: U1, papel: undefined as never })).rejects.toThrow(/papel/i);
  });
});

describe("carregarAtores (lote, RNF-1)", () => {
  it("UMA consulta por tabela, não uma por destinatário", async () => {
    const { db, chamadas } = falso({
      user_organizations: { data: [{ user_id: U1, role: "agent" }, { user_id: U2, role: "manager" }], error: null },
      department_members: { data: [{ user_id: U1, department_id: S1 }], error: null },
    });
    const mapa = await carregarAtores(db, ORG, [U1, U2]);
    expect(chamadas.map((c) => c.tabela).sort()).toEqual(["department_members", "user_organizations"]);
    expect(mapa.get(U1)).toMatchObject({ papel: "agent", setores: [S1] });
    expect(mapa.get(U2)).toMatchObject({ papel: "manager", setores: [] });
  });

  it("só membros ATIVOS: filtra `revoked_at is null` (a revogação não esconde nem libera por esquecimento)", async () => {
    const { db, chamadas } = falso({
      user_organizations: { data: [], error: null },
      department_members: { data: [], error: null },
    });
    await carregarAtores(db, ORG, [U1]);
    const uo = chamadas.find((c) => c.tabela === "user_organizations")!;
    expect(uo.filtros).toContain('is("revoked_at",null)');
    expect(uo.filtros).toContain(`eq("organization_id","${ORG}")`);
  });

  it("quem não tem vínculo ativo vem com papel nulo, e portanto NÃO vê nada", async () => {
    const { db } = falso({
      user_organizations: { data: [{ user_id: U1, role: "agent" }], error: null },
      department_members: { data: [], error: null },
    });
    const mapa = await carregarAtores(db, ORG, [U1, U2]);
    expect(mapa.get(U2)).toMatchObject({ tipo: "usuario", papel: null, setores: [] });
  });

  it("lista vazia: mapa vazio e nenhuma consulta", async () => {
    const { db, chamadas } = falso({});
    expect((await carregarAtores(db, ORG, [])).size).toBe(0);
    expect(chamadas).toHaveLength(0);
  });

  it("FALHA FECHADA: erro em qualquer das duas leituras lança", async () => {
    const a = falso({ user_organizations: { data: null, error: { message: "boom" } }, department_members: { data: [], error: null } });
    await expect(carregarAtores(a.db, ORG, [U1])).rejects.toThrow();
    const b = falso({ user_organizations: { data: [], error: null }, department_members: { data: null, error: { message: "boom" } } });
    await expect(carregarAtores(b.db, ORG, [U1])).rejects.toThrow();
  });

  it("repetidos na entrada não geram duas entradas", async () => {
    const { db } = falso({ user_organizations: { data: [{ user_id: U1, role: "agent" }], error: null }, department_members: { data: [], error: null } });
    expect((await carregarAtores(db, ORG, [U1, U1])).size).toBe(1);
  });
});
