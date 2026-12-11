"use client";
import type { ReactNode } from "react";
import { Sidebar } from "@/components/shell/Sidebar";
import { TopBar } from "@/components/shell/TopBar";
import { ContadorNaAba } from "@/components/app/ContadorNaAba";
import { FaixaDeAvisos } from "@/components/app/FaixaDeAvisos";
import { FaixaDeExpediente } from "@/components/app/FaixaDeExpediente";
import { useInboundMessageAlerts } from "@/hooks/notifications/useInboundMessageAlerts";
import { useCentralAlerts } from "@/hooks/notifications/useCentralAlerts";
import { useCrmAlerts } from "@/hooks/notifications/useCrmAlerts";
import { useNotifyOpenFromServiceWorker } from "@/lib/notifications/notify_open";
import { useAuth } from "@/hooks/auth/AuthProvider";
import { useHeartbeat } from "@/hooks/presence/useHeartbeat";
import { roleAtLeast } from "@/lib/auth/types";

interface AppShellProps {
  sidebarCollapsed: boolean;
  children: ReactNode;
}

export function AppShell({ sidebarCollapsed, children }: AppShellProps) {
  useInboundMessageAlerts();
  useCrmAlerts();
  useCentralAlerts();
  useNotifyOpenFromServiceWorker();
  // Sinal de vida do atendente (AT-08): sem ele o cron o põe Offline em 15min.
  // Fora: papel abaixo de agent (a rota exige) e acompanhamento de suporte (não
  // mantém o atendente "vivo" por ele).
  const { user, activeOrg } = useAuth();
  useHeartbeat(!user.support && roleAtLeast(activeOrg?.role, "agent"));
  return (
    <div className="flex min-h-screen w-full bg-background">
      <div className="hidden md:block">
        <Sidebar collapsed={sidebarCollapsed} />
      </div>
      {/*
        `min-w-0` é o que permite a coluna de conteúdo ENCOLHER. Um flex item
        nasce com `min-width: auto`, ou seja, nunca fica menor que o conteúdo —
        então qualquer bloco largo (uma fila de abas, uma tabela) empurrava a
        PÁGINA INTEIRA para o lado em vez de rolar dentro da própria caixa, e o
        conteúdo sumia sem nada indicando que existia.

        Medido em 390x844 no detalhe do agente, que tem seis abas: a página
        estourava 476px na horizontal; com esta classe, 212px — o que sobra é o
        cabeçalho, presente também em telas que não têm abas (a lista de agentes
        estoura 236px). Isolado ancestral por ancestral: é este o que decide.
      */}
      {/*
        Sem `md:ml-*`: a barra voltou a ocupar lugar na linha (ver o comentário
        em `Sidebar.tsx`), então o que sobra para esta coluna é exatamente o que
        ela não usou. A margem existia para compensar uma barra `fixed`, e era a
        SEGUNDA medida da mesma coisa — a que discordava e deixava a barra por
        cima da lista.
      */}
      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <TopBar />
        <ContadorNaAba />
        <FaixaDeAvisos />
        <FaixaDeExpediente />
        <main className="flex-1 overflow-auto p-6">{children}</main>
      </div>
    </div>
  );
}
