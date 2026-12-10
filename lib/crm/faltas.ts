/**
 * Uma FALTA para o negócio ser ganho: o que falta e ONDE corrigir.
 *
 * ⚠️ Nunca carrega o VALOR do dado (CPF, CNPJ, e-mail, endereço): a lista vai em
 * resposta 422, em audit, na Central e no diálogo. Só o nome do campo e o lugar.
 */
export type OndeCorrigir = "negocio" | "contato" | "empresa" | "configuracao";

export type CodigoDeFalta =
  | "valor_total_ausente"
  | "campo_obrigatorio"
  | "parcelas_malformada"
  | "parcelas_data_invalida"
  | "parcelas_valor_invalido"
  | "parcelas_forma_invalida"
  | "parcelas_soma_diferente"
  | "parcelas_vencimento_passado"
  | "parcelas_forma_nao_aceita"
  | "empresa_emissora_desconhecida"
  | "servico_fora_da_empresa"
  | "pagador_ausente"
  | "pagador_campo_ausente"
  | "pagador_campo_invalido";

export interface Falta {
  codigo: CodigoDeFalta;
  /** Nome do campo (`value_cents`, `faturamento_parcelas`, `cnpj`, `postal_code`…). */
  campo: string;
  onde: OndeCorrigir;
  /** pt-BR canônico; quem exibe traduz na leitura. */
  mensagem: string;
  /** Linha (1-based, só as não vazias) quando a falta é de uma parcela. */
  linha?: number;
}
