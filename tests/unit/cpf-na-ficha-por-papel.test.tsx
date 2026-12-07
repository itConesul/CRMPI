import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * O CPF NA FICHA, POR PAPEL (spec 264, P2; CA-12 a CA-14). A tela só ESPELHA a matriz de
 * `lib/contacts/cpf-papeis.ts` — quem decide é o servidor —, mas é ela que o usuário lê: o botão que não
 * deve existir não pode existir, e o CPF inteiro não pode estar no DOM antes da revelação nem depois dos 30 s.
 */

const post = vi.fn();
const mutateAsync = vi.fn();
vi.mock("@/lib/api/client", () => ({ apiClient: { post: (...a: unknown[]) => post(...a), get: vi.fn() } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/feedback/ApiErrorToast", () => ({ showApiError: vi.fn() }));
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));
vi.mock("@/hooks/contacts/useUpdateContact", () => ({
  useUpdateContact: () => ({ mutateAsync: (...a: unknown[]) => mutateAsync(...a), isPending: false }),
}));
vi.mock("@/hooks/contacts/useContact", () => ({ useContact: () => ({ data: undefined }) }));
vi.mock("@/hooks/contacts/useMergeContacts", () => ({ useMergeContacts: () => ({ mutateAsync: vi.fn(), isPending: false }) }));

import { CpfDoContato } from "@/components/contacts/CpfDoContato";
import { SEGUNDOS_COM_O_CPF_VISIVEL } from "@/components/contacts/RevealCpfDialog";

const CPF = "52998224725";

function ficha(papel: string, over: Partial<React.ComponentProps<typeof CpfDoContato>> = {}) {
  return render(
    <CpfDoContato
      contactId="c1"
      cpfAvailable
      cpfMasked={papel === "viewer" ? null : "•••.•••.•••-25"}
      papel={papel}
      somenteLeitura={false}
      {...over}
    />,
  );
}

const botao = (nome: RegExp) => screen.queryByRole("button", { name: nome });

beforeEach(() => {
  post.mockReset();
  mutateAsync.mockReset();
});
afterEach(() => vi.useRealTimers());

describe("botões por papel, com CPF já cadastrado", () => {
  it("viewer: só 'Informado', nenhum botão, nenhum dígito", () => {
    const { container } = ficha("viewer");
    expect(screen.getByTestId("cpf-informado")).toBeTruthy();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(container.textContent).not.toMatch(/\d{2}/);
  });

  it("agent: vê a máscara; não mostra, não troca, não remove", () => {
    ficha("agent");
    expect(screen.getByTestId("cpf-mascarado").textContent).toBe("•••.•••.•••-25");
    expect(botao(/^mostrar$/i)).toBeNull();
    expect(botao(/trocar/i)).toBeNull();
    expect(botao(/remover/i)).toBeNull();
  });

  for (const papel of ["manager", "admin"]) {
    it(`${papel}: mostra, troca e remove`, () => {
      ficha(papel);
      expect(botao(/^mostrar$/i)).toBeTruthy();
      expect(botao(/trocar/i)).toBeTruthy();
      expect(botao(/remover/i)).toBeTruthy();
    });
  }

  it("contato anonimizado ou sessão de suporte (somente leitura): nenhum botão", () => {
    ficha("admin", { somenteLeitura: true });
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});

describe("sem CPF cadastrado", () => {
  it("agent pode informar; viewer não", () => {
    const a = ficha("agent", { cpfAvailable: false, cpfMasked: null });
    expect(botao(/informar cpf/i)).toBeTruthy();
    a.unmount();
    ficha("viewer", { cpfAvailable: false, cpfMasked: null });
    expect(botao(/informar cpf/i)).toBeNull();
  });

  it("CPF inválido é recusado na tela e o servidor nem é chamado", async () => {
    ficha("agent", { cpfAvailable: false, cpfMasked: null });
    fireEvent.click(botao(/informar cpf/i)!);
    fireEvent.change(screen.getByTestId("cpf-campo"), { target: { value: "11111111111" } });
    fireEvent.click(botao(/salvar cpf/i)!);
    expect(screen.getByText("CPF inválido")).toBeTruthy();
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it("digitando, o campo formata com a máscara", () => {
    ficha("agent", { cpfAvailable: false, cpfMasked: null });
    fireEvent.click(botao(/informar cpf/i)!);
    fireEvent.change(screen.getByTestId("cpf-campo"), { target: { value: CPF } });
    expect((screen.getByTestId("cpf-campo") as HTMLInputElement).value).toBe("529.982.247-25");
  });

  it("colisão (409 cpf_in_use) mostra 'Já existe este CPF' e oferece abrir o outro contato", async () => {
    mutateAsync.mockRejectedValueOnce({ code: "cpf_in_use", details: { contact_id: "outro" } });
    ficha("agent", { cpfAvailable: false, cpfMasked: null });
    fireEvent.click(botao(/informar cpf/i)!);
    fireEvent.change(screen.getByTestId("cpf-campo"), { target: { value: CPF } });
    fireEvent.click(botao(/salvar cpf/i)!);
    const aviso = await screen.findByTestId("cpf-em-uso");
    expect(aviso.textContent).toContain("Já existe este CPF");
    // agent não junta: manda ao gerente
    expect(aviso.textContent).toContain("peça a um gerente");
    expect(within(aviso).queryByRole("button", { name: /juntar os dois/i })).toBeNull();
    expect(within(aviso).getByRole("link", { name: /abrir o contato/i }).getAttribute("href")).toBe("/app/contacts/outro");
  });

  it("colisão para manager oferece 'Juntar os dois'", async () => {
    mutateAsync.mockRejectedValueOnce({ code: "cpf_in_use", details: { contact_id: "outro" } });
    ficha("manager", { cpfAvailable: false, cpfMasked: null });
    fireEvent.click(botao(/informar cpf/i)!);
    fireEvent.change(screen.getByTestId("cpf-campo"), { target: { value: CPF } });
    fireEvent.click(botao(/salvar cpf/i)!);
    const aviso = await screen.findByTestId("cpf-em-uso");
    expect(within(aviso).getByRole("button", { name: /juntar os dois/i })).toBeTruthy();
  });
});


describe("revelar o CPF completo", () => {
  it("exige motivo; sem ele a rota não é chamada", async () => {
    ficha("manager");
    fireEvent.click(botao(/^mostrar$/i)!);
    fireEvent.click(screen.getByRole("button", { name: /mostrar cpf/i }));
    expect(post).not.toHaveBeenCalled();
    expect(screen.queryByTestId("cpf-revelado")).toBeNull();
  });

  it("recusa motivo que contém o CPF", () => {
    ficha("manager");
    fireEvent.click(botao(/^mostrar$/i)!);
    fireEvent.change(screen.getByLabelText(/motivo/i), { target: { value: `conferir ${CPF}` } });
    fireEvent.click(screen.getByRole("button", { name: /mostrar cpf/i }));
    expect(post).not.toHaveBeenCalled();
  });

  it("com motivo: chama a rota de revelação, mostra o CPF e o esconde em 30 s", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    post.mockResolvedValueOnce({ data: { cpf: CPF } });
    const { baseElement } = ficha("manager");
    // antes: o CPF inteiro NÃO está no DOM
    expect(baseElement.textContent).not.toContain("529.982.247");
    fireEvent.click(botao(/^mostrar$/i)!);
    fireEvent.change(screen.getByLabelText(/motivo/i), { target: { value: "Emitir nota fiscal" } });
    fireEvent.click(screen.getByRole("button", { name: /mostrar cpf/i }));

    await waitFor(() => expect(screen.getByTestId("cpf-revelado").textContent).toBe("529.982.247-25"));
    expect(post).toHaveBeenCalledWith("/api/v1/contacts/c1/cpf/reveal", { purpose: "Emitir nota fiscal" });

    await act(async () => {
      await vi.advanceTimersByTimeAsync((SEGUNDOS_COM_O_CPF_VISIVEL + 1) * 1000);
    });
    expect(screen.queryByTestId("cpf-revelado")).toBeNull();
    expect(baseElement.textContent).not.toContain("529.982.247");
  });

  it("ocultar descarta o valor imediatamente", async () => {
    post.mockResolvedValueOnce({ data: { cpf: CPF } });
    const { baseElement } = ficha("manager");
    fireEvent.click(botao(/^mostrar$/i)!);
    fireEvent.change(screen.getByLabelText(/motivo/i), { target: { value: "Emitir nota fiscal" } });
    fireEvent.click(screen.getByRole("button", { name: /mostrar cpf/i }));
    await screen.findByTestId("cpf-revelado");
    fireEvent.click(screen.getByRole("button", { name: /ocultar/i }));
    expect(baseElement.textContent).not.toContain("529.982.247");
  });
});
