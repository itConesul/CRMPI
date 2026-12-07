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

/**
 * O setor tem dois campos editáveis: o nome e a unidade (spec 263, PR1). `unit_id: null` tira o setor da unidade
 * (ato explícito do admin); ausente = não mexe. Pelo menos um dos dois.
 */
export const departmentPatchSchema = z
  .object({
    name: departmentCreateSchema.shape.name.optional(),
    unit_id: z.uuid().nullable().optional(),
  })
  .refine((v) => v.name !== undefined || v.unit_id !== undefined, {
    message: "Informe name ou unit_id",
  });
export type DepartmentPatch = z.output<typeof departmentPatchSchema>;

/**
 * `POST /departments/[id]/reassign` (T5c-1): ou um setor de destino, ou `sem_setor: true`, e SÓ um dos dois. A volta a
 * "sem setor" é um ato explícito (N1): sem destino e sem `sem_setor`, nada acontece.
 */
export const departmentReassignSchema = z
  .object({
    to_department_id: z.uuid().optional(),
    sem_setor: z.literal(true).optional(),
  })
  .refine((v) => (v.to_department_id !== undefined) !== (v.sem_setor === true), {
    message: "Informe to_department_id ou sem_setor: true, e só um dos dois",
  });
export type DepartmentReassign = z.output<typeof departmentReassignSchema>;

/** `PATCH /settings/department-isolation` (T5d): `enabled` é booleano de verdade, nunca 'true' nem 1 (o servidor só liga com `true`). */
export const departmentIsolationSchema = z.object({ enabled: z.boolean() });
export type DepartmentIsolation = z.output<typeof departmentIsolationSchema>;

/** `PUT /departments/[id]/members` (T5b): a lista INTEIRA de operadores do setor. Lista vazia esvazia o setor. */
export const departmentMembersSchema = z.object({
  user_ids: z
    .array(z.uuid())
    .max(500)
    .transform((ids) => [...new Set(ids)]),
});
export type DepartmentMembers = z.output<typeof departmentMembersSchema>;
