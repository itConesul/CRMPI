/**
 * As unidades de negócio que a tela de ENTRADA mostra ao lado da marca (migration 0288).
 *
 * A regra de fábrica continua: o logo de uma organização NÃO aparece antes do login — num revendedor, a fachada é de todos os
 * clientes dele. A exceção é escolha de quem administra a INSTALAÇÃO, unidade por unidade, em `/admin/marca`
 * (`platform_branding.unidades_na_fachada`): um escritório com duas unidades mostra as duas (decisão do dono, 2026-12-28).
 *
 * Só nome de exibição e logo saem daqui: nada mais da organização pode ir para uma página sem sessão.
 *
 * Leitura própria, fora de `COLUNAS` de `instalacao.ts`: lá uma coluna ausente (código novo sobre banco velho) derruba a marca
 * inteira. Aqui a falha só apaga as unidades, e a fachada volta a ser a de sempre. NUNCA lança.
 */
import { cache } from "react";

import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

import { logoDaCamada } from "./logo";
import { marcaDaOrganizacaoDeSettings } from "./organizacao";

export type UnidadeDaFachada = { readonly id: string; readonly nome: string; readonly logoUrl: string | null };

type LinhaDeOrganizacao = { id: string; display_name: string; settings: unknown };

function paraUnidade(o: LinhaDeOrganizacao): UnidadeDaFachada {
  const marca = marcaDaOrganizacaoDeSettings(o.settings);
  return { id: o.id, nome: o.display_name, logoUrl: logoDaCamada(marca?.logo_path, null) };
}

/** Os ids gravados. `null` = não deu para ler (quem salva não pode confundir isso com "nenhuma"). */
export async function idsNaFachada(): Promise<string[] | null> {
  try {
    const { data, error } = await createAdminClient()
      .from("platform_branding")
      .select("unidades_na_fachada")
      .eq("id", 1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data?.unidades_na_fachada ?? [];
  } catch (erro) {
    logger.warn("fachada: não deu para ler as unidades escolhidas; vale a marca da instalação", {
      detalhe: erro instanceof Error ? erro.message : String(erro),
    });
    return null;
  }
}

/** As unidades escolhidas e ainda ativas, na ordem da escolha. `cache`: o layout e a página pedem no mesmo render. */
export const unidadesDaFachada = cache(async (): Promise<UnidadeDaFachada[]> => {
  const ids = await idsNaFachada();
  if (!ids || ids.length === 0) return [];
  try {
    const { data, error } = await createAdminClient()
      .from("organizations")
      .select("id, display_name, settings")
      .in("id", ids)
      .eq("status", "active");
    if (error) throw new Error(error.message);
    const porId = new Map((data ?? []).map((o) => [o.id, paraUnidade(o)]));
    return ids.flatMap((id) => porId.get(id) ?? []);
  } catch (erro) {
    logger.warn("fachada: não deu para ler as unidades de negócio", {
      detalhe: erro instanceof Error ? erro.message : String(erro),
    });
    return [];
  }
});

/** Todas as unidades ativas, para a tela onde o administrador da instalação escolhe. */
export async function unidadesParaEscolher(): Promise<UnidadeDaFachada[]> {
  const { data, error } = await createAdminClient()
    .from("organizations")
    .select("id, display_name, settings")
    .eq("status", "active")
    .order("created_at", { ascending: true })
    .limit(50);
  if (error) {
    logger.warn("fachada: não deu para listar as unidades de negócio", { detalhe: error.message });
    return [];
  }
  return (data ?? []).map(paraUnidade);
}
