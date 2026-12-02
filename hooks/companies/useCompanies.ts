"use client";
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";
import { showApiError } from "@/components/feedback/ApiErrorToast";
import type { CompanyCreate, CompanyPatch } from "@/lib/schemas/companies";
import type { Company, CompanyListItem, CompanyPage } from "@/lib/types/companies";

interface ListResponse {
  data: CompanyListItem[];
  meta?: { cursor?: string | null; has_more?: boolean };
}

export function useCompanyList(filters: { search?: string; limit?: number }) {
  return useInfiniteQuery({
    queryKey: ["companies", filters],
    placeholderData: keepPreviousData,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => {
      const qs = new URLSearchParams();
      if (filters.search) qs.set("search", filters.search);
      if (filters.limit) qs.set("limit", String(filters.limit));
      if (pageParam) qs.set("cursor", pageParam);
      try {
        return await apiClient.get<ListResponse>(`/api/v1/companies?${qs.toString()}`);
      } catch (err) {
        showApiError(err);
        throw err;
      }
    },
    getNextPageParam: (ultima) => (ultima.meta?.has_more && ultima.meta.cursor ? ultima.meta.cursor : undefined),
  });
}

/** A página da empresa: dados, contatos e negócios. */
export function useCompany(id: string | null | undefined) {
  return useQuery({
    queryKey: ["company", id],
    enabled: !!id,
    // A página mostra contagem, contatos e negócios, que mudam por telas e por quem mais edita: o `staleTime` de 30 s
    // do projeto a deixava velha ao chegar pelo link do contato.
    refetchOnMount: "always",
    queryFn: async () => {
      try {
        return (await apiClient.get<{ data: CompanyPage }>(`/api/v1/companies/${id}`)).data;
      } catch (err) {
        showApiError(err);
        throw err;
      }
    },
  });
}

export function useCreateCompany() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: CompanyCreate) =>
      (await apiClient.post<{ data: Company }>("/api/v1/companies", input)).data,
    onError: showApiError,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["companies"] }),
  });
}

export function useUpdateCompany(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (patch: CompanyPatch) =>
      (await apiClient.patch<{ data: Company }>(`/api/v1/companies/${id}`, patch)).data,
    onError: showApiError,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["company", id] });
      qc.invalidateQueries({ queryKey: ["companies"] });
    },
  });
}

export function useDeleteCompany() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => apiClient.delete(`/api/v1/companies/${id}`),
    onError: showApiError,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["companies"] });
      // Os contatos perderam o vínculo.
      qc.invalidateQueries({ queryKey: ["contacts"] });
      qc.invalidateQueries({ queryKey: ["contact"] });
    },
  });
}
