/**
 * Copiar o CPF do contato absorvido para o que fica, na mesclagem (spec 264 §2.3, tarefa 2.7).
 *
 * É ATO EXPLÍCITO de quem junta, não herança: `fn_mesclar_contatos` não move CPF (a linha é um PAR
 * cifrado + hash preso por CHECK, e o hash é do CPF DAQUELA pessoa). O que se copia são os dois valores
 * já prontos, na mesma organização — o AAD da cifra é a organização, então o valor abre igual.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export async function copiarCpfDoAbsorvido(
  supabase: SupabaseClient,
  a: { organizationId: string; principalId: string; absorvidoId: string },
): Promise<{ copiado: boolean; motivo?: "principal_ja_tem_cpf" | "absorvido_sem_cpf" | "erro" }> {
  const { data: origem, error } = await supabase
    .from("contacts")
    .select("cpf_hash, cpf_encrypted")
    .eq("organization_id", a.organizationId)
    .eq("id", a.absorvidoId)
    .maybeSingle();
  if (error) return { copiado: false, motivo: "erro" };
  const o = origem as { cpf_hash: string | null; cpf_encrypted: unknown } | null;
  if (!o?.cpf_hash || !o.cpf_encrypted) return { copiado: false, motivo: "absorvido_sem_cpf" };

  // `is null` no WHERE: nunca sobrescreve o CPF que o principal já tem, nem numa corrida.
  const { data: gravado, error: updErr } = await supabase
    .from("contacts")
    .update({ cpf_hash: o.cpf_hash, cpf_encrypted: o.cpf_encrypted })
    .eq("organization_id", a.organizationId)
    .eq("id", a.principalId)
    .is("cpf_hash", null)
    .select("id");
  if (updErr) return { copiado: false, motivo: "erro" };
  return (gravado ?? []).length > 0 ? { copiado: true } : { copiado: false, motivo: "principal_ja_tem_cpf" };
}
