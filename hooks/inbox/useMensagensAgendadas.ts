"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { apiClient } from "@/lib/api/client";

/** Uma agendada pendente, como a rota `GET .../scheduled-messages` a devolve (#71, spec B). */
export interface MensagemAgendada {
  id: string;
  conversation_id: string;
  author_user_id: string | null;
  body: string | null;
  scheduled_for: string;
  status: string;
  created_at: string;
}

const chave = (conversationId: string) => ["scheduled-messages", conversationId] as const;
const base = (conversationId: string) => `/api/v1/conversations/${conversationId}/scheduled-messages`;

/** As pendentes da conversa (RF-13). A RLS da tabela decide o que esta pessoa vê. */
export function useMensagensAgendadas(conversationId: string) {
  return useQuery({
    queryKey: chave(conversationId),
    queryFn: async () => apiClient.get<{ data: MensagemAgendada[] }>(base(conversationId)),
    select: (res) => res.data,
    // A pendente some sozinha quando o disparador a envia: o banner não pode ficar mostrando o que já saiu.
    refetchInterval: 60_000,
  });
}

export function useCriarMensagemAgendada(conversationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (args: { body: string; scheduled_for: string }) =>
      apiClient.post<{ data: MensagemAgendada }>(base(conversationId), args),
    // O erro (fora da janela do número, passado, variável…) chega no toast com a frase da própria rota.
    onError: showApiError,
    onSuccess: () => qc.invalidateQueries({ queryKey: chave(conversationId) }),
  });
}

export function useCancelarMensagemAgendada(conversationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (scheduledId: string) =>
      apiClient.delete<unknown>(`${base(conversationId)}/${scheduledId}`),
    onError: showApiError,
    // 409 (já saiu) também recarrega: a lista passa a refletir o que de fato aconteceu.
    onSettled: () => qc.invalidateQueries({ queryKey: chave(conversationId) }),
  });
}
