/**
 * Zod de `/api/v1/departments` (PRD-01 / #67, T5a). O nome é 1 a 60 caracteres depois do `trim`, o mesmo
 * limite do `check` da tabela (`0239`). A unicidade sem diferenciar caixa é do índice `uq_departments_org_name`,
 * não deste schema: a rota a traduz em `409 department_name_taken`.
 */
import { z } from "zod";

export const departmentCreateSchema = z.object({
  name: z.string().trim().min(1, "Informe o nome do setor").max(60),
});
export type DepartmentCreate = z.output<typeof departmentCreateSchema>;

/** Só o nome é editável: o setor não tem outro campo. */
export const departmentPatchSchema = departmentCreateSchema;
export type DepartmentPatch = z.output<typeof departmentPatchSchema>;
