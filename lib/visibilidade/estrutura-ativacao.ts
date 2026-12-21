/**
 * O QUE A ESTRUTURA PRECISA TER ANTES DE LIGAR O ACESSO POR UNIDADE (D-4 do piloto, decisão do dono em 2026-12-14,
 * `docs/piloto/hierarquia-e-acesso.md`, 7.0 item 1).
 *
 * Com o interruptor ligado, a conversa sem departamento, ou de departamento sem unidade, é só do admin (migration 0285). Então
 * ligar com um número sem departamento faria toda conversa nova desse número sumir para a equipe, em silêncio. Por isso o
 * `PATCH /api/v1/settings/unit-access` recusa ligar enquanto houver:
 *  - número de WhatsApp sem departamento ou sem funil de entrada;
 *  - departamento sem unidade.
 * O `GET` devolve a mesma lista, para o assistente mostrar o que falta e onde.
 *
 * Quem chama passa o client administrativo e o `organizationId` resolvido da sessão: o filtro de organização é manual aqui.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export interface EstruturaFaltante {
  numeros_sem_departamento_ou_funil: Array<{ id: string; nome: string }>;
  departamentos_sem_unidade: Array<{ id: string; nome: string }>;
}

/** Pura: a estrutura está pronta quando nenhuma das duas listas tem item. */
export function estruturaPronta(e: EstruturaFaltante): boolean {
  return e.numeros_sem_departamento_ou_funil.length === 0 && e.departamentos_sem_unidade.length === 0;
}

export async function lerEstruturaFaltante(admin: SupabaseClient, organizationId: string): Promise<EstruturaFaltante> {
  const [numeros, departamentos] = await Promise.all([
    admin
      .from("channel_sessions")
      .select("id, display_name, phone_number, waha_session_name, department_id, entry_pipeline_id")
      .eq("organization_id", organizationId),
    admin.from("departments").select("id, name, unit_id").eq("organization_id", organizationId),
  ]);
  if (numeros.error) throw new Error(`estrutura: leitura dos números falhou: ${numeros.error.message}`);
  if (departamentos.error) throw new Error(`estrutura: leitura dos departamentos falhou: ${departamentos.error.message}`);

  type Numero = {
    id: string;
    display_name: string | null;
    phone_number: string | null;
    waha_session_name: string;
    department_id: string | null;
    entry_pipeline_id: string | null;
  };
  type Departamento = { id: string; name: string; unit_id: string | null };
  return {
    numeros_sem_departamento_ou_funil: ((numeros.data ?? []) as Numero[])
      .filter((n) => n.department_id === null || n.entry_pipeline_id === null)
      .map((n) => ({ id: n.id, nome: n.display_name ?? n.phone_number ?? n.waha_session_name })),
    departamentos_sem_unidade: ((departamentos.data ?? []) as Departamento[])
      .filter((d) => d.unit_id === null)
      .map((d) => ({ id: d.id, nome: d.name })),
  };
}
