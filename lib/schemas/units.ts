/**
 * Zod de `/api/v1/units` (spec 263, PR1). O nome é 1 a 60 caracteres depois do `trim`, o mesmo limite do `check` da
 * tabela (`0259`). A unicidade sem diferenciar caixa é do índice `uq_organization_units_org_name`; a rota a traduz
 * em `409 unit_name_taken`.
 */
import { z } from "zod";

export const unitCreateSchema = z.object({
  name: z.string().trim().min(1, "Informe o nome da unidade").max(60),
});
export type UnitCreate = z.output<typeof unitCreateSchema>;

/** Só o nome é editável: quem liga departamento à unidade é `PATCH /departments/{id}`. */
export const unitPatchSchema = unitCreateSchema;
export type UnitPatch = z.output<typeof unitPatchSchema>;
