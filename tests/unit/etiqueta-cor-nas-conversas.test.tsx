/**
 * PRD-06 (#72, T5) · CA-13 — a cor da etiqueta aparece no painel lateral e na lista de conversas; sem cor, o visual
 * é o de hoje. O que se mede é o estilo que o navegador recebe (fundo = a cor da paleta, texto = o que contrasta),
 * não a intenção. A jornada inteira (gerente cria, atendente aplica, a cor aparece na lista) é o e2e do CA-14.
 */
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ConversationListItem } from "@/components/inbox/ConversationListItem";
import { ConversationTagsEditor } from "@/components/inbox/ConversationTagsEditor";
import type { ConversationWithContact } from "@/hooks/inbox/useConversationsRealtime";
import { CORES_DA_ETIQUETA, frenteDaEtiqueta } from "@/lib/conversas/cores-da-etiqueta";

let cores: Record<string, string> = {};
vi.mock("@/hooks/inbox/useConversationTags", () => ({
  useUpdateConversationTags: () => ({ mutate: vi.fn(), isPending: false }),
  useConversationTagVocabulary: () => ({ data: [] }),
  useConversationTagColors: () => ({ data: cores }),
}));

const AZUL = CORES_DA_ETIQUETA.find((c) => c.id === "azul")!.hex;

const conversa = (tags: string[], contatoTags: string[] = []) =>
  ({
    id: "c1",
    organization_id: "org",
    contact_id: "ct1",
    channel_session_id: "s1",
    channel: "whatsapp",
    status: "open",
    tags,
    last_message_at: new Date().toISOString(),
    last_message_preview: "olá",
    unread_count_for_assignee: 0,
    created_at: new Date().toISOString(),
    contacts: { id: "ct1", display_name: "Cliente", name: null, phone_number: "+595999", tags: contatoTags, is_blocked: false, is_anonymized: false },
  }) as unknown as ConversationWithContact;

const naLista = (conv: ConversationWithContact, mapa?: Record<string, string>) =>
  render(<ConversationListItem conversation={conv} isSelected={false} onSelect={() => {}} coresDasEtiquetas={mapa} />);

const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
};

beforeEach(() => {
  cores = {};
});

describe("lista de conversas (CA-13)", () => {
  it("a etiqueta da conversa com cor sai com o fundo da paleta e o texto que contrasta", () => {
    naLista(conversa(["urgente"]), { urgente: AZUL });
    const chip = document.querySelector<HTMLElement>('[data-etiqueta="urgente"]')!;
    expect(chip.style.backgroundColor).toBe(rgb(AZUL));
    expect(chip.style.color).toBe(rgb(frenteDaEtiqueta(AZUL)));
    expect(chip.getAttribute("data-etiqueta-cor")).toBe(AZUL);
  });

  it("sem cor definida, o visual é o de hoje: nenhum estilo em linha", () => {
    naLista(conversa(["urgente"]), {});
    const chip = document.querySelector<HTMLElement>('[data-etiqueta="urgente"]')!;
    expect(chip.getAttribute("style")).toBeNull();
    expect(chip.hasAttribute("data-etiqueta-cor")).toBe(false);
  });

  it("cor que não é da paleta (dado antigo) não pinta", () => {
    naLista(conversa(["urgente"]), { urgente: "#ffff00" });
    expect(document.querySelector<HTMLElement>('[data-etiqueta="urgente"]')!.getAttribute("style")).toBeNull();
  });

  it("Q-4: as da conversa vêm primeiro, as do contato completam, e a repetida aparece uma vez", () => {
    naLista(conversa(["urgente", "vip"], ["vip", "antigo", "outro"]), { urgente: AZUL });
    const textos = [...document.querySelectorAll<HTMLElement>("[data-etiqueta]")].map((e) => e.dataset.etiqueta);
    expect(textos).toEqual(["urgente", "vip"]); // limite de 2 selos
    expect(screen.getByText("+2")).toBeInTheDocument(); // antigo e outro
  });

  it("a etiqueta do CONTATO com o mesmo nome de uma colorida não herda a cor", () => {
    naLista(conversa([], ["urgente"]), { urgente: AZUL });
    expect(document.querySelector<HTMLElement>('[data-etiqueta="urgente"]')!.getAttribute("style")).toBeNull();
  });
});

describe("painel lateral (CA-13)", () => {
  it("a etiqueta aplicada leva a cor; a sem cor fica como sempre", () => {
    cores = { urgente: AZUL };
    render(<ConversationTagsEditor conversationId="c1" orgId="org" tags={["urgente", "outra"]} />);
    const pintada = document.querySelector<HTMLElement>('[data-etiqueta="urgente"]')!;
    expect(pintada.style.backgroundColor).toBe(rgb(AZUL));
    expect(pintada.style.color).toBe(rgb(frenteDaEtiqueta(AZUL)));
    expect(document.querySelector<HTMLElement>('[data-etiqueta="outra"]')!.getAttribute("style")).toBeNull();
  });
});
