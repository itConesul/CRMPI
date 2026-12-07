/**
 * Os três gatilhos que contam o que aconteceu a um negócio depois de criado: ganho, perda e troca de
 * responsável (spec 263, PR0 — `docs/specs/sdd/263-unidades-departamentos-funis`).
 *
 * São emitidos SÓ pelo trigger de banco `fn_emit_event_on_lead_change` (migration 0043), via `fn_log_event`, que
 * deriva o `entity_kind` do prefixo do evento: **`'lead'`**, e não `'crm_lead'` como nos eventos que os handlers da
 * aplicação emitem (`lead.created`, `lead.stage_changed`). Medido contra o baseline em
 * `tests/invariants/automation-gatilhos-de-desfecho.test.ts`, que quebra se o trigger mudar.
 *
 * Vocabulário compartilhado: o enum do Zod (`lib/schemas/webhooks.ts`), os rótulos da tela, o motor e o guarda de
 * rajada importam daqui, nunca uma string literal solta (`automation_rules.trigger_event` só tem CHECK de formato,
 * então não há mais um lugar no banco para manter em sincronia).
 */

export const GATILHOS_DE_DESFECHO = ["lead.won", "lead.lost", "lead.assigned"] as const;
export type GatilhoDeDesfecho = (typeof GATILHOS_DE_DESFECHO)[number];

/** `entity_kind` que o trigger de banco grava nesses três eventos (medido, não presumido). */
export const ENTITY_KIND_DO_TRIGGER_DE_LEAD = "lead";

export function ehGatilhoDeDesfecho(evento: string): evento is GatilhoDeDesfecho {
  return (GATILHOS_DE_DESFECHO as readonly string[]).includes(evento);
}

/**
 * Regra criada antes desta data nunca rodou com esses gatilhos: o motor não os escutava. A tela avisa que passa a
 * rodar. (Pela API e pela tela o enum não aceitava esses três, então só chega aqui regra inserida direto no banco.)
 */
export const DESFECHO_DISPARA_DESDE = "2026-12-07T00:00:00.000Z";

/**
 * Disjuntor de rajada. O trigger de banco não carimba `caused_by_rule` (ele roda dentro do UPDATE, sem saber quem o
 * pediu), então uma regra `lead.assigned → atribuir responsável` não é contida pela guarda de profundidade 1: duas
 * regras que se contradizem alternariam o responsável para sempre. Um mesmo negócio não tem {@link RAJADA_LIMITE}
 * eventos iguais em {@link RAJADA_JANELA_MS} por ação de pessoa; passou disso, o motor pula e registra.
 *
 * Por negócio, não global: cadeia de funis (A→B→C, cada salto um negócio diferente) nunca encosta no limite.
 */
export const RAJADA_LIMITE = 5;
export const RAJADA_JANELA_MS = 60_000;
