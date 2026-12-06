/**
 * A regra B do dono do produto (RF-15, #67, T5c-2): `agent` não passa conversa para outro departamento. Só `manager` e
 * `admin` transferem para alguém de FORA do setor da conversa.
 *
 * PURA: sem banco e sem client; quem lê o setor da conversa, os setores do destino e o interruptor é a rota. Três casos de
 * borda, decididos pelo dono em 2026-12-01 (`docs/specs/sdd/67-expediente-e-setor/05-revisao.md`):
 *  - conversa SEM setor: não há "fora do setor", o `agent` transfere livremente (RF-7: sem setor, visível a todos);
 *  - destino sem departamento nenhum, com a conversa tendo setor: está fora do setor;
 *  - interruptor de setor desligado: a regra não vale, porque com ele desligado o produto ignora setor em tudo (RF-6 da T3.4).
 *
 * **Falha fechada no papel:** só `manager` ou acima ganha o passe livre. Papel desconhecido ou ausente cai na regra do `agent`.
 * A trava no BANCO é da T4b, e o MCP (`crm_assign_conversation`) é da T3.6; esta regra vale na rota.
 */
import { roleAtLeast, type Role } from "@/lib/auth/types";

export interface EntradaDaTransferencia {
  /** O papel EFETIVO de quem transfere (o que `requireRole` devolve, já resolvido para sessão de suporte). */
  papel: Role;
  /** `organizations.settings.department_isolation.enabled`. */
  setorLigado: boolean;
  /** `conversations.department_id` da conversa que está sendo transferida. */
  setorDaConversa: string | null;
  /** O papel de quem vai receber. `manager` e `admin` recebem de qualquer setor (dono, 2026-12-02): já enxergam tudo. */
  papelDoDestino: Role;
  /** Os setores de quem vai receber a conversa (`department_members`). */
  setoresDoDestino: readonly string[];
}

export type DecisaoDaTransferencia = { permitida: true } | { permitida: false; motivo: "fora_do_setor" };

export function decidirTransferenciaEntreSetores(e: EntradaDaTransferencia): DecisaoDaTransferencia {
  if (roleAtLeast(e.papel, "manager")) return { permitida: true };
  if (roleAtLeast(e.papelDoDestino, "manager")) return { permitida: true };
  if (!e.setorLigado) return { permitida: true };
  if (e.setorDaConversa === null) return { permitida: true };
  if (e.setoresDoDestino.includes(e.setorDaConversa)) return { permitida: true };
  return { permitida: false, motivo: "fora_do_setor" };
}
