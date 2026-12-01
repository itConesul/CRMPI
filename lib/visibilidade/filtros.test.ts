import { describe, expect, it } from "vitest";

import { filtroPostgrest, fragmentoSql } from "./filtros";
import type { RegraEfetiva } from "./regra";

/**
 * T3.4 / CA-3 (parte estrutural) e CA-5 (`regra "nada"` nunca vira "sem filtro").
 *
 * O filtro PostgREST aqui é verificado ESTRUTURALMENTE (a string gerada). Que o PostgREST de verdade
 * entenda essa sintaxe só se prova com uma rota real (T3.5) — a spec declara isso como NÃO PROVADO.
 * Que o FRAGMENTO SQL selecione o mesmo conjunto que a regra em memória é provado contra Postgres real
 * em `tests/invariants/visibilidade-ts-igual-sql.test.ts`.
 */

const EU = "22222222-2222-4222-8222-222222222222";
const SETOR_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SETOR_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ALVO = { assigned: "assigned_to_user_id", department: "department_id" };

describe("filtroPostgrest", () => {
  it("tudo: sem filtro (null)", () => {
    expect(filtroPostgrest({ tipo: "tudo" }, ALVO)).toBeNull();
  });

  it("nada: um filtro IMPOSSÍVEL, nunca null (null seria lido como 'sem filtro')", () => {
    const f = filtroPostgrest({ tipo: "nada" }, ALVO);
    expect(f).not.toBeNull();
    expect(f).toBe("and(assigned_to_user_id.is.null,assigned_to_user_id.not.is.null)");
  });

  it("agent em own: só o dono", () => {
    const r: RegraEfetiva = { tipo: "filtrada", donoId: EU, modo: "nada", setores: null };
    expect(filtroPostgrest(r, ALVO)).toBe(`assigned_to_user_id.eq.${EU}`);
  });

  it("agent em own_and_unassigned: o dono OU sem dono", () => {
    const r: RegraEfetiva = { tipo: "filtrada", donoId: EU, modo: "sem_dono", setores: null };
    expect(filtroPostgrest(r, ALVO)).toBe(`assigned_to_user_id.eq.${EU},assigned_to_user_id.is.null`);
  });

  it("agent com setor ligado em all: o dono OU (sem setor ou num dos seus)", () => {
    const r: RegraEfetiva = { tipo: "filtrada", donoId: EU, modo: "tudo", setores: [SETOR_A, SETOR_B] };
    expect(filtroPostgrest(r, ALVO)).toBe(
      `assigned_to_user_id.eq.${EU},or(department_id.is.null,department_id.in.(${SETOR_A},${SETOR_B}))`,
    );
  });

  it("agent com setor ligado em own_and_unassigned: o dono OU (sem dono E setor passa)", () => {
    const r: RegraEfetiva = { tipo: "filtrada", donoId: EU, modo: "sem_dono", setores: [SETOR_A] };
    expect(filtroPostgrest(r, ALVO)).toBe(
      `assigned_to_user_id.eq.${EU},and(assigned_to_user_id.is.null,or(department_id.is.null,department_id.in.(${SETOR_A})))`,
    );
  });

  it("viewer com setor ligado: sem setor OU num dos seus", () => {
    const r: RegraEfetiva = { tipo: "filtrada", donoId: null, modo: "tudo", setores: [SETOR_A] };
    expect(filtroPostgrest(r, ALVO)).toBe(`department_id.is.null,department_id.in.(${SETOR_A})`);
  });

  it("viewer sem nenhum setor: só as conversas sem setor", () => {
    const r: RegraEfetiva = { tipo: "filtrada", donoId: null, modo: "tudo", setores: [] };
    expect(filtroPostgrest(r, ALVO)).toBe("department_id.is.null");
  });

  it("filtrada sem dono e sem modo que deixe passar alguém: impossível, não vazio", () => {
    const r: RegraEfetiva = { tipo: "filtrada", donoId: null, modo: "nada", setores: null };
    expect(filtroPostgrest(r, ALVO)).toBe("and(assigned_to_user_id.is.null,assigned_to_user_id.not.is.null)");
  });

  it("recusa id que não é uuid: o valor entra numa string de filtro e não pode carregar sintaxe", () => {
    const r: RegraEfetiva = { tipo: "filtrada", donoId: "x),assigned_to_user_id.not.is.null,(y", modo: "nada", setores: null };
    expect(() => filtroPostgrest(r, ALVO)).toThrow(/uuid/i);
    const s: RegraEfetiva = { tipo: "filtrada", donoId: EU, modo: "tudo", setores: ["a,b"] };
    expect(() => filtroPostgrest(s, ALVO)).toThrow(/uuid/i);
  });

  it("recusa nome de coluna que não é identificador", () => {
    expect(() => filtroPostgrest({ tipo: "nada" }, { assigned: "a;drop", department: "d" })).toThrow(/coluna/i);
  });
});

describe("fragmentoSql", () => {
  it("tudo: true, sem parâmetros; nada: false, sem parâmetros", () => {
    expect(fragmentoSql({ tipo: "tudo" }, ALVO, 1)).toEqual({ sql: "true", params: [] });
    expect(fragmentoSql({ tipo: "nada" }, ALVO, 1)).toEqual({ sql: "false", params: [] });
  });

  it("agent em own: só o dono, parâmetro posicional", () => {
    const r: RegraEfetiva = { tipo: "filtrada", donoId: EU, modo: "nada", setores: null };
    expect(fragmentoSql(r, ALVO, 1)).toEqual({ sql: "(assigned_to_user_id = $1::uuid)", params: [EU] });
  });

  it("a numeração começa onde o chamador mandou (a consulta dele já tem parâmetros)", () => {
    const r: RegraEfetiva = { tipo: "filtrada", donoId: EU, modo: "sem_dono", setores: [SETOR_A] };
    const f = fragmentoSql(r, ALVO, 4);
    expect(f.sql).toBe(
      "(assigned_to_user_id = $4::uuid or (assigned_to_user_id is null and (department_id is null or department_id = any($5::uuid[]))))",
    );
    expect(f.params).toEqual([EU, [SETOR_A]]);
  });

  it("viewer com setor ligado, sem dono: só o ramo do setor", () => {
    const r: RegraEfetiva = { tipo: "filtrada", donoId: null, modo: "tudo", setores: [SETOR_A] };
    expect(fragmentoSql(r, ALVO, 1)).toEqual({
      sql: "((department_id is null or department_id = any($1::uuid[])))",
      params: [[SETOR_A]],
    });
  });

  it("filtrada que não deixa passar ninguém: false", () => {
    const r: RegraEfetiva = { tipo: "filtrada", donoId: null, modo: "nada", setores: null };
    expect(fragmentoSql(r, ALVO, 1)).toEqual({ sql: "false", params: [] });
  });

  it("nunca interpola valor: o texto não contém o uuid", () => {
    const r: RegraEfetiva = { tipo: "filtrada", donoId: EU, modo: "sem_dono", setores: [SETOR_A] };
    const { sql } = fragmentoSql(r, ALVO, 1);
    expect(sql).not.toContain(EU);
    expect(sql).not.toContain(SETOR_A);
  });

  it("recusa coluna que não é identificador e id que não é uuid", () => {
    expect(() => fragmentoSql({ tipo: "tudo" }, { assigned: "a; drop table x", department: "d" }, 1)).toThrow(/coluna/i);
    const r: RegraEfetiva = { tipo: "filtrada", donoId: "não-é-uuid", modo: "nada", setores: null };
    expect(() => fragmentoSql(r, ALVO, 1)).toThrow(/uuid/i);
  });

  it("aceita coluna qualificada por tabela (a consulta tem join)", () => {
    const f = fragmentoSql({ tipo: "filtrada", donoId: EU, modo: "nada", setores: null }, { assigned: "c.assigned_to_user_id", department: "c.department_id" }, 1);
    expect(f.sql).toBe("(c.assigned_to_user_id = $1::uuid)");
  });
});
