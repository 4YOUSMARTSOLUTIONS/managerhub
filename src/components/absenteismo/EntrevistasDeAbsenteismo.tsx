"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { CheckCircle2, ExternalLink, Undo2, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { DetailModal } from "@/components/ui/DetailModal";
import { EmptyState } from "@/components/ui/EmptyState";
import { MonthInput } from "@/components/ui/MonthInput";
import { StatCard } from "@/components/ui/StatCard";
import { Tabs } from "@/components/ui/Tabs";
import { confirmDialog } from "@/components/ui/confirm";
import { LinkDaPessoa } from "@/components/pessoas/LinkDaPessoa";
import { desfazerEntrevista, dispensarEntrevista, listarEntrevistas, registrarEntrevista } from "@/lib/actions/entrevistas";
import { indicadores, limitesDoMes, porGrupo, textoDaAusencia, type EntrevistaRow, type ListaDeEntrevistas } from "@/lib/entrevistas";
import { shortName } from "@/lib/format";

const ddmm = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : "—");
const ddmmaaaa = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "—");
const pct = (n: number | null) => (n === null ? "—" : `${n}%`);

/**
 * Absenteísmos > Entrevistas (LUIZ, 09/12/2026). A entrevista de absenteísmo
 * é feita no sistema da AMBEV; aqui o gestor abre o formulário pelo link e
 * marca como realizada, e todos acompanham a aderência.
 *
 * Três subabas (LUIZ, 09/12/2026):
 * - Indicadores: os cartões do mês (pelo dia do retorno) no topo, e por gestor e por setor.
 * - Pendentes de realização: as pendentes que a pessoa pode marcar (as atrasadas primeiro), de qualquer mês.
 * - Entrevistas do mês: a lista, com quem marcou e quando.
 * O mês é um só para Indicadores e Entrevistas do mês.
 */
export function EntrevistasDeAbsenteismo({
  inicial, mesInicial, hoje, unidades,
}: {
  inicial: ListaDeEntrevistas;
  /** AAAA-MM */
  mesInicial: string;
  /** AAAA-MM-DD, no fuso da empresa */
  hoje: string;
  /** o seletor de unidade do topo (nulo = todas) */
  unidades: string[] | null;
}) {
  const [mes, setMes] = useState(mesInicial);
  const [dados, setDados] = useState(inicial);
  const [carregando, start] = useTransition();
  const [marcando, setMarcando] = useState<EntrevistaRow | null>(null);
  const [dispensando, setDispensando] = useState<EntrevistaRow | null>(null);

  // o seletor de unidade do topo (a entrevista sem unidade aparece para todos)
  const itens = dados.itens.filter((e) => !unidades || !e.unidadeId || unidades.includes(e.unidadeId));
  const { de, ate } = limitesDoMes(mes);
  const doMes = itens.filter((e) => e.retorno >= de && e.retorno <= ate);
  const paraFazer = itens
    .filter((e) => e.status === "pendente" && e.podeMarcar)
    .sort((a, b) => Number(b.atrasada) - Number(a.atrasada) || a.prazo.localeCompare(b.prazo));
  const ind = indicadores(doMes);

  function recarregar(m = mes) {
    start(async () => {
      const { de: d, ate: a } = limitesDoMes(m);
      const r = await listarEntrevistas(d, a);
      if ("error" in r) { toast.error(r.error); return; }
      setDados(r);
    });
  }

  async function desfazer(e: EntrevistaRow) {
    const ok = await confirmDialog({
      title: "Desfazer o registro",
      message: `A entrevista de ${shortName(e.nome)} volta a ficar pendente.`,
      confirmLabel: "Desfazer", tone: "primary",
    });
    if (!ok) return;
    const r = await desfazerEntrevista(e.id);
    if (r.error) { toast.error(r.error); return; }
    toast.success("Registro desfeito.");
    recarregar();
  }

  const link = dados.link;

  const seletorDoMes = (
    <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}>
      <MonthInput value={mes} onChange={(m) => { if (m) { setMes(m); recarregar(m); } }} title="Mês do retorno" style={{ maxWidth: 180 }} />
      <span className="soft" style={{ fontSize: "0.78rem" }}>pelo mês do retorno do colaborador</span>
      {carregando && <span className="soft" style={{ fontSize: "0.8rem" }}>Carregando…</span>}
    </div>
  );

  const abaIndicadores = (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
      {seletorDoMes}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(118px, 1fr))", gap: "0.6rem" }}>
        <StatCard label="Devidas" value={ind.devidas} hint="retornos no mês" tone="gray" />
        {/* a cor da situação, em transparência (LUIZ, 10/12/2026); só quando há o que contar */}
        <StatCard label="Realizadas" value={ind.realizadas} tone="green" destaque={ind.realizadas > 0 ? "green" : undefined} />
        <StatCard label="Pendentes no prazo" value={ind.pendentes} tone="amber" destaque={ind.pendentes > 0 ? "amber" : undefined} />
        <StatCard label="Atrasadas" value={ind.atrasadas} tone="red" destaque={ind.atrasadas > 0 ? "red" : undefined} />
        <StatCard label="Aderência" value={pct(ind.aderencia)} hint="realizadas ÷ devidas" tone="blue" />
        <StatCard label="No prazo" value={pct(ind.noPrazo)} hint="realizadas até o prazo" tone="blue" />
        <StatCard label="Tempo médio" value={ind.tempoMedio === null ? "—" : `${ind.tempoMedio} d`} hint="do retorno à entrevista" tone="gray" />
      </div>
      {ind.dispensadas > 0 && (
        <p className="soft" style={{ margin: 0, fontSize: "0.76rem" }}>
          {ind.dispensadas === 1 ? "1 entrevista dispensada fica" : `${ind.dispensadas} entrevistas dispensadas ficam`} fora das contas.
        </p>
      )}
      {doMes.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 420px), 1fr))", gap: "0.85rem" }}>
          <TabelaDeGrupo titulo="Por gestor" coluna="Gestor" linhas={porGrupo(doMes, (e) => e.gestor ?? "Sem gestor")} nomeCurto />
          <TabelaDeGrupo titulo="Por setor" coluna="Setor" linhas={porGrupo(doMes, (e) => e.setor ?? "Sem setor")} />
        </div>
      )}
    </div>
  );

  const abaParaFazer = (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: "0.6rem", flexWrap: "wrap" }}>
        <p className="soft" style={{ fontSize: "0.8rem", margin: 0, flex: "1 1 420px" }}>
          No retorno do colaborador de um atestado, falta ou afastamento, o gestor deve realizar a <strong>Entrevista de absenteísmo</strong> no
          sistema da AMBEV e confirmar a realização no Manager HUB. O prazo é de 2 dias úteis depois do retorno do colaborador, após esse
          prazo, a entrevista ficará atrasada. O gestor é lembrado das pendências diariamente nas notificações e e-mail.
        </p>
        {link && (
          <a href={link} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm" style={{ gap: "0.35rem" }}>
            <ExternalLink size={14} /> Abrir o formulário da AMBEV
          </a>
        )}
      </div>
      {paraFazer.length === 0 ? (
        <div className="card"><EmptyState title="Nenhuma entrevista pendente" description="Quando alguém da sua equipe voltar de uma ausência, a entrevista aparece aqui." /></div>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="table table-linha">
            <thead>
              <tr>
                <th style={{ width: "1%" }}>Ações</th>
                <th>Matrícula</th>
                <th>Colaborador</th>
                <th>Motivo</th>
                <th>Ausência</th>
                <th>Retorno</th>
                <th>Prazo</th>
                <th>Gestor</th>
                <th>Situação</th>
              </tr>
            </thead>
            <tbody>
              {paraFazer.map((e) => (
                <tr key={e.id}>
                  <td style={{ whiteSpace: "nowrap", width: "1%" }}>
                    <div style={{ display: "flex", gap: "0.3rem" }}>
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => setMarcando(e)} style={{ gap: "0.3rem" }}>
                        <CheckCircle2 size={14} /> Realizada
                      </button>
                      {e.podeDispensar && (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDispensando(e)} title="Dispensar (só o DP)" aria-label="Dispensar">
                          <XCircle size={14} />
                        </button>
                      )}
                    </div>
                  </td>
                  <td>{e.matricula ?? "—"}</td>
                  <td><LinkDaPessoa id={e.colaboradorId} title={e.nome ?? undefined}>{shortName(e.nome)}</LinkDaPessoa></td>
                  <td><span className="cell-trunc" title={e.tipo ?? undefined}>{e.tipo ?? "—"}</span></td>
                  <td title={e.periodos && e.periodos.length > 1 ? e.periodos.map((p) => `${textoDaAusencia(p, ddmm)}: ${p.tipo ?? "ausência"}`).join("\n") : undefined}>
                    {textoDaAusencia(e, ddmm)}
                  </td>
                  <td>{ddmm(e.retorno)}</td>
                  <td>{ddmm(e.prazo)}</td>
                  <td><span className="cell-trunc" title={e.gestor ?? undefined}>{e.souGestor ? "Você" : shortName(e.gestor)}</span></td>
                  <td>{e.atrasada ? <Badge tone="red">Atrasada</Badge> : <Badge tone="amber">No prazo</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  const abaDoMes = (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
      {seletorDoMes}
      {doMes.length === 0 ? (
        <div className="card"><EmptyState title="Nenhuma entrevista neste mês" description="As entrevistas aparecem pelo mês do retorno do colaborador." /></div>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="table table-linha">
            <thead>
              <tr>
                <th>Matrícula</th>
                <th>Colaborador</th>
                <th>Setor</th>
                <th>Motivo</th>
                <th>Retorno</th>
                <th>Prazo</th>
                <th>Gestor</th>
                <th>Situação</th>
                <th>Realizada em</th>
                <th>Registrada por</th>
                <th style={{ textAlign: "center" }}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {doMes.map((e) => (
                <tr key={e.id}>
                  <td>{e.matricula ?? "—"}</td>
                  <td><LinkDaPessoa id={e.colaboradorId} title={e.nome ?? undefined}>{shortName(e.nome)}</LinkDaPessoa></td>
                  <td><span className="cell-trunc" title={e.setor ?? undefined}>{e.setor ?? "—"}</span></td>
                  <td><span className="cell-trunc" title={e.tipo ?? undefined}>{e.tipo ?? "—"}</span></td>
                  <td>{ddmm(e.retorno)}</td>
                  <td>{ddmm(e.prazo)}</td>
                  <td><span className="cell-trunc" title={e.gestor ?? undefined}>{shortName(e.gestor)}</span></td>
                  <td><Situacao e={e} /></td>
                  <td>{e.status === "realizada" ? ddmm(e.realizadaEm) : "—"}</td>
                  <td><span className="cell-trunc" title={e.marcadaPor ?? undefined}>{e.marcadaPor ? shortName(e.marcadaPor) : "—"}</span></td>
                  <td style={{ textAlign: "center" }}>
                    {e.podeDesfazer && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => void desfazer(e)} title="Desfazer o registro (até 7 dias)">
                        <Undo2 size={14} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
      {!dados.ligado && (
        <div className="card" style={{ padding: "0.7rem 0.9rem", fontSize: "0.84rem", background: "var(--mh-surface-2)" }}>
          A cobrança começa na publicação: as entrevistas passam a aparecer aqui a partir dos retornos depois dela.
        </div>
      )}
      <Tabs
        variant="sub"
        tabs={[
          { id: "entrevistas-indicadores", label: "Indicadores", content: abaIndicadores },
          { id: "entrevistas-pendentes", label: `Pendentes de realização (${paraFazer.length})`, content: abaParaFazer },
          { id: "entrevistas-do-mes", label: `Entrevistas do mês (${doMes.length})`, content: abaDoMes },
        ]}
      />

      {dispensando && (
        <Dispensar
          entrevista={dispensando}
          onFechar={() => setDispensando(null)}
          onFeito={() => { setDispensando(null); recarregar(); }}
        />
      )}
      {marcando && (
        <MarcarRealizada
          entrevista={marcando}
          hoje={hoje}
          link={link}
          onFechar={() => setMarcando(null)}
          onFeito={() => { setMarcando(null); recarregar(); }}
        />
      )}
    </div>
  );
}

function Situacao({ e }: { e: EntrevistaRow }) {
  if (e.status === "realizada") {
    return e.noPrazo
      ? <Badge variant="quiet" tone="green">Realizada</Badge>
      : <Badge variant="quiet" tone="amber">Realizada fora do prazo</Badge>;
  }
  if (e.status === "dispensada") {
    return <span title={e.motivoDispensa ?? undefined}><Badge variant="quiet" tone="gray">Dispensada</Badge></span>;
  }
  return e.atrasada ? <Badge tone="red">Atrasada</Badge> : <Badge tone="amber">No prazo</Badge>;
}

function TabelaDeGrupo({ titulo, coluna, linhas, nomeCurto = false }: {
  titulo: string; coluna: string; linhas: ReturnType<typeof porGrupo>; nomeCurto?: boolean;
}) {
  return (
    <div className="card" style={{ padding: "0.75rem 0.85rem", minWidth: 0 }}>
      <h4 style={{ margin: "0 0 0.5rem", fontSize: "0.85rem", fontWeight: 700 }}>{titulo}</h4>
      <div style={{ overflowX: "auto" }}>
        <table className="table table-linha">
          <thead>
            <tr>
              <th>{coluna}</th>
              <th style={{ textAlign: "right" }}>Devidas</th>
              <th style={{ textAlign: "right" }}>Realizadas</th>
              <th style={{ textAlign: "right" }}>Atrasadas</th>
              <th style={{ textAlign: "right" }}>Aderência</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map(({ grupo, ind }) => (
              <tr key={grupo}>
                <td><span className="cell-trunc" title={grupo}>{nomeCurto ? shortName(grupo) : grupo}</span></td>
                <td style={{ textAlign: "right" }}>{ind.devidas}</td>
                <td style={{ textAlign: "right" }}>{ind.realizadas}</td>
                <td style={{ textAlign: "right", color: ind.atrasadas ? "var(--mh-danger)" : undefined, fontWeight: ind.atrasadas ? 600 : undefined }}>{ind.atrasadas}</td>
                <td style={{ textAlign: "right" }}>{pct(ind.aderencia)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function MarcarRealizada({ entrevista: e, hoje, link, onFechar, onFeito }: {
  entrevista: EntrevistaRow; hoje: string; link: string | null; onFechar: () => void; onFeito: () => void;
}) {
  const [data, setData] = useState(hoje);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, start] = useTransition();

  function salvar() {
    setErro(null);
    start(async () => {
      const r = await registrarEntrevista(e.id, data);
      if (r.error) { setErro(r.error); return; }
      toast.success("Entrevista registrada como realizada.");
      onFeito();
    });
  }

  return (
    <DetailModal
      open onClose={onFechar} width="sm"
      title={`Entrevista de ${shortName(e.nome)}`}
      footer={
        <>
          <span />
          <div style={{ display: "flex", gap: "0.4rem" }}>
            <button type="button" className="btn btn-ghost" onClick={onFechar} disabled={salvando}>Cancelar</button>
            <button type="button" className="btn btn-primary" onClick={salvar} disabled={salvando || !data}>
              {salvando ? "Salvando…" : "Marcar como realizada"}
            </button>
          </div>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "0.7rem" }}>
        <p style={{ margin: 0, fontSize: "0.86rem" }}>
          Confirme que a entrevista de absenteísmo foi feita no sistema da AMBEV. A ausência foi{" "}
          {e.inicio === e.fim && !(e.periodos && e.periodos.length > 1) ? "em" : "de"}{" "}
          <strong>{textoDaAusencia(e, ddmmaaaa)}</strong> ({e.tipo ?? "ausência"})
          {e.periodos && e.periodos.length > 1 ? `, lançada em ${e.periodos.length} partes seguidas. Uma entrevista só vale para a ausência inteira.` : "."}
        </p>
        {link && (
          <a href={link} target="_blank" rel="noopener noreferrer" style={{ fontSize: "0.84rem", color: "var(--mh-primary-500)", display: "inline-flex", alignItems: "center", gap: 4 }}>
            <ExternalLink size={13} /> Ainda não fez? Abrir o formulário da AMBEV
          </a>
        )}
        <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", maxWidth: 200 }}>
          <span className="label">Data da entrevista</span>
          <input type="date" className="input" value={data} min={e.fim} max={hoje} onChange={(ev) => setData(ev.target.value)} />
        </label>
        {erro && <p role="alert" style={{ margin: 0, fontSize: "0.8rem", color: "var(--mh-danger)" }}>{erro}</p>}
      </div>
    </DetailModal>
  );
}

/** O DP dispensa quando a entrevista não cabe (ex.: transferido para outra empresa do grupo). */
function Dispensar({ entrevista: e, onFechar, onFeito }: { entrevista: EntrevistaRow; onFechar: () => void; onFeito: () => void }) {
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, start] = useTransition();

  function salvar() {
    setErro(null);
    start(async () => {
      const r = await dispensarEntrevista(e.id, motivo);
      if (r.error) { setErro(r.error); return; }
      toast.success("Entrevista dispensada.");
      onFeito();
    });
  }

  return (
    <DetailModal
      open onClose={onFechar} width="sm"
      title={`Dispensar a entrevista de ${shortName(e.nome)}`}
      footer={
        <>
          <span />
          <div style={{ display: "flex", gap: "0.4rem" }}>
            <button type="button" className="btn btn-ghost" onClick={onFechar} disabled={salvando}>Cancelar</button>
            <button type="button" className="btn btn-primary" onClick={salvar} disabled={salvando || !motivo.trim()}>
              {salvando ? "Salvando…" : "Dispensar"}
            </button>
          </div>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
        <p className="soft" style={{ margin: 0, fontSize: "0.82rem" }}>
          A entrevista sai das pendências e das contas de aderência. O motivo fica registrado.
        </p>
        <textarea className="input" rows={3} maxLength={300} value={motivo} onChange={(ev) => setMotivo(ev.target.value)}
          placeholder="Por que dispensar? Ex.: transferido para outra empresa do grupo." />
        {erro && <p role="alert" style={{ margin: 0, fontSize: "0.8rem", color: "var(--mh-danger)" }}>{erro}</p>}
      </div>
    </DetailModal>
  );
}
