/**
 * #173, item 2 — o painel de marcação abre no mês da PRIMEIRA VAGA.
 *
 * Ele abria no mês de hoje. Sem vaga até o fim do mês (fim de mês, antecedência
 * mínima), a tela dizia "Nenhum horário livre" com vaga logo no mês seguinte.
 *
 * Datas fixas: `ancora` e `agora` são props, nada aqui lê o relógio.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { PainelDeMarcacao } from "@/components/agenda/PainelDeMarcacao";

type Vagas = React.ComponentProps<typeof PainelDeMarcacao>["horariosPorDia"];

const HOJE = new Date(2027, 0, 31, 18);

const vaga = (dia: string) => ({ [dia]: [{ instante: `${dia}T13:00:00.000Z`, rotulo: "10:00" }] });

const painel = (horariosPorDia: Vagas) => (
  <PainelDeMarcacao
    ancora={HOJE}
    agora={HOJE}
    responsavel={{ id: "p1", nome: "Ana", trilha: 1 }}
    horariosPorDia={horariosPorDia}
  />
);

const mesNaTela = () => screen.getByTestId("corpo-da-marcacao").querySelector("span")!.textContent;
const semVaga = () => screen.queryByTestId("motivo-do-bloqueio");

afterEach(cleanup);

describe("PainelDeMarcacao — mês de abertura", () => {
  it("sem vaga no mês de hoje, abre no mês da primeira vaga e o dia é clicável", () => {
    render(painel({ ...vaga("2027-03-02"), ...vaga("2027-02-01") }));

    expect(mesNaTela()).toBe("fevereiro de 2027");
    expect(semVaga()).toBeNull();
    expect(screen.getByTestId("dia-2027-02-01")).toHaveProperty("disabled", false);
  });

  it("com vaga ainda no mês de hoje, fica nele", () => {
    render(painel({ ...vaga("2027-01-31"), ...vaga("2027-02-01") }));

    expect(mesNaTela()).toBe("janeiro de 2027");
  });

  it("os horários chegam DEPOIS de o painel abrir, e o mês acompanha", () => {
    const { rerender } = render(painel({}));
    expect(mesNaTela()).toBe("janeiro de 2027");

    rerender(painel(vaga("2027-02-01")));

    expect(mesNaTela()).toBe("fevereiro de 2027");
  });

  it("sem vaga nenhuma, fica no mês de hoje e diz o motivo", () => {
    render(painel({}));

    expect(mesNaTela()).toBe("janeiro de 2027");
    expect(semVaga()?.getAttribute("data-motivo")).toBe("sem-vaga");
  });

  it("vira o ano quando a primeira vaga é no ano seguinte", () => {
    render(painel(vaga("2028-01-03")));

    expect(mesNaTela()).toBe("janeiro de 2028");
  });

  it("depois que a pessoa navega, um recarregamento não tira o mês dela", () => {
    const { rerender } = render(painel(vaga("2027-02-01")));
    fireEvent.click(screen.getByTestId("mes-anterior"));
    expect(mesNaTela()).toBe("janeiro de 2027");

    rerender(painel(vaga("2027-02-02")));

    expect(mesNaTela()).toBe("janeiro de 2027");
  });

  it("depois que a pessoa escolhe um dia, um recarregamento não troca o mês", () => {
    const { rerender } = render(painel({ ...vaga("2027-02-01"), ...vaga("2027-03-02") }));
    fireEvent.click(screen.getByTestId("dia-2027-02-01"));

    rerender(painel(vaga("2027-03-02")));

    expect(mesNaTela()).toBe("fevereiro de 2027");
  });
});
