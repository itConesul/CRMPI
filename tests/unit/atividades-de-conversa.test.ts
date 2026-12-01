/**
 * CA-7 da T3.3 (#67): o vocabulário conversacional é UM. A lista que o backfill usa em SQL, o `ATIVIDADES_DE_CONVERSA` do
 * TypeScript e (depois) a policy da T4b têm de ser a mesma. Lista que diverge esconde linha de menos ou de mais, calada.
 *
 * E o emissor que nenhum teste de unidade alcança: o `ai_turn`, no meio de `executarTurnoDoAgente`. O compilador exige o
 * campo; aqui se confere, por AST, QUAL conversa ele passa.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { ACTIVITY_LABELS, ATIVIDADES_DE_CONVERSA } from "@/lib/leads/activity-vocabulary";

const RAIZ = join(__dirname, "..", "..");
const MARCADOR = "-- ---- crm_lead_activities.conversation_id (migration 0245) ----";

function listasDoBackfill(): string[][] {
  const texto = readFileSync(join(RAIZ, "supabase", "baseline.sql"), "utf8");
  const ini = texto.indexOf(MARCADOR);
  if (ini < 0) throw new Error("apêndice da 0245 ausente do baseline.sql");
  const prox = texto.indexOf("\n-- ---- ", ini + MARCADOR.length);
  const bloco = texto
    .slice(ini, prox < 0 ? undefined : prox)
    .split("\n")
    .filter((l) => !l.trimStart().startsWith("--"))
    .join("\n");
  // Toda lista de tipos que cita ao menos um tipo conversacional além do `ai_turn` sozinho.
  return [...bloco.matchAll(/\btype\s+(?:in\s*\(|=\s*any\s*\(\s*(?:array\s*\[|'\{))([^)\]}]+)/gi)].map((m) =>
    [...m[1]!.matchAll(/[a-z_]+/g)].map((x) => x[0]).filter((x) => x !== "text"),
  );
}

describe("ATIVIDADES_DE_CONVERSA", () => {
  it("são os oito, e todos são tipos do vocabulário", () => {
    expect([...ATIVIDADES_DE_CONVERSA].sort()).toEqual(
      [
        "ai_turn",
        "conversation_ai_paused",
        "conversation_claimed",
        "conversation_released",
        "conversation_transferred",
        "followup_scheduled",
        "handoff_resolved",
        "handoff_triggered",
      ].sort(),
    );
    for (const t of ATIVIDADES_DE_CONVERSA) expect(Object.keys(ACTIVITY_LABELS)).toContain(t);
  });

  it("é a mesma lista que o backfill do baseline usa", () => {
    const listas = listasDoBackfill();
    expect(listas.length, "nenhuma lista de tipos achada no bloco da 0245: a sonda está cega").toBeGreaterThan(0);
    for (const lista of listas) expect([...lista].sort()).toEqual([...ATIVIDADES_DE_CONVERSA].sort());
  });
});

describe("o `ai_turn` passa a conversa do turno", () => {
  it("`emitAgentActivityForContact({ type: 'ai_turn' })` leva `conversationId: input.conversationId`", () => {
    const caminho = join(RAIZ, "lib", "agent-engine", "agent", "inbound-turn.ts");
    const fonte = ts.createSourceFile(caminho, readFileSync(caminho, "utf8"), ts.ScriptTarget.Latest, true);
    const achados: Array<string | undefined> = [];
    const visitar = (no: ts.Node): void => {
      if (ts.isObjectLiteralExpression(no)) {
        const prop = (nome: string) =>
          no.properties.find(
            (p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && p.name.getText(fonte) === nome,
          )?.initializer.getText(fonte);
        if (prop("type") === "'ai_turn'") achados.push(prop("conversationId"));
      }
      ts.forEachChild(no, visitar);
    };
    visitar(fonte);
    expect(achados).toEqual(["input.conversationId"]);
  });

  it("`applyScheduleFollowup` recebe a conversa do turno (o tipo a aceita ausente)", () => {
    const caminho = join(RAIZ, "lib", "agent-engine", "agent", "inbound-turn.ts");
    const fonte = ts.createSourceFile(caminho, readFileSync(caminho, "utf8"), ts.ScriptTarget.Latest, true);
    const achados: Array<string | undefined> = [];
    const visitar = (no: ts.Node): void => {
      if (ts.isCallExpression(no) && no.expression.getText(fonte) === "applyScheduleFollowup") {
        const ids = no.arguments[2];
        const prop =
          ids && ts.isObjectLiteralExpression(ids)
            ? ids.properties.find(
                (p): p is ts.PropertyAssignment =>
                  ts.isPropertyAssignment(p) && p.name.getText(fonte) === "conversationId",
              )
            : undefined;
        achados.push(prop?.initializer.getText(fonte));
      }
      ts.forEachChild(no, visitar);
    };
    visitar(fonte);
    expect(achados).toEqual(["input.conversationId"]);
  });
});
