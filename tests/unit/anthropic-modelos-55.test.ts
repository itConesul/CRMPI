/**
 * Os modelos Claude 5.5 recusam parâmetros que o CRM ainda manda.
 *
 * O classificador de sentimento chama o modelo com `temperature: 0`, e
 * `generateObject` com Anthropic pode forçar a escolha de ferramenta
 * (`tool_choice` `any`/`tool`). O Haiku 5.5, o Sonnet 5.5 e o Opus 5.5 recusam
 * `temperature` fora do padrão com HTTP 400, e o Sonnet 5.5 e o Opus 5.5
 * recusam também a ferramenta forçada.
 *
 * Quem protege o CRM disso é o `@ai-sdk/anthropic`: ele conhece cada modelo pelo
 * id e tira do pedido o que o modelo não aceita. A versão 4.0.16 não conhecia
 * nenhum dos três e mandava tudo; a partir da 4.0.75 conhece. Este teste prova
 * o comportamento no pedido que sai, com um `fetch` falso, para que um
 * lockfile que volte a uma versão antiga reprove aqui e não em produção, com o
 * cliente esperando resposta.
 */
import { createAnthropic } from "@ai-sdk/anthropic";
import { generateObject, generateText } from "ai";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { AGENT_MODELS } from "@/lib/ai/guardrails-schema";

const MODELOS_55 = ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"] as const;

function respostaDeTexto(model: string, texto: string): Response {
  return new Response(
    JSON.stringify({
      id: "msg_teste",
      type: "message",
      role: "assistant",
      model,
      content: [{ type: "text", text: texto }],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 5 },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

function provedorQueCaptura(model: string, texto: string) {
  const corpos: Array<Record<string, unknown>> = [];
  const provider = createAnthropic({
    apiKey: "sk-ant-teste",
    fetch: async (_url, init) => {
      corpos.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
      return respostaDeTexto(model, texto);
    },
  });
  return { provider, corpos };
}

describe("Claude 5.5 — o pedido que sai não leva o que o modelo recusa", () => {
  it.each(MODELOS_55)("%s: temperature 0 é retirada do pedido", async (model) => {
    const { provider, corpos } = provedorQueCaptura(model, "ok");

    await generateText({ model: provider(model), prompt: "oi", temperature: 0 });

    expect(corpos).toHaveLength(1);
    expect(corpos[0]?.model).toBe(model);
    expect(corpos[0]).not.toHaveProperty("temperature");
    expect(corpos[0]).not.toHaveProperty("top_p");
    expect(corpos[0]).not.toHaveProperty("top_k");
  });

  it.each(MODELOS_55)("%s: objeto estruturado não força ferramenta", async (model) => {
    const { provider, corpos } = provedorQueCaptura(model, '{"sentimento":"neutro"}');

    await generateObject({
      model: provider(model),
      schema: z.object({ sentimento: z.enum(["positivo", "neutro", "negativo"]) }),
      prompt: "classifique: tudo certo",
      temperature: 0,
    }).catch(() => undefined); // só interessa o pedido que saiu, não a resposta falsa

    expect(corpos.length).toBeGreaterThan(0);
    const toolChoice = corpos[0]?.tool_choice as { type?: string } | undefined;
    expect(["any", "tool"]).not.toContain(toolChoice?.type);
    expect(corpos[0]).not.toHaveProperty("temperature");
  });
});

describe("Claude 5.5 — o editor de agentes oferece a geração atual", () => {
  it("lista os três modelos 5.5 sem tirar os que já estão gravados em agentes", () => {
    for (const m of MODELOS_55) expect(AGENT_MODELS).toContain(`anthropic/${m}`);
    for (const legado of [
      "anthropic/claude-sonnet-4-6",
      "anthropic/claude-haiku-4-5",
      "anthropic/claude-opus-4-7",
    ]) {
      expect(AGENT_MODELS).toContain(legado);
    }
  });
});
