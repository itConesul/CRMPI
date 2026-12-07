import { z } from "zod";

const ids = z
  .array(z.uuid())
  .max(500)
  .transform((v) => [...new Set(v)]);

/** `PUT /pipelines/[id]/access`: a lista INTEIRA de pessoas que veem o funil. Lista vazia tira todo mundo. */
export const pipelineAccessSchema = z.object({ user_ids: ids });
/** `PUT /team/[user_id]/pipelines`: a lista INTEIRA de funis que a pessoa vê. */
export const userPipelinesSchema = z.object({ pipeline_ids: ids });
/** `PUT /team/[user_id]/units`: a lista INTEIRA de unidades que o gerente gerencia. */
export const managerUnitsSchema = z.object({ unit_ids: ids });
/** `PUT /pipelines/[id]/department`: `null` desliga ("funil sem departamento"). */
export const pipelineDepartmentSchema = z.object({ department_id: z.uuid().nullable() }).strict();

export type PipelineAccessInput = z.output<typeof pipelineAccessSchema>;
export type UserPipelinesInput = z.output<typeof userPipelinesSchema>;
export type ManagerUnitsInput = z.output<typeof managerUnitsSchema>;
export type PipelineDepartmentInput = z.output<typeof pipelineDepartmentSchema>;
