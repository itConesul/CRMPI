"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";
import { showApiError } from "@/components/feedback/ApiErrorToast";
import { lerMapaDeCores, type MapaDeCores } from "@/lib/conversas/cores-da-etiqueta";
import type { Conversation } from "@/lib/types/messaging";

interface UpdateTagsArgs {
  conversation_id: string;
  tags: string[];
}

/** G3-05: aplica/remove tags de uma conversa via PATCH; refaz o inbox. */
export function useUpdateConversationTags() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (args: UpdateTagsArgs) =>
      apiClient.patch<{ data: Conversation }>(
        `/api/v1/conversations/${args.conversation_id}`,
        { tags: args.tags },
      ),
    onError: (err) => {
      qc.invalidateQueries({ queryKey: ["conversations"] });
      showApiError(err);
    },
    onSuccess: (_data, args) => {
      qc.invalidateQueries({ queryKey: ["conversations"] });
      qc.invalidateQueries({ queryKey: ["conversation", args.conversation_id] });
    },
  });
}

interface VocabularioDeEtiquetas {
  tags: string[];
  colors: MapaDeCores;
}

/**
 * O vocabulário de etiquetas da org E as cores (PRD-06 / #72, T4 e T5): UMA leitura da rota, compartilhada pelas duas
 * visões abaixo. A chave é a mesma de sempre, então a tela de Configurações, que invalida
 * `["conversation-tag-vocabulary"]` ao salvar, atualiza também as cores da caixa de entrada.
 */
function useVocabularioDeEtiquetas<T>(orgId: string | null, select: (v: VocabularioDeEtiquetas) => T) {
  return useQuery({
    queryKey: ["conversation-tag-vocabulary", orgId],
    enabled: !!orgId,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<VocabularioDeEtiquetas> => {
      const res = await apiClient.get<{ data: string[]; meta?: { colors?: unknown } }>("/api/v1/conversation-tags");
      return { tags: res.data, colors: lerMapaDeCores(res.meta?.colors) };
    },
    select,
  });
}

const soAsEtiquetas = (v: VocabularioDeEtiquetas) => v.tags;
const soAsCores = (v: VocabularioDeEtiquetas) => v.colors;

/**
 * G3-05: vocabulário canônico de tags de conversa da org (sugestões).
 * Via server route — o cookie de sessão é HttpOnly, então o browser-supabase
 * não autentica; a leitura org-scoped passa pelo servidor.
 */
export function useConversationTagVocabulary(orgId: string | null) {
  return useVocabularioDeEtiquetas(orgId, soAsEtiquetas);
}

/**
 * A cor de cada etiqueta (`{ etiqueta: "#rrggbb" }`), só com cores da paleta. Etiqueta sem cor, ou que saiu do
 * vocabulário, não aparece no mapa — e quem desenha mostra o visual de sempre.
 */
export function useConversationTagColors(orgId: string | null) {
  return useVocabularioDeEtiquetas(orgId, soAsCores);
}
