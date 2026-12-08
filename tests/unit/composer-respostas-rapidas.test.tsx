/**
 * Spec #71 (PRD-05, spec A) — respostas rápidas pelo teclado e variável sem valor.
 * `docs/specs/sdd/71-respostas-rapidas-e-janela/01-requisitos.md`.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const sendMock = vi.fn();
const createNoteMock = vi.fn();

const RESPOSTAS = [
  { id: "1", title: "Boas-vindas", body: "Olá {{nome_cliente}}, aqui é {{nome_atendente}}", shortcut: "boas" },
  { id: "2", title: "Boa noite", body: "Boa noite, {{primeiro_nome}}!", shortcut: "noite" },
];

vi.mock("@/hooks/inbox/useSendMessage", () => ({
  useSendMessage: () => ({ mutate: sendMock, isPending: false }),
}));
vi.mock("@/hooks/inbox/useCreateNote", () => ({
  useCreateNote: () => ({ mutate: createNoteMock, isPending: false }),
}));
vi.mock("@/hooks/inbox/useUploadMedia", () => ({
  useUploadMedia: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/inbox/useMessageTemplates", () => ({
  useMessageTemplates: () => ({ data: RESPOSTAS, isLoading: false }),
}));
vi.mock("@/hooks/inbox/useDraftReply", () => ({
  useDraftReply: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/inbox/useAssignableMembers", () => ({
  useAssignableMembers: () => ({ data: [], isLoading: false, isError: false }),
}));

// Sem provider de auth no teste: o gate de expediente fica aberto.
vi.mock("@/hooks/expediente/useExpediente", () => ({
  useExpedienteBarra: () => ({ barrado: false }),
}));

import { Composer } from "@/components/inbox/Composer";

function montar(props: Partial<ComponentProps<typeof Composer>> = {}) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Composer conversationId="conv-1" contactName="Ana Souza" attendantName="Bruno Lima" {...props} />
    </QueryClientProvider>,
  );
  return screen.getByLabelText(/^mensagem$/i) as HTMLTextAreaElement;
}

const digitar = (campo: HTMLElement, valor: string) => fireEvent.change(campo, { target: { value: valor } });
const tecla = (campo: HTMLElement, key: string) => fireEvent.keyDown(campo, { key });
const menu = () => screen.queryByRole("listbox", { name: /templates de script/i });

beforeEach(() => {
  sendMock.mockClear();
  createNoteMock.mockClear();
});

describe("menu / pelo teclado", () => {
  it("CA-01: ↓ e Enter escolhem a segunda resposta, sem enviar", () => {
    const campo = montar();
    digitar(campo, "/boa");
    tecla(campo, "ArrowDown");
    tecla(campo, "Enter");
    expect(campo).toHaveValue("Boa noite, Ana!");
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("CA-01: ↑ no primeiro item dá a volta e o item ativo fica marcado", () => {
    const campo = montar();
    digitar(campo, "/boa");
    tecla(campo, "ArrowUp");
    const opcoes = screen.getAllByRole("option");
    expect(opcoes.map((o) => o.getAttribute("aria-selected"))).toEqual(["false", "true"]);
  });

  it("CA-02: Esc fecha o menu e mantém o texto", () => {
    const campo = montar();
    digitar(campo, "/boa");
    expect(menu()).toBeInTheDocument();
    tecla(campo, "Escape");
    expect(menu()).not.toBeInTheDocument();
    expect(campo).toHaveValue("/boa");
  });

  it("CA-03: Enter sem resultado não envia nem insere", () => {
    const campo = montar();
    digitar(campo, "/zzz");
    tecla(campo, "Enter");
    expect(campo).toHaveValue("/zzz");
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("CA-04: a resposta escolhida recebe o nome do cliente e o do atendente", () => {
    const campo = montar();
    digitar(campo, "/boas");
    tecla(campo, "Enter");
    expect(campo).toHaveValue("Olá Ana Souza, aqui é Bruno Lima");
  });
});

describe("variável sem valor não vai ao cliente", () => {
  it("CA-15: Enter não envia e a tela cita a variável", () => {
    const campo = montar();
    digitar(campo, "Oi {{primeiro_nome}}, tudo bem?");
    tecla(campo, "Enter");
    expect(sendMock).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("{{primeiro_nome}}");
    expect(campo).toHaveValue("Oi {{primeiro_nome}}, tudo bem?");
  });

  it("CA-15: o botão Enviar também não envia", () => {
    const campo = montar();
    digitar(campo, "Aqui é {{ Nome_Atendente }}");
    fireEvent.click(screen.getByRole("button", { name: /^enviar$/i }));
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("CA-15: variável desconhecida não bloqueia", () => {
    const campo = montar();
    digitar(campo, "Cupom {{codigo}}");
    tecla(campo, "Enter");
    expect(sendMock).toHaveBeenCalledTimes(1);
  });

  it("CA-15: em nota interna o envio segue normal", () => {
    montar();
    fireEvent.click(screen.getByRole("button", { name: /nota interna/i }));
    const campo = screen.getByPlaceholderText(/nota interna/i);
    digitar(campo, "usar {{primeiro_nome}} aqui");
    tecla(campo, "Enter");
    expect(createNoteMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
