import { describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * P1a (piloto) — a sobrecarga de 2 argumentos de `fn_can_view_lead` NÃO EXISTE MAIS
 * (`docs/specs/sdd/263-unidades-departamentos-funis/04-tarefas.md`, tarefa 4.8, pendência 4 de segurança).
 *
 * Por quê: `fn_can_view_lead(org, dono)` decide só por papel e `visibility_mode`, SEM funil. Enquanto ela existir, qualquer
 * policy, função ou rota que a chame por engano devolve "pode ver" para um card de funil que a pessoa não alcança — e com o
 * `unit_access` ligado isso é vazamento entre unidades. A de 3 argumentos é a única porta, e agora é autossuficiente.
 *
 * O que este arquivo prova (todos sobre o catálogo do banco, sem dado):
 *   1. só existe a assinatura de 3 argumentos;
 *   2. nenhuma função de `public` chama `fn_can_view_lead` com 2 argumentos (o corpo de função SQL/plpgsql NÃO cria dependência
 *      no catálogo, então a prova é a leitura do texto, não `pg_depend`);
 *   3. nenhuma policy chama com 2 argumentos;
 *   4. nenhuma view chama com 2 argumentos;
 *   5. chamar com 2 argumentos falha ("function does not exist"), em vez de devolver um `true` sem funil.
 *
 * Sabotagem (feita à mão, ver o PR): recriar a de 2 argumentos reprova 1 e 5; fazer a de 3 argumentos voltar a delegar a ela
 * reprova 2.
 */

/** Conta os argumentos de nível zero de cada chamada `fn_can_view_lead(...)` no texto. */
function chamadasComSuaAridade(texto: string): number[] {
  const aridades: number[] = [];
  const re = /fn_can_view_lead\s*\(/g;
  while (re.exec(texto)) {
    let i = re.lastIndex;
    let profundidade = 1;
    let virgulas = 0;
    let vazio = true;
    while (i < texto.length && profundidade > 0) {
      const c = texto.charAt(i);
      if (c === "(") profundidade++;
      else if (c === ")") profundidade--;
      else if (c === "," && profundidade === 1) virgulas++;
      if (profundidade > 0 && !/\s/.test(c)) vazio = false;
      i++;
    }
    aridades.push(vazio ? 0 : virgulas + 1);
  }
  return aridades;
}

const lerJson = <T>(consulta: string): T => JSON.parse(sql(consulta).trim() || "[]") as T;

describe("fn_can_view_lead: a sobrecarga de 2 argumentos foi descartada", () => {
  it("1. só existe a assinatura de 3 argumentos", () => {
    const assinaturas = lerJson<string[]>(
      `select coalesce(json_agg(pg_get_function_identity_arguments(oid) order by 1), '[]'::json)
         from pg_proc where proname = 'fn_can_view_lead' and pronamespace = 'public'::regnamespace`,
    );
    expect(assinaturas).toEqual(["p_org uuid, p_owner_user_id uuid, p_pipeline uuid"]);
  });

  it("2. nenhuma função de public a chama com 2 argumentos", () => {
    const funcoes = lerJson<{ f: string; src: string }[]>(
      `select coalesce(json_agg(json_build_object('f', p.oid::regprocedure::text, 'src', p.prosrc)), '[]'::json)
         from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc ~ 'fn_can_view_lead\\s*\\('`,
    );
    expect(funcoes.length, "a varredura não achou nenhuma função que use fn_can_view_lead: o filtro está cego").toBeGreaterThan(0);
    const com2 = funcoes.filter((fn) => chamadasComSuaAridade(fn.src).some((n) => n !== 3)).map((fn) => fn.f);
    expect(com2).toEqual([]);
  });

  it("3. nenhuma policy a chama com 2 argumentos", () => {
    const policies = lerJson<{ t: string; p: string; q: string }[]>(
      `select coalesce(json_agg(json_build_object('t', tablename, 'p', policyname, 'q', coalesce(qual,'') || ' ' || coalesce(with_check,''))), '[]'::json)
         from pg_policies where schemaname = 'public' and (coalesce(qual,'') || coalesce(with_check,'')) ~ 'fn_can_view_lead'`,
    );
    expect(policies.length, "nenhuma policy usa fn_can_view_lead: o filtro está cego").toBeGreaterThan(0);
    const com2 = policies.filter((p) => chamadasComSuaAridade(p.q).some((n) => n !== 3)).map((p) => `${p.t}.${p.p}`);
    expect(com2).toEqual([]);
  });

  it("4. nenhuma view a chama com 2 argumentos", () => {
    const views = lerJson<{ v: string; d: string }[]>(
      `select coalesce(json_agg(json_build_object('v', viewname, 'd', definition)), '[]'::json)
         from pg_views where schemaname = 'public' and definition ~ 'fn_can_view_lead'`,
    );
    const com2 = views.filter((v) => chamadasComSuaAridade(v.d).some((n) => n !== 3)).map((v) => v.v);
    expect(com2).toEqual([]);
  });

  it("5. chamar com 2 argumentos falha em vez de devolver 'pode ver' sem funil", () => {
    let erro = "";
    try {
      sql(`select public.fn_can_view_lead('00000000-0000-4000-8000-000000000000'::uuid, null::uuid)`);
    } catch (err) {
      erro = String((err as { stderr?: Buffer | string }).stderr ?? "");
    }
    expect(erro).toMatch(/function public\.fn_can_view_lead\(uuid, uuid\) does not exist/);
  });

  it("o contador de argumentos entende chamadas aninhadas (controle da própria varredura)", () => {
    expect(chamadasComSuaAridade("x(fn_can_view_lead(a, b))")).toEqual([2]);
    expect(chamadasComSuaAridade("fn_can_view_lead(a, coalesce(b, c), d)")).toEqual([3]);
    expect(chamadasComSuaAridade("fn_can_view_lead(p_org, (p_negocio->>'owner_user_id')::uuid, v_pipeline)")).toEqual([3]);
  });
});
