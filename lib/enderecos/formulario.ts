/**
 * Endereço e inscrições nos formulários (#171, RF-7 e RF-8): o que a tela digita vira o corpo da API.
 * O formato dos campos (limites, vazio vira nulo) é do Zod em `lib/schemas/endereco.ts`; aqui só há o que é da tela.
 */
import { COLUNAS_DO_ENDERECO } from "@/lib/schemas/endereco";

export type CampoDeEndereco = (typeof COLUNAS_DO_ENDERECO)[number];
export type EnderecoDoFormulario = Partial<Record<CampoDeEndereco, string | null | undefined>>;

export const ROTULO_DO_CAMPO: Record<CampoDeEndereco, string> = {
  postal_code: "CEP",
  street: "Rua",
  street_number: "Número",
  address_complement: "Complemento",
  district: "Bairro",
  city: "Cidade",
  state: "Estado",
};

export const enderecoVazio = (): Record<CampoDeEndereco, string> =>
  Object.fromEntries(COLUNAS_DO_ENDERECO.map((c) => [c, ""])) as Record<CampoDeEndereco, string>;

/** Os valores que o formulário abre: o que já está gravado, ou vazio. */
export function enderecoParaFormulario(origem: EnderecoDoFormulario): Record<CampoDeEndereco, string> {
  const base = enderecoVazio();
  for (const c of COLUNAS_DO_ENDERECO) base[c] = origem[c] ?? "";
  return base;
}

/**
 * O trecho do corpo. Na criação, parte em branco fica de fora (`criar`); na edição vai `null`, que limpa a parte.
 */
export function enderecoParaCorpo(valores: EnderecoDoFormulario, modo: "criar" | "editar"): Record<string, string | null> {
  const corpo: Record<string, string | null> = {};
  for (const c of COLUNAS_DO_ENDERECO) {
    const v = (valores[c] ?? "").trim();
    if (v) corpo[c] = v;
    else if (modo === "editar") corpo[c] = null;
  }
  return corpo;
}

/** O endereço numa linha só, para listas. Vazio quando não há nada. */
export function enderecoEmUmaLinha(e: EnderecoDoFormulario): string {
  const rua = [e.street, e.street_number].filter(Boolean).join(", ");
  const cidade = [e.city, e.state].filter(Boolean).join(" - ");
  return [rua, e.address_complement, e.district, cidade, e.postal_code].filter(Boolean).join(" · ");
}

export const temEndereco = (e: EnderecoDoFormulario): boolean => COLUNAS_DO_ENDERECO.some((c) => Boolean(e[c]));
