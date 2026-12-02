import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { AVISOS_DE_CONVERSA } from "@/lib/inbox/aviso-de-conversa";

/**
 * VARREDURA DE EMISSORES (T3.3b da #67, spec `docs/specs/sdd/67-t3-3b-aviso-diz-a-conversa/`, RF-7).
 *
 * O compilador obriga a informar a conversa nos cinco kinds SEMPRE de conversa que passam por `insertInboxItem`. Ele NÃO enxerga:
 *  - o `handoff`, que é MISTO (entra no gate só por convenção) e já tem emissor com `refKind: 'conversation'`;
 *  - quem insere pelo cliente do supabase-js (`from("agent_inbox_items").insert(...)`);
 *  - o SQL cru (`insert into agent_inbox_items ...`).
 *
 * Esta varredura fecha esses três: todo emissor que declara `ref_kind`/`refKind` = 'conversation' tem de gravar `conversation_id`
 * (ou passar por `montaAvisoDeConversa`). Emissor NOVO que esquecer reprova aqui, no dia em que for escrito.
 *
 * Limite declarado: a varredura lê LITERAIS. `refKind` vindo de variável não é visto (nenhum emissor de hoje faz isso).
 * Lista de exceções: VAZIA de propósito. Uma entrada nova exige justificativa escrita aqui e só pode ser acrescentada com ela.
 */
const EXCECOES: Record<string, string> = {};

const RAIZ = join(__dirname, "..", "..");
const PASTAS = ["lib", "app", "workers"];

function arquivos(dir: string, acc: string[] = []): string[] {
  for (const nome of readdirSync(dir)) {
    if (nome === "node_modules" || nome === ".next") continue;
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) arquivos(caminho, acc);
    else if (/\.tsx?$/.test(nome) && !/\.(test|spec)\.tsx?$/.test(nome) && !nome.endsWith(".d.ts")) acc.push(caminho);
  }
  return acc;
}

interface Emissor {
  arquivo: string;
  linha: number;
  estilo: "insertInboxItem" | "supabase" | "sql";
  citaConversa: boolean;
  gravaConversa: boolean;
}

const temProp = (obj: ts.ObjectLiteralExpression, nome: string): ts.PropertyAssignment | undefined =>
  obj.properties.find(
    (p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === nome,
  );
const ehLiteral = (n: ts.Expression | undefined, valor: string): boolean =>
  !!n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && n.text === valor;

function varrer(caminho: string): Emissor[] {
  const texto = readFileSync(caminho, "utf8");
  if (!/agent_inbox_items|insertInboxItem/.test(texto)) return [];
  const sf = ts.createSourceFile(caminho, texto, ts.ScriptTarget.Latest, true);
  const achados: Emissor[] = [];
  const rel = relative(RAIZ, caminho).split("\\").join("/");
  const linhaDe = (n: ts.Node): number => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;

  const visita = (n: ts.Node): void => {
    // (1) insertInboxItem(pool, tenant, { ..., refKind: 'conversation', ... })
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === "insertInboxItem") {
      const entrada = n.arguments[2];
      if (entrada && ts.isObjectLiteralExpression(entrada)) {
        achados.push({
          arquivo: rel,
          linha: linhaDe(n),
          estilo: "insertInboxItem",
          citaConversa: ehLiteral(temProp(entrada, "refKind")?.initializer, "conversation"),
          gravaConversa: !!temProp(entrada, "conversationId"),
        });
      }
    }
    // (2) ...from("agent_inbox_items").insert({ ..., ref_kind: "conversation" }) ou .insert(montaAvisoDeConversa(...))
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === "insert") {
      const recebe = n.expression.expression;
      const daTabela =
        ts.isCallExpression(recebe) &&
        ts.isPropertyAccessExpression(recebe.expression) &&
        recebe.expression.name.text === "from" &&
        ehLiteral(recebe.arguments[0], "agent_inbox_items");
      const arg = n.arguments[0];
      if (daTabela && arg) {
        if (ts.isObjectLiteralExpression(arg)) {
          achados.push({
            arquivo: rel,
            linha: linhaDe(n),
            estilo: "supabase",
            citaConversa: ehLiteral(temProp(arg, "ref_kind")?.initializer, "conversation"),
            gravaConversa: !!temProp(arg, "conversation_id"),
          });
        } else if (ts.isCallExpression(arg) && ts.isIdentifier(arg.expression) && arg.expression.text === "montaAvisoDeConversa") {
          // O helper grava `conversation_id` por construção; o literal da linha é o primeiro argumento.
          const linha = arg.arguments[0];
          const cita = !!linha && ts.isObjectLiteralExpression(linha) && ehLiteral(temProp(linha, "ref_kind")?.initializer, "conversation");
          achados.push({ arquivo: rel, linha: linhaDe(n), estilo: "supabase", citaConversa: cita, gravaConversa: true });
        }
      }
    }
    // (3) SQL cru: um literal com `insert into agent_inbox_items`
    if (ts.isNoSubstitutionTemplateLiteral(n) || ts.isStringLiteral(n) || ts.isTemplateExpression(n)) {
      const sql = ts.isTemplateExpression(n) ? n.getText(sf) : n.text;
      if (/insert\s+into\s+(public\.)?agent_inbox_items/i.test(sql)) {
        const kindDeConversa = AVISOS_DE_CONVERSA.some((k) => sql.includes(`'${k}'`));
        achados.push({
          arquivo: rel,
          linha: linhaDe(n),
          estilo: "sql",
          citaConversa: /'conversation'/.test(sql) || kindDeConversa,
          gravaConversa: /conversation_id/.test(sql),
        });
      }
    }
    ts.forEachChild(n, visita);
  };
  visita(sf);
  return achados;
}

const todos: Emissor[] = PASTAS.flatMap((p) => arquivos(join(RAIZ, p))).flatMap(varrer);

describe("todo emissor que cita uma conversa grava `conversation_id` (T3.3b, RF-7)", () => {
  it("a varredura enxerga os três estilos e um número de emissores plausível (senão ela seria vazia)", () => {
    const estilos = new Set(todos.map((e) => e.estilo));
    expect([...estilos].sort()).toEqual(["insertInboxItem", "sql", "supabase"]);
    expect(todos.length, "a varredura achou poucos emissores: o padrão de busca quebrou?").toBeGreaterThanOrEqual(10);
    expect(todos.filter((e) => e.citaConversa).length).toBeGreaterThanOrEqual(6);
  });

  it("nenhum emissor cita uma conversa sem gravá-la", () => {
    const faltam = todos
      .filter((e) => e.citaConversa && !e.gravaConversa)
      .filter((e) => !(`${e.arquivo}:${e.linha}` in EXCECOES) && !(e.arquivo in EXCECOES))
      .map((e) => `${e.arquivo}:${e.linha} (${e.estilo})`);
    expect(
      faltam,
      "emissor de aviso que cita uma conversa (ref_kind='conversation', kind de AVISOS_DE_CONVERSA) sem gravar `conversation_id`. " +
        "Passe `conversationId` ao insertInboxItem, `conversation_id` ao insert, ou use `montaAvisoDeConversa`.",
    ).toEqual([]);
  });

  it("os emissores conhecidos estão sob a varredura (controle positivo, por arquivo)", () => {
    // Todos os emissores, e não só os que citam `conversation` por LITERAL: quem usa `montaAvisoDeConversa` com `ref_kind` condicional
    // (o `desfecho-do-envio`) não tem o literal, mas está sob a varredura do mesmo jeito.
    const arquivosVistos = new Set(todos.map((e) => e.arquivo));
    for (const f of [
      "lib/agent-engine/agent/inbound-turn.ts", // capabilities_missing (SQL), promise_unfulfilled e handoff de urgência
      "lib/agent-engine/agent/operator-turn.ts", // promise_unfulfilled
      "app/api/v1/cron/recover-stuck-messages/route.ts", // message_send_stuck
      "app/api/v1/cron/snooze-watcher/route.ts", // snooze_expired
      "lib/automation/desfecho-do-envio.ts", // message_send_stuck
      "lib/atendimento/aviso-caso-obsoleto.ts", // job_dead (misto), achado pela própria varredura
    ]) {
      expect(arquivosVistos, `${f} deixou de aparecer na varredura`).toContain(f);
    }
  });

  it("a lista de exceções está vazia", () => {
    expect(Object.keys(EXCECOES)).toEqual([]);
  });
});
