"use client";

import { formatDistanceToNow } from "date-fns";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useLocaleDeData } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import {
  usePainelDeSupervisao,
  type OperadorDoPainel,
} from "@/hooks/supervisao/usePainelDeSupervisao";
import { ApiError } from "@/lib/api/types";
import { formatarDuracao } from "@/lib/metrics/atrito";

/**
 * Para onde cada contador leva (RF-07, CA-15). São os MESMOS valores de `filter`
 * que a caixa de entrada lê (`components/inbox/InboxLayout.tsx`, `FILTER_TABS`):
 * o número e a aba usam o mesmo critério (RF-03), e o link leva a pessoa ao
 * lugar onde ela age sobre ele.
 */
export const DESTINO_DO_CONTADOR = {
  na_fila: "/app/inbox?filter=unassigned",
  em_atendimento: "/app/inbox?filter=attending",
  finalizados_hoje: "/app/inbox?filter=closed",
} as const;

function tme(segundos: number | null): string {
  return segundos == null ? "—" : formatarDuracao(segundos);
}

export function PainelDeSupervisaoClient({ orgId }: { orgId: string }) {
  const t = useT();
  const { data, isLoading, isError, error, refetch, isFetching } = usePainelDeSupervisao(orgId);

  if (isLoading) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="painel-carregando">
        {t("Carregando…")}
      </p>
    );
  }

  if (isError || !data) {
    // Acima do limite de volume a rota explica o motivo (já no idioma de quem
    // vê). Qualquer outro erro ganha uma frase genérica: a mensagem crua do
    // banco não diz nada a quem supervisiona.
    const acimaDoLimite = error instanceof ApiError && error.code === "painel_acima_do_limite";
    return (
      <div
        role="alert"
        data-testid="painel-erro"
        className="flex flex-col items-start gap-3 rounded-lg border border-destructive/40 p-4"
      >
        <p className="text-sm">
          {acimaDoLimite ? error.message : t("Não foi possível carregar o painel.")}
        </p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void refetch()}
          disabled={isFetching}
          data-testid="painel-tentar-de-novo"
        >
          {t("Tentar de novo")}
        </Button>
      </div>
    );
  }

  const painel = data.data;

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label={t("Agora")}>
        <Contador
          testId="contador-na-fila"
          rotulo={t("Na fila")}
          valor={String(painel.na_fila)}
          href={DESTINO_DO_CONTADOR.na_fila}
        />
        <Contador
          testId="contador-em-atendimento"
          rotulo={t("Em atendimento")}
          valor={String(painel.em_atendimento)}
          href={DESTINO_DO_CONTADOR.em_atendimento}
        />
        <Contador
          testId="contador-finalizados-hoje"
          rotulo={t("Finalizados hoje")}
          valor={String(painel.finalizados_hoje)}
          href={DESTINO_DO_CONTADOR.finalizados_hoje}
        />
        <Contador
          testId="contador-tme"
          rotulo={t("TME médio (corrido)")}
          valor={tme(painel.tme_medio_segundos)}
          nota={
            painel.sessoes_com_resposta > 0
              ? `${painel.sessoes_com_resposta} ${t("sessões respondidas hoje")}`
              : t("Nenhuma sessão respondida hoje")
          }
          notaExtra={
            painel.expediente_configurado && painel.sessoes_com_resposta > 0
              ? `${t("No expediente")}: ${tme(painel.tme_expediente_medio_segundos ?? null)} (${t("expediente semanal, sem feriados")})`
              : undefined
          }
          notaExtraTestId="contador-tme-expediente"
        />
      </section>

      <Operadores operadores={painel.operadores} expediente={painel.expediente_configurado === true} />
    </div>
  );
}

function Contador({
  testId,
  rotulo,
  valor,
  href,
  nota,
  notaExtra,
  notaExtraTestId,
}: {
  testId: string;
  rotulo: string;
  valor: string;
  href?: string;
  nota?: string;
  notaExtra?: string;
  notaExtraTestId?: string;
}) {
  const corpo = (
    <Card className={href ? "h-full transition-colors hover:bg-muted/50" : "h-full"}>
      <CardHeader className="pb-1">
        <CardTitle className="text-sm font-medium text-muted-foreground">{rotulo}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-3xl font-bold tabular-nums" data-testid={`${testId}-valor`}>
          {valor}
        </p>
        {nota ? <p className="mt-1 text-xs text-muted-foreground">{nota}</p> : null}
        {notaExtra ? (
          <p className="mt-1 text-xs text-muted-foreground" data-testid={notaExtraTestId}>
            {notaExtra}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
  return href ? (
    <Link href={href} data-testid={testId} className="block rounded-xl focus-visible:outline-2">
      {corpo}
    </Link>
  ) : (
    <div data-testid={testId}>{corpo}</div>
  );
}

function Operadores({ operadores, expediente }: { operadores: OperadorDoPainel[]; expediente: boolean }) {
  const t = useT();

  if (operadores.length === 0) {
    return (
      <Card data-testid="operadores-vazio">
        <CardContent className="py-6 text-sm text-muted-foreground">
          <p className="font-medium text-foreground">{t("Ninguém atendendo ainda.")}</p>
          <p>
            {t(
              "Quem tem papel de atendente, gerente ou administrador aparece aqui, com o status e as conversas abertas.",
            )}
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <section aria-label={t("Operadores")} className="min-w-0">
      <h2 className="mb-2 text-lg font-semibold">{t("Operadores")}</h2>

      {/* Telas largas: tabela. */}
      <div className="hidden md:block">
        <Table data-testid="operadores-tabela">
          <TableHeader>
            <TableRow>
              <TableHead>{t("Operador")}</TableHead>
              <TableHead>{t("Status")}</TableHead>
              <TableHead className="text-right">{t("Chats abertos")}</TableHead>
              <TableHead className="text-right">{t("TME (corrido)")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {operadores.map((o) => (
              <TableRow key={o.user_id} data-testid={`operador-${o.user_id}`}>
                <TableCell className="font-medium">
                  <NomeDoOperador operador={o} />
                </TableCell>
                <TableCell>
                  <Presenca operador={o} />
                </TableCell>
                <TableCell className="text-right tabular-nums">{o.chats_abertos}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {tme(o.tme_medio_segundos)}
                  {expediente && o.sessoes_com_resposta > 0 ? (
                    <span className="block text-xs text-muted-foreground" data-testid={`operador-tme-expediente-${o.user_id}`}>
                      {t("No expediente")}: {tme(o.tme_expediente_medio_segundos ?? null)}
                    </span>
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {/* 390 px: a tabela vira cartões (RNF-03), sem rolagem horizontal da página. */}
      <ul className="flex flex-col gap-2 md:hidden" data-testid="operadores-cartoes">
        {operadores.map((o) => (
          <li key={o.user_id} className="rounded-lg border p-3">
            {/* Nome em cima, status embaixo: lado a lado, a última atividade
                espremia o nome até "Atendente S…" em 390 px (medido na T3). */}
            <div className="flex flex-col gap-1">
              <span className="font-medium break-words" data-testid={`operador-cartao-nome-${o.user_id}`}>
                <NomeDoOperador operador={o} />
              </span>
              <Presenca operador={o} />
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-2 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">{t("Chats abertos")}</dt>
                <dd className="tabular-nums">{o.chats_abertos}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">{t("TME (corrido)")}</dt>
                <dd className="tabular-nums">
                  {tme(o.tme_medio_segundos)}
                  {expediente && o.sessoes_com_resposta > 0 ? (
                    <span className="block text-xs text-muted-foreground">
                      {t("No expediente")}: {tme(o.tme_expediente_medio_segundos ?? null)}
                    </span>
                  ) : null}
                </dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
    </section>
  );
}

function NomeDoOperador({ operador }: { operador: OperadorDoPainel }) {
  const t = useT();
  // O nome é cortesia (`null` sem service role); o id é a verdade.
  return <>{operador.name ?? `${t("Atendente")} ${operador.user_id.slice(0, 8)}`}</>;
}

/**
 * Online/Offline com a última atividade ao lado (design §Operadores). Sem o
 * heartbeat do #310, "Offline" pode ser alguém com o sistema aberto; o horário
 * deixa o gerente julgar em vez de acreditar no rótulo.
 */
function Presenca({ operador }: { operador: OperadorDoPainel }) {
  const t = useT();
  const locale = useLocaleDeData();
  return (
    <span className="flex flex-col text-sm" data-testid={`presenca-${operador.user_id}`}>
      <span className="inline-flex items-center gap-1.5">
        <span
          aria-hidden
          className={`size-2 rounded-full ${operador.online ? "bg-success" : "bg-muted-foreground/40"}`}
        />
        {operador.online ? t("Online") : t("Offline")}
      </span>
      {operador.last_heartbeat_at ? (
        <span className="text-xs text-muted-foreground">
          {t("Última atividade")}{" "}
          {formatDistanceToNow(new Date(operador.last_heartbeat_at), { addSuffix: true, locale })}
        </span>
      ) : null}
    </span>
  );
}
