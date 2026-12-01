/**
 * O encerramento automático, do lado da tela: a mesma conta de
 * `auto_finish_overdue_meetings` (3x a duração prevista, rotina de 5 em 5
 * minutos, aviso 15 minutos antes). Mudou lá, muda aqui.
 */

const MINUTO = 60_000;
const ROTINA = 5 * MINUTO;
const AVISO = 15 * MINUTO;

function limite(inicio: string, previstoMin: number): number {
  return new Date(inicio).getTime() + 3 * previstoMin * MINUTO;
}

/** Quando o sistema encerra: a primeira volta da rotina depois do limite. */
export function horarioDoEncerramento(inicio: string, previstoMin: number): Date {
  return new Date((Math.floor(limite(inicio, previstoMin) / ROTINA) + 1) * ROTINA);
}

/** Já é hora de avisar que o sistema vai encerrar? Sem duração prevista, ele não encerra. */
export function pertoDeEncerrar(inicio: string, previstoMin: number, agora: number): boolean {
  if (previstoMin <= 0) return false;
  const fimPrevisto = new Date(inicio).getTime() + previstoMin * MINUTO;
  return agora >= Math.max(fimPrevisto, limite(inicio, previstoMin) - AVISO);
}
