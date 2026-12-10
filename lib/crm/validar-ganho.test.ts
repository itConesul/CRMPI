import { describe, expect, it } from "vitest";

import type { CustomFieldDef } from "@/lib/schemas/settings";

import type { CatalogoDeFaturamento } from "./catalogo-de-faturamento";
import type { DadosDoPagador } from "./pagador";
import { validarGanho, type EntradaDoGanho } from "./validar-ganho";

const ENDERECO = {
  postal_code: "01310100", street: "Rua A", street_number: "1", district: "Centro", city: "SP", state: "SP",
};
const PAGADOR: DadosDoPagador = { tipo: "contato", cpfPreenchido: true, email: "a@b.com", ...ENDERECO };

const campo = (key: string, extra: Partial<CustomFieldDef> = {}): CustomFieldDef => ({
  key, label: key, type: "text", required_on_won: true, ...extra,
});
const CAMPOS: CustomFieldDef[] = [
  campo("faturamento_empresa", { type: "select" }),
  campo("faturamento_servico", { type: "select" }),
  campo("faturamento_parcelas", { type: "textarea" }),
  campo("faturamento_descricao", { type: "textarea" }),
];
const CATALOGO: CatalogoDeFaturamento = {
  empresas: [
    { id: "mont", nome: "Montanes", formas: ["BOLETO"], servicos: [{ id: "SRV-MONT", nome: "Registro de marca" }] },
    {
      id: "outra",
      nome: "Outra",
      formas: ["PIX", "BOLETO"],
      servicos: [
        { id: "marca", nome: "Registro de marca" },
        { id: "consultoria", nome: "Consultoria mensal" },
      ],
    },
  ],
};

function completa(over: Partial<EntradaDoGanho> = {}): EntradaDoGanho {
  return {
    chaveLigada: true,
    funilTemEtapaDeGanho: true,
    hoje: "2026-12-08",
    lead: {
      value_cents: 100000,
      custom_fields: {
        faturamento_empresa: "outra",
        faturamento_servico: "marca",
        faturamento_parcelas: "15/01/2027 - 500,00 - PIX\n15/02/2027 - 500,00 - BOLETO",
        faturamento_descricao: "Registro da marca XYZ",
      },
    },
    campos: CAMPOS,
    catalogo: CATALOGO,
    pagador: PAGADOR,
    ...over,
  };
}
const codigos = (e: EntradaDoGanho) => validarGanho(e).map((f) => f.codigo);

describe("validarGanho", () => {
  it("negócio completo não tem falta", () => {
    expect(validarGanho(completa())).toEqual([]);
  });

  it("chave desligada: nunca exige nada (CA-1)", () => {
    expect(validarGanho(completa({ chaveLigada: false, lead: { value_cents: null, custom_fields: {} }, pagador: null }))).toEqual([]);
  });

  it("funil sem etapa de ganho não é afetado (CA-4)", () => {
    expect(validarGanho(completa({ funilTemEtapaDeGanho: false, lead: { value_cents: null, custom_fields: {} } }))).toEqual([]);
  });

  it("exige valor maior que zero (o valor total é value_cents)", () => {
    expect(codigos(completa({ lead: { ...completa().lead, value_cents: null } }))).toContain("valor_total_ausente");
    expect(codigos(completa({ lead: { ...completa().lead, value_cents: 0 } }))).toContain("valor_total_ausente");
  });

  it("campo required_on_won vazio é falta e aponta o campo no negócio", () => {
    const e = completa({ lead: { value_cents: 100000, custom_fields: { ...completa().lead.custom_fields, faturamento_descricao: "  " } } });
    expect(validarGanho(e)).toEqual([
      expect.objectContaining({ codigo: "campo_obrigatorio", campo: "faturamento_descricao", onde: "negocio" }),
    ]);
  });

  it("campo sem required_on_won não é exigido (retrocompat)", () => {
    const campos = CAMPOS.map((c) => (c.key === "faturamento_descricao" ? { ...c, required_on_won: false } : c));
    const e = completa({ campos, lead: { value_cents: 100000, custom_fields: { ...completa().lead.custom_fields, faturamento_descricao: "" } } });
    expect(validarGanho(e)).toEqual([]);
  });

  it("parcelas: soma diferente do valor total (CA-6)", () => {
    const e = completa({ lead: { value_cents: 90000, custom_fields: completa().lead.custom_fields } });
    expect(codigos(e)).toEqual(["parcelas_soma_diferente"]);
  });

  it("parcelas: vencimento no passado, por linha (CA-6)", () => {
    const e = completa({ hoje: "2027-01-20" });
    const f = validarGanho(e);
    expect(f).toEqual([expect.objectContaining({ codigo: "parcelas_vencimento_passado", linha: 1 })]);
  });

  it("parcelas: vencer hoje vale", () => {
    expect(codigos(completa({ hoje: "2027-01-15" }))).toEqual([]);
  });

  it("parcelas: forma não aceita pela empresa escolhida vem da configuração (Montanes só BOLETO)", () => {
    const e = completa({
      lead: {
        value_cents: 100000,
        custom_fields: { ...completa().lead.custom_fields, faturamento_empresa: "mont", faturamento_servico: "SRV-MONT" },
      },
    });
    expect(validarGanho(e)).toEqual([expect.objectContaining({ codigo: "parcelas_forma_nao_aceita", linha: 1 })]);
  });

  it("parcelas malformada vira falta com a linha, sem somar parcial", () => {
    const e = completa({ lead: { value_cents: 100000, custom_fields: { ...completa().lead.custom_fields, faturamento_parcelas: "isso não é parcela" } } });
    expect(validarGanho(e)).toEqual([expect.objectContaining({ codigo: "parcelas_malformada", linha: 1 })]);
  });

  it("empresa emissora fora do catálogo é falta de configuração", () => {
    const e = completa({ lead: { value_cents: 100000, custom_fields: { ...completa().lead.custom_fields, faturamento_empresa: "sumiu" } } });
    expect(codigos(e)).toContain("empresa_emissora_desconhecida");
  });

  it("sem pagador (negócio sem contato) é falta", () => {
    expect(codigos(completa({ pagador: null }))).toContain("pagador_ausente");
  });

  it("junta faltas do negócio e do pagador numa só lista", () => {
    const e = completa({ pagador: { tipo: "empresa" }, lead: { value_cents: null, custom_fields: {} } });
    const f = validarGanho(e);
    expect(f.some((x) => x.onde === "negocio")).toBe(true);
    expect(f.some((x) => x.onde === "empresa")).toBe(true);
  });

  describe("serviço por id, dentro da empresa (CA-14, CA-15)", () => {
    const comServico = (servico: unknown, empresa: unknown = "outra") =>
      completa({
        lead: {
          value_cents: 100000,
          custom_fields: { ...completa().lead.custom_fields, faturamento_servico: servico, faturamento_empresa: empresa },
        },
      });

    it("serviço da empresa escolhida, pelo id, passa", () => {
      expect(validarGanho(comServico("consultoria"))).toEqual([]);
    });

    it("serviço de OUTRA empresa é falta no campo do serviço, no negócio", () => {
      expect(validarGanho(comServico("SRV-MONT"))).toEqual([
        expect.objectContaining({ codigo: "servico_fora_da_empresa", campo: "faturamento_servico", onde: "negocio" }),
      ]);
    });

    it("serviço arquivado (saiu do catálogo) e id que nunca existiu são a mesma falta", () => {
      expect(codigos(comServico("antigo"))).toEqual(["servico_fora_da_empresa"]);
      expect(codigos(comServico("inexistente"))).toEqual(["servico_fora_da_empresa"]);
    });

    it("o valor é o ID: o NOME do serviço não casa (nunca por nome)", () => {
      expect(codigos(comServico("Consultoria mensal"))).toEqual(["servico_fora_da_empresa"]);
    });

    it("valor que não é texto (gravado direto pela API) é falta, não exceção", () => {
      expect(codigos(comServico(22))).toEqual(["servico_fora_da_empresa"]);
      expect(codigos(comServico({ id: "marca" }))).toEqual(["servico_fora_da_empresa"]);
    });

    it("trocar a empresa sem trocar o serviço vira falta (o que a tela limpa, o servidor confere)", () => {
      expect(codigos(comServico("marca", "mont"))).toContain("servico_fora_da_empresa");
    });

    it("sem empresa escolhida a falta é a da empresa, nunca a do serviço", () => {
      const f = codigos(comServico("marca", ""));
      expect(f).toContain("campo_obrigatorio");
      expect(f).not.toContain("servico_fora_da_empresa");
    });

    it("empresa que saiu do catálogo: o problema é a empresa, não o serviço", () => {
      const f = codigos(comServico("marca", "sumiu"));
      expect(f).toContain("empresa_emissora_desconhecida");
      expect(f).not.toContain("servico_fora_da_empresa");
    });

    it("serviço vazio não é falta de serviço (campo_obrigatorio cuida, se for exigido)", () => {
      expect(codigos(comServico(""))).toEqual(["campo_obrigatorio"]);
    });

    it("renomear o serviço no catálogo não muda o veredito: vale o id (CA-14)", () => {
      const renomeado: CatalogoDeFaturamento = {
        empresas: CATALOGO.empresas.map((e) => ({
          ...e,
          servicos: e.servicos.map((s) => ({ ...s, nome: `${s.nome} (renomeado)` })),
        })),
      };
      expect(validarGanho({ ...comServico("marca"), catalogo: renomeado })).toEqual([]);
    });

    it("a mensagem aponta a empresa pelo nome e NUNCA carrega o valor gravado", () => {
      const f = validarGanho(comServico("SRV-SECRETO-123"))[0];
      expect(f?.mensagem).toContain("Outra");
      expect(JSON.stringify(f)).not.toContain("SRV-SECRETO-123");
    });
  });

  it("é pura: a mesma entrada dá a mesma saída e não muda a entrada", () => {
    const e = completa({ pagador: null });
    const copia = JSON.parse(JSON.stringify(e));
    expect(validarGanho(e)).toEqual(validarGanho(e));
    expect(e).toEqual(copia);
  });
});
