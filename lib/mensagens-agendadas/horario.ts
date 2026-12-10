/**
 * A hora da mensagem agendada, como a PESSOA a escolhe e a lê (#71, spec B — RF-11: "vendo o fuso da hora escolhida").
 *
 * O `<input type="datetime-local">` devolve a hora SEM fuso ("2026-12-10T09:00"), no relógio do navegador. A rota quer
 * um instante ISO-8601; a conversão é feita aqui, num lugar só, e a tela sempre mostra o fuso ao lado da hora — quem
 * agenda e quem recebe podem estar em fusos diferentes, e a hora sem fuso é a que gera a mensagem fora de hora.
 */
import { tagDeIdioma } from "@/lib/i18n/datas";
import type { Idioma } from "@/lib/i18n/idiomas";

/** `valor` de um `datetime-local` → instante ISO, ou `null` se vazio/inválido. */
export function instanteDoCampo(valor: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(valor)) return null;
  const d = new Date(valor); // sem fuso no texto: o JS lê no relógio local
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** O `min` do campo: agora, no formato que o `datetime-local` entende, no relógio local. */
export function minimoDoCampo(agora: Date): string {
  const d = new Date(agora.getTime() - agora.getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}

/** "9 de dez. de 2026, 15:00 GMT-3" — sempre com o fuso. */
export function horaComFuso(iso: string, idioma: Idioma = "pt-BR"): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(tagDeIdioma(idioma), {
    // Opções explícitas: `dateStyle`/`timeStyle` não combinam com `timeZoneName` (o Intl recusa).
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(d);
}

/** O fuso do navegador, para dizer na tela em qual relógio a hora escolhida vale. */
export function fusoDoNavegador(agora: Date, idioma: Idioma = "pt-BR"): string {
  const nome = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const curto = new Intl.DateTimeFormat(tagDeIdioma(idioma), { timeZoneName: "short" })
    .formatToParts(agora)
    .find((p) => p.type === "timeZoneName")?.value;
  return curto ? `${nome} (${curto})` : nome;
}
