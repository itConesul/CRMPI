"use client";
import { useState } from "react";

interface Props {
  titulo: string;
  /** Há algo preenchido quando o bloco aparece? Vazio começa recolhido (#171, design §2.5). */
  preenchido: boolean;
  children: React.ReactNode;
}

/**
 * O bloco "Endereço" (e "Inscrições") dos diálogos e das páginas. O estado inicial é decidido UMA vez, na montagem:
 * apagar tudo enquanto se digita não fecha o bloco na cara de quem está escrevendo.
 */
export function BlocoRecolhivel({ titulo, preenchido, children }: Props) {
  const [abertoNaMontagem] = useState(preenchido);
  return (
    <details open={abertoNaMontagem} className="rounded-xl border border-border p-3">
      <summary className="cursor-pointer text-sm font-medium">{titulo}</summary>
      <div className="mt-3 space-y-3">{children}</div>
    </details>
  );
}
