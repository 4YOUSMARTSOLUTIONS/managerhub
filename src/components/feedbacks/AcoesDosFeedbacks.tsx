"use client";

import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { StatCard } from "@/components/ui/StatCard";
import { EmptyState } from "@/components/ui/EmptyState";
import { formatDate, shortName } from "@/lib/format";
import { PDI_STATUS_LABEL, PDI_STATUS_TONE } from "@/lib/constants";
import type { FeedbackRow, Opt, PdiActionRow, SessionRow } from "@/components/FeedbacksManager";

/**
 * O check de ações dos feedbacks (LUIZ, 08/12/2026).
 *
 * As ações combinadas numa sessão 1:1 ou num feedback pontual (e as de PDI
 * avulsas) numa lista só, com o andamento e o percentual tratado. O gestor vê a
 * equipe (por pessoa) e as próprias; o colaborador, as dele, por sessão.
 *
 * "% tratado" = concluídas ÷ (todas − canceladas). "Aguardando confirmação" só
 * conta quando o gestor confirma. "Atrasada" é calculada: prazo vencido com a
 * ação ainda pendente ou em andamento.
 */

export function hojeIso(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

export function estaAtrasada(a: PdiActionRow, hoje: string): boolean {
  return (a.status === "pendente" || a.status === "em_andamento") && !!a.dueDate && a.dueDate < hoje;
}

export function resumoDasAcoes(lista: PdiActionRow[], hoje: string) {
  const validas = lista.filter((a) => a.status !== "cancelada");
  const concluidas = validas.filter((a) => a.status === "concluida").length;
  return {
    validas: validas.length,
    concluidas,
    abertas: validas.length - concluidas,
    atrasadas: lista.filter((a) => estaAtrasada(a, hoje)).length,
    pct: validas.length ? Math.round((concluidas / validas.length) * 100) : null,
  };
}

/** A situação da ação: a do cadastro, ou "Atrasada" quando o prazo passou. */
export function SituacaoDaAcao({ a, hoje }: { a: PdiActionRow; hoje: string }) {
  if (estaAtrasada(a, hoje)) return <Badge tone="red">Atrasada</Badge>;
  return <Badge tone={PDI_STATUS_TONE[a.status]}>{PDI_STATUS_LABEL[a.status]}</Badge>;
}

/** `naLinha`: ao lado do número, numa linha (cresce até ocupar o espaço); senão ocupa a largura toda. */
export function BarraDeProgresso({ pct, naLinha }: { pct: number; naLinha?: boolean }) {
  return (
    <div
      role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}
      style={{
        ...(naLinha ? { flex: "1 1 auto", minWidth: 60 } : { width: "100%" }),
        height: 6, flexShrink: 0, background: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: 4, overflow: "hidden",
      }}
    >
      <div style={{ width: `${pct}%`, height: "100%", background: "var(--mh-info)" }} />
    </div>
  );
}

/** Abertas primeiro (pelo prazo), depois concluídas e canceladas. */
function ordenar(lista: PdiActionRow[]): PdiActionRow[] {
  const peso = (a: PdiActionRow) => (a.status === "concluida" || a.status === "cancelada" ? 1 : 0);
  return [...lista].sort((x, y) =>
    peso(x) - peso(y) || (x.dueDate ?? "9999").localeCompare(y.dueDate ?? "9999") || x.title.localeCompare(y.title, "pt-BR"));
}

function responsavelDe(a: PdiActionRow): string {
  return shortName(a.responsavelName ?? a.subjectName);
}

/** As linhas de ações (tabela de uma linha): ação, responsável, prazo e situação. */
function TabelaDeAcoes({ acoes, hoje, onOpen, mostrarColaborador }: {
  acoes: PdiActionRow[]; hoje: string; onOpen: (a: PdiActionRow) => void; mostrarColaborador?: boolean;
}) {
  return (
    <div style={{ overflowX: "auto" }}>
      <table className="table table-linha">
        <thead>
          <tr>
            {mostrarColaborador && <th style={{ width: 150 }}>Colaborador</th>}
            <th>Ação</th>
            <th style={{ width: 140 }}>Responsável</th>
            <th style={{ width: 90 }}>Prazo</th>
            <th style={{ width: 170 }}>Situação</th>
          </tr>
        </thead>
        <tbody>
          {ordenar(acoes).map((a) => (
            <tr key={a.id} onClick={() => onOpen(a)} style={{ cursor: "pointer" }}>
              {mostrarColaborador && <td title={a.subjectName}>{shortName(a.subjectName)}</td>}
              <td><span className="cell-trunc" title={a.title} style={{ maxWidth: 420 }}>{a.title}</span></td>
              <td title={a.responsavelName ?? a.subjectName}>{responsavelDe(a)}</td>
              <td style={{ color: estaAtrasada(a, hoje) ? "var(--mh-danger)" : undefined }}>
                {a.dueDate ? formatDate(a.dueDate) : <span className="soft">–</span>}
              </td>
              <td><SituacaoDaAcao a={a} hoje={hoje} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * As ações de uma sessão ou de um feedback, dentro do cartão dele: o que se vê
 * "ao entrar no feedback do dia".
 */
export function AcoesDaOrigem({ acoes, onOpen, onAdd }: {
  acoes: PdiActionRow[]; onOpen: (a: PdiActionRow) => void; onAdd?: () => void;
}) {
  if (acoes.length === 0 && !onAdd) return null;
  const hoje = hojeIso();
  const r = resumoDasAcoes(acoes, hoje);
  return (
    <div style={{ borderTop: "1px solid var(--border)", paddingTop: "0.6rem", display: "flex", flexDirection: "column", gap: "0.5rem" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}>
        <div className="soft" style={{ fontSize: "0.72rem", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.03em" }}>Ações combinadas</div>
        {r.pct !== null && (
          <span style={{ fontSize: "0.8rem" }}>{r.concluidas} de {r.validas} tratada{r.validas === 1 ? "" : "s"} · <strong>{r.pct}%</strong></span>
        )}
        {onAdd && <button type="button" className="btn btn-ghost btn-sm" style={{ marginLeft: "auto" }} onClick={onAdd}>+ Ação</button>}
      </div>
      {r.pct !== null && <BarraDeProgresso pct={r.pct} />}
      {acoes.length > 0
        ? <TabelaDeAcoes acoes={acoes} hoje={hoje} onOpen={onOpen} />
        : <p className="soft" style={{ fontSize: "0.82rem", margin: 0 }}>Nenhuma ação ainda.</p>}
    </div>
  );
}

type Grupo = { chave: string; titulo: string; sub: string; data: string; acoes: PdiActionRow[] };

function rotuloDoPeriodoCurto(de: string | null, ate: string | null): string {
  if (!de || !ate) return "";
  const [ay, am, ad] = de.split("-");
  const [by, bm, bd] = ate.split("-");
  const ultimo = new Date(Number(ay), Number(am), 0).getDate();
  if (ay === by && am === bm && ad === "01" && Number(bd) === ultimo) return `${am}/${ay}`;
  return `${ad}/${am} a ${bd}/${bm}/${by}`;
}

/** Agrupa pela origem: cada sessão, cada feedback, e as de PDI sem origem. */
function agrupar(acoes: PdiActionRow[], sessoes: Map<string, SessionRow>, feedbacks: Map<string, FeedbackRow>, eu: string): Grupo[] {
  const grupos = new Map<string, Grupo>();
  for (const a of acoes) {
    let g: Omit<Grupo, "acoes">;
    const deQuem = a.subjectId === eu ? "" : shortName(a.subjectName);
    if (a.sourceSessionId) {
      const s = sessoes.get(a.sourceSessionId);
      const ref = s ? rotuloDoPeriodoCurto(s.periodStart, s.periodEnd) : "";
      g = {
        chave: `s:${a.sourceSessionId}`,
        titulo: s ? `Sessão 1:1 de ${formatDate(s.date)}` : "Sessão 1:1",
        sub: [deQuem, ref && `ref. ${ref}`, s && `com ${shortName(s.authorName)}`].filter(Boolean).join(" · "),
        data: s?.date ?? "",
      };
    } else if (a.sourceFeedbackId) {
      const f = feedbacks.get(a.sourceFeedbackId);
      g = {
        chave: `f:${a.sourceFeedbackId}`,
        titulo: f ? `Feedback de ${formatDate(f.date)}${f.title ? `: ${f.title}` : ""}` : "Feedback",
        sub: [deQuem, f && `com ${shortName(f.authorName)}`].filter(Boolean).join(" · "),
        data: f?.date ?? "",
      };
    } else {
      g = { chave: `p:${a.subjectId}`, titulo: "Ações de desenvolvimento (PDI)", sub: deQuem, data: "" };
    }
    const atual = grupos.get(g.chave) ?? { ...g, acoes: [] };
    atual.acoes.push(a);
    grupos.set(g.chave, atual);
  }
  // mais recentes primeiro; o PDI avulso por último
  return [...grupos.values()].sort((x, y) => (y.data || "0").localeCompare(x.data || "0"));
}

function GruposPorOrigem({ acoes, sessoes, feedbacks, eu, onOpen }: {
  acoes: PdiActionRow[]; sessoes: SessionRow[]; feedbacks: FeedbackRow[]; eu: string; onOpen: (a: PdiActionRow) => void;
}) {
  const hoje = hojeIso();
  const grupos = useMemo(
    () => agrupar(acoes, new Map(sessoes.map((s) => [s.id, s])), new Map(feedbacks.map((f) => [f.id, f])), eu),
    [acoes, sessoes, feedbacks, eu],
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.9rem" }}>
      {grupos.map((g) => {
        const r = resumoDasAcoes(g.acoes, hoje);
        return (
          <div key={g.chave} className="card card-pad" style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: "0.6rem", flexWrap: "wrap" }}>
              <span style={{ fontWeight: 700 }}>{g.titulo}</span>
              {g.sub && <span className="soft" style={{ fontSize: "0.8rem" }}>{g.sub}</span>}
              {r.pct !== null && (
                <span style={{ marginLeft: "auto", fontSize: "0.85rem" }}>
                  {r.concluidas} de {r.validas} tratada{r.validas === 1 ? "" : "s"} · <strong>{r.pct}%</strong>
                </span>
              )}
            </div>
            {r.pct !== null && <BarraDeProgresso pct={r.pct} />}
            <TabelaDeAcoes acoes={g.acoes} hoje={hoje} onOpen={onOpen} />
          </div>
        );
      })}
    </div>
  );
}

function TabelaPorPessoa({ acoes, roster, sessoes, onPessoa }: {
  acoes: PdiActionRow[]; roster: Opt[]; sessoes: SessionRow[]; onPessoa: (id: string) => void;
}) {
  const hoje = hojeIso();
  const linhas = useMemo(() => {
    const ultimaSessao = new Map<string, string>();
    for (const s of sessoes) {
      const atual = ultimaSessao.get(s.subjectId);
      if (!atual || s.date > atual) ultimaSessao.set(s.subjectId, s.date);
    }
    return roster
      .map((p) => {
        const dela = acoes.filter((a) => a.subjectId === p.id);
        return { p, r: resumoDasAcoes(dela, hoje), n: dela.length, ultima: ultimaSessao.get(p.id) ?? null };
      })
      .filter((x) => x.n > 0)
      .sort((x, y) => y.r.atrasadas - x.r.atrasadas || (x.r.pct ?? 101) - (y.r.pct ?? 101) || x.p.name.localeCompare(y.p.name, "pt-BR"));
  }, [acoes, roster, sessoes, hoje]);

  if (linhas.length === 0) {
    return <EmptyState title="Nenhuma ação na equipe" description="As ações combinadas nas sessões e nos feedbacks aparecem aqui, por colaborador." />;
  }
  return (
    <div className="card" style={{ overflowX: "auto" }}>
      <table className="table table-linha">
        <thead>
          <tr>
            <th>Colaborador</th>
            <th style={{ width: 80 }}>Ações</th>
            <th style={{ width: 220 }}>Tratado</th>
            <th style={{ width: 100 }}>Atrasadas</th>
            <th style={{ width: 120 }}>Última sessão</th>
          </tr>
        </thead>
        <tbody>
          {linhas.map(({ p, r, ultima }) => (
            <tr key={p.id} onClick={() => onPessoa(p.id)} style={{ cursor: "pointer" }}>
              <td title={p.name} style={{ fontWeight: 600 }}>{shortName(p.name)}</td>
              <td>{r.validas}</td>
              <td>
                <span style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <BarraDeProgresso pct={r.pct ?? 0} naLinha />
                  <span style={{ fontSize: "0.8rem", minWidth: 34, textAlign: "right" }}>{r.pct ?? 0}%</span>
                </span>
              </td>
              <td style={{ color: r.atrasadas > 0 ? "var(--mh-danger)" : undefined, fontWeight: r.atrasadas > 0 ? 600 : undefined }}>
                {r.atrasadas}
              </td>
              <td className="muted">{ultima ? formatDate(ultima) : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A aba "Ações" do módulo de Feedbacks. */
export function AcoesView({ actions, sessions, feedbacks, roster, currentUserId, canManage, onOpen, onNew }: {
  actions: PdiActionRow[];
  sessions: SessionRow[];
  feedbacks: FeedbackRow[];
  /** a equipe do gestor (ou a empresa, com o "Ver toda a empresa") */
  roster: Opt[];
  currentUserId: string;
  canManage: boolean;
  onOpen: (a: PdiActionRow) => void;
  onNew: () => void;
}) {
  const hoje = hojeIso();
  const [visao, setVisao] = useState<"equipe" | "minhas">(canManage ? "equipe" : "minhas");
  const [pessoa, setPessoa] = useState<string | null>(null);
  const [soAbertas, setSoAbertas] = useState(false);

  const rosterIds = useMemo(() => new Set(roster.map((r) => r.id)), [roster]);
  const daEquipe = useMemo(() => actions.filter((a) => rosterIds.has(a.subjectId)), [actions, rosterIds]);
  // as minhas: as que são sobre mim e as que estão sob a minha responsabilidade
  const minhas = useMemo(
    () => actions.filter((a) => a.subjectId === currentUserId || a.responsavelId === currentUserId),
    [actions, currentUserId],
  );
  const escopo = visao === "equipe" ? (pessoa ? daEquipe.filter((a) => a.subjectId === pessoa) : daEquipe) : minhas;
  const r = resumoDasAcoes(escopo, hoje);
  const lista = soAbertas ? escopo.filter((a) => a.status !== "concluida" && a.status !== "cancelada") : escopo;
  const nomeDaPessoa = pessoa ? roster.find((p) => p.id === pessoa)?.name ?? "" : "";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      <div style={{ display: "flex", gap: "0.8rem", alignItems: "center", flexWrap: "wrap" }}>
        {canManage && (
          <div className="seg">
            {([["equipe", "Minha equipe"], ["minhas", "Minhas ações"]] as const).map(([v, rot]) => (
              <button
                key={v} type="button" className="seg-btn" aria-pressed={visao === v}
                onClick={() => { setVisao(v); setPessoa(null); }}
                style={visao === v ? { background: "var(--mh-primary-soft)", color: "var(--mh-primary)", fontWeight: 700 } : undefined}
              >
                {rot}
              </button>
            ))}
          </div>
        )}
        {visao === "equipe" && pessoa && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem", fontSize: "0.88rem" }}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPessoa(null)}>← Toda a equipe</button>
            <strong>{nomeDaPessoa}</strong>
          </span>
        )}
        {(visao === "minhas" || pessoa) && (
          <label style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", fontSize: "0.85rem", cursor: "pointer" }}>
            <input type="checkbox" className="mh-switch" role="switch" checked={soAbertas} onChange={(e) => setSoAbertas(e.target.checked)} /> Só as em aberto
          </label>
        )}
        {canManage && (
          <div style={{ marginLeft: "auto" }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={onNew}>+ Nova ação</button>
          </div>
        )}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "0.8rem" }}>
        <StatCard label="Em aberto" value={r.abertas} tone="gray" />
        <StatCard label="Concluídas" value={r.concluidas} tone="gray" />
        <StatCard label="Atrasadas" value={r.atrasadas} tone={r.atrasadas > 0 ? "red" : "gray"} />
        <StatCard label="% tratado" value={r.pct === null ? "–" : `${r.pct}%`} tone="blue" />
      </div>

      {visao === "equipe" && !pessoa ? (
        <TabelaPorPessoa acoes={daEquipe} roster={roster} sessoes={sessions} onPessoa={setPessoa} />
      ) : lista.length === 0 ? (
        <EmptyState
          title={soAbertas ? "Nenhuma ação em aberto" : "Nenhuma ação ainda"}
          description={visao === "minhas"
            ? "As ações combinadas com você nas sessões e nos feedbacks aparecem aqui, com o andamento."
            : "As ações combinadas nas sessões e nos feedbacks deste colaborador aparecem aqui."}
        />
      ) : (
        <GruposPorOrigem acoes={lista} sessoes={sessions} feedbacks={feedbacks} eu={currentUserId} onOpen={onOpen} />
      )}
    </div>
  );
}
