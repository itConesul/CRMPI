"use client";

import Link from "next/link";
import { useState } from "react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  useEstruturaDaCentral,
  useResumoDaCentral,
  type FiltrosDaCentral,
} from "@/hooks/gestao/useCentralDeGestao";
import { useT } from "@/hooks/i18n/useT";
import { taxaDeGanho, variacao, type Numeros } from "@/lib/gestao/indicadores";

const TODOS = "__todos";

function dinheiro(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
}

function Delta({ atual, anterior }: { atual: number; anterior: number }) {
  const t = useT();
  const v = variacao(atual, anterior);
  if (v === null) return <span className="text-xs text-muted-foreground">{t("sem base anterior")}</span>;
  const cor = v > 0 ? "text-emerald-700" : v < 0 ? "text-red-700" : "text-muted-foreground";
  return (
    <span className={`text-xs font-medium ${cor}`}>
      {v > 0 ? "+" : ""}
      {v}% {t("vs. período anterior")}
    </span>
  );
}

function Indicador({ rotulo, valor, atual, anterior, testid }: { rotulo: string; valor: string; atual: number; anterior: number; testid: string }) {
  return (
    <Card data-testid={testid}>
      <CardHeader className="pb-1">
        <CardTitle className="text-sm font-medium text-muted-foreground">{rotulo}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-1">
        <span className="text-3xl font-semibold tabular-nums">{valor}</span>
        <Delta atual={atual} anterior={anterior} />
      </CardContent>
    </Card>
  );
}

const ATALHOS: Array<{ href: string; rotulo: string; descricao: string; soAdmin?: boolean }> = [
  { href: "/app/team/invite", rotulo: "Convidar pessoa", descricao: "Cadastrar alguém com papel, unidade e departamento.", soAdmin: true },
  { href: "/app/team", rotulo: "Equipe", descricao: "Quem está na organização e o papel de cada um." },
  { href: "/app/settings/atendimento", rotulo: "Unidades e departamentos", descricao: "Criar e organizar as unidades e os departamentos de cada uma.", soAdmin: true },
  { href: "/app/settings/tenant/pipelines", rotulo: "Funis e acesso", descricao: "Em que departamento fica cada funil e quem o vê.", soAdmin: true },
  { href: "/app/tasks", rotulo: "Tarefas", descricao: "As tarefas da equipe, por pessoa." },
  { href: "/app/supervisao", rotulo: "Supervisão", descricao: "A fila e quem está atendendo agora." },
];

export function CentralDeGestaoClient({ orgId, isAdmin }: { orgId: string; isAdmin: boolean }) {
  const t = useT();
  const [f, setF] = useState<FiltrosDaCentral>({ days: 30, unitId: null, departmentId: null, userId: null });
  const estrutura = useEstruturaDaCentral(orgId);
  const resumo = useResumoDaCentral(orgId, f);

  const unidades = estrutura.unidades.data ?? [];
  const departamentos = (estrutura.departamentos.data ?? []).filter((d) => !f.unitId || d.unit_id === f.unitId);
  const membros = (estrutura.membros.data ?? []).filter((m) => !m.revoked_at && m.accepted_at);
  const funis = new Map((estrutura.funis.data ?? []).map((p) => [p.id, p]));
  const deptoPorId = new Map((estrutura.departamentos.data ?? []).map((d) => [d.id, d]));
  const unidadePorId = new Map(unidades.map((u) => [u.id, u]));

  const a: Numeros | undefined = resumo.data?.atual;
  const b: Numeros | undefined = resumo.data?.anterior;
  const taxa = a ? taxaDeGanho(a) : null;
  const taxaAnt = b ? taxaDeGanho(b) : null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3" data-testid="central-filtros">
        <Select value={String(f.days)} onValueChange={(v) => setF({ ...f, days: Number(v) as 7 | 30 | 90 })}>
          <SelectTrigger className="w-[160px]" aria-label={t("Período")}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="7">{t("Últimos 7 dias")}</SelectItem>
            <SelectItem value="30">{t("Últimos 30 dias")}</SelectItem>
            <SelectItem value="90">{t("Últimos 90 dias")}</SelectItem>
          </SelectContent>
        </Select>
        {unidades.length > 0 && (
          <Select value={f.unitId ?? TODOS} onValueChange={(v) => setF({ ...f, unitId: v === TODOS ? null : v, departmentId: null })}>
            <SelectTrigger className="w-[200px]" aria-label={t("Unidade")}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={TODOS}>{t("Todas as unidades")}</SelectItem>
              {unidades.map((u) => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        <Select value={f.departmentId ?? TODOS} onValueChange={(v) => setF({ ...f, departmentId: v === TODOS ? null : v })}>
          <SelectTrigger className="w-[200px]" aria-label={t("Departamento")}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={TODOS}>{t("Todos os departamentos")}</SelectItem>
            {departamentos.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={f.userId ?? TODOS} onValueChange={(v) => setF({ ...f, userId: v === TODOS ? null : v })}>
          <SelectTrigger className="w-[220px]" aria-label={t("Pessoa")}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={TODOS}>{t("Todas as pessoas")}</SelectItem>
            {membros.map((m) => <SelectItem key={m.user_id} value={m.user_id}>{m.full_name ?? m.email ?? m.user_id}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {resumo.isError ? (
        <p className="text-sm text-red-700" role="alert">{t("Não foi possível carregar os números. Tente de novo.")}</p>
      ) : !a || !b ? (
        <p className="text-sm text-muted-foreground">{t("Carregando…")}</p>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" data-testid="central-indicadores">
            <Indicador testid="ind-conversas" rotulo={t("Conversas novas")} valor={String(a.conversas_novas)} atual={a.conversas_novas} anterior={b.conversas_novas} />
            <Indicador testid="ind-atendidos" rotulo={t("Atendimentos encerrados")} valor={String(a.atendimentos_encerrados)} atual={a.atendimentos_encerrados} anterior={b.atendimentos_encerrados} />
            <Indicador testid="ind-novos" rotulo={t("Negócios novos")} valor={String(a.negocios_novos)} atual={a.negocios_novos} anterior={b.negocios_novos} />
            <Indicador testid="ind-ganhos" rotulo={t("Fechados (ganhos)")} valor={String(a.ganhos)} atual={a.ganhos} anterior={b.ganhos} />
            <Indicador testid="ind-perdidos" rotulo={t("Perdidos")} valor={String(a.perdidos)} atual={a.perdidos} anterior={b.perdidos} />
            <Indicador testid="ind-taxa" rotulo={t("Taxa de ganho")} valor={taxa === null ? "—" : `${taxa}%`} atual={taxa ?? 0} anterior={taxaAnt ?? 0} />
            <Indicador testid="ind-valor" rotulo={t("Valor ganho")} valor={dinheiro(a.valor_ganho_cents)} atual={a.valor_ganho_cents} anterior={b.valor_ganho_cents} />
          </div>
          {resumo.data?.cortado && (
            <p className="text-xs text-amber-800">{t("O período tem negócios demais e a conta foi cortada; escolha um período menor ou um filtro.")}</p>
          )}

          <Card>
            <CardHeader><CardTitle className="text-base">{t("Por funil")}</CardTitle></CardHeader>
            <CardContent>
              {resumo.data!.por_funil.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("Nenhum negócio aberto ou fechado no período.")}</p>
              ) : (
                <Table data-testid="central-por-funil">
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("Funil")}</TableHead>
                      <TableHead>{t("Departamento")}</TableHead>
                      <TableHead>{t("Unidade")}</TableHead>
                      <TableHead className="text-right">{t("Novos")}</TableHead>
                      <TableHead className="text-right">{t("Ganhos")}</TableHead>
                      <TableHead className="text-right">{t("Perdidos")}</TableHead>
                      <TableHead className="text-right">{t("Valor ganho")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {resumo.data!.por_funil.map((l) => {
                      const p = funis.get(l.pipeline_id);
                      const d = p?.department_id ? deptoPorId.get(p.department_id) : undefined;
                      const u = d?.unit_id ? unidadePorId.get(d.unit_id) : undefined;
                      return (
                        <TableRow key={l.pipeline_id}>
                          <TableCell>
                            {p ? <Link className="font-medium hover:underline" href={`/app/pipelines/${p.id}`}>{p.name}</Link> : t("Sem funil")}
                          </TableCell>
                          <TableCell>{d?.name ?? "—"}</TableCell>
                          <TableCell>{u?.name ?? "—"}</TableCell>
                          <TableCell className="text-right tabular-nums">{l.negocios_novos}</TableCell>
                          <TableCell className="text-right tabular-nums">{l.ganhos}</TableCell>
                          <TableCell className="text-right tabular-nums">{l.perdidos}</TableCell>
                          <TableCell className="text-right tabular-nums">{dinheiro(l.valor_ganho_cents)}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </>
      )}

      <section aria-label={t("Organizar")} className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t("Organizar")}</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="central-atalhos">
          {ATALHOS.filter((x) => isAdmin || !x.soAdmin).map((x) => (
            <Link key={x.href} href={x.href} className="rounded-xl border bg-card p-4 transition-colors hover:bg-accent/40">
              <span className="block font-medium">{t(x.rotulo)}</span>
              <span className="block text-sm text-muted-foreground">{t(x.descricao)}</span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
