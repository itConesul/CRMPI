import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { analisar, autenticaPessoa, conferirClassificada, TABELAS_PROTEGIDAS, type Achado } from "./visibilidade-varredura.analisador";
import { CLASSIFICADAS, GLOBS, POR_ARQUIVO, TETO } from "./visibilidade-varredura.excecoes";

/**
 * A VARREDURA QUE VIGIA QUEM LÊ CONVERSA SEM PASSAR PELA FUNÇÃO DE VISIBILIDADE
 * (T3.4 da #67, `docs/specs/sdd/67-t3-4-filtro-de-setor-no-servidor/02-design.md` §2.7; CA-6 e CA-7 de `03-testes.md`).
 *
 * Por que existe: o client admin (`service_role`) NÃO passa pela RLS. Quando a T4b ligar o isolamento por setor,
 * toda rota que lê conversa com client admin e não aplica a regra entrega ao `agent` de outro setor exatamente o que
 * a regra do dono existe para impedir. Sem este teste, a rota admin NOVA que ninguém lembrou de proteger nasce com o
 * vazamento e o CI fica verde.
 *
 * Três partes, e nenhuma basta sozinha (o mesmo desenho de `cron-audita-so-quando-ha-efeito.test.ts`):
 *  1. **CA-6 — o analisador acusa o que deve e deixa passar o que deve**, com UMA fonte sintética por forma de leitura.
 *     Sem isso, um analisador que nunca acusa nada passaria na parte 3 com louvor.
 *  2. **CA-7 — a lista de exceções é justificada e só encolhe.**
 *  3. **A árvore real:** nenhum arquivo de produção lê tabela protegida sem passar pela função, sem declarar ator
 *     `sistema` com motivo ou sem constar da lista. Registra, por categoria, QUANTAS chamadas reais foram acusadas.
 *
 * Analisador: `visibilidade-varredura.analisador.ts`. Lista: `visibilidade-varredura.excecoes.ts`.
 */

const SISTEMA_DECLARADO = `{ tipo: "sistema", motivo: "cron de teste" }`;

const formas = (a: Achado[]) => a.map((x) => x.forma).sort();

describe("CA-6 · o analisador acusa cada forma de leitura (fontes sintéticas)", () => {
  it("(a) `.from(\"event_log\").select(…)` com client admin REPROVA", () => {
    const a = analisar(
      `import { createAdminClient } from "@/lib/supabase/admin";
       export async function f() { const db = createAdminClient(); return db.from("event_log").select("*"); }`,
      "x.ts",
    );
    expect(formas(a)).toEqual(["admin"]);
    expect(a[0]?.tabela).toBe("event_log");
  });

  it("(a2) o client admin direto na cadeia também reprova", () => {
    const a = analisar(`export async function f() { return createAdminClient().from("conversations").select("id"); }`, "x.ts");
    expect(formas(a)).toEqual(["admin"]);
  });

  it("(b) `.from(tabela)` com admin (VARIÁVEL) REPROVA como indeterminado-tabela, e o template literal também", () => {
    const variavel = analisar(
      `export async function f(tabela: string) { const db = createAdminClient(); return db.from(tabela).select("*"); }`,
      "x.ts",
    );
    expect(formas(variavel)).toEqual(["indeterminado-tabela"]);
    const template = analisar(
      "export async function f(t: string) { const db = createAdminClient(); return db.from(`${t}`).select(\"*\"); }",
      "x.ts",
    );
    expect(formas(template)).toEqual(["indeterminado-tabela"]);
  });

  it("(c) leitura EMBUTIDA a partir de tabela desprotegida com admin REPROVA", () => {
    const a = analisar(
      `export async function f() { const db = createAdminClient(); return db.from("contacts").select("id, conversations(*)"); }`,
      "x.ts",
    );
    expect(formas(a)).toEqual(["embutida"]);
    expect(a[0]?.tabela).toBe("conversations");
  });

  it("(c2) `tabela!inner(...)` e alias também são embutidas", () => {
    const a = analisar(
      `export async function f() { const db = createAdminClient(); return db.from("contacts").select("id, c:conversations!inner(id)"); }`,
      "x.ts",
    );
    expect(formas(a)).toEqual(["embutida"]);
  });

  it("(d) SQL em `pg` com tabela protegida e SEM fragmento REPROVA", () => {
    const a = analisar(
      `import { Pool } from "pg";
       export async function f(pool: Pool) { return pool.query("select id from conversations where organization_id = $1", [1]); }`,
      "x.ts",
    );
    expect(formas(a)).toEqual(["pg"]);
    expect(a[0]?.tabela).toBe("conversations");
  });

  it("(d2) `join` e SQL em constante do mesmo arquivo também contam", () => {
    const a = analisar(
      `import type { Pool } from "pg";
       const SQL = "select m.id from contacts l join messages m on m.contact_id = l.id";
       export async function f(pool: Pool) { return pool.query(SQL); }`,
      "x.ts",
    );
    expect(formas(a)).toEqual(["pg"]);
  });

  it("(d3) `delete from` e `insert` SEM returning são ESCRITA e não são acusados; COM returning são leitura", () => {
    const escrita = analisar(
      `import { Pool } from "pg";
       export async function f(pool: Pool) { await pool.query("delete from messages where id = $1", [1]); await pool.query("insert into messages (id) values ($1)", [1]); }`,
      "x.ts",
    );
    expect(escrita).toEqual([]);
    const leitura = analisar(
      `import { Pool } from "pg";
       export async function f(pool: Pool) { return pool.query("update messages set body = $1 where id = $2 returning id", ["a", 1]); }`,
      "x.ts",
    );
    expect(formas(leitura)).toEqual(["pg"]);
  });

  it("(e) helper que recebe a tabela como argumento reprova NO `.from(tabela)`, não na chamada com o literal", () => {
    const fonte = `const db = createAdminClient();
async function ler(tabela: string) { return db.from(tabela).select("*"); }
export async function g() { return ler("event_log"); }`;
    const a = analisar(fonte, "x.ts");
    expect(a).toHaveLength(1);
    expect(a[0]?.forma).toBe("indeterminado-tabela");
    expect(a[0]?.linha).toBe(2);
  });

  it("(f) `.storage.from(bucket)` NÃO é acusado", () => {
    expect(
      analisar(
        `export async function f(b: string) { const db = createAdminClient(); await db.storage.from(b).upload("x", new Blob([])); await createAdminClient().storage.from("messages").remove(["x"]); }`,
        "x.ts",
      ),
    ).toEqual([]);
  });

  it("(g) `.insert(…)` sem `.select(` NÃO é acusado; `.update(…).select()` É", () => {
    const escrita = analisar(
      `export async function f() { const db = createAdminClient(); await db.from("messages").insert({ a: 1 }); await db.from("messages").delete().eq("id", 1); await db.from("messages").update({ a: 1 }).eq("id", 1); }`,
      "x.ts",
    );
    expect(escrita).toEqual([]);
    const devolve = analisar(
      `export async function f() { const db = createAdminClient(); return db.from("messages").update({ a: 1 }).eq("id", 1).select("id"); }`,
      "x.ts",
    );
    expect(formas(devolve)).toEqual(["admin"]);
  });

  it("(h) `crm_lead_activities` lida com admin REPROVA", () => {
    const a = analisar(
      `export async function f() { const db = createAdminClient(); return db.from("crm_lead_activities").select("*"); }`,
      "x.ts",
    );
    expect(formas(a)).toEqual(["admin"]);
    expect(a[0]?.tabela).toBe("crm_lead_activities");
  });

  it("(i1) com um RENDERIZADOR do módulo na mesma função, PASSA", () => {
    expect(
      analisar(
        `import { filtroPostgrest } from "@/lib/visibilidade/filtros";
         export async function f(regra: never) { const db = createAdminClient(); const filtro = filtroPostgrest(regra, { assigned: "a", department: "d" }); return db.from("conversations").select("id").or(filtro ?? "true"); }`,
        "x.ts",
      ),
    ).toEqual([]);
    expect(
      analisar(
        `import { fragmentoSql } from "@/lib/visibilidade/filtros";
         import { Pool } from "pg";
         export async function f(pool: Pool, regra: never) { const w = fragmentoSql(regra, { assigned: "a", department: "d" }, 1); return pool.query("select id from conversations where " + w.sql, w.params); }`,
        "x.ts",
      ),
    ).toEqual([]);
  });

  it("(i2) com ator `sistema` e MOTIVO no escopo, PASSA; sem motivo, REPROVA", () => {
    expect(
      analisar(
        `export async function f() { const ator = ${SISTEMA_DECLARADO}; const db = createAdminClient(); return db.from("conversations").select("id"); }`,
        "x.ts",
      ),
    ).toHaveLength(0);
    expect(
      analisar(
        `export async function f() { const ator = { tipo: "sistema", motivo: "" }; const db = createAdminClient(); return db.from("conversations").select("id"); }`,
        "x.ts",
      ),
    ).toHaveLength(1);
  });

  it("(i3) `sistema` declarado num arquivo que AUTENTICA PESSOA não vale (R-7): rota de pessoa não se esconde de `sistema`", () => {
    const a = analisar(
      `export async function GET() { const authz = await requireRole("agent"); const ator = ${SISTEMA_DECLARADO}; const db = createAdminClient(); return db.from("conversations").select("id"); }`,
      "x.ts",
    );
    expect(formas(a)).toEqual(["admin"]);
  });

  it("(i4) client de SESSÃO PASSA (a RLS vale)", () => {
    expect(
      analisar(
        `export async function f() { const supabase = await createClient(); return supabase.from("conversations").select("id, messages(*)"); }`,
        "x.ts",
      ),
    ).toEqual([]);
  });

  it("(j) client por PARÂMETRO é `indeterminado`, não seguro", () => {
    const a = analisar(
      `export async function f(db: SupabaseClient) { return db.from("conversations").select("id"); }`,
      "x.ts",
    );
    expect(formas(a)).toEqual(["indeterminado"]);
  });

  it("(k) `const cliente = pode ? admin : supabase` é admin: o ramo mais perigoso vence", () => {
    const a = analisar(
      `export async function f(pode: boolean) { const admin = createAdminClient(); const supabase = await createClient(); const cliente = pode ? admin : supabase; return cliente.from("event_log").select("*"); }`,
      "x.ts",
    );
    expect(formas(a)).toEqual(["admin"]);
  });

  it("(l) tabela DESPROTEGIDA com admin não é acusada, e comentário/string que cita a regra também não", () => {
    expect(
      analisar(
        `// .from("conversations") com admin é o defeito que esta varredura pega
         export async function f() { const db = createAdminClient(); const doc = 'db.from("conversations")'; return db.from("contacts").select("id"); }`,
        "x.ts",
      ),
    ).toEqual([]);
  });

  // ─── ajustes da review do #160 ──────────────────────────────────────────────────────────────────────────────────

  it("(d4) SQL em `.query(…)` SEM importar `pg` também é visto: o pool compartilhado chega por `getRequestPool()` ou por parâmetro", () => {
    const a = analisar(
      `import { getRequestPool } from "@/lib/db/pool";
       export async function f(id: string) { const pool = getRequestPool(); return pool.query("select id from agent_cases where conversation_id = $1", [id]); }`,
      "x.ts",
    );
    expect(formas(a)).toEqual(["pg"]);
    expect(a[0]?.tabela).toBe("agent_cases");
  });

  it("(d5) texto que não cita tabela protegida em `from`/`join` não é acusado, mesmo num `.query(…)`", () => {
    expect(
      analisar(`export async function f(pool: Pool) { return pool.query("select count(*) from contacts where id = $1", [1]); }`, "x.ts"),
    ).toEqual([]);
  });

  it("(m) a legitimidade é POR CONSULTA: uma consulta filtrada NÃO silencia a outra da mesma função (supabase-js)", () => {
    const a = analisar(
      `import { filtroPostgrest } from "@/lib/visibilidade/filtros";
       export async function f(regra: never) {
         const db = createAdminClient();
         const filtro = filtroPostgrest(regra, { assigned: "a", department: "d" });
         const filtradas = await db.from("conversations").select("id").or(filtro ?? "true");
         const solta = await db.from("messages").select("id");
         return [filtradas, solta];
       }`,
      "x.ts",
    );
    expect(a).toHaveLength(1);
    expect(a[0]?.tabela).toBe("messages");
    expect(a[0]?.linha).toBe(6);
  });

  it("(m2) o MESMO vale para SQL: o fragmento numa consulta não livra a consulta ao lado", () => {
    const a = analisar(
      `import { fragmentoSql } from "@/lib/visibilidade/filtros";
       export async function f(pool: Pool, regra: never) {
         const w = fragmentoSql(regra, { assigned: "a", department: "d" }, 1);
         const ok = await pool.query("select id from conversations where " + w.sql, w.params);
         const solta = await pool.query("select id from messages where organization_id = $1", [1]);
         return [ok, solta];
       }`,
      "x.ts",
    );
    expect(a).toHaveLength(1);
    expect(a[0]?.tabela).toBe("messages");
  });

  it("(m3) o filtro pode vir numa variável derivada (ponto fixo): `const texto = … + w.sql` passa", () => {
    expect(
      analisar(
        `import { fragmentoSql } from "@/lib/visibilidade/filtros";
         export async function f(pool: Pool, regra: never) {
           const w = fragmentoSql(regra, { assigned: "a", department: "d" }, 1);
           const texto = "select id from conversations where " + w.sql;
           return pool.query(texto, w.params);
         }`,
        "x.ts",
      ),
    ).toEqual([]);
  });

  it("(m4) um filtro calculado e NÃO usado na consulta não a livra", () => {
    const a = analisar(
      `import { filtroPostgrest } from "@/lib/visibilidade/filtros";
       export async function f(regra: never) {
         const db = createAdminClient();
         const naoUsado = filtroPostgrest(regra, { assigned: "a", department: "d" });
         return db.from("conversations").select("id");
       }`,
      "x.ts",
    );
    expect(formas(a)).toEqual(["admin"]);
  });

  it("(m5) o resultado conferido por `podeVerConversa` PASSA; o predicado sobre OUTRA variável não livra", () => {
    const conferido = analisar(
      `import { podeVerConversa } from "@/lib/visibilidade/regra";
       export async function f(ator: never, ctx: never, id: string) {
         const db = createAdminClient();
         const { data: row } = await db.from("conversations").select("id, assigned_to_user_id, department_id").eq("id", id).maybeSingle();
         if (!row || !podeVerConversa(ator, ctx, { assignedToUserId: row.assigned_to_user_id, departmentId: row.department_id })) return null;
         return row;
       }`,
      "x.ts",
    );
    expect(conferido).toEqual([]);
    const outra = analisar(
      `import { podeVerConversa } from "@/lib/visibilidade/regra";
       export async function f(ator: never, ctx: never, id: string, outra: { a: string | null; d: string | null }) {
         const db = createAdminClient();
         const { data: row } = await db.from("conversations").select("id").eq("id", id).maybeSingle();
         if (!podeVerConversa(ator, ctx, { assignedToUserId: outra.a, departmentId: outra.d })) return null;
         return row;
       }`,
      "x.ts",
    );
    expect(formas(outra)).toEqual(["admin"]);
  });

  it("(n) client DESESTRUTURADO é acusado: `({ db }: Deps)` e `const { supabase } = ctx` como indeterminado, `const { admin } = ctx` como admin", () => {
    const param = analisar(`export async function f({ db }: Deps) { return db.from("conversations").select("id"); }`, "x.ts");
    expect(formas(param)).toEqual(["indeterminado"]);
    const ctx = analisar(`export async function f(ctx: Ctx) { const { supabase } = ctx; return supabase.from("messages").select("id"); }`, "x.ts");
    expect(formas(ctx)).toEqual(["indeterminado"]);
    const admin = analisar(`export async function f(ctx: Ctx) { const { admin } = ctx; return admin.from("messages").select("id"); }`, "x.ts");
    expect(formas(admin)).toEqual(["admin"]);
    const alias = analisar(`export async function f({ admin: leitor }: Ctx) { return leitor.from("messages").select("id"); }`, "x.ts");
    expect(formas(alias)).toEqual(["admin"]);
  });

  it("(o) `createClient` importado DIRETO de `@supabase/supabase-js` com a service role é admin; o de sessão do repositório não", () => {
    const direto = analisar(
      `import { createClient } from "@supabase/supabase-js";
       export async function f() { const db = createClient(process.env.URL!, process.env.SERVICE_ROLE_KEY!); return db.from("conversations").select("id"); }`,
      "x.ts",
    );
    expect(formas(direto)).toEqual(["admin"]);
    const alias = analisar(
      `import { createClient as criar } from "@supabase/supabase-js";
       export async function f() { return criar("u", "k").from("messages").select("id"); }`,
      "x.ts",
    );
    expect(formas(alias)).toEqual(["admin"]);
    const sessao = analisar(
      `import { createClient } from "@/lib/supabase/server";
       export async function f() { const db = await createClient(); return db.from("conversations").select("id"); }`,
      "x.ts",
    );
    expect(sessao).toEqual([]);
  });

  it("o conjunto protegido tem as 29 tabelas (20 do F6 + 5 da spec + 4 de card, funil e etapa do P1d-3)", () => {
    expect(TABELAS_PROTEGIDAS).toHaveLength(29);
    for (const t of ["crm_leads", "crm_pipelines", "crm_stages", "crm_lead_links"]) expect(TABELAS_PROTEGIDAS).toContain(t);
    expect(TABELAS_PROTEGIDAS).toContain("crm_lead_activities");
    expect(TABELAS_PROTEGIDAS).not.toContain("ai_chunks"); // fora por escolha, depende da P-B da T3.2
  });
});

// ─── a árvore real ──────────────────────────────────────────────────────────────────────────────
const RAIZ = join(__dirname, "..", "..");

function arquivos(dir: string, acc: string[] = []): string[] {
  for (const nome of readdirSync(dir)) {
    if (nome === "node_modules" || nome === ".next") continue;
    const p = join(dir, nome);
    if (statSync(p).isDirectory()) arquivos(p, acc);
    else if (/\.(ts|tsx)$/.test(nome) && !/\.(test|spec)\./.test(nome) && nome !== "database.types.ts") acc.push(p);
  }
  return acc;
}

const porArquivo = new Map<string, { categoria: string }>([...POR_ARQUIVO, ...CLASSIFICADAS].map((e) => [e.arquivo, e]));
const daLista = (arquivo: string) => porArquivo.get(arquivo) ?? GLOBS.find((g) => arquivo.startsWith(g.prefixo));

let todos: string[] = [];
let achados: Achado[] = [];

beforeAll(() => {
  todos = ["app", "lib", "workers"].flatMap((r) => arquivos(join(RAIZ, r))).map((f) => relative(RAIZ, f).replace(/\\/g, "/"));
  achados = todos.flatMap((rel) => analisar(readFileSync(join(RAIZ, rel), "utf8"), rel));
}, 120_000);

describe("CA-7 · a lista de exceções é justificada e só encolhe", () => {
  it("toda entrada tem categoria e motivo; a dívida tem destino", () => {
    for (const g of GLOBS) {
      expect(g.motivo.trim(), `glob ${g.prefixo} sem motivo`).not.toBe("");
      expect(["sistema", "plataforma"]).toContain(g.categoria);
    }
    for (const e of POR_ARQUIVO) {
      expect(e.motivo.trim(), `${e.arquivo} sem motivo`).not.toBe("");
      expect(["pessoa", "mcp", "indeterminado", "sistema", "plataforma"]).toContain(e.categoria);
      if (e.categoria === "pessoa" || e.categoria === "mcp" || e.categoria === "indeterminado") {
        expect((e.destino ?? "").trim(), `${e.arquivo} é dívida e não diz quem a paga`).not.toBe("");
      }
    }
  });

  it("`sistema` e `plataforma` são por prefixo (diretório ou arquivo único); `pessoa`, `mcp` e `indeterminado` são por arquivo", () => {
    for (const g of GLOBS) expect(g.prefixo.endsWith("/") || g.prefixo.endsWith(".ts"), g.prefixo).toBe(true);
    for (const e of POR_ARQUIVO) {
      expect(e.categoria === "sistema" || e.categoria === "plataforma", `${e.arquivo}: sistema e plataforma entram por prefixo`).toBe(false);
      expect(e.arquivo.endsWith(".ts") || e.arquivo.endsWith(".tsx"), `${e.arquivo} não é um arquivo`).toBe(true);
    }
  });

  it("sem duplicata", () => {
    expect(new Set(POR_ARQUIVO.map((e) => e.arquivo)).size).toBe(POR_ARQUIVO.length);
    expect(new Set(GLOBS.map((g) => g.prefixo)).size).toBe(GLOBS.length);
  });

  it("a contagem de dívida é EXATAMENTE o teto: nem acima (alguém acrescentou), nem abaixo (pagou e não baixou o teto)", () => {
    const conta = (c: string) => POR_ARQUIVO.filter((e) => e.categoria === c).length;
    expect({ pessoa: conta("pessoa"), mcp: conta("mcp"), indeterminado: conta("indeterminado") }).toEqual(TETO);
  });

  it("toda entrada por arquivo existe e AINDA tem achado: a que não tem é dívida paga, e o teto tem de descer", () => {
    for (const e of POR_ARQUIVO) {
      expect(existsSync(join(RAIZ, e.arquivo)), `${e.arquivo} não existe mais: apague a linha e baixe o teto`).toBe(true);
      const n = achados.filter((a) => a.arquivo === e.arquivo).length;
      expect(n, `Perdeu dívida: ${e.arquivo} já não acusa nada. A dívida encolheu — apague a linha e BAIXE o teto.`).toBeGreaterThan(0);
    }
  });

  it("R-7: arquivo coberto por prefixo `sistema` NÃO autentica pessoa (`requireRole`/`loadAuthUser`)", () => {
    const culpados = todos.filter((rel) => {
      if (porArquivo.has(rel)) return false;
      const g = GLOBS.find((x) => x.categoria === "sistema" && rel.startsWith(x.prefixo));
      return g !== undefined && autenticaPessoa(readFileSync(join(RAIZ, rel), "utf8"), rel);
    });
    expect(culpados, "rota de pessoa escondida em `sistema`: mova para `pessoa` por arquivo").toEqual([]);
  });
});

describe("CA-7 · `classificada`: a categoria permanente que dispensa a função, e só com a prova (T3.5, Q-1)", () => {
  const ok = {
    arquivo: "app/api/v1/x/route.ts",
    motivo: "só manager+",
    propriedade: "papel-minimo",
    papelMinimo: "manager",
    teste: "app/api/v1/x/route.test.ts",
    leituras: [{ forma: "admin", tabela: "event_log" }],
  };
  const real = [{ forma: "admin", tabela: "event_log" }];

  it("uma entrada que confere (leituras iguais, teste existe) não tem problema", () => {
    expect(conferirClassificada(ok, real, true)).toEqual([]);
  });

  it("leitura NOVA no arquivo (a chamada admin acrescentada depois) reprova até ser classificada", () => {
    const novo = [...real, { forma: "admin", tabela: "conversations" }];
    expect(conferirClassificada(ok, novo, true).join("|")).toContain("NÃO classificada");
  });

  it("a MESMA tabela lida uma segunda vez também reprova: a contagem entra", () => {
    expect(conferirClassificada(ok, [...real, ...real], true).join("|")).toContain("no arquivo (1x)");
  });

  it("leitura declarada que o analisador já não acusa reprova (a classificação não envelhece em silêncio)", () => {
    expect(conferirClassificada(ok, [], true).join("|")).toContain("já não acusa");
  });

  it("papel-minimo com agent ou viewer não dispensa a função; sem papelMinimo também não", () => {
    expect(conferirClassificada({ ...ok, papelMinimo: "agent" }, real, true).join("|")).toContain("agent e viewer não dispensam");
    expect(conferirClassificada({ ...ok, papelMinimo: undefined }, real, true).join("|")).toContain("papel-minimo exige");
  });

  it("sem motivo, sem teste que exista, propriedade inventada ou sem leituras: reprova", () => {
    expect(conferirClassificada({ ...ok, motivo: " " }, real, true).join("|")).toContain("sem motivo");
    expect(conferirClassificada(ok, real, false).join("|")).toContain("teste que prova a propriedade não existe");
    expect(conferirClassificada({ ...ok, propriedade: "confia-em-mim" }, real, true).join("|")).toContain("propriedade inválida");
    expect(conferirClassificada({ ...ok, leituras: [] }, [], true).join("|")).toContain("sem leituras declaradas");
  });

  it("alcance-do-token confere sem papelMinimo, e reprova com ele", () => {
    expect(conferirClassificada({ ...ok, propriedade: "alcance-do-token", papelMinimo: undefined }, real, true)).toEqual([]);
    expect(conferirClassificada({ ...ok, propriedade: "alcance-do-token" }, real, true).join("|")).toContain("papelMinimo só vale");
  });

  it("sessao-primeiro não leva papelMinimo", () => {
    expect(conferirClassificada({ ...ok, propriedade: "sessao-primeiro" }, real, true).join("|")).toContain("papelMinimo só vale");
  });

  it("a lista real: por arquivo, sem duplicata, sem estar também na dívida, e cada entrada CONFERE contra os achados da árvore", () => {
    const naDivida = new Set(POR_ARQUIVO.map((x) => x.arquivo));
    expect(new Set(CLASSIFICADAS.map((x) => x.arquivo)).size).toBe(CLASSIFICADAS.length);
    for (const c of CLASSIFICADAS) {
      expect(naDivida.has(c.arquivo), `${c.arquivo} está na dívida E classificado: escolha uma`).toBe(false);
      expect(existsSync(join(RAIZ, c.arquivo)), `${c.arquivo} não existe mais`).toBe(true);
      const problemas = conferirClassificada(c, achados.filter((a) => a.arquivo === c.arquivo), existsSync(join(RAIZ, c.teste)));
      expect(problemas, `${c.arquivo}: ${problemas.join("; ")}`).toEqual([]);
    }
  });
});

describe("a árvore real · ninguém lê tabela protegida sem passar pela função", () => {
  it("todo achado está coberto pela lista de exceções", () => {
    const descobertos = achados.filter((a) => daLista(a.arquivo) === undefined);
    expect(
      descobertos.map((a) => `${a.arquivo}:${a.linha} (${a.forma}${a.tabela ? ` ${a.tabela}` : ""})`),
      "Leitura de tabela protegida sem passar por lib/visibilidade/ e fora da lista de exceções. " +
        "Use filtroPostgrest/fragmentoSql/podeVerConversa (ver lib/visibilidade/), declare ator `sistema` com motivo, " +
        "ou — se for processo sem pessoa — o arquivo precisa estar sob um prefixo `sistema`. NÃO acrescente à lista de dívida.",
    ).toEqual([]);
  });

  it("registra a medição: quantas chamadas reais a varredura acusa, por categoria (entra em 05-revisao.md)", () => {
    const por: Record<string, number> = {};
    for (const a of achados) {
      const c = daLista(a.arquivo)?.categoria ?? "SEM LISTA";
      por[c] = (por[c] ?? 0) + 1;
    }
    // Não afirma um número (envelheceria): afirma que cada chamada acusada tem categoria.
    expect(por["SEM LISTA"]).toBeUndefined();
    expect(Object.values(por).reduce((s, n) => s + n, 0)).toBe(achados.length);
  });
});
