import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ptBR } from "date-fns/locale";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PainelDeSupervisaoClient } from "./_painel";

/**
 * A tela do painel de supervisão (spec 72b, T2). A rota é provada em
 * `app/api/v1/supervision/route.test.ts`; os números, no invariante da T0; a
 * jornada pela tela (finalizar e ver o número subir, 390 px), no E2E da T3.
 */

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));
vi.mock("@/hooks/i18n/useLocaleDeData", () => ({ useLocaleDeData: () => ptBR }));
// O canal não é o que se prova aqui; a assinatura real precisa de Supabase.
vi.mock("@/hooks/realtime/useRealtimeChannel", () => ({
  useRealtimeChannel: () => ({ status: "SUBSCRIBED", ultimaEntrega: { current: null } }),
}));

const ORG = "22222222-2222-4222-8222-222222222222";
const OP_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OP_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const fetcher = vi.fn();

function resposta(corpo: unknown, status = 200) {
  return {
    ok: status < 400,
    status,
    headers: new Headers(),
    json: async () => corpo,
    text: async () => JSON.stringify(corpo),
  };
}

const PAINEL = {
  na_fila: 3,
  em_atendimento: 2,
  finalizados_hoje: 5,
  tme_medio_segundos: 360,
  sessoes_com_resposta: 4,
  operadores: [
    {
      user_id: OP_A,
      name: "Ana",
      online: true,
      last_heartbeat_at: new Date(Date.now() - 3 * 60_000).toISOString(),
      chats_abertos: 2,
      tme_medio_segundos: 300,
      sessoes_com_resposta: 3,
    },
    {
      user_id: OP_B,
      name: null,
      online: false,
      last_heartbeat_at: null,
      chats_abertos: 0,
      tme_medio_segundos: null,
      sessoes_com_resposta: 0,
    },
  ],
};

beforeEach(() => {
  fetcher.mockReset();
  vi.stubGlobal("fetch", fetcher);
});

function montar() {
  // Sem o `retry: false` daqui: quem decide não repetir é o hook, e é isso que
  // o caso do erro de volume prova (uma chamada só).
  const qc = new QueryClient();
  render(
    <QueryClientProvider client={qc}>
      <PainelDeSupervisaoClient orgId={ORG} />
    </QueryClientProvider>,
  );
}

describe("PainelDeSupervisaoClient", () => {
  it("mostra os quatro números e cada contador leva à aba dele (CA-15)", async () => {
    fetcher.mockResolvedValue(resposta({ data: PAINEL }));
    montar();

    await screen.findByTestId("contador-na-fila");
    expect(screen.getByTestId("contador-na-fila-valor")).toHaveTextContent("3");
    expect(screen.getByTestId("contador-em-atendimento-valor")).toHaveTextContent("2");
    expect(screen.getByTestId("contador-finalizados-hoje-valor")).toHaveTextContent("5");
    expect(screen.getByTestId("contador-tme-valor")).toHaveTextContent("6min");

    expect(screen.getByTestId("contador-na-fila")).toHaveAttribute("href", "/app/inbox?filter=unassigned");
    expect(screen.getByTestId("contador-em-atendimento")).toHaveAttribute(
      "href",
      "/app/inbox?filter=attending",
    );
    expect(screen.getByTestId("contador-finalizados-hoje")).toHaveAttribute(
      "href",
      "/app/inbox?filter=closed",
    );
    // O TME não é aba de lugar nenhum: não é link.
    expect(screen.getByTestId("contador-tme")).not.toHaveAttribute("href");
  });

  it("com expediente configurado, o TME corrido segue rotulado e o do expediente aparece ao lado (CA-16)", async () => {
    const operadores = PAINEL.operadores.map((o, i) => (i === 0 ? { ...o, tme_expediente_medio_segundos: 120 } : o));
    fetcher.mockResolvedValue(
      resposta({ data: { ...PAINEL, operadores, expediente_configurado: true, tme_expediente_medio_segundos: 240 } }),
    );
    montar();

    await screen.findByTestId("contador-tme");
    expect(screen.getByText("TME médio (corrido)")).toBeInTheDocument();
    expect(screen.getByTestId("contador-tme-valor")).toHaveTextContent("6min");
    expect(screen.getByTestId("contador-tme-expediente")).toHaveTextContent("No expediente: 4min");
    expect(screen.getByTestId("contador-tme-expediente")).toHaveTextContent("sem feriados");
    expect(screen.getByTestId(`operador-tme-expediente-${OP_A}`)).toHaveTextContent("No expediente: 2min");
    // Operador sem sessão respondida não ganha uma segunda linha vazia.
    expect(screen.queryByTestId(`operador-tme-expediente-${OP_B}`)).toBeNull();
  });

  it("sem expediente configurado, só o corrido aparece (não se mostra o mesmo número duas vezes)", async () => {
    fetcher.mockResolvedValue(resposta({ data: { ...PAINEL, expediente_configurado: false, tme_expediente_medio_segundos: 360 } }));
    montar();

    await screen.findByTestId("contador-tme");
    expect(screen.queryByTestId("contador-tme-expediente")).toBeNull();
    expect(screen.queryByTestId(`operador-tme-expediente-${OP_A}`)).toBeNull();
  });

  it("a tabela traz nome, status, última atividade, chats e TME; sem nome, o id curto", async () => {
    fetcher.mockResolvedValue(resposta({ data: PAINEL }));
    montar();

    const linhaA = await screen.findByTestId(`operador-${OP_A}`);
    expect(linhaA).toHaveTextContent("Ana");
    expect(linhaA).toHaveTextContent("Online");
    expect(linhaA).toHaveTextContent("Última atividade há 3 minutos");
    expect(linhaA).toHaveTextContent("5min");

    const linhaB = screen.getByTestId(`operador-${OP_B}`);
    expect(linhaB).toHaveTextContent("Atendente bbbbbbbb");
    expect(linhaB).toHaveTextContent("Offline");
    expect(linhaB).not.toHaveTextContent("Última atividade");
    expect(linhaB).toHaveTextContent("—");
  });

  it("organização vazia: zeros, TME '—' e a explicação de ninguém atendendo (CA-14)", async () => {
    fetcher.mockResolvedValue(
      resposta({
        data: {
          na_fila: 0,
          em_atendimento: 0,
          finalizados_hoje: 0,
          tme_medio_segundos: null,
          sessoes_com_resposta: 0,
          operadores: [],
        },
      }),
    );
    montar();

    await screen.findByTestId("operadores-vazio");
    expect(screen.getByTestId("contador-na-fila-valor")).toHaveTextContent("0");
    expect(screen.getByTestId("contador-tme-valor")).toHaveTextContent("—");
    expect(screen.getByText("Nenhuma sessão respondida hoje")).toBeInTheDocument();
    expect(screen.getByText("Ninguém atendendo ainda.")).toBeInTheDocument();
  });

  it("acima do limite: mostra o motivo da rota, nenhum número, e chama a rota UMA vez", async () => {
    const motivo = "A organização tem mais conversas do que o painel consegue ler a tempo.";
    fetcher.mockResolvedValue(
      resposta({ error: { code: "painel_acima_do_limite", message: motivo } }, 422),
    );
    montar();

    const alerta = await screen.findByTestId("painel-erro");
    expect(alerta).toHaveTextContent(motivo);
    expect(screen.queryByTestId("contador-na-fila")).not.toBeInTheDocument();
    // Nem o apiClient nem o TanStack repetiram: cada repetição seria mais ~8 s de leitura.
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("outro erro: frase genérica, e 'Tentar de novo' relê a rota", async () => {
    fetcher.mockResolvedValueOnce(
      resposta({ error: { code: "internal_error", message: "relation x does not exist" } }, 500),
    );
    montar();

    const alerta = await screen.findByTestId("painel-erro");
    expect(alerta).toHaveTextContent("Não foi possível carregar o painel.");
    expect(alerta).not.toHaveTextContent("relation x");

    fetcher.mockResolvedValue(resposta({ data: PAINEL }));
    fireEvent.click(screen.getByTestId("painel-tentar-de-novo"));
    await waitFor(() => expect(screen.getByTestId("contador-na-fila-valor")).toHaveTextContent("3"));
  });
});
