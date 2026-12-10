"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CalendarPlus, ChevronLeft, ChevronRight, Copy, ExternalLink, Pencil, Repeat, Trash2 } from "lucide-react";
import { DetailModal } from "@/components/ui/DetailModal";
import { Field, FieldGrid, DetailSection } from "@/components/ui/Field";
import { EmptyState } from "@/components/ui/EmptyState";
import { confirmDialog } from "@/components/ui/confirm";
import { SearchSelect } from "@/components/SearchSelect";
import { carregarPeriodo, excluirEvento, salvarEvento, type DadosDoEvento } from "@/lib/actions/calendario";
import {
  CATEGORIAS, CATEGORIA_POR_CHAVE, COR_FERIADO, DIAS_CURTOS, MESES,
  cobreODia, daUnidade, dataDe, gradeDoMes, itensDoPeriodo, janelaDoMes, rotuloDoDia, rotuloDoHorario,
  rotuloDoPeriodo, somarDias,
  type CategoriaEvento, type DadosDoPeriodo, type FiltroDoCalendario, type ItemDoCalendario,
} from "@/lib/calendario";
import { shortName } from "@/lib/format";

type Opcao = { id: string; name: string };
const NA_CELULA = 3;

/**
 * O Calendário da empresa (LUIZ, 10/12/2026). Mês em grade (segunda a domingo,
 * como a planilha) e Próximos em lista. A legenda é o filtro: clicar numa
 * categoria esconde ou mostra. O seletor de unidade do topo recorta.
 */
export function CalendarioEmpresa({
  hoje, mesInicial, inicial, unidades, todasUnidades, pessoas,
}: {
  /** AAAA-MM-DD no fuso da empresa */
  hoje: string;
  /** AAAA-MM */
  mesInicial: string;
  inicial: DadosDoPeriodo;
  /** o seletor do topo (nulo = todas) */
  unidades: string[] | null;
  todasUnidades: Opcao[];
  /** os ativos, para o responsável (só para quem cadastra) */
  pessoas: Opcao[];
}) {
  const router = useRouter();
  const [mes, setMes] = useState(mesInicial);
  const [dados, setDados] = useState(inicial);
  const [carregando, start] = useTransition();
  const [aba, setAba] = useState<"mes" | "proximos">("mes");
  const [proximos, setProximos] = useState<DadosDoPeriodo | null>(null);
  // a legenda destaca (LUIZ, 10/12/2026): clicar numa categoria apaga as outras, sem sumir com nada
  const [destacados, setDestacados] = useState<Set<FiltroDoCalendario>>(new Set());
  const [aberto, setAberto] = useState<ItemDoCalendario | null>(null);
  const [diaAberto, setDiaAberto] = useState<string | null>(null);
  const [form, setForm] = useState<{ id: string | null; dados: DadosDoEvento } | null>(null);

  const nomeDaUnidade = useMemo(() => new Map(todasUnidades.map((u) => [u.id, u.name])), [todasUnidades]);
  const itens = useMemo(
    () => itensDoPeriodo(dados).filter((i) => daUnidade(i, unidades)),
    [dados, unidades],
  );
  const itensProximos = useMemo(
    () => (proximos
      ? itensDoPeriodo(proximos).filter((i) => daUnidade(i, unidades) && i.fim >= hoje)
      : []),
    [proximos, unidades, hoje],
  );

  const [ano, m] = [Number(mes.slice(0, 4)), Number(mes.slice(5, 7))];
  const semanas = useMemo(() => gradeDoMes(ano, m), [ano, m]);

  function irPara(novo: string) {
    setMes(novo);
    start(async () => {
      const [a, mm] = [Number(novo.slice(0, 4)), Number(novo.slice(5, 7))];
      const { de, ate } = janelaDoMes(a, mm);
      const r = await carregarPeriodo(de, ate);
      if ("error" in r) { toast.error(r.error); return; }
      setDados(r);
    });
  }
  const mover = (delta: number) => {
    const d = new Date(ano, m - 1 + delta, 1, 12);
    irPara(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };

  function abrirProximos() {
    setAba("proximos");
    start(async () => {
      const r = await carregarPeriodo(hoje, somarDias(hoje, 90));
      if ("error" in r) { toast.error(r.error); return; }
      setProximos(r);
    });
  }

  function recarregar() {
    irPara(mes);
    if (proximos) {
      start(async () => {
        const r = await carregarPeriodo(hoje, somarDias(hoje, 90));
        if (!("error" in r)) setProximos(r);
      });
    }
    router.refresh();
  }

  const apagado = (i: ItemDoCalendario) => destacados.size > 0 && !destacados.has(i.filtro);
  const alternar = (f: FiltroDoCalendario) => setDestacados((s) => {
    const n = new Set(s);
    if (n.has(f)) n.delete(f); else n.add(f);
    return n;
  });

  const novoEvento = (dia?: string) => setForm({
    id: null,
    dados: {
      titulo: "", categoria: "gente", inicio: dia ?? (hoje.slice(0, 7) === mes ? hoje : `${mes}-01`), fim: "",
      horaInicio: "", horaFim: "", unidades: [], local: "", descricao: "", responsavelId: "",
      anual: false, avisarVespera: true,
    },
  });
  const editar = (e: NonNullable<ItemDoCalendario["evento"]>, duplicar = false) => {
    setAberto(null);
    setForm({
      id: duplicar ? null : e.id,
      dados: {
        titulo: e.titulo, categoria: e.categoria,
        // o anual se edita pela data cadastrada; duplicar parte da ocorrência vista
        inicio: duplicar ? e.inicio : e.inicio_original,
        fim: duplicar ? e.fim : somarDias(e.inicio_original, Math.round((+dataDe(e.fim) - +dataDe(e.inicio)) / 86_400_000)),
        horaInicio: e.hora_inicio ?? "", horaFim: e.hora_fim ?? "", unidades: e.unidades ?? [],
        local: e.local ?? "", descricao: e.descricao ?? "", responsavelId: e.responsavel_id ?? "",
        anual: duplicar ? false : e.anual, avisarVespera: e.avisar_vespera,
      },
    });
  };

  async function excluir(e: NonNullable<ItemDoCalendario["evento"]>) {
    const ok = await confirmDialog({
      title: "Excluir o evento",
      message: e.anual
        ? `"${e.titulo}" se repete todo ano: excluir tira todas as datas, as passadas e as próximas.`
        : `"${e.titulo}" sai do Calendário.`,
      confirmLabel: "Excluir", tone: "danger",
    });
    if (!ok) return;
    const r = await excluirEvento(e.id);
    if (r.error) { toast.error(r.error); return; }
    toast.success("Evento excluído.");
    setAberto(null);
    recarregar();
  }

  const doDia = (dia: string) => itens.filter((i) => cobreODia(i, dia));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
      {/* barra: navegação do mês, abas e o botão de cadastrar */}
      <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}>
        <div className="tabbar tabbar-sub" style={{ margin: 0 }}>
          <button type="button" className={`tab tab-pill${aba === "mes" ? " tab-pill-active" : ""}`} onClick={() => setAba("mes")}>Mês</button>
          <button type="button" className={`tab tab-pill${aba === "proximos" ? " tab-pill-active" : ""}`} onClick={abrirProximos}>Próximos</button>
        </div>
        {aba === "mes" && (
          <div style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
            <button type="button" className="icon-btn" onClick={() => mover(-1)} aria-label="Mês anterior" title="Mês anterior"><ChevronLeft size={16} /></button>
            <strong style={{ minWidth: 150, textAlign: "center", fontSize: "1rem" }}>{MESES[m - 1]} de {ano}</strong>
            <button type="button" className="icon-btn" onClick={() => mover(1)} aria-label="Próximo mês" title="Próximo mês"><ChevronRight size={16} /></button>
            {mes !== hoje.slice(0, 7) && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => irPara(hoje.slice(0, 7))}>Hoje</button>
            )}
          </div>
        )}
        {carregando && <span className="soft" style={{ fontSize: "0.8rem" }}>Carregando…</span>}
        <span style={{ flex: 1 }} />
        {dados.pode_cadastrar && (
          <button type="button" className="btn btn-primary" onClick={() => novoEvento()} style={{ gap: "0.4rem" }}>
            <CalendarPlus size={16} /> Novo evento
          </button>
        )}
      </div>

      {aba === "mes" ? (
        <div className="card cal-mes" aria-busy={carregando}>
          <div className="cal-cabeca">
            {DIAS_CURTOS.map((d, i) => <div key={d} className={i >= 5 ? "cal-fds" : undefined}>{d}</div>)}
          </div>
          {semanas.map((semana) => (
            <div key={semana[0]} className="cal-semana">
              {semana.map((dia, i) => {
                const doMes = dataDe(dia).getMonth() === m - 1;
                const lista = doDia(dia);
                const feriado = lista.some((x) => x.fonte === "feriado");
                return (
                  <div
                    key={dia}
                    className={`cal-dia${doMes ? "" : " cal-fora"}${i >= 5 ? " cal-fds" : ""}${dia === hoje ? " cal-hoje" : ""}`}
                    onClick={() => setDiaAberto(dia)}
                    role="button" tabIndex={0}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setDiaAberto(dia); } }}
                    aria-label={`${rotuloDoDia(dia, hoje)}: ${lista.length} ${lista.length === 1 ? "item" : "itens"}`}
                  >
                    <span className="cal-num" style={feriado ? { color: COR_FERIADO } : undefined}>{dataDe(dia).getDate()}</span>
                    <div className="cal-itens">
                      {lista.slice(0, NA_CELULA).map((x) => (
                        <button
                          key={x.chave} type="button" className={`cal-item${apagado(x) ? " cal-apagado" : ""}`} title={`${x.titulo} (${x.rotuloCategoria})`}
                          style={{ "--cor": x.cor } as React.CSSProperties}
                          onClick={(e) => { e.stopPropagation(); setAberto(x); }}
                        >
                          {x.hora && <span className="cal-hora">{x.hora}</span>}
                          <span className="cal-titulo">{x.titulo}</span>
                        </button>
                      ))}
                      {lista.length > NA_CELULA && (
                        <span className="cal-mais">+{lista.length - NA_CELULA} mais</span>
                      )}
                    </div>
                    {/* no celular a célula só mostra os pontos */}
                    {lista.length > 0 && (
                      <div className="cal-pontos" aria-hidden>
                        {lista.slice(0, 4).map((x) => <span key={x.chave} className={`cal-ponto${apagado(x) ? " cal-apagado" : ""}`} style={{ background: x.cor }} />)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      ) : (
        <ListaDeProximos itens={itensProximos} hoje={hoje} carregando={carregando && !proximos} onAbrir={setAberto} apagado={apagado} />
      )}

      {/* legenda que destaca (LUIZ, 10/12/2026): embaixo do calendário, em colunas
          de 5 linhas, só com a bolinha colorida. Clicar destaca a categoria e apaga
          as outras; dá para destacar mais de uma; clicar de novo volta ao normal. */}
      <div className="cal-legenda-bloco">
        <span className="soft" style={{ fontSize: "0.74rem", display: "flex", gap: "0.6rem", alignItems: "center" }}>
          Legenda. Clique numa categoria para destacar os eventos dela.
          {destacados.size > 0 && (
            <button type="button" className="btn btn-ghost btn-sm" style={{ padding: "0.1rem 0.5rem", fontSize: "0.74rem" }} onClick={() => setDestacados(new Set())}>
              Mostrar todas
            </button>
          )}
        </span>
        <div className="cal-legendas" role="group" aria-label="Categorias">
          {[...CATEGORIAS.map((c) => ({ chave: c.chave as FiltroDoCalendario, rotulo: c.rotulo, cor: c.cor })),
            { chave: "feriado" as FiltroDoCalendario, rotulo: "Feriado", cor: COR_FERIADO }].map((c) => {
            const emDestaque = destacados.has(c.chave);
            const ligado = destacados.size === 0 || emDestaque;
            return (
              <button
                key={c.chave} type="button" aria-pressed={emDestaque} onClick={() => alternar(c.chave)}
                className="cal-legenda" data-ligado={ligado ? "1" : "0"} data-destaque={emDestaque ? "1" : "0"}
                title={emDestaque ? `Tirar o destaque de ${c.rotulo}` : `Destacar ${c.rotulo}`}
                style={{ "--cor": c.cor } as React.CSSProperties}
              >
                <span className="cal-ponto" style={{ background: c.cor }} />
                {c.rotulo}
              </button>
            );
          })}
        </div>
      </div>

      {diaAberto && (
        <DetailModal open title={rotuloDoDia(diaAberto, hoje)} onClose={() => setDiaAberto(null)} width="sm"
          footer={dados.pode_cadastrar ? (
            <>
              <span />
              <button type="button" className="btn btn-primary btn-sm" onClick={() => { const d = diaAberto; setDiaAberto(null); novoEvento(d); }} style={{ gap: "0.35rem" }}>
                <CalendarPlus size={14} /> Novo evento neste dia
              </button>
            </>
          ) : undefined}
        >
          {doDia(diaAberto).length === 0 ? (
            <p className="soft" style={{ margin: 0, fontSize: "0.86rem" }}>Nada neste dia.</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
              {doDia(diaAberto).map((x) => (
                <LinhaDoItem key={x.chave} item={x} apagado={apagado(x)} onAbrir={() => { setDiaAberto(null); setAberto(x); }} />
              ))}
            </div>
          )}
        </DetailModal>
      )}

      {aberto && (
        <DetalheDoItem
          item={aberto} hoje={hoje} nomeDaUnidade={nomeDaUnidade}
          onFechar={() => setAberto(null)}
          onEditar={(e) => editar(e)}
          onDuplicar={(e) => editar(e, true)}
          onExcluir={(e) => void excluir(e)}
        />
      )}

      {form && (
        <FormularioDoEvento
          id={form.id} inicial={form.dados} unidades={todasUnidades} pessoas={pessoas}
          onFechar={() => setForm(null)}
          onSalvo={() => { setForm(null); recarregar(); }}
        />
      )}
    </div>
  );
}

function PontoDaCategoria({ cor }: { cor: string }) {
  return <span className="cal-ponto" style={{ background: cor }} />;
}

function LinhaDoItem({ item: x, onAbrir, apagado = false }: { item: ItemDoCalendario; onAbrir: () => void; apagado?: boolean }) {
  return (
    <button type="button" className={`cal-linha${apagado ? " cal-apagado" : ""}`} onClick={onAbrir} title={x.titulo}>
      <PontoDaCategoria cor={x.cor} />
      <span style={{ flex: 1, minWidth: 0 }}>
        <span className="cell-trunc" style={{ display: "block", fontWeight: 600 }}>{x.titulo}</span>
        <span className="soft" style={{ fontSize: "0.76rem" }}>
          {x.rotuloCategoria} · {x.inicio === x.fim ? rotuloDoHorario(x) : rotuloDoPeriodo(x.inicio, x.fim)}
          {x.local ? ` · ${x.local}` : ""}
        </span>
      </span>
      {x.evento?.anual && <Repeat size={13} className="soft" aria-label="Repete todo ano" />}
    </button>
  );
}

function ListaDeProximos({ itens, hoje, carregando, onAbrir, apagado }: {
  itens: ItemDoCalendario[]; hoje: string; carregando: boolean; onAbrir: (i: ItemDoCalendario) => void;
  apagado: (i: ItemDoCalendario) => boolean;
}) {
  if (carregando) return <div className="card" style={{ padding: "1rem", fontSize: "0.85rem" }}><span className="soft">Carregando…</span></div>;
  if (itens.length === 0) {
    return <div className="card"><EmptyState title="Nada nos próximos 90 dias" description="Os eventos cadastrados aparecem aqui, do mais próximo ao mais distante." /></div>;
  }
  // agrupa pelo primeiro dia que ainda vale (evento em andamento aparece hoje)
  const grupos = new Map<string, ItemDoCalendario[]>();
  for (const i of itens) {
    const dia = i.inicio < hoje ? hoje : i.inicio;
    grupos.set(dia, [...(grupos.get(dia) ?? []), i]);
  }
  return (
    <div className="card" style={{ padding: "0.4rem 0.6rem" }}>
      {[...grupos.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([dia, lista]) => (
        <section key={dia} style={{ padding: "0.5rem 0.2rem", borderBottom: "1px solid var(--border)" }}>
          <h3 style={{ margin: "0 0 0.3rem", fontSize: "0.8rem", fontWeight: 700, color: dia === hoje ? "var(--mh-primary-500)" : "var(--mh-text-2)" }}>
            {rotuloDoDia(dia, hoje)}
          </h3>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.2rem" }}>
            {lista.map((x) => <LinhaDoItem key={x.chave} item={x} apagado={apagado(x)} onAbrir={() => onAbrir(x)} />)}
          </div>
        </section>
      ))}
    </div>
  );
}

function DetalheDoItem({ item: x, hoje, nomeDaUnidade, onFechar, onEditar, onDuplicar, onExcluir }: {
  item: ItemDoCalendario; hoje: string; nomeDaUnidade: Map<string, string>;
  onFechar: () => void;
  onEditar: (e: NonNullable<ItemDoCalendario["evento"]>) => void;
  onDuplicar: (e: NonNullable<ItemDoCalendario["evento"]>) => void;
  onExcluir: (e: NonNullable<ItemDoCalendario["evento"]>) => void;
}) {
  const e = x.evento;
  const unidades = x.unidades.length === 0 ? "Todas" : x.unidades.map((u) => nomeDaUnidade.get(u) ?? "?").join(", ");
  const origem = x.fonte === "feriado" ? "Configurações > Feriados"
    : x.fonte === "turma" ? "Treinamentos" : x.fonte === "reuniao" ? "Reuniões" : null;
  return (
    <DetailModal
      open onClose={onFechar} width="md" title={x.titulo}
      badges={<span className="badge badge-gray badge-quiet" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><PontoDaCategoria cor={x.cor} />{x.rotuloCategoria}</span>}
      footer={e?.pode_editar ? (
        <>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onExcluir(e)} style={{ gap: "0.35rem", color: "var(--mh-danger)" }}>
            <Trash2 size={14} /> Excluir
          </button>
          <div style={{ display: "flex", gap: "0.4rem" }}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onDuplicar(e)} style={{ gap: "0.35rem" }}>
              <Copy size={14} /> Duplicar
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onEditar(e)} style={{ gap: "0.35rem" }}>
              <Pencil size={14} /> Editar
            </button>
          </div>
        </>
      ) : x.href ? (
        <>
          <span className="soft" style={{ fontSize: "0.8rem" }}>Vem de {origem}.</span>
          <Link href={x.href} className="btn btn-ghost btn-sm" style={{ gap: "0.35rem" }}>
            <ExternalLink size={14} /> Abrir em {origem}
          </Link>
        </>
      ) : undefined}
    >
      <FieldGrid min={170}>
        <Field label="Quando">{x.inicio === x.fim ? rotuloDoDia(x.inicio, hoje) : rotuloDoPeriodo(x.inicio, x.fim)}</Field>
        <Field label="Horário">{rotuloDoHorario(x)}</Field>
        <Field label="Unidades">{unidades}</Field>
        <Field label="Local">{x.local}</Field>
        {e && <Field label="Responsável">{e.responsavel ? shortName(e.responsavel) : null}</Field>}
        {e?.anual && <Field label="Repete">Todo ano nesta data</Field>}
      </FieldGrid>
      {e?.descricao && (
        <DetailSection title="Descrição">
          <p style={{ margin: 0, fontSize: "0.88rem", whiteSpace: "pre-wrap" }}>{e.descricao}</p>
        </DetailSection>
      )}
      {e ? (
        <p className="soft" style={{ margin: 0, fontSize: "0.76rem" }}>
          {e.criado_por ? `Cadastrado por ${shortName(e.criado_por)}. ` : ""}
          {!e.avisar_vespera ? "Sem aviso na véspera."
            : (e.unidades ?? []).length === 0 ? "Todos recebem um aviso no sininho na véspera."
            : "Todos da unidade recebem um aviso no sininho na véspera."}
        </p>
      ) : !x.href && origem ? (
        <p className="soft" style={{ margin: 0, fontSize: "0.76rem" }}>Vem de {origem}.</p>
      ) : null}
    </DetailModal>
  );
}

function FormularioDoEvento({ id, inicial, unidades, pessoas, onFechar, onSalvo }: {
  id: string | null; inicial: DadosDoEvento; unidades: Opcao[]; pessoas: Opcao[];
  onFechar: () => void; onSalvo: () => void;
}) {
  const [d, setD] = useState<DadosDoEvento>(inicial);
  const [variosDias, setVariosDias] = useState(!!inicial.fim && inicial.fim !== inicial.inicio);
  const [comHorario, setComHorario] = useState(!!inicial.horaInicio);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, start] = useTransition();
  const muda = (p: Partial<DadosDoEvento>) => setD((x) => ({ ...x, ...p }));

  function trocarCategoria(c: CategoriaEvento) {
    // o aviso segue o padrão da categoria até a pessoa mexer nele (só no novo)
    muda({ categoria: c, ...(id ? {} : { avisarVespera: CATEGORIA_POR_CHAVE.get(c)?.avisarPorPadrao ?? true }) });
  }

  function salvar() {
    setErro(null);
    if (!d.titulo.trim()) { setErro("Informe o título do evento."); return; }
    if (!d.inicio) { setErro("Informe a data."); return; }
    if (variosDias && d.fim && d.fim < d.inicio) { setErro("O término não pode ser antes do início."); return; }
    if (comHorario && !d.horaInicio) { setErro("Informe o horário de início."); return; }
    start(async () => {
      const r = await salvarEvento(id, {
        ...d,
        fim: variosDias ? d.fim || d.inicio : d.inicio,
        horaInicio: comHorario && !variosDias ? d.horaInicio : "",
        horaFim: comHorario && !variosDias ? d.horaFim : "",
      });
      if (r.error) { setErro(r.error); return; }
      toast.success(id ? "Evento atualizado." : "Evento cadastrado.");
      onSalvo();
    });
  }

  const todas = d.unidades.length === 0;
  return (
    <DetailModal
      open onClose={onFechar} width="md" title={id ? "Editar evento" : "Novo evento"}
      footer={
        <>
          <span />
          <div style={{ display: "flex", gap: "0.4rem" }}>
            <button type="button" className="btn btn-ghost" onClick={onFechar} disabled={salvando}>Cancelar</button>
            <button type="button" className="btn btn-primary" onClick={salvar} disabled={salvando}>{salvando ? "Salvando…" : "Salvar"}</button>
          </div>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
        <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
          <span className="label">Título *</span>
          <input className="input" value={d.titulo} maxLength={120} onChange={(e) => muda({ titulo: e.target.value })} placeholder="Ex.: Inventário" />
        </label>

        <div style={{ display: "flex", flexDirection: "column", gap: "0.3rem" }}>
          <span className="label">Categoria *</span>
          <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
            {CATEGORIAS.map((c) => (
              <button
                key={c.chave} type="button" className="cal-legenda" data-ligado={d.categoria === c.chave ? "1" : "0"}
                data-escolha="1" aria-pressed={d.categoria === c.chave} onClick={() => trocarCategoria(c.chave)}
                style={{ "--cor": c.cor } as React.CSSProperties}
              >
                <span className="cal-ponto" style={{ background: c.cor }} />{c.rotulo}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "0.7rem", alignItems: "end" }}>
          <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
            <span className="label">{variosDias ? "Início *" : "Data *"}</span>
            <input type="date" className="input" value={d.inicio} onChange={(e) => muda({ inicio: e.target.value })} />
          </label>
          {variosDias && (
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
              <span className="label">Término *</span>
              <input type="date" className="input" value={d.fim} min={d.inicio} onChange={(e) => muda({ fim: e.target.value })} />
            </label>
          )}
          {comHorario && !variosDias && (
            <>
              <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                <span className="label">Começa às *</span>
                <input type="time" className="input" value={d.horaInicio} onChange={(e) => muda({ horaInicio: e.target.value })} />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                <span className="label">Termina às</span>
                <input type="time" className="input" value={d.horaFim} min={d.horaInicio} onChange={(e) => muda({ horaFim: e.target.value })} />
              </label>
            </>
          )}
        </div>
        <div style={{ display: "flex", gap: "1.2rem", flexWrap: "wrap" }}>
          <label style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontSize: "0.85rem", cursor: "pointer" }}>
            <input type="checkbox" className="mh-switch" role="switch" checked={variosDias}
              onChange={(e) => { setVariosDias(e.target.checked); if (e.target.checked) setComHorario(false); }} />
            Mais de um dia
          </label>
          {!variosDias && (
            <label style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontSize: "0.85rem", cursor: "pointer" }}>
              <input type="checkbox" className="mh-switch" role="switch" checked={comHorario} onChange={(e) => setComHorario(e.target.checked)} />
              Com horário
            </label>
          )}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "0.3rem" }}>
          <span className="label">Unidades</span>
          <div style={{ display: "flex", gap: "0.9rem", flexWrap: "wrap", fontSize: "0.85rem" }}>
            <label style={{ display: "flex", alignItems: "center", gap: "0.4rem", cursor: "pointer" }}>
              <input type="checkbox" checked={todas} onChange={() => muda({ unidades: [] })} />
              Todas
            </label>
            {unidades.map((u) => (
              <label key={u.id} style={{ display: "flex", alignItems: "center", gap: "0.4rem", cursor: "pointer" }}>
                <input
                  type="checkbox" checked={d.unidades.includes(u.id)}
                  onChange={(e) => muda({ unidades: e.target.checked ? [...d.unidades, u.id] : d.unidades.filter((x) => x !== u.id) })}
                />
                {u.name}
              </label>
            ))}
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.7rem" }}>
          <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
            <span className="label">Local</span>
            <input className="input" value={d.local} maxLength={120} onChange={(e) => muda({ local: e.target.value })} placeholder="Ex.: Salão de eventos" />
          </label>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
            <span className="label">Responsável</span>
            <SearchSelect options={pessoas} value={d.responsavelId} onChange={(v) => muda({ responsavelId: v })} placeholder="Digite o nome (opcional)" />
          </div>
        </div>

        <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
          <span className="label">Descrição</span>
          <textarea className="input" rows={3} maxLength={2000} value={d.descricao} onChange={(e) => muda({ descricao: e.target.value })}
            placeholder="O que é, quem participa, o que levar..." />
        </label>

        <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
          <label style={{ display: "flex", alignItems: "flex-start", gap: "0.5rem", fontSize: "0.85rem", cursor: "pointer" }}>
            <input type="checkbox" className="mh-switch" role="switch" checked={d.avisarVespera} onChange={(e) => muda({ avisarVespera: e.target.checked })} />
            <span>
              Avisar no sininho na véspera
              <span className="soft" style={{ display: "block", fontSize: "0.76rem" }}>
                Todos das unidades escolhidas recebem. Evento na segunda é avisado na sexta.
              </span>
            </span>
          </label>
          <label style={{ display: "flex", alignItems: "flex-start", gap: "0.5rem", fontSize: "0.85rem", cursor: "pointer" }}>
            <input type="checkbox" className="mh-switch" role="switch" checked={d.anual} onChange={(e) => muda({ anual: e.target.checked })} />
            <span>
              Repete todo ano nesta data
              <span className="soft" style={{ display: "block", fontSize: "0.76rem" }}>Para aniversário de cidade e data comemorativa.</span>
            </span>
          </label>
        </div>

        {erro && <p role="alert" style={{ margin: 0, fontSize: "0.82rem", color: "var(--mh-danger)" }}>{erro}</p>}
      </div>
    </DetailModal>
  );
}
