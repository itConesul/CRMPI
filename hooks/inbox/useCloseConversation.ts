"use client";
import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";
import { showApiError } from "@/components/feedback/ApiErrorToast";
import type { Conversation } from "@/lib/types/messaging";

interface CloseArgs {
  conversation_id: string;
  expected_revision?: number;
}

/** Finalizar, reabrir e arquivar mudam a lista E os números das abas: não esperam os 30 s do contador. */
function invalidarCicloDeVida(qc: QueryClient, conversationId: string) {
  qc.invalidateQueries({ queryKey: ["conversations"] });
  qc.invalidateQueries({ queryKey: ["conversation", conversationId] });
  qc.invalidateQueries({ queryKey: ["conversation-counts"] });
}

export function useCloseConversation() {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: async (args: CloseArgs) =>
      apiClient.post<{ data: Conversation }>(
        `/api/v1/conversations/${args.conversation_id}/close`,
        { expected_revision: args.expected_revision },
      ),
    onError: showApiError,
    onSettled: (_data, _error, args) => invalidarCicloDeVida(qc, args.conversation_id),
  });
}

function useMudarStatus(status: "open" | "archived") {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: CloseArgs) => apiClient.patch<{ data: Conversation }>(
      `/api/v1/conversations/${args.conversation_id}`,
      { status, expected_revision: args.expected_revision },
    ),
    onError: showApiError,
    onSettled: (_data, _error, args) => invalidarCicloDeVida(qc, args.conversation_id),
  });
}

/** Reabertura explícita preserva as proteções de automação do contato. */
export function useReopenConversation() {
  return useMudarStatus("open");
}

export function useArchiveConversation() {
  return useMudarStatus("archived");
}
