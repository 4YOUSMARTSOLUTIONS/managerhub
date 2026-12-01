/**
 * Salas de reunião por unidade (LUIZ, 25/11/2026): a matriz tem umas salas, a
 * filial outras. Módulo neutro (sem "use server" nem "use client"): as páginas
 * montam a lista e os formulários recortam.
 */

/** O mínimo que um seletor de sala precisa saber da unidade. */
export type SalaDaUnidade = {
  id: string;
  name: string;
  /** nula na sala antiga, ainda sem unidade definida */
  unitId?: string | null;
  /** só preenchida quando a empresa tem mais de uma unidade: vira o sufixo do nome */
  unitName?: string | null;
  /** desativada: só aparece onde já estava escolhida */
  inativa?: boolean;
};

/**
 * As salas que servem às unidades escolhidas: as delas e as ainda sem unidade
 * (que aparecem em qualquer uma até o admin definir). Sem unidade escolhida,
 * todas. A sala já escolhida (`manter`) fica sempre, mesmo de outra unidade:
 * editar uma reunião antiga não pode apagar a sala dela em silêncio.
 */
export function salasDasUnidades<T extends SalaDaUnidade>(salas: T[], unidades: string[], manter?: string | null): T[] {
  const escolhidas = new Set(unidades);
  return salas.filter((s) => s.id === manter
    || (!s.inativa && (unidades.length === 0 || !s.unitId || escolhidas.has(s.unitId))));
}

/** "Principal · MATRIZ" quando há mais de uma unidade; senão só o nome. */
export function rotuloDaSala(s: Pick<SalaDaUnidade, "name" | "unitName">): string {
  return s.unitName ? `${s.name} · ${s.unitName}` : s.name;
}

/** "Principal · MATRIZ e Vendas · FILIAL", ou nulo sem sala. */
export function salasPorExtenso(salas: string[]): string | null {
  if (salas.length <= 1) return salas[0] ?? null;
  return `${salas.slice(0, -1).join(", ")} e ${salas[salas.length - 1]}`;
}

/** O local de uma reunião: as salas e, se for o caso, que também é online. */
export function localDaReuniao(salas: string[], online: boolean): string | null {
  const nomes = salasPorExtenso(salas);
  if (!nomes) return online ? "Online" : null;
  return online ? `${nomes} (também online)` : nomes;
}

export type CampoDeSala = {
  /** nulo quando a reunião não tem unidade marcada */
  unitId: string | null;
  /** nome da unidade; nulo quando há um campo só */
  rotulo: string | null;
  roomId: string;
};

/**
 * Uma sala por unidade (LUIZ, 01/12/2026): um campo para cada unidade marcada,
 * cada um com a sala já escolhida dela. Com uma unidade só, é um campo, que
 * aceita a sala antiga de outra unidade. Sala que não cabe em nenhum campo
 * ganha o seu: o que está gravado nunca fica escondido.
 */
export function camposDeSala(
  salas: SalaDaUnidade[], unidades: { id: string; name: string }[], marcadas: string[], escolhidas: string[],
): CampoDeSala[] {
  const unidadeDaSala = new Map(salas.map((s) => [s.id, s.unitId ?? null]));
  const nome = new Map(unidades.map((u) => [u.id, u.name]));
  // na ordem das unidades, e não na ordem em que foram marcadas
  const posicao = new Map(unidades.map((u, i) => [u.id, i]));
  const ordem = [...new Set(marcadas)].sort((a, b) => (posicao.get(a) ?? 99) - (posicao.get(b) ?? 99));

  const campos: { unitId: string | null; roomId: string }[] =
    (ordem.length > 1 ? ordem : [ordem[0] ?? null]).map((unitId) => ({ unitId, roomId: "" }));
  const umCampo = campos.length === 1;

  const semCampo: string[] = [];
  for (const id of escolhidas) {
    const unidade = unidadeDaSala.get(id) ?? null;
    const campo = campos.find((c) => !c.roomId && unidade !== null && c.unitId === unidade);
    if (campo) campo.roomId = id;
    else semCampo.push(id);
  }
  for (const id of semCampo) {
    const unidade = unidadeDaSala.get(id) ?? null;
    const campo = campos.find((c) => !c.roomId && (umCampo || unidade === null));
    if (campo) campo.roomId = id;
    else campos.push({ unitId: unidade, roomId: id });
  }

  return campos.map((c) => ({
    ...c,
    rotulo: campos.length > 1 ? (c.unitId && nome.get(c.unitId)) || "Outra sala" : null,
  }));
}

const semAcento = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/**
 * As salas citadas num texto (o "Local" do TOR), no máximo uma por unidade.
 * Cada trecho ("Principal (Matriz)", "Vendas (Filial)") é lido sozinho, porque há
 * nomes repetidos entre as unidades: vale a unidade citada no trecho, depois as
 * marcadas na reunião e, sem nenhuma das duas, só a primeira sala encontrada.
 */
export function salasDoTexto(
  texto: string, salas: SalaDaUnidade[], unidades: { id: string; name: string }[], marcadas: string[],
): string[] {
  const porUnidade = new Map<string, string>();
  for (const trecho of semAcento(texto).split(/\s+e\s+|[,;/|+\n]/)) {
    const citadas = unidades.filter((u) => trecho.includes(semAcento(u.name))).map((u) => u.id);
    const recorte = citadas.length > 0 ? citadas : marcadas;
    const achadas = salas
      .filter((s) => !s.inativa && trecho.includes(semAcento(s.name)))
      .filter((s) => recorte.length === 0 || !s.unitId || recorte.includes(s.unitId))
      // o nome mais longo primeiro: "Suporte LOG" antes de "LOG"
      .sort((a, b) => b.name.length - a.name.length);
    for (const s of achadas) {
      if (recorte.length === 0 && porUnidade.size > 0) break;
      const chave = s.unitId ?? "";
      if (!porUnidade.has(chave)) porUnidade.set(chave, s.id);
    }
  }
  return [...porUnidade.values()];
}

/**
 * Monta a lista para os seletores a partir das linhas de `rooms`: o nome da
 * unidade só vem quando a empresa tem mais de uma (com uma só, o sufixo é ruído).
 */
export function salasParaSeletor(
  linhas: { id: string; name: string; unit_id: string | null; is_active?: boolean }[],
  unidades: { id: string; name: string }[],
): SalaDaUnidade[] {
  const nome = new Map(unidades.map((u) => [u.id, u.name]));
  const variasUnidades = unidades.length > 1;
  return linhas.map((r) => ({
    id: r.id,
    name: r.name,
    unitId: r.unit_id,
    unitName: variasUnidades && r.unit_id ? nome.get(r.unit_id) ?? null : null,
    inativa: r.is_active === false,
  }));
}

/** A sala aparece no recorte do seletor de unidade do topo? Sem unidade, sempre. */
export function salaNoEscopo(unitId: string | null | undefined, escopo: string[] | null): boolean {
  return !escopo || !unitId || escopo.includes(unitId);
}
