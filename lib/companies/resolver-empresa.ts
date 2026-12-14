import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Resolução da EMPRESA (spec negocio-como-centro, RF-5): CNPJ primeiro (índice único por organização), depois o nome.
 * Roda com o cliente de SESSÃO, então a RLS de `crm_companies` recorta o que o usuário enxerga.
 *
 * Nome é pista, não identidade: dois achados, ou um achado só por nome, nunca viram escolha automática do sistema —
 * o resultado diz POR QUE achou (`campo`), e quem decide é a pessoa na tela.
 */

export interface EmpresaInformada {
  cnpj?: string | null;
  name?: string | null;
}

export type ResultadoDeEmpresa =
  | { status: "achou"; campo: "cnpj" | "nome"; company_id: string }
  | { status: "varios"; campo: "nome"; company_ids: string[] }
  | { status: "nada" };

/** O CHECK do banco: 12 alfanuméricos maiúsculos + 2 dígitos. Máscara e minúsculas saem. */
export function normalizeCnpj(raw: string): string {
  return raw.replace(/[^0-9a-zA-Z]/g, "").toUpperCase();
}

/** `ilike` trata `%`, `_` e `\` como curinga: nome com esses caracteres precisa de escape para ser comparado por igualdade. */
function escaparParaIlike(nome: string): string {
  return nome.replace(/[\\%_]/g, (c) => `\\${c}`);
}

const LIMITE_DE_CANDIDATAS = 6;

export async function resolverEmpresa(
  supabase: SupabaseClient,
  organizationId: string,
  informada: EmpresaInformada,
): Promise<ResultadoDeEmpresa> {
  const cnpj = informada.cnpj ? normalizeCnpj(informada.cnpj) : "";
  if (cnpj !== "") {
    const { data, error } = await supabase
      .from("crm_companies")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("cnpj", cnpj)
      .limit(1);
    if (error) throw new Error("resolver_empresa_falhou");
    const achada = (data as Array<{ id: string }> | null)?.[0];
    if (achada) return { status: "achou", campo: "cnpj", company_id: achada.id };
  }

  const nome = informada.name?.trim() ?? "";
  if (nome === "") return { status: "nada" };

  const { data, error } = await supabase
    .from("crm_companies")
    .select("id")
    .eq("organization_id", organizationId)
    .ilike("name", escaparParaIlike(nome))
    .limit(LIMITE_DE_CANDIDATAS);
  if (error) throw new Error("resolver_empresa_falhou");
  const ids = ((data as Array<{ id: string }> | null) ?? []).map((l) => l.id);
  if (ids.length === 1) return { status: "achou", campo: "nome", company_id: ids[0]! };
  if (ids.length > 1) return { status: "varios", campo: "nome", company_ids: ids };
  return { status: "nada" };
}
