/**
 * EPIC-09 Team & Permissions — Zod schemas for invite, accept, role change, and api token.
 *
 * Roles are stored as `text` with a check constraint (not enum) on
 * `user_organizations.role` per project doctrine — keep this list in sync
 * with the DB constraint when adding/removing roles.
 */
import { z } from "zod";
import type { EscopoDeDepartamento } from "@/lib/mcp/alcance-do-token";
import { ESCOPOS_DE_TOKEN_DE_PESSOA } from "@/lib/mcp/escopos";
import { interfaceSettingsSchema, interfaceTemDestino } from "@/lib/navigation/interface";

export const ROLES = ["viewer", "agent", "manager", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const inviteMemberSchema = z.object({
  invitations: z
    .array(
      z
        .object({
          email: z.string().email(),
          role: z.enum(ROLES),
          interface_settings: interfaceSettingsSchema.optional(),
          /** Departamentos em que a pessoa entra ao aceitar (regra do piloto: o acesso vem do departamento). */
          department_ids: z.array(z.string().uuid()).max(20).optional(),
        })
        .refine((v) => !v.interface_settings || interfaceTemDestino(v.interface_settings, v.role), {
          message: "Selecione ao menos uma área permitida ao papel.",
          path: ["interface_settings"],
        }),
    )
    .min(1)
    .max(20),
});
export type InviteMemberInput = z.infer<typeof inviteMemberSchema>;

export const acceptInviteSchema = z.object({
  token: z.string().min(20),
});
export type AcceptInviteInput = z.infer<typeof acceptInviteSchema>;

export const changeRoleSchema = z.object({
  role: z.enum(ROLES),
});
export type ChangeRoleInput = z.infer<typeof changeRoleSchema>;

export const createApiTokenSchema = z
  .object({
    name: z.string().min(2).max(100),
    // Lista FECHADA (P1c do piloto): texto desconhecido é recusado, e dois papéis no mesmo token também (nada vira `agent` em silêncio).
    scopes: z
      .array(z.enum(ESCOPOS_DE_TOKEN_DE_PESSOA, { message: "Escopo desconhecido." }))
      .min(1)
      .refine((s) => s.filter((e) => e.startsWith("role:")).length <= 1, { message: "Um token leva no máximo um papel." }),
    expires_in_days: z.coerce.number().int().min(1).max(365).optional(),
    /** Alcance sobre departamentos (#67, T3.6). Omitido, o token nasce `departments` (RF-2): empresa inteira só por escolha. */
    department_scope: z.enum(["organization", "departments"] satisfies EscopoDeDepartamento[]).optional(),
    department_ids: z.array(z.string().uuid()).max(100).optional(),
  })
  .refine((v) => !(v.department_scope === "organization" && (v.department_ids?.length ?? 0) > 0), {
    path: ["department_ids"],
    message: "Token da empresa inteira não leva departamento.",
  });
export type CreateApiTokenInput = z.infer<typeof createApiTokenSchema>;
