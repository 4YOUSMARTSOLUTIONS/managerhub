"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileText, Plus, TimerOff, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { SearchSelect } from "./SearchSelect";
import { AGENDA_FREQUENCY_LABEL, WEEKDAYS_PT } from "@/lib/constants";
import { createAgenda, updateAgenda, type AgendaInput, type AgendaTaskInput } from "@/lib/actions/agenda";
import type { AgendaFull } from "@/lib/agenda-types";
import { tarefasAtuais } from "@/lib/agenda-vigencia";
import type { Enums } from "@/types/database";

type Opt = { id: string; name: string };
type TaskDraft = AgendaTaskInput & { key: string };

const FREQS: Enums<"agenda_frequency">[] = ["diaria", "semanal", "mensal", "unica"];
let seq = 0;
const newKey = () => `t${seq++}`;

/**
 * Uma grade só para o cabeçalho e para todas as linhas de tarefa.
 *
 * Antes cada tarefa era um cartão com borda própria e os campos flutuavam num
 * `flex-wrap`, então nada se alinhava entre uma linha e outra e não havia onde
 * pendurar o rótulo das colunas: quem abria a agenda via "08:30", "10" e
 * "Diária" sem saber qual caixa era qual.
 */
const COLUNAS = "minmax(0, 1fr) 96px 92px 118px 32px 32px 32px";
/** Campos mais baixos que o padrão: são treze linhas na mesma tela. */
const CAMPO: React.CSSProperties = { padding: "0.42rem 0.55rem", fontSize: "0.82rem" };
const BOTAO_LINHA: React.CSSProperties = { width: 32, height: 32 };

function emptyTask(): TaskDraft {
  return { key: newKey(), title: "", description: "", scheduled_time: "", duration_minutes: 30, frequency: "diaria", weekdays: [], day_of_month: 1, fixed_date: "", active: true, flexible: false };
}

function toMin(t: string | null | undefined): number | null {
  if (!t) return null;
  const [h, m] = t.split(":").map(Number);
  return Number.isFinite(h) ? h * 60 + (m || 0) : null;
}
function weekdayOf(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1).getDay();
}
/** As duas tarefas podem cair no mesmo dia (para valer a checagem de horário)? */
function canShareDay(a: TaskDraft, b: TaskDraft): boolean {
  const fa = a.frequency, fb = b.frequency;
  if (fa === "diaria" || fb === "diaria") return true;
  if (fa === "semanal" && fb === "semanal") return (a.weekdays ?? []).some((w) => (b.weekdays ?? []).includes(w));
  if (fa === "mensal" && fb === "mensal") return (a.day_of_month ?? 1) === (b.day_of_month ?? 1);
  if (fa === "unica" && fb === "unica") return !!a.fixed_date && a.fixed_date === b.fixed_date;
  const mixed = (x: TaskDraft, y: TaskDraft): boolean | null => {
    if (x.frequency === "unica") {
      if (!x.fixed_date) return false;
      if (y.frequency === "semanal") return (y.weekdays ?? []).includes(weekdayOf(x.fixed_date));
      if (y.frequency === "mensal") return Number(x.fixed_date.split("-")[2]) === (y.day_of_month ?? 1);
    }
    return null;
  };
  const p1 = mixed(a, b); if (p1 !== null) return p1;
  const p2 = mixed(b, a); if (p2 !== null) return p2;
  // semanal x mensal podem coincidir em algum dia
  return true;
}
/** Pares de tarefas com horários sobrepostos no mesmo dia. */
function findOverlaps(tasks: TaskDraft[]): [string, string][] {
  const list = tasks.filter((t) => t.title.trim() && t.scheduled_time);
  const out: [string, string][] = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      if (!canShareDay(a, b)) continue;
      const as = toMin(a.scheduled_time), bs = toMin(b.scheduled_time);
      if (as == null || bs == null) continue;
      const ae = as + (a.duration_minutes || 0), be = bs + (b.duration_minutes || 0);
      if (as < be && bs < ae) out.push([a.title.trim() || "Tarefa", b.title.trim() || "Tarefa"]);
    }
  }
  return out;
}

export function AgendaBuilderDialog({
  open, onClose, agenda, people, opcoesResponsavel, currentUserId, ativaPorPessoa = {},
}: {
  open: boolean;
  onClose: () => void;
  agenda: AgendaFull | null;
  /** todo mundo: o nome do responsável de uma agenda existente sai daqui */
  people: Opt[];
  /**
   * Quem pode ser escolhido numa agenda NOVA: a própria pessoa e a equipe dela
   * (Proprietário, Administrador e DP: qualquer um). O banco confere de novo.
   */
  opcoesResponsavel?: Opt[];
  currentUserId: string;
  /**
   * A agenda de rotina ativa de cada pessoa (das que esta tela enxerga). Cada
   * pessoa tem uma só: o aviso sai aqui, ao escolher o responsável, e o banco
   * recusa de qualquer jeito (inclusive a agenda que a RLS esconde daqui).
   */
  ativaPorPessoa?: Record<string, { id: string; name: string }>;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [responsibleId, setResponsibleId] = useState("");
  const [canEdit, setCanEdit] = useState(false);
  const [tasks, setTasks] = useState<TaskDraft[]>([]);
  // a partir de quando as alterações nas tarefas valem (LUIZ, 13/11/2026): o
  // passado antes dessa data fica como era
  const [desde, setDesde] = useState(hojeLocal());
  const [error, setError] = useState<string | null>(null);
  /**
   * Tarefa com a descrição aberta para edição, num diálogo à frente do
   * formulário.
   *
   * Não é um campo embutido na linha: a descrição é texto corrido e longo, e
   * abrir uma caixa embaixo da tarefa devolveria a segunda linha que essa tela
   * acabou de perder. O texto fica num rascunho próprio e só entra na tarefa ao
   * confirmar, que é o que se espera de um diálogo.
   */
  const [descEditando, setDescEditando] = useState<{ key: string; titulo: string; texto: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setDescEditando(null);
    setDesde(hojeLocal());
    if (agenda) {
      setName(agenda.name);
      setDescription(agenda.description ?? "");
      setResponsibleId(agenda.responsibleId);
      setCanEdit(agenda.canResponsibleEdit);
      // só as em vigor: as encerradas guardam o passado e não se editam
      setTasks(tarefasAtuais(agenda).map((t) => ({
        key: newKey(), id: t.id, title: t.title, description: t.description ?? "",
        scheduled_time: t.scheduledTime ?? "", duration_minutes: t.durationMinutes,
        frequency: t.frequency, weekdays: t.weekdays ?? [], day_of_month: t.dayOfMonth ?? 1,
        fixed_date: t.fixedDate ?? "", active: t.active, flexible: t.flexible,
      })));
    } else {
      setName(""); setDescription(""); setResponsibleId(currentUserId); setCanEdit(false);
      setTasks([emptyTask()]);
    }
  }, [open, agenda, currentUserId]);

  // na agenda de demandas não previstas a sobreposição é a regra, não o erro:
  // a demanda surge no meio de outra coisa
  const imprevistos = !!agenda?.imprevistos;
  const overlaps = useMemo(() => (imprevistos ? [] : findOverlaps(tasks)), [tasks, imprevistos]);

  // agenda nova ou ativa indo para quem já tem outra ativa: não passa no banco
  const outraAtiva = !imprevistos && responsibleId ? ativaPorPessoa[responsibleId] : undefined;
  const conflitoDeAgenda = outraAtiva && outraAtiva.id !== agenda?.id && (!agenda || agenda.active)
    ? `${people.find((p) => p.id === responsibleId)?.name ?? "Essa pessoa"} já tem a agenda ativa "${outraAtiva.name}". `
      + "Cada pessoa tem uma agenda de rotina ativa só: edite essa agenda ou inative-a antes."
    : null;

  if (!open) return null;

  const patch = (key: string, p: Partial<TaskDraft>) => setTasks((ts) => ts.map((t) => t.key === key ? { ...t, ...p } : t));
  const aplicarDescricao = () => {
    if (!descEditando) return;
    patch(descEditando.key, { description: descEditando.texto });
    setDescEditando(null);
  };
  const toggleWeekday = (key: string, wd: number) => setTasks((ts) => ts.map((t) => {
    if (t.key !== key) return t;
    const set = new Set(t.weekdays ?? []);
    set.has(wd) ? set.delete(wd) : set.add(wd);
    return { ...t, weekdays: [...set].sort() };
  }));

  const submit = () => {
    setError(null);
    if (!name.trim()) { setError("Informe o nome da agenda."); return; }
    if (!responsibleId) { setError("Escolha o responsável."); return; }
    if (conflitoDeAgenda) { setError(conflitoDeAgenda); return; }
    const cleanTasks = tasks.filter((t) => t.title.trim());
    if (cleanTasks.length === 0) { setError("Adicione ao menos uma tarefa."); return; }
    if (overlaps.length > 0) { setError("Há tarefas com horários sobrepostos. Ajuste os horários ou a duração antes de salvar."); return; }
    if (agenda && (!desde || desde > hojeLocal())) { setError("Escolha hoje ou uma data passada para as alterações valerem."); return; }
    const input: AgendaInput = {
      id: agenda?.id,
      name, description, unit_id: null,
      responsible_id: responsibleId,
      can_responsible_edit: canEdit,
      desde: agenda ? desde : undefined,
      tasks: cleanTasks.map((t) => ({
        id: t.id, title: t.title, description: t.description, scheduled_time: t.scheduled_time,
        duration_minutes: t.duration_minutes, frequency: t.frequency, weekdays: t.weekdays,
        day_of_month: t.day_of_month, fixed_date: t.fixed_date, active: t.active, flexible: t.flexible,
      })),
    };
    start(async () => {
      const r = agenda ? await updateAgenda(input) : await createAgenda(input);
      if (r.error) { setError(r.error); return; }
      toast.success(agenda ? "Agenda atualizada." : "Agenda criada.");
      onClose();
      router.refresh();
    });
  };

  const isSelf = responsibleId === currentUserId;

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(3,6,14,0.6)", backdropFilter: "blur(4px)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "5vh 1rem", zIndex: 50, overflowY: "auto" }}>
      {/* 760 e não 680: as tarefas viraram uma grade de colunas fixas que soma
          450px, e o resto da largura é o campo de título. */}
      <div className="card" style={{ width: "100%", maxWidth: 760, boxShadow: "var(--mh-shadow-e3)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "1rem 1.25rem", borderBottom: "1px solid var(--mh-border)" }}>
          <h2 style={{ fontSize: "1.05rem", fontWeight: 700, margin: 0 }}>{agenda ? "Editar agenda" : "Nova agenda"}</h2>
          <button type="button" onClick={onClose} className="icon-btn" aria-label="Fechar"><X size={16} /></button>
        </div>

        <div style={{ padding: "1.25rem", display: "flex", flexDirection: "column", gap: "1rem" }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.85rem" }}>
            <div style={{ gridColumn: "1 / -1" }}>
              <label className="label">Nome da agenda</label>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Rotina do supervisor de logística" />
            </div>
            <div style={{ gridColumn: "1 / -1" }}>
              <label className="label">Descrição <span className="soft">(opcional)</span></label>
              <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Objetivo da rotina" />
            </div>
            <div style={{ gridColumn: "1 / -1" }}>
              <label className="label">Responsável</label>
              {/* a agenda de demandas não previstas é de uma pessoa só */}
              {/* Agenda que já existe troca de responsável por "Transferir", com data:
                  trocar aqui jogaria o passado inteiro para quem entra */}
              <SearchSelect options={agenda ? people : (opcoesResponsavel ?? people)} value={responsibleId} onChange={setResponsibleId} placeholder="Buscar pessoa…" disabled={imprevistos || !!agenda} />
              {agenda && !imprevistos && (
                <p className="soft" style={{ fontSize: "0.76rem", margin: "0.35rem 0 0" }}>
                  Para trocar o responsável, use Transferir na lista de agendas, com a data da troca.
                </p>
              )}
              {conflitoDeAgenda && (
                <p role="alert" style={{ color: "var(--mh-danger)", fontSize: "0.8rem", margin: "0.4rem 0 0", background: "var(--mh-danger-soft)", padding: "0.45rem 0.65rem", borderRadius: 8 }}>
                  {conflitoDeAgenda}
                </p>
              )}
            </div>
          </div>

          {!isSelf && !imprevistos && (
            <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.85rem" }}>
              <input type="checkbox" className="mh-switch" role="switch" checked={canEdit} onChange={(e) => setCanEdit(e.target.checked)} />
              Permitir que o responsável edite as tarefas desta agenda
            </label>
          )}

          {/* tarefas */}
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "0.5rem" }}>
              <label className="label" style={{ margin: 0 }}>Tarefas da rotina</label>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTasks((ts) => [emptyTask(), ...ts])}><Plus size={14} /> Tarefa</button>
            </div>
            {tasks.length > 0 && (
              <div className="soft" style={{ display: "grid", gridTemplateColumns: COLUNAS, gap: "0.5rem", padding: "0 0 0.35rem", fontSize: "0.68rem", textTransform: "uppercase", letterSpacing: "0.04em" }}>
                <span>Tarefa</span>
                <span>Horário</span>
                <span>Duração (min)</span>
                {/* "/Dia" porque na frequência Mensal o dia do mês fica na mesma
                    célula, colado no seletor */}
                <span>Frequência/Dia</span>
                <span />
                <span />
                <span />
              </div>
            )}
            <div style={{ borderTop: tasks.length > 0 ? "1px solid var(--mh-border)" : undefined }}>
              {tasks.map((t) => {
                // segunda linha só quando a frequência tem parâmetro que não cabe
                // ao lado do seletor. O dia do mês tem dois dígitos e cabe; o
                // seletor de data, não.
                const temParametro = t.frequency === "semanal" || t.frequency === "unica";
                const temDescricao = !!(t.description ?? "").trim();
                return (
                  <div key={t.key} style={{ borderBottom: "1px solid var(--mh-border)", padding: "0.4rem 0" }}>
                    <div style={{ display: "grid", gridTemplateColumns: COLUNAS, gap: "0.5rem", alignItems: "center" }}>
                      <input className="input" style={CAMPO} value={t.title} onChange={(e) => patch(t.key, { title: e.target.value })} placeholder="Título da tarefa" />
                      {t.flexible ? (
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: 32, fontSize: "0.7rem", color: "var(--mh-text-3)", border: "1px dashed var(--mh-border)", borderRadius: "var(--mh-radius-sm)" }}>
                          sem horário
                        </div>
                      ) : (
                        <input type="time" className="input" style={CAMPO} value={t.scheduled_time ?? ""} onChange={(e) => patch(t.key, { scheduled_time: e.target.value })} />
                      )}
                      <input
                        type="number" min={0} step={5} className="input"
                        style={CAMPO}
                        title={t.flexible ? "Duração média por dia" : "Duração"}
                        value={t.duration_minutes ?? 0}
                        onChange={(e) => patch(t.key, { duration_minutes: Number(e.target.value) })}
                      />
                      {/* o dia do mês anda colado no seletor para a coluna não
                          mudar de largura conforme a frequência escolhida */}
                      <div style={{ display: "flex", gap: "0.25rem", minWidth: 0 }}>
                        <select className="select" style={{ ...CAMPO, flex: 1, minWidth: 0 }} value={t.frequency} onChange={(e) => patch(t.key, { frequency: e.target.value as Enums<"agenda_frequency"> })}>
                          {FREQS.map((f) => <option key={f} value={f}>{AGENDA_FREQUENCY_LABEL[f]}</option>)}
                        </select>
                        {t.frequency === "mensal" && (
                          <input type="number" min={1} max={31} className="input" title="Dia do mês" style={{ ...CAMPO, width: 42, flexShrink: 0, textAlign: "center", padding: "0.42rem 0.2rem" }} value={t.day_of_month ?? 1} onChange={(e) => patch(t.key, { day_of_month: Number(e.target.value) })} />
                        )}
                      </div>
                      {/* A descrição existe no banco e aparece na ficha da agenda,
                          mas não tinha onde ser escrita: o editor carregava e
                          devolvia o texto intacto, e ninguém conseguia mudá-lo.
                          Abre num diálogo à frente, para não custar altura na
                          linha, e o ícone acende sozinho quando já há texto. */}
                      <button
                        type="button"
                        className="icon-btn icon-btn-primary"
                        title={temDescricao ? "Editar a descrição" : "Adicionar descrição"}
                        aria-label={temDescricao ? "Editar a descrição" : "Adicionar descrição"}
                        style={{ ...BOTAO_LINHA, ...(temDescricao ? { color: "var(--mh-primary-500)" } : null) }}
                        onClick={() => setDescEditando({ key: t.key, titulo: t.title, texto: t.description ?? "" })}
                      >
                        <FileText size={14} />
                      </button>
                      {/* era um checkbox com rótulo de 32 caracteres, repetido em
                          TODA tarefa. Como ele governa o campo de horário, virou
                          um interruptor de ícone: ligado, o horário some e a
                          duração passa a ser média diária. */}
                      <button
                        type="button"
                        className="icon-btn icon-btn-primary"
                        aria-pressed={t.flexible ?? false}
                        title="Sem horário fixo (tempo médio). A duração vira uma média diária e continua contando na carga do dia."
                        style={{
                          ...BOTAO_LINHA,
                          ...(t.flexible
                            ? { background: "var(--mh-primary-soft)", color: "var(--mh-primary-500)", borderColor: "color-mix(in srgb, var(--mh-primary-500) 40%, transparent)" }
                            : null),
                        }}
                        onClick={() => patch(t.key, { flexible: !t.flexible, ...(!t.flexible ? { scheduled_time: "" } : {}) })}
                      >
                        <TimerOff size={14} />
                      </button>
                      <button type="button" className="icon-btn icon-btn-danger" title="Remover tarefa" aria-label="Remover tarefa" style={BOTAO_LINHA} onClick={() => setTasks((ts) => ts.filter((x) => x.key !== t.key))}>
                        <Trash2 size={14} />
                      </button>
                    </div>

                    {temParametro && (
                      <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap", alignItems: "center", marginTop: "0.4rem" }}>
                        {t.frequency === "semanal" ? (
                          <>
                            <span className="soft" style={{ fontSize: "0.7rem", marginRight: "0.15rem" }}>Dias</span>
                            {WEEKDAYS_PT.map((w, i) => {
                              const on = (t.weekdays ?? []).includes(i);
                              return (
                                <button key={i} type="button" onClick={() => toggleWeekday(t.key, i)}
                                  className={`btn btn-sm ${on ? "btn-primary" : "btn-ghost"}`} style={{ padding: "0.2rem 0.45rem", fontSize: "0.72rem" }}>
                                  {w.slice(0, 3)}
                                </button>
                              );
                            })}
                          </>
                        ) : (
                          <>
                            <span className="soft" style={{ fontSize: "0.7rem", marginRight: "0.15rem" }}>Data</span>
                            <input type="date" className="input" style={{ ...CAMPO, width: 150 }} value={t.fixed_date ?? ""} onChange={(e) => patch(t.key, { fixed_date: e.target.value })} />
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {overlaps.length > 0 && (
            <div style={{ color: "var(--mh-warning)", fontSize: "0.82rem", background: "color-mix(in srgb, var(--mh-warning) 12%, transparent)", border: "1px solid color-mix(in srgb, var(--mh-warning) 32%, transparent)", padding: "0.6rem 0.75rem", borderRadius: 8 }}>
              <strong>Horários sobrepostos:</strong>
              <ul style={{ margin: "0.3rem 0 0", paddingLeft: "1.1rem" }}>
                {overlaps.map(([a, b], i) => <li key={i}>“{a}” e “{b}” se sobrepõem no mesmo dia.</li>)}
              </ul>
            </div>
          )}
          {/* A data das alterações (LUIZ, 13/11/2026): mudar dias, frequência ou
              duração, acrescentar ou remover tarefa vale daqui em diante; antes
              dela a agenda fica como era, e a aderência do passado não muda. */}
          {agenda && !imprevistos && (
            <div style={{ display: "flex", alignItems: "flex-end", gap: "0.8rem", flexWrap: "wrap", background: "var(--mh-surface-2)", borderRadius: 8, padding: "0.7rem 0.8rem" }}>
              <div>
                <label className="label">Alterações valem a partir de</label>
                <input type="date" className="input" value={desde} max={hojeLocal()}
                  onChange={(e) => setDesde(e.target.value)} style={{ width: 170 }} />
              </div>
              <p className="soft" style={{ fontSize: "0.78rem", margin: 0, flex: "1 1 260px" }}>
                Tarefas novas, removidas ou com dias, frequência ou duração alterados passam a valer nesta data.
                Antes dela a agenda fica como era, e a aderência dos dias passados não muda.
              </p>
            </div>
          )}

          {error && <p style={{ color: "var(--mh-danger)", fontSize: "0.85rem", margin: 0, background: "var(--mh-danger-soft)", padding: "0.5rem 0.7rem", borderRadius: 8 }}>{error}</p>}
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.6rem", padding: "1rem 1.25rem", borderTop: "1px solid var(--mh-border)" }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancelar</button>
          <button type="button" className="btn btn-primary" onClick={submit} disabled={pending || overlaps.length > 0}>{agenda ? "Salvar" : "Criar agenda"}</button>
        </div>
      </div>

      {/* Descrição da tarefa, à frente do formulário.
          zIndex 60 contra os 50 do construtor, e sem fechar por clique fora:
          é um formulário, e clique fora que apaga texto digitado é armadilha. */}
      {descEditando && (
        <div
          style={{
            position: "fixed", inset: 0, background: "rgba(3,6,14,0.55)", backdropFilter: "blur(3px)",
            display: "flex", alignItems: "flex-start", justifyContent: "center",
            padding: "12vh 1rem", zIndex: 60, overflowY: "auto",
          }}
        >
          <div className="card" style={{ width: "100%", maxWidth: 520, boxShadow: "var(--mh-shadow-e3)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.75rem", padding: "1rem 1.25rem", borderBottom: "1px solid var(--mh-border)" }}>
              <div style={{ minWidth: 0 }}>
                <h3 style={{ fontSize: "1rem", fontWeight: 700, margin: 0 }}>Descrição da tarefa</h3>
                <div className="soft" style={{ fontSize: "0.78rem", marginTop: 2 }}>
                  {descEditando.titulo.trim() || "Tarefa sem título"}
                </div>
              </div>
              <button type="button" className="icon-btn" aria-label="Fechar" onClick={() => setDescEditando(null)}><X size={16} /></button>
            </div>

            <div style={{ padding: "1.1rem 1.25rem" }}>
              <textarea
                className="textarea"
                autoFocus
                rows={5}
                value={descEditando.texto}
                onChange={(e) => setDescEditando((d) => (d ? { ...d, texto: e.target.value } : d))}
                placeholder="O que a tarefa envolve, onde, com quem, o que precisa estar pronto antes."
              />
              <p className="soft" style={{ fontSize: "0.76rem", margin: "0.5rem 0 0" }}>
                Aparece na ficha da agenda e no detalhe da tarefa no diário de bordo.
                Só é gravada quando você salvar a agenda.
              </p>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.6rem", padding: "1rem 1.25rem", borderTop: "1px solid var(--mh-border)" }}>
              <button type="button" className="btn btn-ghost" onClick={() => setDescEditando(null)}>Cancelar</button>
              <button type="button" className="btn btn-primary" onClick={aplicarDescricao}>Aplicar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** O dia de hoje do navegador (YYYY-MM-DD), sem passar por UTC. */
function hojeLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
