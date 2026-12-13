/**
 * A tela da mensagem agendada (#71, spec B, T3).
 *
 *  - RF-11: o botão agenda o texto do campo numa data/hora, e a hora aparece COM o fuso.
 *  - CA-24: a conversa mostra as pendentes com data, hora e fuso; cancelar uma a tira da lista.
 *  - O composer só oferece agendar em RESPOSTA com texto (nota interna não sai do time).
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const postMock = vi.fn();
const deleteMock = vi.fn();
const getMock = vi.fn();
vi.mock("@/lib/api/client", () => ({
  apiClient: {
    get: (...a: unknown[]) => getMock(...a),
    post: (...a: unknown[]) => postMock(...a),
    delete: (...a: unknown[]) => deleteMock(...a),
  },
}));
const showApiErrorMock = vi.fn();
vi.mock("@/components/feedback/ApiErrorToast", () => ({ showApiError: (...a: unknown[]) => showApiErrorMock(...a) }));

vi.mock("@/hooks/inbox/useSendMessage", () => ({ useSendMessage: () => ({ mutate: vi.fn(), isPending: false }) }));
vi.mock("@/hooks/inbox/useCreateNote", () => ({ useCreateNote: () => ({ mutate: vi.fn(), isPending: false }) }));
vi.mock("@/hooks/inbox/useUploadMedia", () => ({ useUploadMedia: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
vi.mock("@/hooks/inbox/useMessageTemplates", () => ({ useMessageTemplates: () => ({ data: [], isLoading: false }) }));
vi.mock("@/hooks/inbox/useDraftReply", () => ({ useDraftReply: () => ({ mutate: vi.fn(), isPending: false }) }));
vi.mock("@/hooks/inbox/useAssignableMembers", () => ({
  useAssignableMembers: () => ({ data: [], isLoading: false, isError: false }),
}));
vi.mock("@/hooks/expediente/useExpediente", () => ({ useExpedienteBarra: () => ({ barrado: false }) }));

import { Composer } from "@/components/inbox/Composer";
import { MensagensAgendadasBanner } from "@/components/inbox/MensagensAgendadasBanner";
import { horaComFuso, instanteDoCampo } from "@/lib/mensagens-agendadas/horario";

const wrap = (ui: React.ReactNode) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>;

beforeEach(() => {
  // O Composer monta o painel de rascunhos e o seletor de contato, que leem pelo mesmo apiClient: cada um
  // recebe uma resposta vazia no formato que espera.
  getMock.mockReset().mockImplementation(async (path: string) =>
    path.includes("draft") ? { data: { drafts: [] } } : { data: [], meta: {} },
  );
  postMock.mockReset();
  deleteMock.mockReset();
  showApiErrorMock.mockReset();
});

describe("horario", () => {
  it("RF-11: converte o campo datetime-local em instante ISO e recusa vazio ou lixo", () => {
    expect(instanteDoCampo("2026-12-10T09:00")).toBe(new Date("2026-12-10T09:00").toISOString());
    expect(instanteDoCampo("")).toBeNull();
    expect(instanteDoCampo("amanhã")).toBeNull();
  });

  it("RF-11: a hora mostrada sempre carrega o fuso", () => {
    // O nome do fuso depende da máquina (BRT, GMT-3, UTC…): o que se garante é um token depois da hora.
    expect(horaComFuso("2026-12-10T12:00:00.000Z")).toMatch(/\d{2}:\d{2}\s+\S+$/);
  });
});

describe("MensagensAgendadasBanner", () => {
  const PENDENTES = [
    { id: "a1", conversation_id: "c1", author_user_id: "u1", body: "Lembrete de amanhã", scheduled_for: "2026-12-10T12:00:00.000Z", status: "pending", created_at: "x" },
    { id: "a2", conversation_id: "c1", author_user_id: "u1", body: "Segunda mensagem", scheduled_for: "2026-12-11T12:00:00.000Z", status: "pending", created_at: "x" },
  ];

  it("CA-24: mostra as duas pendentes com data, hora e fuso", async () => {
    getMock.mockResolvedValue({ data: PENDENTES });
    render(wrap(<MensagensAgendadasBanner conversationId="c1" />));
    expect(await screen.findByText("Lembrete de amanhã")).toBeInTheDocument();
    expect(screen.getByText("Segunda mensagem")).toBeInTheDocument();
    expect(screen.getAllByText(/\d{2}:\d{2}\s+\S+$/)).toHaveLength(2);
    expect(screen.getByText(/2 mensagens agendadas/)).toBeInTheDocument();
    expect(getMock).toHaveBeenCalledWith("/api/v1/conversations/c1/scheduled-messages");
  });

  it("CA-24: cancelar uma chama o DELETE dela e a lista recarregada a tira", async () => {
    getMock.mockResolvedValueOnce({ data: PENDENTES }).mockResolvedValue({ data: [PENDENTES[1]] });
    deleteMock.mockResolvedValue(undefined);
    render(wrap(<MensagensAgendadasBanner conversationId="c1" />));
    await screen.findByText("Lembrete de amanhã");

    fireEvent.click(screen.getAllByRole("button", { name: /cancelar/i })[0]!);

    await waitFor(() => expect(deleteMock).toHaveBeenCalledWith("/api/v1/conversations/c1/scheduled-messages/a1"));
    await waitFor(() => expect(screen.queryByText("Lembrete de amanhã")).not.toBeInTheDocument());
    expect(screen.getByText("Segunda mensagem")).toBeInTheDocument();
  });

  it("não renderiza nada quando não há pendente", async () => {
    getMock.mockResolvedValue({ data: [] });
    const { container } = render(wrap(<MensagensAgendadasBanner conversationId="c1" />));
    await waitFor(() => expect(getMock).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});

describe("Composer: botão de agendar", () => {
  const montar = (props: Partial<ComponentProps<typeof Composer>> = {}) => {
    render(wrap(<Composer conversationId="c1" {...props} />));
    return screen.getByLabelText(/^mensagem$/i) as HTMLTextAreaElement;
  };

  it("não aparece com o campo vazio", () => {
    montar();
    expect(screen.queryByRole("button", { name: /agendar envio/i })).not.toBeInTheDocument();
  });

  it("aparece em resposta com texto e não em nota interna", () => {
    const campo = montar();
    fireEvent.change(campo, { target: { value: "Oi!" } });
    expect(screen.getByRole("button", { name: /agendar envio/i })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: /nota interna/i }));
    expect(screen.queryByRole("button", { name: /agendar envio/i })).not.toBeInTheDocument();
  });

  it("não aparece enquanto há uma mensagem citada: a agendada não leva a citação e ela ficaria armada", () => {
    const campo = montar({ respondendo: { id: "m1", body: "Qual o preço?", direction: "inbound" }, onCancelarResposta: vi.fn() });
    fireEvent.change(campo, { target: { value: "Oi!" } });
    expect(screen.queryByRole("button", { name: /agendar envio/i })).not.toBeInTheDocument();
  });

  it("fica desligado com variável por preencher", () => {
    const campo = montar();
    fireEvent.change(campo, { target: { value: "Oi {{primeiro_nome}}" } });
    expect(screen.getByRole("button", { name: /agendar envio/i })).toBeDisabled();
  });

  it("RF-11: escolher data e hora cria a agendada com o texto do campo, mostra o fuso e limpa o campo", async () => {
    postMock.mockResolvedValue({ data: { id: "a1" } });
    const campo = montar();
    fireEvent.change(campo, { target: { value: "Oi, tudo bem?" } });

    fireEvent.click(screen.getByRole("button", { name: /agendar envio/i }));
    expect(screen.getByTestId("agendar-fuso")).toHaveTextContent(/fuso/i);
    const confirmar = screen.getByRole("button", { name: /^agendar$/i });
    expect(confirmar).toBeDisabled(); // sem data escolhida

    fireEvent.change(screen.getByLabelText(/data e hora/i), { target: { value: "2030-01-10T09:00" } });
    fireEvent.click(confirmar);

    await waitFor(() =>
      expect(postMock).toHaveBeenCalledWith("/api/v1/conversations/c1/scheduled-messages", {
        body: "Oi, tudo bem?",
        scheduled_for: new Date("2030-01-10T09:00").toISOString(),
      }),
    );
    await waitFor(() => expect(campo).toHaveValue(""));
  });

  it("recusa da rota vai ao toast e o texto do campo fica", async () => {
    postMock.mockRejectedValue(new Error("fora da janela"));
    const campo = montar();
    fireEvent.change(campo, { target: { value: "Oi!" } });
    fireEvent.click(screen.getByRole("button", { name: /agendar envio/i }));
    fireEvent.change(screen.getByLabelText(/data e hora/i), { target: { value: "2030-01-10T03:00" } });
    fireEvent.click(screen.getByRole("button", { name: /^agendar$/i }));

    await waitFor(() => expect(showApiErrorMock).toHaveBeenCalled());
    expect(campo).toHaveValue("Oi!");
  });
});
