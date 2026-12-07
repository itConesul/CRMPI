/**
 * O CPF dentro dos handlers de contato: o que sai nas respostas, colisão e a
 * tradução do erro do banco. Fica fora de `_handler.ts` para ser testável sem
 * subir o handler inteiro.
 *
 * Regra de saída: a resposta NUNCA leva `cpf_hash` nem `cpf_encrypted`. A
 * linha do banco entra aqui e sai com `cpf_available` (e, conforme o papel,
 * `cpf_masked`).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { HandlerCtx } from "@/lib/api/handlers/types";
import { ApiError } from "@/lib/api/types";
import { podeNoCpf } from "@/lib/contacts/cpf-papeis";
import { CpfChaveInvalidaError, CpfIlegivelError, decifrarCpfDaLinha, maskCpf } from "@/lib/contacts/cpf";
import { traduzir } from "@/lib/i18n/dicionario";

export interface LinhaComCpf {
  cpf_hash?: string | null;
  cpf_encrypted?: unknown;
}

/** Tira os dois campos cifrados e põe `cpf_available`. */
export function semCpfCifrado<T extends LinhaComCpf>(
  linha: T,
): Omit<T, "cpf_hash" | "cpf_encrypted"> & { cpf_available: boolean } {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- a desestruturação é o que remove os campos
  const { cpf_hash, cpf_encrypted, ...resto } = linha;
  return { ...resto, cpf_available: !!cpf_hash };
}

/** A máscara que o papel pode ver: `null` se não pode, não tem CPF ou não dá para decifrar. */
export function mascaraParaOPapel(
  papel: string | null | undefined,
  organizationId: string,
  linha: LinhaComCpf,
): { cpf_masked: string | null; cpf_unreadable?: true } {
  if (!linha.cpf_hash || !podeNoCpf(papel, "ver_mascara")) return { cpf_masked: null };
  try {
    return { cpf_masked: maskCpf(decifrarCpfDaLinha(linha.cpf_encrypted, organizationId)) };
  } catch (err) {
    // Chave curta (o app sobe com ela, só avisa no boot): a ficha abre e o CPF aparece como não aberto,
    // em vez de a leitura do contato inteiro virar 500.
    if (err instanceof CpfIlegivelError || err instanceof CpfChaveInvalidaError) {
      return { cpf_masked: null, cpf_unreadable: true };
    }
    throw err;
  }
}

/** O índice único por organização é `uniq_contacts_org_cpf`; o erro do PostgREST traz o nome. */
export function ehColisaoDeCpf(err: { code?: string; message?: string; details?: string } | null): boolean {
  if (!err || err.code !== "23505") return false;
  return `${err.message ?? ""} ${err.details ?? ""}`.includes("uniq_contacts_org_cpf");
}

/**
 * Procura outro contato VIVO da organização com o mesmo hash, pelo cliente de quem pediu (RLS). Quem
 * não enxerga o outro contato não o acha aqui — e a colisão sai do índice único (`ehColisaoDeCpf`),
 * sem `contact_id`.
 */
export async function acharOutroContatoComCpf(
  supabase: SupabaseClient,
  organizationId: string,
  cpfHash: string,
  exceto?: string,
): Promise<string | null> {
  let q = supabase
    .from("contacts")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("cpf_hash", cpfHash)
    .is("is_merged_into", null)
    .limit(1);
  if (exceto) q = q.neq("id", exceto);
  const { data } = await q;
  return (data?.[0] as { id: string } | undefined)?.id ?? null;
}

export function erroCpfEmUso(ctx: HandlerCtx, contactId: string | null): ApiError {
  return new ApiError(
    409,
    "cpf_in_use",
    contactId ? { contact_id: contactId } : undefined,
    ctx.requestId,
    traduzir("Já existe um contato com este CPF.", ctx.idioma ?? "pt-BR"),
  );
}

export function erroSemPermissaoNoCpf(ctx: HandlerCtx): ApiError {
  return new ApiError(
    403,
    "forbidden_role",
    undefined,
    ctx.requestId,
    traduzir("Seu papel não permite esta ação com o CPF.", ctx.idioma ?? "pt-BR"),
  );
}
