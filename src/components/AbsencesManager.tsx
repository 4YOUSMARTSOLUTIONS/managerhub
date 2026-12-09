"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Trash2 } from "lucide-react";
import { PeoplePicker } from "@/components/PeoplePicker";
import { Badge } from "@/components/ui/Badge";
import { ExportButton } from "@/components/ui/ExportButton";
import { ImportAbsencesDialog } from "@/components/ImportAbsencesDialog";
import type { AlvoDeImportacao } from "@/lib/import-pessoa";
import { confirmDialog } from "@/components/ui/confirm";
import { upsertAbsence, deleteAbsence } from "@/lib/actions/absences";
import {
  ABSENCE_KIND_LABEL, ABSENCE_KIND_TONE, ABSENCE_DESCONTA_PADRAO, AFASTAMENTO_MOTIVO, SEM_RETORNO,
} from "@/lib/constants";
import { formatDate, normalizar } from "@/lib/format";
import { contarDias } from "@/lib/rv-proporcional";
import { aceitaSemRetorno } from "@/lib/absences-import";

/** o rótulo da linha: o motivo quando há ("Aposentadoria por invalidez"), senão o tipo */
const rotuloDoTipo = (kind: Enums<"absence_kind">, motivo?: string | null) =>
  (motivo && AFASTAMENTO_MOTIVO[motivo]?.label) || ABSENCE_KIND_LABEL[kind];
import type { Enums } from "@/types/database";

/**
 * Férias e afastamentos, em Configurações.
 *
 * Não é só cadastro de RH: é daqui que sai o recorte de dias que torna a
 * remuneração variável do mês proporcional. Por isso o formulário mostra, em
 * texto, quantos dias o período cobre, e a lista deixa explícito quais
 * lançamentos descontam.
 *
 * Painel em linha em vez de modal, no mesmo espírito de `RvConfigEditor`: o
 * formulário é curto e a lista atrás dele é a referência de quem já tem período
 * lançado.
 */

export type AbsenceRow = {
  id: string;
  userId: string;
  kind: Enums<"absence_kind">;
  startDate: string;
  /** `SEM_RETORNO` = sem data de retorno */
  endDate: string;
  discountsRv: boolean;
  note: string | null;
  /** detalhe do afastamento/licença (AFASTAMENTO_MOTIVO) */
  motivo?: string | null;
  /**
   * Veio de um lançamento aprovado em Absenteísmos?
   *
   * Se veio, editar ou excluir por aqui faria o processo e o fato divergirem: o
   * lançamento continuaria exibindo o período aprovado, com o atestado
   * anexado. A FK e o trigger recusam de qualquer jeito; a tela desliga os
   * botões antes, para a recusa não chegar como erro cru.
   */
  fromLancamento?: boolean;
};

const TIPOS: Enums<"absence_kind">[] = ["ferias", "licenca", "afastamento", "atestado", "falta"];
const hoje = () => new Date().toISOString().slice(0, 10);

type Rascunho = {
  id?: string;
  userId: string;
  kind: Enums<"absence_kind">;
  startDate: string;
  endDate: string;
  discountsRv: boolean;
  note: string;
  /** "" = sem motivo específico */
  motivo: string;
};

const novo = (kind: Enums<"absence_kind">): Rascunho => ({
  userId: "",
  kind,
  startDate: hoje(),
  endDate: hoje(),
  discountsRv: ABSENCE_DESCONTA_PADRAO[kind],
  note: "",
  motivo: "",
});

export function AbsencesManager({
  members, alvos, unidades, absences, canEdit = true,
  kinds = TIPOS, title = "Férias e afastamentos", description, exportFilename,
}: {
  /** quadro ATIVO: alimenta o formulário de lançamento */
  members: { id: string; name: string }[];
  /** quem a importação alcança: ativos + desligados + contratos anteriores */
  alvos: AlvoDeImportacao[];
  unidades: string[];
  absences: AbsenceRow[];
  /** `false` deixa em consulta: busca, filtro, lista e exportação ficam; lançar, editar e excluir somem. */
  canEdit?: boolean;
  /**
   * Quais tipos esta instância lança e lista. A mesma tabela serve à aba de
   * Férias e à de Absenteísmos e afastamentos: o que muda é o recorte, não o
   * dado. A lista `absences` já deve vir filtrada pela página.
   */
  kinds?: Enums<"absence_kind">[];
  title?: string;
  description?: React.ReactNode;
  exportFilename?: string;
}) {
  const [busca, setBusca] = useState("");
  const [ano, setAno] = useState("");
  const [rascunho, setRascunho] = useState<Rascunho | null>(null);
  const [erro, setErro] = useState("");
  const [pendente, iniciar] = useTransition();
  const router = useRouter();

  // O nome vem também de `alvos`, que inclui desligados e contratos anteriores:
  // o histórico guarda períodos de quem já saiu, e só com `members` (o quadro
  // ativo) a linha dessas pessoas aparecia sem nome, sumia da busca e saía
  // em branco na exportação.
  const nomePorId = useMemo(
    () => new Map([...alvos.map((a) => [a.id, a.name] as const), ...members.map((m) => [m.id, m.name] as const)]),
    [alvos, members],
  );
  // editar o período de um desligado: o seletor só oferece o quadro ativo, então
  // a pessoa da linha entra na lista para continuar aparecendo como escolhida
  const pessoasDoFormulario = useMemo(() => {
    const id = rascunho?.userId;
    if (!id || members.some((m) => m.id === id)) return members;
    return [...members, { id, name: nomePorId.get(id) ?? "—" }];
  }, [rascunho?.userId, members, nomePorId]);

  // anos com lançamento: um período de dezembro a janeiro aparece nos dois
  const anos = useMemo(() => {
    const s = new Set<string>();
    for (const a of absences) {
      s.add(a.startDate.slice(0, 4));
      if (a.endDate !== SEM_RETORNO) s.add(a.endDate.slice(0, 4));
    }
    return [...s].sort((x, y) => y.localeCompare(x));
  }, [absences]);

  const termo = normalizar(busca.trim());
  const lista = useMemo(() => {
    return absences
      .filter((a) => !termo || normalizar(nomePorId.get(a.userId) ?? "").includes(termo))
      // o ano vale se cai DENTRO do período: um afastamento sem retorno aberto
      // em 2003 aparece em todos os anos desde então
      .filter((a) => !ano || (a.startDate.slice(0, 4) <= ano && ano <= a.endDate.slice(0, 4)))
      .sort((a, b) => b.startDate.localeCompare(a.startDate) || (nomePorId.get(a.userId) ?? "").localeCompare(nomePorId.get(b.userId) ?? "", "pt-BR"));
  }, [absences, termo, ano, nomePorId]);

  const abrirNovo = () => { setErro(""); setRascunho(novo(kinds[0] ?? "ferias")); };
  const abrirEdicao = (a: AbsenceRow) => {
    setErro("");
    setRascunho({ id: a.id, userId: a.userId, kind: a.kind, startDate: a.startDate, endDate: a.endDate, discountsRv: a.discountsRv, note: a.note ?? "", motivo: a.motivo ?? "" });
  };

  // trocar o tipo reposiciona a marcação no padrão daquele tipo, e ela continua
  // editável: quem quiser um atestado que desconte só desmarca de volta. Motivo
  // e "sem retorno" que não servem ao tipo novo caem.
  const trocarTipo = (kind: Enums<"absence_kind">) =>
    setRascunho((r) => (r ? {
      ...r,
      kind,
      discountsRv: ABSENCE_DESCONTA_PADRAO[kind],
      motivo: AFASTAMENTO_MOTIVO[r.motivo]?.kind === kind ? r.motivo : "",
      endDate: r.endDate === SEM_RETORNO && !aceitaSemRetorno(kind) ? r.startDate : r.endDate,
    } : r));
  const semRetorno = rascunho?.endDate === SEM_RETORNO;
  const motivosDoTipo = rascunho
    ? Object.entries(AFASTAMENTO_MOTIVO).filter(([, m]) => m.kind === rascunho.kind)
    : [];

  const salvar = () => {
    if (!rascunho) return;
    setErro("");
    if (!rascunho.userId) { setErro("Escolha o colaborador."); return; }
    if (!rascunho.startDate || !rascunho.endDate) { setErro("Informe as datas de início e de fim."); return; }
    if (rascunho.endDate < rascunho.startDate) { setErro("A data de fim não pode ser anterior à de início."); return; }
    iniciar(async () => {
      const res = await upsertAbsence({
        id: rascunho.id,
        user_id: rascunho.userId,
        kind: rascunho.kind,
        start_date: rascunho.startDate,
        end_date: rascunho.endDate,
        discounts_rv: rascunho.discountsRv,
        note: rascunho.note,
        motivo: rascunho.motivo || null,
      });
      if (res.error) { setErro(res.error); return; }
      setRascunho(null);
    });
  };

  const remover = async (a: AbsenceRow) => {
    const quem = nomePorId.get(a.userId) ?? "este colaborador";
    const ok = await confirmDialog({
      tone: "danger",
      confirmLabel: "Excluir",
      message: `Excluir o período de ${rotuloDoTipo(a.kind, a.motivo).toLowerCase()} de ${quem}? A remuneração variável dos meses afetados volta ao valor cheio.`,
    });
    if (!ok) return;
    iniciar(async () => { await deleteAbsence(a.id); router.refresh(); });
  };

  const dias = rascunho && !semRetorno ? contarDias(rascunho.startDate, rascunho.endDate) : 0;

  return (
    <div className="card card-pad" style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      <div>
        <h3 style={{ fontSize: "0.95rem", fontWeight: 700, margin: "0 0 0.2rem" }}>{title}</h3>
        <p className="soft" style={{ fontSize: "0.8rem", margin: 0 }}>
          {description ?? (
            <>
              Períodos em que o colaborador não trabalhou. Quando o lançamento <strong>desconta</strong>, a remuneração
              variável dos meses atingidos passa a ser proporcional aos dias trabalhados, em dias corridos. Julho tem 31
              dias: quem saiu de férias no dia 16 recebe 15/31 do valor.
            </>
          )}
        </p>
      </div>

      <div style={{ display: "flex", gap: "0.6rem", alignItems: "center", flexWrap: "wrap" }}>
        <input className="input" placeholder="Buscar colaborador…" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ maxWidth: 300 }} />
        <select className="select" value={ano} onChange={(e) => setAno(e.target.value)} style={{ maxWidth: 150 }}>
          <option value="">Todos os anos</option>
          {anos.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", marginLeft: "auto", flexWrap: "wrap" }}>
          {canEdit && <ImportAbsencesDialog alvos={alvos} unidades={unidades} />}
          {/* exporta o que está EM VISTA, e no mesmo formato que a importação lê:
              dá para exportar, corrigir na planilha e reimportar por cima */}
          <ExportButton
            filename={exportFilename ?? "ferias_e_afastamentos.xlsx"}
            sheetName="Ausências"
            headers={["Colaborador", "Tipo", "Início", "Fim", "Desconta RV", "Observação"]}
            rows={lista.map((a) => [
              nomePorId.get(a.userId) ?? "",
              // motivo e "Sem retorno" saem do jeito que a importação lê de volta
              rotuloDoTipo(a.kind, a.motivo),
              formatDate(a.startDate),
              a.endDate === SEM_RETORNO ? "Sem retorno" : formatDate(a.endDate),
              a.discountsRv ? "Sim" : "Não",
              a.note ?? "",
            ])}
          />
          {canEdit && (
            <button type="button" className="btn btn-primary btn-sm" onClick={abrirNovo}>
              + Lançar período
            </button>
          )}
        </div>
      </div>

      {rascunho && (
        <div style={{ border: "1px solid var(--border)", borderRadius: "var(--mh-radius-lg)", background: "var(--surface-2)", padding: "0.9rem" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "0.8rem" }}>
            <div style={{ gridColumn: "1 / -1", maxWidth: 380 }}>
              <label className="label">Colaborador</label>
              <PeoplePicker
                people={pessoasDoFormulario}
                selected={rascunho.userId ? [rascunho.userId] : []}
                onChange={(ids) => setRascunho((r) => (r ? { ...r, userId: ids[0] ?? "" } : r))}
                single
                placeholder="Buscar colaborador…"
              />
            </div>
            <div>
              <label className="label">Tipo</label>
              <select className="select" value={rascunho.kind} onChange={(e) => trocarTipo(e.target.value as Enums<"absence_kind">)}>
                {kinds.map((t) => <option key={t} value={t}>{ABSENCE_KIND_LABEL[t]}</option>)}
              </select>
            </div>
            {motivosDoTipo.length > 0 && (
              <div>
                <label className="label">Motivo</label>
                <select className="select" value={rascunho.motivo} onChange={(e) => setRascunho((r) => (r ? { ...r, motivo: e.target.value } : r))}>
                  <option value="">Sem motivo específico</option>
                  {motivosDoTipo.map(([valor, m]) => <option key={valor} value={valor}>{m.label}</option>)}
                </select>
              </div>
            )}
            <div>
              <label className="label">Início</label>
              <input type="date" className="input" value={rascunho.startDate} onChange={(e) => setRascunho((r) => (r ? { ...r, startDate: e.target.value } : r))} />
            </div>
            <div>
              <label className="label">Fim</label>
              {semRetorno ? (
                <input className="input" value="Sem data de retorno" disabled />
              ) : (
                <input type="date" className="input" value={rascunho.endDate} onChange={(e) => setRascunho((r) => (r ? { ...r, endDate: e.target.value } : r))} />
              )}
              {aceitaSemRetorno(rascunho.kind) && (
                <label style={{ display: "flex", alignItems: "center", gap: "0.4rem", marginTop: "0.35rem", fontSize: "0.8rem" }}>
                  <input
                    type="checkbox" className="mh-switch" role="switch" checked={semRetorno}
                    onChange={(e) => setRascunho((r) => (r ? { ...r, endDate: e.target.checked ? SEM_RETORNO : r.startDate } : r))}
                  />
                  Sem data de retorno
                </label>
              )}
            </div>
            <div style={{ gridColumn: "1 / -1" }}>
              <label className="label">Observação (opcional)</label>
              <input className="input" value={rascunho.note} onChange={(e) => setRascunho((r) => (r ? { ...r, note: e.target.value } : r))} placeholder="Ex.: 1º período aquisitivo" />
            </div>
          </div>

          <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginTop: "0.8rem", fontSize: "0.85rem" }}>
            <input type="checkbox" className="mh-switch" role="switch" checked={rascunho.discountsRv} onChange={(e) => setRascunho((r) => (r ? { ...r, discountsRv: e.target.checked } : r))} />
            Desconta da remuneração variável
          </label>

          <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", marginTop: "0.9rem", flexWrap: "wrap" }}>
            <button type="button" className="btn btn-primary btn-sm" disabled={pendente} onClick={salvar}>{pendente ? "Salvando…" : "Salvar"}</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRascunho(null)}>Cancelar</button>
            {dias > 0 && <span className="soft" style={{ fontSize: "0.78rem" }}>{dias} dia(s) no período</span>}
            {semRetorno && (
              <span className="soft" style={{ fontSize: "0.78rem" }}>
                Fica em vigor até alguém lançar a data de retorno{rascunho.discountsRv ? ", e desconta a remuneração variável de todos os meses até lá" : ""}.
              </span>
            )}
            {erro && <span style={{ color: "var(--mh-danger)", fontSize: "0.8rem" }}>{erro}</span>}
          </div>
        </div>
      )}

      <table className="table">
        <thead>
          <tr>
            <th>Colaborador</th>
            <th>Tipo</th>
            <th>Período</th>
            <th style={{ textAlign: "right" }}>Dias</th>
            <th>Remuneração variável</th>
            <th style={{ width: 130 }}>Origem</th>
            {canEdit && <th style={{ textAlign: "right" }}></th>}
          </tr>
        </thead>
        <tbody>
          {lista.length === 0 ? (
            <tr>
              <td colSpan={canEdit ? 7 : 6} className="soft" style={{ textAlign: "center", padding: "1rem" }}>
                {absences.length === 0 ? "Nenhum período lançado ainda." : "Nenhum período com esse filtro."}
              </td>
            </tr>
          ) : lista.map((a) => (
            <tr key={a.id}>
              <td style={{ fontWeight: 600 }}>
                {nomePorId.get(a.userId) ?? "—"}
                {a.note && <div className="soft" style={{ fontSize: "0.72rem", fontWeight: 400 }}>{a.note}</div>}
              </td>
              <td><Badge tone={ABSENCE_KIND_TONE[a.kind]}>{rotuloDoTipo(a.kind, a.motivo)}</Badge></td>
              <td style={{ whiteSpace: "nowrap" }}>
                {a.endDate === SEM_RETORNO
                  ? `Desde ${formatDate(a.startDate)}, sem data de retorno`
                  : `${formatDate(a.startDate)} a ${formatDate(a.endDate)}`}
              </td>
              <td style={{ textAlign: "right" }}>
                {a.endDate === SEM_RETORNO ? <span className="soft">em aberto</span> : contarDias(a.startDate, a.endDate)}
              </td>
              <td>
                {a.discountsRv
                  ? <span style={{ fontSize: "0.8rem" }}>Proporcional aos dias trabalhados</span>
                  : <span className="soft" style={{ fontSize: "0.8rem" }}>Valor cheio, sem desconto</span>}
              </td>
              <td>
                {a.fromLancamento
                  ? <span className="muted" style={{ fontSize: "0.78rem" }}>Lançamento aprovado</span>
                  : <span className="soft" style={{ fontSize: "0.78rem" }}>Registro direto</span>}
              </td>
              {canEdit && (
                <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                  <button
                    type="button" className="icon-btn"
                    title={a.fromLancamento ? "Editada em Absenteísmos" : "Editar"}
                    disabled={pendente || a.fromLancamento} onClick={() => abrirEdicao(a)}
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    type="button" className="icon-btn icon-btn-danger"
                    title={a.fromLancamento ? "Para desfazer, cancele o lançamento em Absenteísmos" : "Excluir"}
                    disabled={pendente || a.fromLancamento} onClick={() => remover(a)}
                  >
                    <Trash2 size={14} />
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
