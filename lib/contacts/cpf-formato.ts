/** Formatação do CPF para a tela. Sem dependência de servidor: roda no navegador. */

/** `52998224725` → `529.982.247-25`; vai formatando enquanto se digita (aceita parcial). */
export function formatarCpfParaDigitacao(bruto: string): string {
  const d = bruto.replace(/\D/g, "").slice(0, 11);
  const partes = [d.slice(0, 3), d.slice(3, 6), d.slice(6, 9)].filter(Boolean);
  const base = partes.join(".");
  return d.length > 9 ? `${base}-${d.slice(9)}` : base;
}

/** O erro da API para "este CPF já é de outro contato" (`409 cpf_in_use`). */
export function ehCpfEmUso(err: unknown): err is { code: "cpf_in_use"; details?: { contact_id?: string } } {
  return typeof err === "object" && err !== null && (err as { code?: unknown }).code === "cpf_in_use";
}
