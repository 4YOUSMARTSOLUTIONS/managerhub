"use client";

import { useMemo, useState } from "react";
import { CircleAlert, CircleCheck, Clock, Hourglass, Layers, MessageSquareHeart, Star, Ticket, TrendingUp, UserX } from "lucide-react";
import { StatCard } from "@/components/ui/StatCard";
import { Badge } from "@/components/ui/Badge";
import { MonthInput } from "@/components/ui/MonthInput";
import { TICKET_STATUS, TICKET_STATUS_TONE } from "@/lib/constants";
import { formatDuration, shortName } from "@/lib/format";
import { computeNps } from "@/lib/nps";
import { aguardaAvaliacao } from "@/lib/chamados-filtros";
import type { Enums } from "@/types/database";
import type { TicketRow, Opt } from "./TicketsManager";

function nowMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
const OPENISH: Enums<"ticket_status">[] = ["open", "in_progress", "waiting"];

/** "4,35%": a aderência com 2 casas, como nas outras telas */
const pct2 = (v: number) => `${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
/** a cor da aderência: a partir de 70% está bom, abaixo de 40% pede ação */
const corDaAderencia = (v: number | null) =>
  v == null ? "var(--border)" : v >= 70 ? "var(--mh-success)" : v >= 40 ? "var(--mh-warning)" : "var(--mh-danger)";

type LinhaDeAvaliacao = { nome: string; concluidos: number; avaliados: number; pct: number | null };

function ListaDeAderencia({ titulo, linhas }: { titulo: string; linhas: LinhaDeAvaliacao[] }) {
  return (
    <div className="card card-pad">
      <h3 style={{ fontSize: "0.9rem", fontWeight: 700, margin: "0 0 0.7rem" }}>{titulo}</h3>
      {linhas.length === 0 ? <p className="soft" style={{ fontSize: "0.82rem", margin: 0 }}>Nenhum chamado concluído no período.</p> : linhas.map((l) => (
        <div key={l.nome} style={{ marginBottom: "0.6rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", fontSize: "0.82rem", marginBottom: "0.25rem" }}>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={l.nome}>
              {l.nome} <span className="soft">· {l.avaliados} de {l.concluidos}</span>
            </span>
            <span style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{l.pct == null ? "—" : `${Math.round(l.pct)}%`}</span>
          </div>
          <div className="progress-track"><div className="progress-fill" style={{ width: `${l.pct ?? 0}%`, background: corDaAderencia(l.pct) }} /></div>
        </div>
      ))}
    </div>
  );
}

export function TicketsDashboard({ tickets, sectors }: { tickets: TicketRow[]; sectors: Opt[] }) {
  const [month, setMonth] = useState(nowMonth());
  const [period, setPeriod] = useState<"month" | "year">("month");
  const [sectorId, setSectorId] = useState("");

  const matchFilters = (t: TicketRow) => !sectorId || t.sectorId === sectorId;

  // anos disponíveis (dos chamados + ano atual), p/ o seletor de "Ano inteiro"
  const years = useMemo(() => {
    const set = new Set(tickets.map((t) => t.createdAt.slice(0, 4)));
    set.add(nowMonth().slice(0, 4));
    return [...set].sort((a, b) => b.localeCompare(a));
  }, [tickets]);

  const data = useMemo(() => {
    const inPeriod = (t: TicketRow) =>
      period === "year" ? t.createdAt.slice(0, 4) === month.slice(0, 4) : t.createdAt.slice(0, 7) === month;
    const cohort = tickets.filter((t) => inPeriod(t) && matchFilters(t));
    const resolved = cohort.filter((t) => (t.status === "resolved" || t.status === "closed") && t.resolvedAt);
    const openCohort = cohort.filter((t) => OPENISH.includes(t.status)).length;

    let within = 0, outside = 0, durSum = 0, durN = 0;
    for (const t of resolved) {
      if (t.dueDate) {
        if (new Date(t.resolvedAt!) <= new Date(t.dueDate)) within += 1;
        else outside += 1;
      }
      durSum += (new Date(t.resolvedAt!).getTime() - new Date(t.createdAt).getTime()) / 1000;
      durN += 1;
    }
    const slaBase = within + outside;
    const pctWithin = slaBase ? Math.round((within / slaBase) * 100) : null;
    const pctOutside = slaBase ? 100 - (pctWithin ?? 0) : null;
    const avgDur = durN ? Math.round(durSum / durN) : null;

    const nps = computeNps(cohort.filter((t) => t.npsScore != null).map((t) => t.npsScore as number));

    // aderência da avaliação: avaliados sobre concluídos (resolvidos e fechados sem
    // nota). O importado já veio encerrado do sistema anterior e não entra na conta.
    const concluidos = cohort.filter((t) => !t.importado && (t.status === "resolved" || t.status === "closed"));
    const avaliados = concluidos.filter((t) => t.npsScore != null).length;
    const aderencia = concluidos.length ? (avaliados * 100) / concluidos.length : null;
    const aderenciaPor = (chave: (t: TicketRow) => string, rotulo: (k: string) => string): LinhaDeAvaliacao[] => {
      const m = new Map<string, LinhaDeAvaliacao>();
      for (const t of concluidos) {
        const k = chave(t);
        const cur = m.get(k) ?? { nome: rotulo(k), concluidos: 0, avaliados: 0, pct: null };
        cur.concluidos += 1;
        if (t.npsScore != null) cur.avaliados += 1;
        m.set(k, cur);
      }
      return [...m.values()]
        .map((l) => ({ ...l, pct: (l.avaliados * 100) / l.concluidos }))
        .sort((a, b) => b.concluidos - a.concluidos || a.nome.localeCompare(b.nome, "pt-BR"));
    };
    const avaliacaoPorSetor = aderenciaPor((t) => t.sectorName ?? "Sem setor", (k) => k);
    const avaliacaoPorAtendente = aderenciaPor((t) => t.assigneeName ?? "", (k) => (k ? shortName(k) : "Sem responsável"));
    // estado atual, fora do filtro de mês: o que ainda espera a nota
    const semNota = tickets.filter((t) => aguardaAvaliacao(t) && matchFilters(t)).length;

    // agrupa por uma dimensão (setor/categoria) por NOME — evita duplicar (ex.: TI
    // configurável + TI legado). Retorna volume + %SLA.
    const groupBy = (nameOf: (t: TicketRow) => string) => {
      const m = new Map<string, { name: string; total: number; within: number; base: number }>();
      for (const t of cohort) {
        const name = nameOf(t);
        const cur = m.get(name) ?? { name, total: 0, within: 0, base: 0 };
        cur.total += 1;
        if ((t.status === "resolved" || t.status === "closed") && t.resolvedAt && t.dueDate) {
          cur.base += 1;
          if (new Date(t.resolvedAt) <= new Date(t.dueDate)) cur.within += 1;
        }
        m.set(name, cur);
      }
      return [...m.values()].sort((a, b) => b.total - a.total);
    };
    const bySector = groupBy((t) => t.sectorName ?? "Sem setor");
    const byCategory = groupBy((t) => t.categoryName ?? "Sem categoria");

    // por status
    const byStatus = (Object.keys(TICKET_STATUS) as Enums<"ticket_status">[])
      .map((s) => ({ status: s, n: cohort.filter((t) => t.status === s).length }))
      .filter((x) => x.n > 0);

    // backlog / sem responsável (estado atual, fora do filtro de mês)
    const backlog = tickets.filter((t) => OPENISH.includes(t.status) && matchFilters(t)).length;
    const semResp = tickets.filter((t) => OPENISH.includes(t.status) && !t.assigneeId && matchFilters(t)).length;

    return {
      total: cohort.length, resolved: resolved.length, openCohort,
      within, outside, pctWithin, pctOutside, avgDur, nps, bySector, byCategory, byStatus,
      concluidos: concluidos.length, avaliados, aderencia, avaliacaoPorSetor, avaliacaoPorAtendente, semNota,
      taxaResolucao: cohort.length ? Math.round((resolved.length / cohort.length) * 100) : null,
      backlog, semResp,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tickets, month, period, sectorId]);

  const npsTone = data.nps.total === 0 ? "gray" : data.nps.nps >= 50 ? "green" : data.nps.nps >= 0 ? "amber" : "red";

  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.8rem", alignItems: "flex-end", marginBottom: "1.1rem" }}>
        <div>
          <label className="label">Período</label>
          <select className="select" value={period} onChange={(e) => setPeriod(e.target.value as "month" | "year")}>
            <option value="month">Mês</option>
            <option value="year">Ano inteiro</option>
          </select>
        </div>
        {period === "month" ? (
          <div>
            <label className="label">Competência</label>
            <MonthInput value={month} onChange={(v) => setMonth(v || nowMonth())} />
          </div>
        ) : (
          <div>
            <label className="label">Ano</label>
            <select className="select" value={month.slice(0, 4)} onChange={(e) => setMonth(`${e.target.value}-01`)}>
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>
        )}
        <div>
          <label className="label">Setor</label>
          <select className="select" value={sectorId} onChange={(e) => setSectorId(e.target.value)}>
            <option value="">Todos</option>
            {sectors.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      </div>

      <div className="grade-indicadores" style={{ marginBottom: "1.2rem" }}>
        <StatCard label="Chamados no período" value={String(data.total)} hint={`${data.resolved} resolvidos · ${data.openCohort} em aberto`} tone="blue" icon={<Ticket size={17} />} />
        <StatCard label="Dentro do SLA" value={data.pctWithin == null ? "—" : `${data.pctWithin}%`} hint={`${data.within} no prazo`} tone="green" icon={<CircleCheck size={17} />} />
        <StatCard label="Fora do SLA" value={data.pctOutside == null ? "—" : `${data.pctOutside}%`} hint={`${data.outside} fora do prazo`} tone="red" icon={<CircleAlert size={17} />} />
        <StatCard label="NPS" value={data.nps.total === 0 ? "—" : String(data.nps.nps)} hint={`média ${data.nps.media}/10 · ${data.nps.total} aval.`} tone={npsTone} icon={<Star size={17} />} />
        <StatCard
          label="Aderência da avaliação"
          value={data.aderencia == null ? "—" : pct2(data.aderencia)}
          hint={`${data.avaliados} de ${data.concluidos} concluídos avaliados`}
          tone={data.aderencia == null ? "gray" : data.aderencia >= 70 ? "green" : data.aderencia >= 40 ? "amber" : "red"}
          icon={<MessageSquareHeart size={17} />}
        />
        <StatCard label="Tempo médio" value={data.avgDur == null ? "—" : formatDuration(data.avgDur)} hint="resolução (abertura→conclusão)" tone="purple" icon={<Clock size={17} />} />
        <StatCard label="Taxa de resolução" value={data.taxaResolucao == null ? "—" : `${data.taxaResolucao}%`} hint={`${data.resolved}/${data.total} da coorte`} tone="amber" icon={<TrendingUp size={17} />} />
        <StatCard label="Backlog (abertos)" value={String(data.backlog)} hint="estado atual" tone="blue" icon={<Layers size={17} />} />
        <StatCard label="Sem responsável" value={String(data.semResp)} hint="abertos sem dono" tone={data.semResp > 0 ? "red" : "gray"} icon={<UserX size={17} />} />
        <StatCard label="Aguardando avaliação" value={String(data.semNota)} hint="resolvidos sem a nota, hoje" tone={data.semNota > 0 ? "amber" : "gray"} icon={<Hourglass size={17} />} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "1rem" }}>
        <div className="card card-pad">
          <h3 style={{ fontSize: "0.9rem", fontWeight: 700, margin: "0 0 0.7rem" }}>Por setor</h3>
          {data.bySector.length === 0 ? <p className="soft" style={{ fontSize: "0.82rem", margin: 0 }}>Sem dados no período.</p> : data.bySector.map((s) => {
            const pct = s.base ? Math.round((s.within / s.base) * 100) : null;
            return (
              <div key={s.name} style={{ marginBottom: "0.6rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.82rem", marginBottom: "0.25rem" }}>
                  <span>{s.name} <span className="soft">· {s.total}</span></span>
                  <span style={{ fontWeight: 600 }}>{pct == null ? "—" : `${pct}% SLA`}</span>
                </div>
                <div className="progress-track"><div className="progress-fill" style={{ width: `${pct ?? 0}%`, background: pct == null ? "var(--border)" : pct >= 100 ? "var(--mh-success)" : pct >= 80 ? "var(--mh-warning)" : "var(--mh-danger)" }} /></div>
              </div>
            );
          })}
        </div>

        <div className="card card-pad">
          <h3 style={{ fontSize: "0.9rem", fontWeight: 700, margin: "0 0 0.7rem" }}>Por categoria</h3>
          {data.byCategory.length === 0 ? <p className="soft" style={{ fontSize: "0.82rem", margin: 0 }}>Sem dados no período.</p> : data.byCategory.map((s) => {
            const pct = s.base ? Math.round((s.within / s.base) * 100) : null;
            return (
              <div key={s.name} style={{ marginBottom: "0.6rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.82rem", marginBottom: "0.25rem" }}>
                  <span>{s.name} <span className="soft">· {s.total}</span></span>
                  <span style={{ fontWeight: 600 }}>{pct == null ? "—" : `${pct}% SLA`}</span>
                </div>
                <div className="progress-track"><div className="progress-fill" style={{ width: `${pct ?? 0}%`, background: pct == null ? "var(--border)" : pct >= 100 ? "var(--mh-success)" : pct >= 80 ? "var(--mh-warning)" : "var(--mh-danger)" }} /></div>
              </div>
            );
          })}
        </div>

        <div className="card card-pad">
          <h3 style={{ fontSize: "0.9rem", fontWeight: 700, margin: "0 0 0.7rem" }}>Por status</h3>
          {data.byStatus.length === 0 ? <p className="soft" style={{ fontSize: "0.82rem", margin: 0 }}>Sem dados no período.</p> : (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
              {data.byStatus.map((s) => (
                <div key={s.status} style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <Badge tone={TICKET_STATUS_TONE[s.status]}>{TICKET_STATUS[s.status]}</Badge>
                  <span style={{ fontWeight: 600 }}>{s.n}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <ListaDeAderencia titulo="Aderência da avaliação por setor" linhas={data.avaliacaoPorSetor} />
        <ListaDeAderencia titulo="Aderência da avaliação por atendente" linhas={data.avaliacaoPorAtendente} />

        <div className="card card-pad">
          <h3 style={{ fontSize: "0.9rem", fontWeight: 700, margin: "0 0 0.7rem" }}>Satisfação (NPS)</h3>
          {data.nps.total === 0 ? <p className="soft" style={{ fontSize: "0.82rem", margin: 0 }}>Nenhuma avaliação no período.</p> : (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem", fontSize: "0.85rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}><span>🙂 Promotores (9–10)</span><strong>{data.nps.promotores}</strong></div>
              <div style={{ display: "flex", justifyContent: "space-between" }}><span>😐 Neutros (7–8)</span><strong>{data.nps.neutros}</strong></div>
              <div style={{ display: "flex", justifyContent: "space-between" }}><span>🙁 Detratores (0–6)</span><strong>{data.nps.detratores}</strong></div>
              <div style={{ display: "flex", justifyContent: "space-between", borderTop: "1px solid var(--border)", paddingTop: "0.45rem" }}>
                <span>NPS</span><strong>{data.nps.nps}</strong>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
