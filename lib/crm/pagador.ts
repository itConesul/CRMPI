/**
 * O PAGADOR do negócio: a EMPRESA vinculada ao contato, se houver; senão o CONTATO.
 *
 * Esta função recebe só o que importa para a regra e devolve as faltas — quem carrega os
 * dados (e decide empresa × contato) é a camada de I/O. O CPF entra como `cpfPreenchido`
 * (booleano: `cpf_encrypted is not null`): a regra nunca decifra nem vê o documento.
 */
import type { Falta } from "./faltas";

export interface EnderecoDoPagador {
  postal_code?: string | null;
  street?: string | null;
  street_number?: string | null;
  district?: string | null;
  city?: string | null;
  state?: string | null;
}

export type DadosDoPagador =
  | ({ tipo: "empresa"; cnpj?: string | null; email?: string | null } & EnderecoDoPagador)
  | ({ tipo: "contato"; cpfPreenchido?: boolean; email?: string | null } & EnderecoDoPagador);

/** Endereço completo = tudo isto; `address_complement` é opcional e não entra. */
export const CAMPOS_DO_ENDERECO = ["postal_code", "street", "street_number", "district", "city", "state"] as const;

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const ROTULO: Record<string, string> = {
  cnpj: "CNPJ",
  cpf: "CPF",
  email: "E-mail",
  postal_code: "CEP",
  street: "Rua",
  street_number: "Número",
  district: "Bairro",
  city: "Cidade",
  state: "Estado",
};

const vazio = (v: string | null | undefined): boolean => v == null || v.trim() === "";

export function faltasDoPagador(p: DadosDoPagador): Falta[] {
  const onde = p.tipo;
  const quem = p.tipo === "empresa" ? "da empresa" : "do contato";
  const faltas: Falta[] = [];
  const ausente = (campo: string) =>
    faltas.push({
      codigo: "pagador_campo_ausente",
      campo,
      onde,
      mensagem: `Falta ${ROTULO[campo] ?? campo} ${quem}.`,
    });
  const invalido = (campo: string) =>
    faltas.push({
      codigo: "pagador_campo_invalido",
      campo,
      onde,
      mensagem: `${ROTULO[campo] ?? campo} ${quem} está em formato inválido.`,
    });

  if (p.tipo === "empresa") {
    if (vazio(p.cnpj)) ausente("cnpj");
  } else if (!p.cpfPreenchido) {
    ausente("cpf");
  }

  if (vazio(p.email)) ausente("email");
  else if (!EMAIL.test(p.email!.trim())) invalido("email");

  for (const campo of CAMPOS_DO_ENDERECO) {
    const v = p[campo];
    if (vazio(v)) ausente(campo);
    else if (campo === "postal_code" && v!.replace(/\D/g, "").length !== 8) invalido(campo);
  }
  return faltas;
}
