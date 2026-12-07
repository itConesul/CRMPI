/**
 * Quem pode o quê com o CPF do contato (spec 264, `02-design.md` §2.3, resposta Q5).
 *
 * | | viewer | agent | manager | admin |
 * |---|---|---|---|---|
 * | sabe que há CPF                | sim | sim | sim | sim |
 * | vê a máscara (`•••.•••.•••-25`) | não | sim | sim | sim |
 * | revela o CPF completo          | não | não | sim | sim |
 * | informa CPF onde não há        | não | sim | sim | sim |
 * | troca ou apaga o que existe    | não | não | sim | sim |
 *
 * Função pura, uma só fonte: a rota, a tela e o MCP leem daqui. `ai_operator`
 * (papel de máquina, entre `agent` e `manager` no ranking) NÃO herda o que é de
 * `manager`: a régua abaixo pede `manager` pelo NOME do papel.
 */
import { roleAtLeast } from "@/lib/auth/types";

export type AcaoDeCpf = "ver_mascara" | "revelar" | "informar" | "trocar" | "apagar";

export function podeNoCpf(papel: string | null | undefined, acao: AcaoDeCpf): boolean {
  if (papel === "ai_operator") return acao === "ver_mascara";
  switch (acao) {
    case "ver_mascara":
    case "informar":
      return roleAtLeast(papel, "agent");
    case "revelar":
    case "trocar":
    case "apagar":
      return roleAtLeast(papel, "manager");
  }
}

/** Escrever no CPF: o que a ação é depende de o contato já ter um. */
export function acaoDeEscritaNoCpf(jaTem: boolean, novoValor: string | null): AcaoDeCpf {
  if (!jaTem) return "informar";
  return novoValor === null ? "apagar" : "trocar";
}
