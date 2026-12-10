/**
 * Calendário da empresa (LUIZ, 10/12/2026): os eventos e as datas importantes,
 * no lugar da planilha "CALENDÁRIO ANUAL". Não é para as reuniões do dia a dia.
 *
 * Quatro fontes, numa lista só (`ItemDoCalendario`):
 *  - evento: cadastrado aqui, com categoria;
 *  - feriado: de Configurações > Feriados (só o tipo feriado; o dia não
 *    trabalhado entra depois, quando tiver rotina de conferência);
 *  - turma: as turmas do módulo Treinamentos;
 *  - reunião: as reuniões marcadas "Mostrar no Calendário" (as gerais).
 */

export type CategoriaEvento =
  | "treinamento" | "reuniao" | "auditoria" | "visita" | "gente" | "seguranca" | "campanha" | "cidade";

/** A cor de cada categoria vem da paleta categórica (`--mh-cat-*`), em ordem fixa. */
export const CATEGORIAS: { chave: CategoriaEvento; rotulo: string; cor: string; avisarPorPadrao: boolean }[] = [
  { chave: "treinamento", rotulo: "Treinamento geral", cor: "var(--mh-cat-1)", avisarPorPadrao: true },
  { chave: "reuniao", rotulo: "Reunião geral", cor: "var(--mh-cat-2)", avisarPorPadrao: true },
  { chave: "auditoria", rotulo: "Auditoria e inventário", cor: "var(--mh-cat-3)", avisarPorPadrao: true },
  { chave: "visita", rotulo: "Visita", cor: "var(--mh-cat-4)", avisarPorPadrao: true },
  { chave: "gente", rotulo: "Gente e endomarketing", cor: "var(--mh-cat-5)", avisarPorPadrao: true },
  { chave: "seguranca", rotulo: "Segurança", cor: "var(--mh-cat-6)", avisarPorPadrao: true },
  // datas para saber, não para se preparar: sem aviso por padrão
  { chave: "campanha", rotulo: "Campanha e data comemorativa", cor: "var(--mh-cat-7)", avisarPorPadrao: false },
  { chave: "cidade", rotulo: "Aniversário de cidade", cor: "var(--mh-text-3)", avisarPorPadrao: false },
];

/** O feriado não é categoria de evento: vem das Configurações, com cor própria. */
export const COR_FERIADO = "var(--mh-cat-8)";

export const CATEGORIA_POR_CHAVE = new Map(CATEGORIAS.map((c) => [c.chave, c]));

/** O que o filtro de categorias liga e desliga (as 8 e o feriado). */
export type FiltroDoCalendario = CategoriaEvento | "feriado";

export type EventoDoCalendario = {
  id: string;
  titulo: string;
  categoria: CategoriaEvento;
  descricao: string | null;
  local: string | null;
  /** a ocorrência (o anual traz a deste ano) */
  inicio: string;
  fim: string;
  /** a data cadastrada (o anual repete a partir dela) */
  inicio_original: string;
  hora_inicio: string | null;
  hora_fim: string | null;
  unidades: string[];
  anual: boolean;
  avisar_vespera: boolean;
  responsavel_id: string | null;
  responsavel: string | null;
  criado_por: string | null;
  pode_editar: boolean;
};

export type DadosDoPeriodo = {
  pode_cadastrar: boolean;
  eventos: EventoDoCalendario[];
  feriados: { id: string; nome: string; dia: string; unidade: string | null }[];
  turmas: { id: string; nome: string; treinamento: string; inicio: string; fim: string; hora: string | null; local: string | null; unidade: string | null }[];
  reunioes: { id: string; serie: string; nome: string; dia: string; hora: string | null; online: boolean; unidades: string[] }[];
};

export type ItemDoCalendario = {
  /** único na tela (a mesma série tem várias datas; o anual, vários anos) */
  chave: string;
  fonte: "evento" | "feriado" | "turma" | "reuniao";
  filtro: FiltroDoCalendario;
  titulo: string;
  cor: string;
  rotuloCategoria: string;
  inicio: string;
  fim: string;
  hora: string | null;
  horaFim: string | null;
  local: string | null;
  /** vazio = todas */
  unidades: string[];
  evento?: EventoDoCalendario;
  /** link para o módulo de onde o item veio */
  href?: string;
};

export function itensDoPeriodo(d: DadosDoPeriodo): ItemDoCalendario[] {
  const itens: ItemDoCalendario[] = [];
  for (const e of d.eventos) {
    const cat = CATEGORIA_POR_CHAVE.get(e.categoria) ?? CATEGORIAS[0];
    itens.push({
      chave: `e:${e.id}:${e.inicio}`, fonte: "evento", filtro: e.categoria, titulo: e.titulo, cor: cat.cor,
      rotuloCategoria: cat.rotulo, inicio: e.inicio, fim: e.fim, hora: e.hora_inicio, horaFim: e.hora_fim,
      local: e.local, unidades: e.unidades ?? [], evento: e,
    });
  }
  for (const f of d.feriados) {
    itens.push({
      chave: `f:${f.id}`, fonte: "feriado", filtro: "feriado", titulo: f.nome, cor: COR_FERIADO,
      rotuloCategoria: "Feriado", inicio: f.dia, fim: f.dia, hora: null, horaFim: null, local: null,
      unidades: f.unidade ? [f.unidade] : [],
    });
  }
  for (const t of d.turmas) {
    const cat = CATEGORIA_POR_CHAVE.get("treinamento")!;
    itens.push({
      chave: `t:${t.id}`, fonte: "turma", filtro: "treinamento", titulo: t.nome, cor: cat.cor,
      rotuloCategoria: cat.rotulo, inicio: t.inicio, fim: t.fim, hora: t.hora, horaFim: null, local: t.local,
      unidades: t.unidade ? [t.unidade] : [], href: "/treinamentos",
    });
  }
  for (const r of d.reunioes) {
    const cat = CATEGORIA_POR_CHAVE.get("reuniao")!;
    itens.push({
      chave: `r:${r.id}`, fonte: "reuniao", filtro: "reuniao", titulo: r.nome, cor: cat.cor,
      rotuloCategoria: cat.rotulo, inicio: r.dia, fim: r.dia, hora: r.hora, horaFim: null,
      local: r.online ? "On-line" : null, unidades: r.unidades ?? [], href: "/reunioes",
    });
  }
  // feriado primeiro no dia; depois o dia inteiro; depois por horário
  return itens.sort((a, b) => a.inicio.localeCompare(b.inicio)
    || Number(b.fonte === "feriado") - Number(a.fonte === "feriado")
    || (a.hora ?? "").localeCompare(b.hora ?? "")
    || a.titulo.localeCompare(b.titulo, "pt-BR"));
}

/** O seletor de unidade do topo: item sem unidade é de todas. */
export function daUnidade(item: ItemDoCalendario, unidades: string[] | null): boolean {
  return !unidades || item.unidades.length === 0 || item.unidades.some((u) => unidades.includes(u));
}

// ── datas ────────────────────────────────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, "0");
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** meio-dia: a conta de dias não escorrega no fuso */
export const dataDe = (iso: string) => new Date(`${iso}T12:00:00`);
export const somarDias = (iso: string, n: number) => { const d = dataDe(iso); d.setDate(d.getDate() + n); return ymd(d); };

export const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
export const DIAS_CURTOS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const DIAS_LONGOS = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];

/** As semanas (segunda a domingo) que cobrem o mês, como na planilha. */
export function gradeDoMes(ano: number, mes: number): string[][] {
  const primeiro = new Date(ano, mes - 1, 1, 12);
  const recuo = (primeiro.getDay() + 6) % 7; // segunda = 0
  const inicio = ymd(new Date(ano, mes - 1, 1 - recuo, 12));
  const semanas: string[][] = [];
  let dia = inicio;
  do {
    const semana: string[] = [];
    for (let i = 0; i < 7; i++) { semana.push(dia); dia = somarDias(dia, 1); }
    semanas.push(semana);
  } while (dataDe(dia).getMonth() === mes - 1);
  return semanas;
}

/** O intervalo que a grade do mês mostra (a semana do dia 1 até a do último dia). */
export function janelaDoMes(ano: number, mes: number): { de: string; ate: string } {
  const g = gradeDoMes(ano, mes);
  return { de: g[0][0], ate: g[g.length - 1][6] };
}

export function rotuloDoDia(iso: string, hoje: string): string {
  if (iso === hoje) return "Hoje";
  if (iso === somarDias(hoje, 1)) return "Amanhã";
  const d = dataDe(iso);
  return `${DIAS_LONGOS[d.getDay()]}, ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
}

/** "12/12", "12 a 14/12", "30/12 a 02/01" */
export function rotuloDoPeriodo(inicio: string, fim: string): string {
  const a = dataDe(inicio), b = dataDe(fim);
  const dm = (d: Date) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
  if (inicio === fim) return dm(a);
  if (a.getMonth() === b.getMonth()) return `${pad(a.getDate())} a ${dm(b)}`;
  return `${dm(a)} a ${dm(b)}`;
}

export function rotuloDoHorario(i: ItemDoCalendario): string {
  if (!i.hora) return "Dia inteiro";
  return i.horaFim ? `${i.hora} às ${i.horaFim}` : i.hora;
}

/** o item cobre o dia? (evento de vários dias aparece em cada um) */
export const cobreODia = (i: ItemDoCalendario, dia: string) => i.inicio <= dia && i.fim >= dia;
