import { z } from "zod";

/**
 * Body para conectar um novo canal WhatsApp. `display_name` é opcional —
 * um rótulo amigável ("Vendas", "Suporte") que o WAHA sobrescreve com o
 * nome do perfil quando a sessão fica WORKING.
 */
export const createChannelSchema = z.object({
  display_name: z.string().trim().min(1).max(80).optional(),
});

export type CreateChannelInput = z.infer<typeof createChannelSchema>;

/** Status canônicos de sessão (WAHA + DB CHECK constraint). */
export const CHANNEL_STATUSES = [
  "STARTING",
  "SCAN_QR_CODE",
  "WORKING",
  "STOPPED",
  "FAILED",
] as const;

export type ChannelStatus = (typeof CHANNEL_STATUSES)[number];

export function isChannelStatus(v: string): v is ChannelStatus {
  return (CHANNEL_STATUSES as readonly string[]).includes(v);
}

/**
 * `PATCH /channel-sessions/{id}`: o departamento do número (spec 263, PR2 / #135) e o funil de entrada dele (PR6 / D9).
 * `null` desliga. O departamento vale para as conversas que NASCEREM depois; a entrada, para os leads que nascerem depois.
 * O funil de entrada tem de ser do departamento do número; a etapa, do funil (o banco garante por FK composta; a rota
 * responde 422 legível antes).
 */
export const channelSettingsSchema = z
  .object({
    department_id: z.uuid().nullable().optional(),
    entry_pipeline_id: z.uuid().nullable().optional(),
    entry_stage_id: z.uuid().nullable().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "Nada para alterar." });

export type ChannelSettingsInput = z.infer<typeof channelSettingsSchema>;
