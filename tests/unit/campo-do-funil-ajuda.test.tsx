import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

/**
 * Spec exigir-dados-no-ganho, G1: o campo do funil pode trazer um TEXTO DE EXEMPLO
 * (`placeholder`) e uma AJUDA (`help`). Sem isto, quem preenche "Parcelas" não sabe o formato
 * (`data - valor - forma`) e só descobre errando.
 */
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));

import { CustomFieldsEditor } from "@/components/contacts/CustomFieldsEditor";

describe("CustomFieldsEditor mostra exemplo e ajuda do campo", () => {
  it("textarea com placeholder e help", () => {
    render(
      <CustomFieldsEditor
        mode="lead"
        value={{}}
        onChange={() => {}}
        fields={[
          {
            key: "faturamento_parcelas",
            label: "Parcelas",
            type: "textarea",
            placeholder: "15/01/2027 - 500,00 - PIX",
            help: "Uma por linha: data - valor - forma.",
          },
        ]}
      />,
    );
    expect(screen.getByLabelText("Parcelas")).toHaveProperty("placeholder", "15/01/2027 - 500,00 - PIX");
    expect(screen.getByText("Uma por linha: data - valor - forma.")).toBeTruthy();
  });

  it("texto simples com ajuda, e a ajuda liga ao campo (aria-describedby)", () => {
    render(
      <CustomFieldsEditor
        mode="lead"
        value={{}}
        onChange={() => {}}
        fields={[{ key: "descricao", label: "Descrição", type: "text", help: "Como deve sair na OS." }]}
      />,
    );
    const input = screen.getByLabelText("Descrição");
    const ajuda = screen.getByText("Como deve sair na OS.");
    expect(input.getAttribute("aria-describedby")).toBe(ajuda.id);
  });

  it("campo sem ajuda continua igual: nenhum parágrafo extra", () => {
    const { container } = render(
      <CustomFieldsEditor mode="lead" value={{}} onChange={() => {}} fields={[{ key: "a", label: "A", type: "text" }]} />,
    );
    expect(container.querySelector("p")).toBeNull();
    expect(screen.getByLabelText("A").getAttribute("aria-describedby")).toBeNull();
  });
});
