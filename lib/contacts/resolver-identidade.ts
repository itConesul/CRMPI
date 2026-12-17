import type { SupabaseClient } from "@supabase/supabase-js";

import { phoneLookupVariants } from "@/lib/channels/phone-variants";
import { hashCpf, normalizeCpf } from "@/lib/contacts/cpf";

/**
 * Resolução de IDENTIDADE da pessoa (spec negocio-como-centro, RF-4): "esta pessoa já existe?".
 *
 * Roda com o cliente de SESSÃO: a RLS (`fn_can_view_contact`) já recorta o que o usuário enxerga, então uma pessoa fora do
 * alcance simplesmente não aparece na consulta. Só o CPF tem a pergunta extra "existe fora do meu alcance?" —
 * `fn_contact_exists_by_document` devolve só um booleano, sem id nem nome (D6). Telefone e e-mail fora do alcance caem
 * em `nada` aqui e são barrados pelos índices únicos na hora de criar.
 *
 * Mais de um candidato NUNCA é escolhido sozinho: devolve `varios` e a tela mostra.
 * Nenhum valor de identidade é logado nem devolvido: só ids de pessoas que o usuário já enxerga.
 */

export type CampoDeIdentidade = "cpf" | "phone_e164" | "email";

/** O default da coluna `crm_pipelines.settings.identity_resolution` no baseline. */
export const ORDEM_DE_IDENTIDADE_PADRAO: readonly CampoDeIdentidade[] = ["cpf", "phone_e164", "email"];

const CAMPOS: ReadonlySet<string> = new Set<CampoDeIdentidade>(ORDEM_DE_IDENTIDADE_PADRAO);

export interface IdentidadeInformada {
  cpf?: string | null;
  phone?: string | null;
  email?: string | null;
}

export type ResultadoDeIdentidade =
  | { status: "achou"; campo: CampoDeIdentidade; contact_id: string }
  | { status: "varios"; campo: CampoDeIdentidade; contact_ids: string[] }
  | { status: "fora_do_alcance"; campo: "cpf" }
  | { status: "nada" };

/** Lê `settings.identity_resolution.fields_in_priority_order`; valor ausente, vazio ou inválido cai no default. */
export function ordemDeIdentidade(settings: unknown): CampoDeIdentidade[] {
  const bruto = (settings as { identity_resolution?: { fields_in_priority_order?: unknown } } | null | undefined)
    ?.identity_resolution?.fields_in_priority_order;
  if (!Array.isArray(bruto)) return [...ORDEM_DE_IDENTIDADE_PADRAO];
  const vistos = new Set<CampoDeIdentidade>();
  for (const campo of bruto) {
    if (typeof campo === "string" && CAMPOS.has(campo)) vistos.add(campo as CampoDeIdentidade);
  }
  return vistos.size > 0 ? [...vistos] : [...ORDEM_DE_IDENTIDADE_PADRAO];
}

const LIMITE_DE_CANDIDATOS = 6;

function vazio(valor: string | null | undefined): boolean {
  return valor == null || valor.trim() === "";
}

async function idsDe(
  consulta: PromiseLike<{ data: Array<{ id: string }> | null; error: { message: string } | null }>,
): Promise<string[]> {
  const { data, error } = await consulta;
  if (error) throw new Error("resolver_identidade_falhou");
  return (data ?? []).map((l) => l.id);
}

/**
 * Tenta cada campo informado, na ordem do funil, e para no primeiro que achar (ou que for ambíguo).
 * `CpfChaveInvalidaError` (instalação sem a chave) NÃO é engolido: seguir como "nada" criaria uma segunda pessoa.
 */
export async function resolverIdentidade(
  supabase: SupabaseClient,
  organizationId: string,
  informada: IdentidadeInformada,
  ordem: readonly CampoDeIdentidade[] = ORDEM_DE_IDENTIDADE_PADRAO,
): Promise<ResultadoDeIdentidade> {
  let cpfForaDoAlcance = false;

  for (const campo of ordem) {
    let ids: string[] = [];

    if (campo === "cpf") {
      if (vazio(informada.cpf)) continue;
      const hash = hashCpf(normalizeCpf(informada.cpf as string));
      ids = await idsDe(
        supabase
          .from("contacts")
          .select("id")
          .eq("organization_id", organizationId)
          .eq("cpf_hash", hash)
          .is("is_merged_into", null)
          .eq("is_anonymized", false)
          .limit(LIMITE_DE_CANDIDATOS),
      );
      if (ids.length === 0) {
        const { data, error } = await supabase.rpc("fn_contact_exists_by_document", {
          p_org: organizationId,
          p_cpf_hash: hash,
        });
        if (error) throw new Error("resolver_identidade_falhou");
        if (data === true) cpfForaDoAlcance = true;
      }
    } else if (campo === "phone_e164") {
      if (vazio(informada.phone)) continue;
      const variantes = phoneLookupVariants(informada.phone as string);
      if (variantes.length === 0) continue;
      ids = await idsDe(
        supabase
          .from("contacts")
          .select("id")
          .eq("organization_id", organizationId)
          .in("phone_number", variantes)
          .is("is_merged_into", null)
          .eq("is_anonymized", false)
          .limit(LIMITE_DE_CANDIDATOS),
      );
    } else {
      if (vazio(informada.email)) continue;
      ids = await idsDe(
        supabase
          .from("contacts")
          .select("id")
          .eq("organization_id", organizationId)
          .eq("email_normalized", (informada.email as string).trim().toLowerCase())
          .is("is_merged_into", null)
          .eq("is_anonymized", false)
          .limit(LIMITE_DE_CANDIDATOS),
      );
    }

    if (ids.length === 1) return { status: "achou", campo, contact_id: ids[0]! };
    if (ids.length > 1) return { status: "varios", campo, contact_ids: ids };
  }

  return cpfForaDoAlcance ? { status: "fora_do_alcance", campo: "cpf" } : { status: "nada" };
}
