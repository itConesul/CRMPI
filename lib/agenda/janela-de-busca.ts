/**
 * Quanto tempo à frente o painel de marcação PEDE.
 *
 * Arquivo próprio e sem dependências porque o navegador o importa: `consulta.ts`
 * puxa a leitura do banco e a sincronização do Google, que não vão para o bundle.
 */

/** Teto de dias por consulta: uma varredura de ano inteiro é erro de chamada, não pedido. */
export const MAXIMO_DE_DIAS = 62;

const DIA = 86_400_000;

/**
 * A janela `[de, ate]` do painel: a que o tipo de agendamento abre
 * (`booking_window_days`), até o teto da rota. Era 30 dias fixos (#173).
 *
 * Em milissegundos, e não em dias de calendário: é a conta que o motor faz com
 * `janelaDias` e a que a rota usa para recusar o excesso. Somando dias de
 * calendário, uma mudança de horário de verão passaria o teto em uma hora.
 */
export function janelaDeBuscaDoPainel(agora: Date, janelaDias: number): { de: string; ate: string } {
  const dias = Math.min(janelaDias, MAXIMO_DE_DIAS);
  return { de: agora.toISOString(), ate: new Date(agora.getTime() + dias * DIA).toISOString() };
}
