"use client";

import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ExportButton } from "@/components/ui/ExportButton";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { ausentesEm } from "@/lib/actions/ausentes";
import { formatDate, shortName } from "@/lib/format";
import {
  SITUACAO_AUSENCIA, diaDaVolta, rotuloDaSituacao, rotuloDoTipo, somarDias, type Ausente,
} from "@/lib/ausentes";

const normalizar = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * Ausentes agora (LUIZ, 07/12/2026): quem não está disponível para trabalhar
 * numa data, para os setores planejarem. A empresa toda (recortada pela unidade
 * do seletor do topo), uma linha por pessoa, com o tipo da ausência e a volta.
 * Nada de CID, observação ou atestado.
 */
export function AusentesAgora({ hoje, unidades }: { hoje: string; unidades: string[] | null }) {
  const [data, setData] = useState(hoje);
  const [lista, setLista] = useState<Ausente[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [setores, setSetores] = useState<string[]>([]);
  const [tipos, setTipos] = useState<string[]>([]);

  // as unidades viram texto para a dependência não mudar a cada desenho
  const chaveUnidades = unidades ? unidades.join(",") : "";
  useEffect(() => {
    let vivo = true;
    ausentesEm(data, chaveUnidades ? chaveUnidades.split(",") : null).then((r) => {
      if (!vivo) return;
      if ("error" in r) { setErro(r.error); setLista([]); }
      else { setErro(null); setLista(r.lista); }
    });
    return () => { vivo = false; };
  }, [data, chaveUnidades]);

  const opcoesSetor = useMemo(() => [...new Set((lista ?? []).map((a) => a.setor ?? "Sem setor"))]
    .sort((a, b) => a.localeCompare(b, "pt-BR")).map((s) => ({ value: s, label: s })), [lista]);
  const opcoesTipo = useMemo(() => [...new Set((lista ?? []).map((a) => a.tipo))]
    .map((t) => ({ value: t, label: rotuloDoTipo(t) }))
    .sort((a, b) => a.label.localeCompare(b.label, "pt-BR")), [lista]);

  const termo = normalizar(busca.trim());
  const filtrados = useMemo(() => (lista ?? []).filter((a) => {
    if (setores.length && !setores.includes(a.setor ?? "Sem setor")) return false;
    if (tipos.length && !tipos.includes(a.tipo)) return false;
    if (termo && !normalizar(a.nome).includes(termo) && !(a.matricula ?? "").includes(termo)) return false;
    return true;
  }), [lista, setores, tipos, termo]);

  // quantos por setor, do maior para o menor: o resumo do planejamento
  const porSetor = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of filtrados) m.set(a.setor ?? "Sem setor", (m.get(a.setor ?? "Sem setor") ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "pt-BR"));
  }, [filtrados]);

  const volta = (a: Ausente) => (a.ate ? formatDate(diaDaVolta(a.ate)) : "Sem data de retorno");
  const tipoTexto = (a: Ausente) => `${rotuloDoTipo(a.tipo)}${a.parcial ? ` (${a.parcial})` : ""}`;
  const situacao = (a: Ausente) => SITUACAO_AUSENCIA[a.situacao]?.efetivada
    ? <Badge variant="quiet" tone="gray">{rotuloDaSituacao(a.situacao)}</Badge>
    : <Badge tone="amber">{rotuloDaSituacao(a.situacao)}</Badge>;
  const ehHoje = data === hoje;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.8rem" }}>
      <p className="soft" style={{ fontSize: "0.8rem", margin: 0 }}>
        Quem não está disponível para trabalhar na data escolhida, na empresa toda: ausências efetivadas,
        lançamentos ainda não efetivados e férias aguardando o DP. Mostra só o tipo da ausência e a volta.
      </p>

      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
        <label style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", fontSize: "0.84rem" }}>
          <span className="soft">Ausentes em</span>
          <input
            type="date" className="input" value={data} style={{ width: "auto" }}
            onChange={(e) => { if (e.target.value) setData(e.target.value); }}
          />
        </label>
        <button type="button" className={`btn btn-sm ${ehHoje ? "btn-primary" : "btn-ghost"}`} onClick={() => setData(hoje)}>Hoje</button>
        <button type="button" className={`btn btn-sm ${data === somarDias(hoje, 1) ? "btn-primary" : "btn-ghost"}`} onClick={() => setData(somarDias(hoje, 1))}>Amanhã</button>
        <input
          className="input" placeholder="Nome ou matrícula…" value={busca} onChange={(e) => setBusca(e.target.value)}
          style={{ maxWidth: 220 }} aria-label="Buscar por nome ou matrícula"
        />
        <MultiSelect inline searchable label="Setor" options={opcoesSetor} selected={setores} onChange={setSetores} />
        <MultiSelect inline label="Tipo" options={opcoesTipo} selected={tipos} onChange={setTipos} />
        <span style={{ flex: 1 }} />
        <ExportButton
          filename={`ausentes_${data}.xlsx`}
          sheetName="Ausentes"
          headers={["Matrícula", "Colaborador", "Setor", "Função", "Gestor", "Unidade", "Tipo", "Desde", "Volta em", "Situação"]}
          rows={filtrados.map((a) => [
            a.matricula, a.nome, a.setor, a.funcao, a.gestor, a.unidades, tipoTexto(a),
            formatDate(a.desde), volta(a), rotuloDaSituacao(a.situacao),
          ])}
        />
      </div>

      {erro && <p style={{ margin: 0, color: "var(--mh-danger)", fontSize: "0.86rem" }}>{erro}</p>}

      {lista === null ? (
        <p className="soft" style={{ margin: 0, fontSize: "0.86rem" }}>Carregando…</p>
      ) : erro ? null : filtrados.length === 0 ? (
        <EmptyState
          title={lista.length === 0 ? `Ninguém ausente em ${formatDate(data)}` : "Ninguém no filtro"}
          description={lista.length === 0 ? "Todos os colaboradores estão disponíveis nesta data." : "Ajuste a busca ou os filtros."}
        />
      ) : (
        <>
          <div style={{ display: "flex", gap: "0.4rem 0.9rem", flexWrap: "wrap", alignItems: "baseline", fontSize: "0.82rem" }}>
            <strong style={{ fontSize: "0.9rem" }}>
              {filtrados.length} {filtrados.length === 1 ? "pessoa ausente" : "pessoas ausentes"} {ehHoje ? "hoje" : `em ${formatDate(data)}`}
            </strong>
            {porSetor.map(([s, n]) => (
              <span key={s} className="soft"><span style={{ color: "var(--mh-text-1)" }}>{s}</span> {n}</span>
            ))}
          </div>

          {/* computador */}
          <div className="card so-desktop" style={{ overflowX: "auto" }}>
            <table className="table table-linha">
              <thead>
                <tr>
                  <th>Matrícula</th>
                  <th>Colaborador</th>
                  <th>Setor</th>
                  <th>Função</th>
                  <th>Gestor</th>
                  <th>Tipo</th>
                  <th>Desde</th>
                  <th>Volta em</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody>
                {filtrados.map((a) => (
                  <tr key={a.userId}>
                    <td className="muted" style={{ fontVariantNumeric: "tabular-nums" }}>{a.matricula ?? ""}</td>
                    <td style={{ fontWeight: 600 }}><span className="cell-trunc" style={{ maxWidth: 200 }} title={a.nome}>{shortName(a.nome)}</span></td>
                    <td className="muted"><span className="cell-trunc" style={{ maxWidth: 150 }} title={a.setor ?? undefined}>{a.setor ?? ""}</span></td>
                    <td className="muted"><span className="cell-trunc" style={{ maxWidth: 170 }} title={a.funcao ?? undefined}>{a.funcao ?? ""}</span></td>
                    <td className="muted"><span className="cell-trunc" style={{ maxWidth: 150 }} title={a.gestor ?? undefined}>{a.gestor ? shortName(a.gestor) : ""}</span></td>
                    <td>{tipoTexto(a)}</td>
                    <td className="muted">{formatDate(a.desde)}</td>
                    <td className={a.ate ? "muted" : undefined}>{volta(a)}</td>
                    <td>{situacao(a)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* celular: um cartão por pessoa */}
          <div className="so-celular" style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
            {filtrados.map((a) => (
              <div key={a.userId} className="card" style={{ padding: "0.75rem 0.9rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", alignItems: "flex-start" }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>{shortName(a.nome)}</div>
                    <div className="soft" style={{ fontSize: "0.74rem", marginTop: 2 }}>{[a.matricula, a.setor, a.funcao].filter(Boolean).join(" · ")}</div>
                  </div>
                  {situacao(a)}
                </div>
                <div style={{ fontSize: "0.82rem", marginTop: "0.45rem" }}>
                  {tipoTexto(a)} · desde {formatDate(a.desde)} · volta {a.ate ? `em ${volta(a)}` : "sem data definida"}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
