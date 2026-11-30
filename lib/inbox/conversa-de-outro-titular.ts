import { roleAtLeast } from "@/lib/auth/types";

/**
 * `manager`+ numa conversa que tem titular humano diferente dele (#70).
 *
 * Uma pergunta só para três lugares: o selo "Conversa de <titular>", o `mark-read` que não dispara e
 * a auditoria da leitura. Se cada um escrevesse a sua condição, eles divergiriam.
 */
export function gestorEmConversaDeOutro(
  papel: string | null | undefined,
  usuarioId: string,
  titularId: string | null | undefined,
): boolean {
  return Boolean(titularId) && titularId !== usuarioId && roleAtLeast(papel, "manager");
}
