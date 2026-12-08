/**
 * A lateral e o banner do Início (LUIZ, 07/12/2026): tipos e rótulos puros.
 * Os rótulos de data saem prontos do servidor, para a tela não mudar na
 * hidratação.
 */

export type ParaVoce = { acoesAtrasadas: number; acoesNoPrazo: number; comunicadosNaoVistos: number };

export type ReuniaoProxima = { id: string; nome: string; quando: string; online: boolean };

export type ComunicadoRecente = { id: string; titulo: string; quando: string; visto: boolean };

export type DataProxima = {
  userId: string;
  nome: string;
  avatar: string | null;
  quando: string;
  hoje: boolean;
  /** "Aniversário" ou "3 anos de casa" */
  motivo: string;
  tipo: "aniversario" | "empresa";
};

export type BannerDoInicio = { id: string; titulo: string; url: string };

/** "2026-12-07" no fuso da empresa. */
export function hojeEmSaoPaulo(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(agora);
}

const diasEntre = (de: string, ate: string) =>
  Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86_400_000);

/** "Hoje", "Amanhã" ou "qui., 10/12" para uma data "YYYY-MM-DD". */
export function rotuloDoDia(dia: string, hoje: string): string {
  const n = diasEntre(hoje, dia);
  if (n === 0) return "Hoje";
  if (n === 1) return "Amanhã";
  return new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" })
    .format(new Date(`${dia}T00:00:00Z`));
}
