/**
 * Spec #71 (PRD-05) — o atendente preenche as variáveis do modelo no aviso de janela fechada (RF-04).
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const sendMock = vi.fn();
const getMock = vi.fn();

vi.mock("@/hooks/inbox/useSendMessage", () => ({
  useSendMessage: () => ({ mutate: sendMock, isPending: false }),
}));
vi.mock("@/lib/api/client", () => ({ apiClient: { get: (url: string) => getMock(url) } }));

import { JanelaFechadaAviso } from "@/components/inbox/JanelaFechadaAviso";

const campo = (field: string, label: string, expects = "text") => ({ field, label, expects });

const MODELOS = [
  {
    name: "retorno",
    language: "pt_BR",
    components: [
      { type: "HEADER", format: "TEXT", text: "Pedido {{1}}" },
      { type: "BODY", text: "Olá {{1}}, chegou." },
    ],
    slots: [campo("header:1", "cabeçalho: Pedido {{1}}"), campo("1", "corpo: Olá {{1}}, chegou.")],
  },
  {
    name: "foto",
    language: "pt_BR",
    components: [{ type: "HEADER", format: "IMAGE" }, { type: "BODY", text: "Veja a foto." }],
    slots: [campo("header:1", "cabeçalho: link da imagem", "image")],
  },
];

function montar(conversationId = "conv-1") {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const arvore = (id: string) => (
    <QueryClientProvider client={cliente}>
      <JanelaFechadaAviso conversationId={id} motivo="Janela fechada." />
    </QueryClientProvider>
  );
  const r = render(arvore(conversationId));
  return { trocarPara: (id: string) => r.rerender(arvore(id)) };
}

async function escolher(nome: string) {
  await screen.findByRole("option", { name: new RegExp(nome) });
  fireEvent.change(screen.getByRole("combobox", { name: /modelo aprovado/i }), {
    target: { value: `${nome}|pt_BR` },
  });
}

const preencher = (rotulo: RegExp, valor: string) =>
  fireEvent.change(screen.getByLabelText(rotulo), { target: { value: valor } });
const enviar = () => screen.getByRole("button", { name: /enviar modelo/i });

beforeEach(() => {
  sendMock.mockClear();
  getMock.mockReset();
  getMock.mockImplementation(async (url: string) => ({
    data: { templates: /^\/api\/v1\/conversations\/[^/]+\/templates$/.test(url) ? MODELOS : [] },
  }));
});

describe("modelo com variáveis no aviso de janela fechada", () => {
  it("CA-08: só habilita com todas preenchidas, e envia os valores e o texto montado", async () => {
    montar();
    await escolher("retorno");
    expect(enviar()).toBeDisabled();
    preencher(/Pedido \{\{1\}\}/, "123");
    expect(enviar()).toBeDisabled();
    preencher(/Olá \{\{1\}\}/, "   ");
    expect(enviar()).toBeDisabled();
    preencher(/Olá \{\{1\}\}/, "Ana");
    fireEvent.click(enviar());

    expect(sendMock).toHaveBeenCalledWith(
      expect.objectContaining({
        conversation_id: "conv-1",
        type: "template",
        template_name: "retorno",
        template_language: "pt_BR",
        template_values: { "header:1": "123", "1": "Ana" },
        body: "Pedido 123\n\nOlá Ana, chegou.",
      }),
      expect.anything(),
    );
  });

  it("CA-09: {{1}} do cabeçalho e {{1}} do corpo aparecem cada um no seu lugar", async () => {
    montar();
    await escolher("retorno");
    preencher(/Pedido \{\{1\}\}/, "123");
    preencher(/Olá \{\{1\}\}/, "Ana");
    expect(screen.getByTestId("previa-do-modelo").textContent).toBe("Pedido 123\n\nOlá Ana, chegou.");
  });

  it("CA-10: cabeçalho de imagem pede o link, e o link vai nos valores", async () => {
    montar();
    await escolher("foto");
    expect(enviar()).toBeDisabled();
    expect(screen.getByLabelText(/link da imagem/)).toHaveAttribute("type", "url");
    preencher(/link da imagem/, "https://exemplo.com/a.jpg");
    fireEvent.click(enviar());
    expect(sendMock).toHaveBeenCalledWith(
      expect.objectContaining({
        template_values: { "header:1": "https://exemplo.com/a.jpg" },
        body: "Veja a foto.",
      }),
      expect.anything(),
    );
  });

  it("CA-08: trocar de conversa não leva o que foi digitado para outro cliente", async () => {
    const { trocarPara } = montar("conv-1");
    await escolher("retorno");
    preencher(/Pedido \{\{1\}\}/, "123");
    trocarPara("conv-2");
    await escolher("retorno");
    expect(screen.getByLabelText(/Pedido \{\{1\}\}/)).toHaveValue("");
  });
});
