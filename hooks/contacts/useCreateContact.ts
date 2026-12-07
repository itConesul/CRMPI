"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";
import { showApiError } from "@/components/feedback/ApiErrorToast";
import { ehCpfEmUso } from "@/lib/contacts/cpf-formato";
import type { Contact } from "@/lib/types/contacts";
import type { ContactCreate } from "@/lib/schemas/contacts";

export function useCreateContact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: ContactCreate) =>
      apiClient.post<{ data: Contact; meta?: { action?: string } }>(
        "/api/v1/contacts",
        input,
      ),
    // `cpf_in_use` tem aviso próprio na tela (com a saída: abrir ou juntar); o toast genérico o esconderia.
    onError: (err) => {
      if (!ehCpfEmUso(err)) showApiError(err);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["contacts"] });
      // A empresa mostra a contagem e a lista dos contatos dela (#171).
      qc.invalidateQueries({ queryKey: ["company"] });
      qc.invalidateQueries({ queryKey: ["companies"] });
    },
  });
}
