/**
 * Zod de `/api/v1/companies` (#171). O CNPJ chega com ou sem máscara e sai normalizado.
 */
import { z } from "zod";

import { cnpjValido, normalizarCnpj } from "./cnpj";

/** Campo opcional de texto: vazio vale como "não informado" e apaga o valor no PATCH. */
const texto = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v === "" ? null : v));

const cnpj = z
  .string()
  .max(32)
  .nullish()
  .transform((v) => (v == null ? v : normalizarCnpj(v) || null))
  .refine((v) => v == null || cnpjValido(v), "CNPJ inválido");

export const companyCreateSchema = z.object({
  name: z.string().trim().min(1, "Informe o nome da empresa").max(200),
  legal_name: texto(200),
  cnpj,
  phone: texto(40),
  email: texto(200).refine((v) => v == null || z.email().safeParse(v).success, "E-mail inválido"),
  website: texto(300),
  notes: texto(4000),
});
export type CompanyCreate = z.output<typeof companyCreateSchema>;

export const companyPatchSchema = companyCreateSchema.partial();
export type CompanyPatch = z.output<typeof companyPatchSchema>;

export const companyListQuerySchema = z.object({
  search: z.string().trim().max(200).optional(),
  cursor: z.string().max(1000).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type CompanyListQuery = z.output<typeof companyListQuerySchema>;
