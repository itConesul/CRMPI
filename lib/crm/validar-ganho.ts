/**
 * A REGRA do ganho com dados: função PURA que devolve o que falta para o negócio ser ganho.
 *
 * Sem I/O, sem relógio (`hoje` entra de fora, no fuso da organização) e sem valor sensível na
 * saída. Todo caminho que leva um negócio a ganho a chama (spec exigir-dados-no-ganho, RF-10);
 * o banco só recusa a transição sem o selo que o servidor grava depois de esta função devolver
 * lista vazia (G3). A regra mora SÓ aqui — não é duplicada em SQL.
 */
import type { CustomFieldDef } from "@/lib/schemas/settings";

import type { CatalogoDeFaturamento } from "./catalogo-de-faturamento";
import type { Falta } from "./faltas";
import { faltasDoPagador, type DadosDoPagador } from "./pagador";
import { parseParcelas, somaEmCentavos } from "./parcelas";

/** Chaves fixas dos campos de faturamento semeados no funil (G2). O valor total é `value_cents`. */
export const CHAVES_DE_FATURAMENTO = {
  empresa: "faturamento_empresa",
  servico: "faturamento_servico",
  parcelas: "faturamento_parcelas",
  descricao: "faturamento_descricao",
} as const;

/** Reexportado: o tipo mora em `catalogo-de-faturamento.ts`, quem importava daqui segue funcionando. */
export type { CatalogoDeFaturamento };

export interface EntradaDoGanho {
  /** `organizations.settings.faturamento.exigir_dados_no_ganho`. */
  chaveLigada: boolean;
  /** O funil do negócio tem etapa de ganho? Sem ela, nada é exigido. */
  funilTemEtapaDeGanho: boolean;
  /** Data de hoje `AAAA-MM-DD` no fuso da organização. */
  hoje: string;
  lead: { value_cents: number | null; custom_fields: Record<string, unknown> };
  campos: readonly CustomFieldDef[];
  catalogo: CatalogoDeFaturamento;
  /** `null` = o negócio não tem contato (logo, nem pagador). */
  pagador: DadosDoPagador | null;
}

function preenchido(v: unknown): boolean {
  if (v == null) return false;
  if (typeof v === "string") return v.trim() !== "";
  if (Array.isArray(v)) return v.length > 0;
  return true;
}

function faltasDasParcelas(e: EntradaDoGanho): Falta[] {
  const bruto = e.lead.custom_fields[CHAVES_DE_FATURAMENTO.parcelas];
  if (typeof bruto !== "string" || bruto.trim() === "") return [];

  const faltas: Falta[] = [];
  const campo = CHAVES_DE_FATURAMENTO.parcelas;
  const { parcelas, erros } = parseParcelas(bruto);
  for (const erro of erros) {
    faltas.push({
      codigo: erro.codigo,
      campo,
      onde: "negocio",
      linha: erro.linha,
      mensagem: `Parcelas, linha ${erro.linha}: ${MENSAGEM_DE_ERRO[erro.codigo]}`,
    });
  }
  if (erros.length > 0) return faltas;

  for (const p of parcelas) {
    if (p.data < e.hoje) {
      faltas.push({
        codigo: "parcelas_vencimento_passado",
        campo,
        onde: "negocio",
        linha: p.linha,
        mensagem: `Parcelas, linha ${p.linha}: o vencimento já passou.`,
      });
    }
  }

  const total = e.lead.value_cents;
  if (total != null && total > 0 && somaEmCentavos(parcelas) !== total) {
    faltas.push({
      codigo: "parcelas_soma_diferente",
      campo,
      onde: "negocio",
      mensagem: "A soma das parcelas é diferente do valor total do negócio.",
    });
  }

  const emissora = e.lead.custom_fields[CHAVES_DE_FATURAMENTO.empresa];
  if (typeof emissora === "string" && emissora.trim() !== "") {
    const empresa = e.catalogo.empresas.find((x) => x.id === emissora);
    if (!empresa) {
      faltas.push({
        codigo: "empresa_emissora_desconhecida",
        campo: CHAVES_DE_FATURAMENTO.empresa,
        onde: "configuracao",
        mensagem: "A empresa escolhida não está mais no cadastro de empresas do faturamento.",
      });
    } else {
      const aceitas = empresa.formas.map((f) => f.toUpperCase());
      for (const p of parcelas) {
        if (!aceitas.includes(p.forma)) {
          faltas.push({
            codigo: "parcelas_forma_nao_aceita",
            campo,
            onde: "negocio",
            linha: p.linha,
            mensagem: `Parcelas, linha ${p.linha}: ${empresa.nome} não aceita ${p.forma}.`,
          });
        }
      }
    }
  }
  return faltas;
}

/**
 * O serviço escolhido precisa existir NOS SERVIÇOS DA EMPRESA escolhida (RF-18). Vale para
 * serviço de outra empresa, serviço arquivado (saiu do catálogo) e id que nunca existiu: a tela
 * filtrar não basta, a API, a IA e o webhook de entrada gravam o valor direto.
 *
 * O valor guardado é o ID; um nome não casa e é recusado, de propósito (aceitar por nome
 * reintroduziria a ambiguidade que o id existe para tirar). Sem empresa escolhida, ou com
 * empresa que saiu do catálogo, o problema é a EMPRESA: esta função não acusa o serviço (a
 * empresa ausente é `campo_obrigatorio`; a que sumiu do catálogo é `empresa_emissora_desconhecida`).
 */
function faltasDoServico(e: EntradaDoGanho): Falta[] {
  const servico = e.lead.custom_fields[CHAVES_DE_FATURAMENTO.servico];
  if (!preenchido(servico)) return [];
  const emissora = e.lead.custom_fields[CHAVES_DE_FATURAMENTO.empresa];
  if (typeof emissora !== "string" || emissora.trim() === "") return [];
  const empresa = e.catalogo.empresas.find((x) => x.id === emissora);
  if (!empresa) return [];
  if (typeof servico === "string" && empresa.servicos.some((s) => s.id === servico)) return [];
  return [
    {
      codigo: "servico_fora_da_empresa",
      campo: CHAVES_DE_FATURAMENTO.servico,
      onde: "negocio",
      mensagem: `O serviço escolhido não é um serviço de ${empresa.nome}. Escolha outro.`,
    },
  ];
}

const MENSAGEM_DE_ERRO = {
  parcelas_malformada: "use data - valor - forma (ex.: 15/01/2027 - 500,00 - PIX).",
  parcelas_data_invalida: "a data não existe (use DD/MM/AAAA).",
  parcelas_valor_invalido: "o valor é inválido (use 500,00 ou 1.500,00).",
  parcelas_forma_invalida: "a forma deve ser PIX ou BOLETO.",
} as const;

export function validarGanho(e: EntradaDoGanho): Falta[] {
  if (!e.chaveLigada || !e.funilTemEtapaDeGanho) return [];

  const faltas: Falta[] = [];

  if (e.lead.value_cents == null || e.lead.value_cents <= 0) {
    faltas.push({
      codigo: "valor_total_ausente",
      campo: "value_cents",
      onde: "negocio",
      mensagem: "Informe o valor total do negócio.",
    });
  }

  for (const c of e.campos) {
    if (c.required_on_won && !preenchido(e.lead.custom_fields[c.key])) {
      faltas.push({
        codigo: "campo_obrigatorio",
        campo: c.key,
        onde: "negocio",
        mensagem: `Preencha “${c.label}”.`,
      });
    }
  }

  faltas.push(...faltasDasParcelas(e));
  faltas.push(...faltasDoServico(e));

  if (e.pagador === null) {
    faltas.push({
      codigo: "pagador_ausente",
      campo: "contato",
      onde: "contato",
      mensagem: "O negócio não tem contato; sem ele não há quem pague.",
    });
  } else {
    faltas.push(...faltasDoPagador(e.pagador));
  }
  return faltas;
}
