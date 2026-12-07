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
 * `PATCH /channel-sessions/{id}`: liga o número a um departamento (spec 263, PR2 / #135). `null` desliga ("sem
 * departamento"). Vale para as conversas que NASCEREM depois; as que já existem não mudam.
 */
export const channelDepartmentSchema = z.object({ department_id: z.uuid().nullable() }).strict();

export type ChannelDepartmentInput = z.infer<typeof channelDepartmentSchema>;
