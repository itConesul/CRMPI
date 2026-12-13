"use client";
/** Quem foi convidado e não tem conta define a senha aqui mesmo. O e-mail é o do convite, e quem o usa é o servidor. */
import { useState, useTransition } from "react";

import { aceitarConviteComContaNova, type ContaNovaResult } from "@/app/actions/team/aceitarConviteComContaNova";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface TextosDaContaNova {
  senha: string;
  confirmar: string;
  entrar: string;
  entrando: string;
  erros: Record<ContaNovaResult["error"], string>;
}

export function NewAccountInviteForm({ token, email, textos }: { token: string; email: string; textos: TextosDaContaNova }) {
  const [password, setPassword] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const [erro, setErro] = useState<ContaNovaResult["error"] | null>(null);
  const [pendente, iniciar] = useTransition();

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    iniciar(async () => {
      // No sucesso a action redireciona e nada volta.
      const r = await aceitarConviteComContaNova(token, { password, password_confirm: confirmacao });
      if (r) setErro(r.error);
    });
  }

  return (
    <form method="post" onSubmit={enviar} className="mt-4 space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="email">Email</Label>
        <Input id="email" type="email" autoComplete="username" value={email} readOnly />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="password">{textos.senha}</Label>
        <Input id="password" type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="password_confirm">{textos.confirmar}</Label>
        <Input id="password_confirm" type="password" autoComplete="new-password" required minLength={8} value={confirmacao} onChange={(e) => setConfirmacao(e.target.value)} />
      </div>
      {erro && (
        <p role="alert" className="text-sm text-destructive">
          {textos.erros[erro]}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={pendente}>
        {pendente ? textos.entrando : textos.entrar}
      </Button>
    </form>
  );
}
