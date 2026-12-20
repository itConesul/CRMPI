"use client";
import { useQuery } from "@tanstack/react-query";

import { apiClient } from "@/lib/api/client";
import type { Resumo } from "@/lib/gestao/resumo";

export interface FiltrosDaCentral {
  days: 7 | 30 | 90;
  unitId: string | null;
  departmentId: string | null;
  userId: string | null;
}

export interface ResumoDaCentral extends Resumo {
  window: { from: string; to: string; days: number };
}

export interface Unidade { id: string; name: string }
export interface Departamento { id: string; name: string; unit_id: string | null }
export interface Funil { id: string; name: string; department_id: string | null; is_archived: boolean }
export interface Membro { user_id: string; role: string; email: string | null; full_name: string | null; revoked_at: string | null; accepted_at: string | null }

/** O resumo da Central para os filtros escolhidos (`GET /api/v1/reports/resumo`). */
export function useResumoDaCentral(orgId: string, f: FiltrosDaCentral) {
  const qs = new URLSearchParams({ days: String(f.days) });
  if (f.unitId) qs.set("unit_id", f.unitId);
  if (f.departmentId) qs.set("department_id", f.departmentId);
  if (f.userId) qs.set("user_id", f.userId);
  return useQuery({
    queryKey: ["central-de-gestao", orgId, f],
    queryFn: () => apiClient.get<{ data: ResumoDaCentral }>(`/api/v1/reports/resumo?${qs.toString()}`),
    select: (r) => r.data,
  });
}

/** A estrutura da organização para os filtros e para nomear os funis: unidades, departamentos, funis e pessoas. */
export function useEstruturaDaCentral(orgId: string) {
  const chave = (k: string) => ["central-de-gestao", orgId, k];
  const unidades = useQuery({ queryKey: chave("unidades"), queryFn: () => apiClient.get<{ data: Unidade[] }>("/api/v1/units"), select: (r) => r.data });
  const departamentos = useQuery({ queryKey: chave("departamentos"), queryFn: () => apiClient.get<{ data: Departamento[] }>("/api/v1/departments"), select: (r) => r.data });
  const funis = useQuery({ queryKey: chave("funis"), queryFn: () => apiClient.get<{ data: Funil[] }>("/api/v1/pipelines"), select: (r) => r.data });
  const membros = useQuery({ queryKey: chave("membros"), queryFn: () => apiClient.get<{ data: Membro[] }>("/api/v1/team"), select: (r) => r.data });
  return { unidades, departamentos, funis, membros };
}
