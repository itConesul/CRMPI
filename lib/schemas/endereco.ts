/**
 * Endereço e inscrições (#171, RF-7 e RF-8). Tudo é texto, sem formato imposto: o produto é genérico, então o
 * banco e o Zod não conhecem CEP, sigla de estado nem formato de inscrição. O limite é um por campo, e valor
 * acima dele é 422 sem gravar nada. Vazio vale como "não informado" e `null` no PATCH limpa a parte.
 */
import { z } from "zod";

/** Campo opcional de texto: aparado, vazio vira `null`, acima de `max` é recusado. */
export const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v === "" ? null : v));

/** Os limites de `02-design.md` §2.2. */
export const LIMITES_DO_ENDERECO = {
  postal_code: 20,
  street: 200,
  street_number: 20,
  address_complement: 100,
  district: 100,
  city: 100,
  state: 100,
} as const;

export const LIMITES_DAS_INSCRICOES = {
  state_registration: 40,
  municipal_registration: 40,
} as const;

export const COLUNAS_DO_ENDERECO = Object.keys(LIMITES_DO_ENDERECO) as Array<keyof typeof LIMITES_DO_ENDERECO>;

export const enderecoShape = {
  postal_code: textoOpcional(LIMITES_DO_ENDERECO.postal_code),
  street: textoOpcional(LIMITES_DO_ENDERECO.street),
  street_number: textoOpcional(LIMITES_DO_ENDERECO.street_number),
  address_complement: textoOpcional(LIMITES_DO_ENDERECO.address_complement),
  district: textoOpcional(LIMITES_DO_ENDERECO.district),
  city: textoOpcional(LIMITES_DO_ENDERECO.city),
  state: textoOpcional(LIMITES_DO_ENDERECO.state),
};

export const inscricoesShape = {
  state_registration: textoOpcional(LIMITES_DAS_INSCRICOES.state_registration),
  municipal_registration: textoOpcional(LIMITES_DAS_INSCRICOES.municipal_registration),
};
