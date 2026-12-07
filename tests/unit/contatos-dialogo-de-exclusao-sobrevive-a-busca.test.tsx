/**
 * O diálogo "Excluir contato?" não some quando a busca recarrega a lista (#142).
 *
 * O defeito: a busca tem debounce de 250 ms. Quem clica na lixeira logo depois de digitar abre o diálogo
 * ANTES de o termo valer; quando o debounce dispara, a chave da consulta muda, `q.isLoading` troca a tabela pelo
 * `Skeleton`, `ContactsTable` é desmontada e o estado do diálogo (`alvo`), que mora dentro dela, se perde.
 * Sonda do D-9 (`docs/specs/sdd/99-conversa-nao-se-apaga/05-revisao.md`): 6 de 6 tentativas perderam o diálogo.
 *
 * Aqui a tela inteira (`ContactsListClient` + `ContactsTable`) roda com a rede falsa, e a resposta da segunda
 * busca é segurada de propósito: é a janela em que o defeito acontecia.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ContactsListClient } from "@/app/app/contacts/_client";
import { IdiomaProvider } from "@/lib/i18n/IdiomaProvider";
import type { Contact } from "@/lib/types/contacts";

const api = vi.hoisted(() => ({ get: vi.fn(), delete: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiClient: api }));
vi.mock("@/components/feedback/ApiErrorToast", () => ({ showApiError: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/hooks/auth/AuthProvider", () => ({
  useActiveOrg: () => ({ orgId: "org-1", role: "manager" }),
  useUser: () => ({ id: "eu" }),
  usePermission: () => true,
}));

function contato(id: string, nome: string): Contact {
  return {
    id,
    organization_id: "org-1",
    name: nome,
    display_name: nome,
    email: null,
    email_normalized: null,
    phone_number: null,
    cpf_available: false,
    birthdate: null,
    is_blocked: false,
    blocked_reason: null,
    is_anonymized: false,
    anonymized_at: null,
    is_merged_into: null,
    merged_at: null,
    consent: {},
    tags: [],
    source: "manual",
    source_metadata: {},
    custom_fields: {},
    created_at: "2026-12-01T12:00:00Z",
    updated_at: "2026-12-01T12:00:00Z",
    last_activity_at: null,
  };
}

const ANA = contato("c-ana", "Ana Souza");
const BIA = contato("c-bia", "Bia Lima");

let client: QueryClient;
let liberarBusca: (() => void) | null = null;

beforeEach(() => {
  vi.clearAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  liberarBusca = null;
  api.get.mockImplementation((url: string) => {
    // A lista inicial responde na hora; a busca por "ana" fica PENDENTE até o teste liberar.
    if (!url.includes("search=")) return Promise.resolve({ data: [ANA, BIA], meta: { has_more: false } });
    return new Promise((resolve) => {
      liberarBusca = () => resolve({ data: [ANA], meta: { has_more: false } });
    });
  });
});

afterEach(() => {
  cleanup();
  client.clear();
});

function tela() {
  return render(
    <QueryClientProvider client={client}>
      <IdiomaProvider locale="pt-BR">
        <ContactsListClient />
      </IdiomaProvider>
    </QueryClientProvider>,
  );
}

describe("clicar na lixeira logo depois de digitar na busca", () => {
  it("o diálogo abre e CONTINUA aberto, no contato clicado, enquanto a busca recarrega e depois dela", async () => {
    tela();
    await screen.findByText("Ana Souza");

    // Digita e clica na lixeira ANTES de o debounce de 250 ms valer: é o que a pessoa faz.
    fireEvent.change(screen.getByPlaceholderText(/Buscar por nome/i), { target: { value: "ana" } });
    fireEvent.click(screen.getByRole("button", { name: /Excluir contato Ana Souza/i }));
    expect(screen.getByText("Excluir contato?")).toBeInTheDocument();

    // O debounce dispara e a segunda busca começa. Guarda de vacuidade: sem isto o teste mediria outra coisa.
    await waitFor(() => expect(api.get.mock.calls.some(([url]) => String(url).includes("search=ana"))).toBe(true), {
      timeout: 2000,
    });

    // ANTES do conserto, aqui a tabela já tinha sido trocada pelo Skeleton e o diálogo havia sumido.
    expect(screen.getByText("Excluir contato?"), "o diálogo sumiu quando a busca começou").toBeInTheDocument();
    expect(screen.getByText(/Isso remove Ana Souza\./)).toBeInTheDocument();

    // A busca responde: a lista troca por baixo e o diálogo segue no mesmo contato.
    await act(async () => {
      liberarBusca?.();
    });
    await waitFor(() => expect(screen.queryByText("Bia Lima")).not.toBeInTheDocument());
    expect(screen.getByText("Excluir contato?"), "o diálogo sumiu quando a busca respondeu").toBeInTheDocument();
    expect(screen.getByText(/Isso remove Ana Souza\./)).toBeInTheDocument();
  });
});
