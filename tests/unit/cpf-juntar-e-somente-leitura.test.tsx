import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Revisão do #266: a fusão por CPF não promete o que não faz, avisa quando a cópia falha, avisa quando
 * conclui; e o modo somente-leitura não oferece "Trocar" nem para o CPF que não abre.
 */

const ATUAL = "c-atual";
const OUTRO = "c-outro";
const merge = vi.fn();
const toastWarning = vi.fn();
const toastSuccess = vi.fn();
let atualTemCpf = true;

vi.mock("sonner", () => ({ toast: { success: (...a: unknown[]) => toastSuccess(...a), warning: (...a: unknown[]) => toastWarning(...a), error: vi.fn() } }));
vi.mock("@/components/feedback/ApiErrorToast", () => ({ showApiError: vi.fn() }));
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));
vi.mock("@/hooks/contacts/useUpdateContact", () => ({ useUpdateContact: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
vi.mock("@/hooks/contacts/useMergeContacts", () => ({
  useMergeContacts: () => ({ mutateAsync: (...a: unknown[]) => merge(...a), isPending: false }),
}));
vi.mock("@/hooks/contacts/useContact", () => ({
  useContact: (id: string) => ({
    data: {
      data:
        id === ATUAL
          ? { id, name: "Atual", cpf_available: atualTemCpf, cpf_masked: atualTemCpf ? "•••.•••.•••-25" : null }
          : { id, name: "Outro", cpf_available: true, cpf_masked: "•••.•••.•••-35" },
    },
  }),
}));

import { CpfDoContato } from "@/components/contacts/CpfDoContato";
import { CpfEmUso } from "@/components/contacts/CpfEmUso";

async function abrirJuntar(onJuntado?: () => void) {
  render(<CpfEmUso outroId={OUTRO} atualId={ATUAL} papel="manager" onJuntado={onJuntado} />);
  fireEvent.click(screen.getByRole("button", { name: /juntar os dois/i }));
  return screen.findByText("Juntar estes cadastros?");
}
const manterAtual = () => fireEvent.click(screen.getByLabelText(/Atual/));

beforeEach(() => {
  merge.mockReset();
  merge.mockResolvedValue({ data: { nao_repontado: {} } });
  toastWarning.mockReset();
  toastSuccess.mockReset();
  atualTemCpf = true;
});

describe("juntar por CPF repetido", () => {
  it("contato atual COM CPF: não promete cópia, diz qual CPF fica e não pede a cópia", async () => {
    await abrirJuntar();
    manterAtual();
    expect(screen.getByTestId("cpf-fusao-aviso").textContent).toContain("continua com o CPF •••.•••.•••-25");
    expect(screen.queryByText("O CPF do outro cadastro será copiado para este.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Juntar contatos" }));
    await waitFor(() => expect(merge).toHaveBeenCalled());
    expect(merge.mock.calls[0]![0]).toEqual({ primary_contact_id: ATUAL, secondary_contact_ids: [OUTRO] });
  });

  it("manter o OUTRO, com CPF no atual: avisa que o CPF do atual não passa", async () => {
    await abrirJuntar();
    expect(screen.getByTestId("cpf-fusao-aviso").textContent).toContain("não passa para o que fica");
  });

  it("contato atual SEM CPF: promete e pede a cópia; copiado=false vira aviso, não sucesso", async () => {
    atualTemCpf = false;
    merge.mockResolvedValue({ data: { nao_repontado: {}, cpf: { copiado: false, motivo: "erro" } } });
    await abrirJuntar();
    manterAtual();
    expect(screen.getByTestId("cpf-fusao-aviso").textContent).toContain("será copiado");
    fireEvent.click(screen.getByRole("button", { name: "Juntar contatos" }));
    await waitFor(() => expect(toastWarning).toHaveBeenCalled());
    expect(merge.mock.calls[0]![0]).toMatchObject({ copy_cpf_from_contact_id: OUTRO });
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it("concluída mantendo o atual: avisa quem renderiza (para fechar o painel)", async () => {
    const onJuntado = vi.fn();
    await abrirJuntar(onJuntado);
    manterAtual();
    fireEvent.click(screen.getByRole("button", { name: "Juntar contatos" }));
    await waitFor(() => expect(onJuntado).toHaveBeenCalledTimes(1));
    expect(toastSuccess).toHaveBeenCalled();
  });
});

describe("somente leitura", () => {
  it("CPF que não abre: nenhum botão de troca, para nenhum papel", () => {
    render(<CpfDoContato contactId="c1" cpfAvailable cpfMasked={null} cpfUnreadable papel="admin" somenteLeitura />);
    expect(screen.queryByRole("button", { name: /trocar/i })).toBeNull();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("fora do somente-leitura, o CPF que não abre oferece 'Trocar' ao gerente", () => {
    render(<CpfDoContato contactId="c1" cpfAvailable cpfMasked={null} cpfUnreadable papel="manager" somenteLeitura={false} />);
    expect(screen.getByRole("button", { name: /trocar/i })).toBeTruthy();
  });
});
