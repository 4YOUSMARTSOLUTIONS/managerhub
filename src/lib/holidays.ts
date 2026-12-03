// Feriados nacionais brasileiros — cálculo determinístico (fixos + móveis pela
// Páscoa). Espelha as funções SQL national_holiday_name/easter_sunday usadas no
// banco. Sem dependências; usado no cliente para sinalizar/avisar no calendário.

const FIXED: Record<string, string> = {
  "01-01": "Confraternização Universal",
  "04-21": "Tiradentes",
  "05-01": "Dia do Trabalho",
  "09-07": "Independência do Brasil",
  "10-12": "Nossa Senhora Aparecida",
  "11-02": "Finados",
  "11-15": "Proclamação da República",
  "12-25": "Natal",
};

const pad = (n: number) => String(n).padStart(2, "0");

/** Domingo de Páscoa (algoritmo de Meeus/Butcher, Gregoriano). */
function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 3=março, 4=abril
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

const addDays = (base: Date, days: number) => {
  const d = new Date(base);
  d.setDate(d.getDate() + days);
  return d;
};

/** Chave YYYY-MM-DD em horário local (sem deslocamento de fuso). */
export function dateKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const cache = new Map<number, Map<string, string>>();

/** Mapa YYYY-MM-DD → nome dos feriados nacionais de um ano (com cache). */
export function nationalHolidays(year: number): Map<string, string> {
  const hit = cache.get(year);
  if (hit) return hit;

  const map = new Map<string, string>();
  for (const [mmdd, name] of Object.entries(FIXED)) map.set(`${year}-${mmdd}`, name);
  if (year >= 2024) map.set(`${year}-11-20`, "Consciência Negra");

  // Carnaval fica de fora: é ponto facultativo, não feriado nacional (LUIZ,
  // 27/11/2026; barrava férias começando na segunda de carnaval). Quem folga
  // cadastra o dia nos feriados da empresa. Mesmo corte em national_holiday_name.
  const e = easterSunday(year);
  map.set(dateKey(addDays(e, -2)), "Sexta-feira Santa");
  map.set(dateKey(addDays(e, 60)), "Corpus Christi");

  cache.set(year, map);
  return map;
}

/**
 * Os feriados que valem para quem está nestas unidades (LUIZ, 03/12/2026): os
 * da empresa toda e, dos de uma unidade, os do dia em que TODAS estão de folga.
 * Sem unidade, só os da empresa toda. Mesma regra de `feriado_nas_unidades`.
 */
export function feriadosDasUnidades<T extends { day: string; unitId?: string | null }>(feriados: T[], unidades: string[]): T[] {
  const daEmpresa = feriados.filter((f) => !f.unitId);
  if (unidades.length === 0) return daEmpresa;
  const porDia = new Map<string, T[]>();
  for (const f of feriados) {
    if (!f.unitId || !unidades.includes(f.unitId)) continue;
    const lista = porDia.get(f.day) ?? [];
    lista.push(f);
    porDia.set(f.day, lista);
  }
  const deTodas = [...porDia.values()]
    .filter((lista) => unidades.every((u) => lista.some((f) => f.unitId === u)))
    .map((lista) => lista[0]);
  return [...daEmpresa, ...deTodas];
}

/** Nome do feriado (nacional ou customizado) para a data, ou null. */
export function holidayName(date: Date, custom?: { day: string; name: string }[]): string | null {
  const key = dateKey(date);
  const custHit = custom?.find((c) => c.day === key);
  if (custHit) return custHit.name;
  return nationalHolidays(date.getFullYear()).get(key) ?? null;
}

/** True se a data é domingo. (Sábado é útil, salvo se cadastrado como feriado.) */
export function isSunday(date: Date): boolean {
  return date.getDay() === 0;
}

/**
 * Motivo de a data ser "não útil" (feriado ou domingo), ou null.
 * Feriado tem prioridade sobre "Domingo" na hora de rotular.
 */
export function blockedReason(date: Date, custom?: { day: string; name: string }[]): string | null {
  const h = holidayName(date, custom);
  if (h) return h;
  if (isSunday(date)) return "Domingo";
  return null;
}
