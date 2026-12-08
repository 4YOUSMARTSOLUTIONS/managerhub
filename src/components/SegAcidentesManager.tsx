"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ExternalLink, ImagePlus, ListChecks, Paperclip, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatCard } from "@/components/ui/StatCard";
import { ExportButton } from "@/components/ui/ExportButton";
import { confirmDialog } from "@/components/ui/confirm";
import type { Person } from "@/components/PeoplePicker";
import {
  SEG_ACIDENTE_CLASS, SEG_ACIDENTE_CLASS_LONGO, SEG_ACIDENTE_CLASS_TONE, SEG_POTENCIAL_SIF,
  SEG_ACIDENTE_STATUS, SEG_ACIDENTE_STATUS_TONE,
  SEG_ACIDENTE_TIPO, SEG_ACIDENTE_TIPO_TONE,
} from "@/lib/constants";
import { juntarArquivos } from "@/lib/enviar-arquivos";
import { formatValorComUnidade, hojeYmd, normalizar, shortName } from "@/lib/format";
import { DetailModal } from "@/components/ui/DetailModal";
import { DetailSection, Field, FieldGrid } from "@/components/ui/Field";
import { SegAcidenteDialog } from "@/components/SegAcidenteDialog";
import { SegAcaoDialog } from "@/components/SegAcaoDialog";
import {
  anexarAoAcidente, encerrarAcidente, excluirAcidente, reabrirAcidente,
  removerAnexoAcidente, urlAnexoAcidente, urlsDasFotosDoAcidente,
} from "@/lib/actions/seguranca";
import type { Enums } from "@/types/database";

export type AnexoRow = { id: string; nome: string; mime: string | null; tamanho: number | null };

export type AcidenteRow = {
  id: string;
  userId: string;
  pessoa: string | null;
  matricula: string | null;
  setor: string | null;
  subsetor: string | null;
  funcao: string | null;
  gestor: string | null;
  // os ids do vínculo da época, para a ação de tratamento nascer no lugar
  // certo e já com o gestor sugerido
  setorId: string | null;
  subsetorId: string | null;
  gestorId: string | null;
  unidade: string | null;
  unitId: string | null;
  occurredOn: string;
  occurredAt: string | null;
  turno: string | null;
  classe: Enums<"seg_acidente_class">;
  /** típico (na operação) ou de trajeto (no percurso casa-trabalho) */
  tipo: Enums<"seg_acidente_tipo">;
  status: Enums<"seg_acidente_status">;
  localId: string | null;
  areaId: string | null;
  descricao: string;
  testemunhas: string | null;
  parteCorpo: string | null;
  agenteCausador: string | null;
  naturezaLesao: string | null;
  analiseCausa: string | null;
  houvePerdas: boolean;
  perdasDescricao: string | null;
  perdasValor: number | null;
  causaId: string | null;
  catNumero: string | null;
  catEmitidaEm: string | null;
  cidCode: string | null;
  cidDescricao: string | null;
  diasAfastamento: number | null;
  afastamentoDe: string | null;
  retornoEm: string | null;
  /** campos da notificação (08/12/2026) */
  potencialSif: "risco_de_vida" | "fatalidade" | null;
  comVeiculo: boolean;
  veiculo: string | null;
  direcaoDefensiva: boolean | null;
  encaminhadoHospital: boolean | null;
  /** carimbo de inclusão no sistema, que a data do ocorrido não responde */
  criadoEm: string;
  criadoPor: string | null;
  /** ações de tratamento abertas a partir deste acidente; vivem em /acoes */
  acoes: { id: string; codigo: number; prazo: string | null; concluida: boolean; pendentes: number }[];
  anexos: AnexoRow[];
};

/** Data e hora do carimbo, no fuso de quem lê. */
function dataHoraBr(iso: string | null) {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(iso));
}

function dataBr(iso: string | null) {
  if (!iso) return "—";
  const [a, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${a}`;
}

/**
 * A lista de acidentes e o painel do caso.
 *
 * Os cartões do topo são os números que a equipe olha primeiro: quantos casos
 * abertos, quantos com afastamento e quantos dias a operação perdeu. É a mesma
 * conta que vai alimentar a pirâmide.
 */
export function SegAcidentesManager({
  rows, pessoas, locais, areas, causas, ehProprietario, itemPrograma,
  unidades, setores, subsetores, solicitantePadrao,
}: {
  rows: AcidenteRow[];
  pessoas: Person[];
  locais: { id: string; name: string; active: boolean }[];
  areas: { id: string; name: string; localId: string | null; active: boolean }[];
  causas: { id: string; name: string; active: boolean }[];
  /** excluir acidente e do proprietario: e registro legal, nao fila de trabalho */
  ehProprietario: boolean;
  /** item do Programa ao qual a ação de tratamento é amarrada (1.1) */
  itemPrograma: { item: string; bloco: string; secao: string | null; pilar: string | null } | null;
  /** recorte da AÇÃO de tratamento, editável na hora de abrir */
  unidades: { id: string; name: string }[];
  setores: { id: string; name: string }[];
  subsetores: { id: string; name: string; departmentId: string }[];
  solicitantePadrao: string;
}) {
  const [form, setForm] = useState<{ open: boolean; editando: AcidenteRow | null }>({ open: false, editando: null });
  const [aberto, setAberto] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [classe, setClasse] = useState("");
  const [status, setStatus] = useState("");
  const [tipo, setTipo] = useState("");
  const [retorno, setRetorno] = useState("");
  // Período (LUIZ, 08/12/2026): abre no ano atual; "ano:AAAA", "tudo" ou "personalizado"
  const anoAtual = hojeYmd().slice(0, 4);
  const [periodo, setPeriodo] = useState(`ano:${anoAtual}`);
  const [de, setDe] = useState(`${anoAtual}-01-01`);
  const [ate, setAte] = useState(`${anoAtual}-12-31`);
  const [acao, setAcao] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
  // url assinada por foto do caso aberto; o bucket e privado, entao a
  // miniatura tambem depende de assinatura (10 minutos, como o resto)
  const [fotos, setFotos] = useState<Record<string, string>>({});
  const [pendente, iniciar] = useTransition();
  const inputAnexo = useRef<HTMLInputElement>(null);
  const router = useRouter();

  const nomeLocal = useMemo(() => new Map(locais.map((l) => [l.id, l.name])), [locais]);
  const nomeArea = useMemo(() => new Map(areas.map((a) => [a.id, a.name])), [areas]);
  const nomeCausa = useMemo(() => new Map(causas.map((c) => [c.id, c.name])), [causas]);

  // os anos com acidente, mais o atual, do mais recente ao mais antigo
  const anos = useMemo(
    () => [...new Set([anoAtual, ...rows.map((r) => r.occurredOn.slice(0, 4))])].sort((a, b) => b.localeCompare(a)),
    [rows, anoAtual],
  );
  const noPeriodo = useMemo(() => {
    if (periodo === "tudo") return rows;
    if (periodo === "personalizado") return rows.filter((r) => (!de || r.occurredOn >= de) && (!ate || r.occurredOn <= ate));
    const ano = periodo.slice(4);
    return rows.filter((r) => r.occurredOn.startsWith(ano));
  }, [rows, periodo, de, ate]);
  const rotuloDoPeriodo = periodo === "tudo" ? "em todo o período"
    : periodo === "personalizado" ? "no período escolhido"
    : `em ${periodo.slice(4)}`;

  const lista = useMemo(() => {
    const q = normalizar(busca.trim());
    return noPeriodo.filter((r) => {
      if (classe && r.classe !== classe) return false;
      if (tipo && r.tipo !== tipo) return false;
      if (status && r.status !== status) return false;
      if (!q) return true;
      return [r.pessoa, r.descricao, r.setor, r.parteCorpo, r.agenteCausador, r.catNumero]
        .some((v) => v && normalizar(v).includes(q));
    });
  }, [noPeriodo, busca, classe, tipo, status]);

  // os cartões contam o período escolhido (os demais filtros só afinam a lista)
  const numeros = useMemo(() => ({
    total: noPeriodo.length,
    abertos: noPeriodo.filter((r) => r.status === "aberto").length,
    comAfastamento: noPeriodo.filter((r) => r.classe === "lti").length,
    // LTI ainda sem os dias anotados: o "dias perdidos" fica incompleto e o cartão diz
    ltiSemDias: noPeriodo.filter((r) => r.classe === "lti" && r.diasAfastamento == null).length,
    diasPerdidos: noPeriodo.reduce((s, r) => s + (r.diasAfastamento ?? 0), 0),
    sif: noPeriodo.filter((r) => r.classe === "sif").length,
    comPerdas: noPeriodo.filter((r) => r.houvePerdas).length,
    perdasValor: noPeriodo.reduce((s, r) => s + (r.perdasValor ?? 0), 0),
    // quantos já se sabe que quebraram algo mas ninguém precificou ainda: sem
    // isto o total parece completo quando não é
    perdasSemValor: noPeriodo.filter((r) => r.houvePerdas && r.perdasValor == null).length,
  }), [noPeriodo]);

  const detalhe = aberto ? rows.find((r) => r.id === aberto) ?? null : null;

  // as fotos do caso aberto, separadas dos documentos pelo tipo do arquivo
  const anexosFoto = detalhe?.anexos.filter((a) => (a.mime ?? "").startsWith("image/")) ?? [];
  const anexosDoc = detalhe?.anexos.filter((a) => !(a.mime ?? "").startsWith("image/")) ?? [];

  /**
   * Busca as URLs assinadas das fotos de um caso.
   *
   * Chamada nos EVENTOS que mudam o conjunto (abrir o caso, anexar, remover), e
   * não num efeito: o bucket é privado, a assinatura é trabalho de rede, e
   * pendurá-la na renderização faria a tela buscar de novo a cada re-render.
   */
  const carregarFotos = (acidenteId: string) => {
    void urlsDasFotosDoAcidente(acidenteId).then((lista) => {
      setFotos(Object.fromEntries(lista.map((f) => [f.id, f.url])));
    });
  };
  const pendentesDoCaso = detalhe?.acoes.filter((a) => !a.concluida).length ?? 0;

  const encerrar = () => {
    if (!detalhe) return;
    iniciar(async () => {
      const r = await encerrarAcidente(detalhe.id, retorno || null);
      if (r.error) { toast.error(r.error); return; }
      // a data fica: reabrir o caso não desfaz o retorno que já aconteceu, e
      // limpar o campo faria o próximo encerramento pedir a data de novo
      toast.success(r.message ?? "Acidente encerrado.");
    });
  };

  /**
   * Excluir não é mais um sim/não: acidente é registro legal, e o motivo é o que
   * responde, meses depois, por que ele não está mais na base. O texto vai junto
   * com a linha apagada para os Logs do sistema.
   */
  const confirmarExclusao = (motivo: string) => {
    if (!detalhe) return;
    iniciar(async () => {
      const r = await excluirAcidente(detalhe.id, motivo);
      if (r.error) { toast.error(r.error); return; }
      toast.success(r.message ?? "Acidente excluído.");
      setExcluindo(false);
      setAberto(null);
    });
  };

  const reabrir = () => {
    if (!detalhe) return;
    iniciar(async () => {
      const r = await reabrirAcidente(detalhe.id);
      if (r.error) { toast.error(r.error); return; }
      toast.success(r.message ?? "Acidente reaberto.");
      setRetorno(detalhe.retornoEm ?? "");
    });
  };

  /**
   * Anexa vários de uma vez.
   *
   * Cena de acidente rende uma sequência de fotos, e mandar uma por uma era o
   * caminho para o registro ficar com a primeira e nenhuma das outras. O envio é
   * em série, não em paralelo: o bucket é o mesmo e o retorno importa menos que
   * saber, ao final, quantas entraram e quantas foram recusadas.
   */
  const anexar = (files: FileList | null) => {
    const lista = Array.from(files ?? []);
    if (lista.length === 0 || !detalhe) return;
    iniciar(async () => {
      let enviados = 0;
      const falhas: string[] = [];
      for (const file of lista) {
        const fd = new FormData();
        fd.set("id", detalhe.id);
        const naoFoi = await juntarArquivos(fd, [{ campo: "file", arquivos: [file] }]);
        const r = naoFoi ? { error: naoFoi } : await anexarAoAcidente(fd);
        if (r.error) falhas.push(`${file.name}: ${r.error}`);
        else enviados += 1;
      }
      if (enviados > 0) {
        toast.success(enviados === 1 ? "Arquivo anexado." : `${enviados} arquivos anexados.`);
      }
      // uma recusa não pode passar despercebida no meio de um lote que "deu certo"
      if (falhas.length > 0) toast.error(falhas[0]);
      if (inputAnexo.current) inputAnexo.current.value = "";
      carregarFotos(detalhe.id);
      router.refresh();
    });
  };

  const abrirAnexo = (anexoId: string) => {
    iniciar(async () => {
      const url = await urlAnexoAcidente(anexoId);
      if (!url) { toast.error("Não foi possível abrir o documento."); return; }
      window.open(url, "_blank", "noopener");
    });
  };

  const excluirAnexo = async (anexo: AnexoRow) => {
    const ok = await confirmDialog({
      title: "Remover documento",
      tone: "danger",
      confirmLabel: "Remover",
      message: `Remover "${anexo.nome}" deste acidente?`,
    });
    if (!ok) return;
    iniciar(async () => {
      const r = await removerAnexoAcidente(anexo.id);
      if (r.error) toast.error(r.error);
    });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.1rem" }}>
      {/* O cabeçalho mora aqui, e não na página, porque os botões dependem do
          estado desta tela (o filtro que a exportação usa, o formulário que o
          botão abre). Na linha dos filtros eles quebravam para baixo e
          abriam um vão entre os cartões e a tabela. */}
      <PageHeader
        title="Acidentes"
        subtitle="Registro dos acidentes de trabalho, com o que a empresa precisa e o que a lei pede."
        action={(
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <ExportButton
              filename="acidentes.xlsx"
              sheetName="Acidentes"
              headers={[
                "Data", "Hora", "Classificação", "Tipo", "Colaborador", "Matrícula", "Setor", "Função", "Gestor",
                "Unidade", "Local", "Área", "Parte do corpo", "Agente causador", "Natureza da lesão",
                "CAT", "CAT emitida em", "CID", "Dias de afastamento", "Retorno", "Situação", "Descrição",
                "Houve perdas", "Perdas (descrição)", "Perdas (R$)",
                "Lançado em", "Lançado por",
              ]}
              rows={lista.map((r) => [
                dataBr(r.occurredOn), r.occurredAt?.slice(0, 5) ?? "", SEG_ACIDENTE_CLASS[r.classe],
                SEG_ACIDENTE_TIPO[r.tipo],
                r.pessoa ?? "", r.matricula ?? "", r.setor ?? "", r.funcao ?? "", r.gestor ?? "",
                r.unidade ?? "", (r.localId && nomeLocal.get(r.localId)) || "", (r.areaId && nomeArea.get(r.areaId)) || "",
                r.parteCorpo ?? "", r.agenteCausador ?? "", r.naturezaLesao ?? "",
                r.catNumero ?? "", dataBr(r.catEmitidaEm), r.cidCode ?? "",
                r.diasAfastamento ?? "", dataBr(r.retornoEm), SEG_ACIDENTE_STATUS[r.status], r.descricao,
                r.houvePerdas ? "Sim" : "Não", r.perdasDescricao ?? "", r.perdasValor ?? "",
                dataHoraBr(r.criadoEm), r.criadoPor ?? "",
              ])}
            />
            <button type="button" className="btn btn-primary" onClick={() => setForm({ open: true, editando: null })}>
              <Plus size={15} /> Registrar acidente
            </button>
          </div>
        )}
      />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "0.8rem" }}>
        <StatCard label="Acidentes registrados" value={numeros.total} hint={rotuloDoPeriodo} />
        <StatCard label="Em apuração" value={numeros.abertos} tone="amber" />
        <StatCard label="Com afastamento" value={numeros.comAfastamento} tone="red" hint="LTI" />
        <StatCard
          label="Dias perdidos" value={numeros.diasPerdidos} tone="red"
          hint={numeros.ltiSemDias > 0 ? `${numeros.ltiSemDias} LTI com dias a confirmar` : undefined}
        />
        <StatCard label="Graves ou fatais" value={numeros.sif} tone="dark" hint="SIF" />
        {numeros.comPerdas > 0 && (
          <StatCard
            label="Perdas materiais"
            value={formatValorComUnidade(numeros.perdasValor, "R$")}
            tone="amber"
            hint={
              numeros.perdasSemValor > 0
                ? `${numeros.comPerdas} acidente(s), ${numeros.perdasSemValor} sem valor apurado`
                : `em ${numeros.comPerdas} acidente(s)`
            }
          />
        )}
      </div>

      <div style={{ display: "flex", gap: "0.6rem", alignItems: "center", flexWrap: "wrap" }}>
        <select
          className="select" value={periodo} aria-label="Período"
          onChange={(e) => setPeriodo(e.target.value)} style={{ maxWidth: 190 }}
        >
          {anos.map((a) => <option key={a} value={`ano:${a}`}>{a === anoAtual ? `Este ano (${a})` : a}</option>)}
          <option value="tudo">Todo o período</option>
          <option value="personalizado">Personalizado</option>
        </select>
        {periodo === "personalizado" && (
          <>
            <input className="input" type="date" aria-label="De" value={de} max={ate || undefined} onChange={(e) => setDe(e.target.value)} style={{ maxWidth: 160 }} />
            <span className="soft" style={{ fontSize: "0.82rem" }}>até</span>
            <input className="input" type="date" aria-label="Até" value={ate} min={de || undefined} onChange={(e) => setAte(e.target.value)} style={{ maxWidth: 160 }} />
          </>
        )}
        <input
          className="input" placeholder="Buscar por pessoa, descrição, setor, CAT…"
          value={busca} onChange={(e) => setBusca(e.target.value)} style={{ maxWidth: 320 }}
        />
        <select className="select" value={classe} onChange={(e) => setClasse(e.target.value)} style={{ maxWidth: 220 }}>
          <option value="">Todas as classificações</option>
          {(Object.keys(SEG_ACIDENTE_CLASS) as Enums<"seg_acidente_class">[]).map((c) => (
            <option key={c} value={c}>{SEG_ACIDENTE_CLASS_LONGO[c]}</option>
          ))}
        </select>
        <select className="select" value={tipo} onChange={(e) => setTipo(e.target.value)} style={{ maxWidth: 170 }}>
          <option value="">Típicos e de trajeto</option>
          {(Object.keys(SEG_ACIDENTE_TIPO) as Enums<"seg_acidente_tipo">[]).map((t) => (
            <option key={t} value={t}>{SEG_ACIDENTE_TIPO[t]}</option>
          ))}
        </select>
        <select className="select" value={status} onChange={(e) => setStatus(e.target.value)} style={{ maxWidth: 170 }}>
          <option value="">Todos os status</option>
          {(Object.keys(SEG_ACIDENTE_STATUS) as Enums<"seg_acidente_status">[]).map((s) => (
            <option key={s} value={s}>{SEG_ACIDENTE_STATUS[s]}</option>
          ))}
        </select>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          title="Nenhum acidente registrado"
          description="Que continue assim. Quando houver, registre aqui com CAT, CID e afastamento: é este cadastro que sustenta a pirâmide e o histórico legal."
        />
      ) : lista.length === 0 ? (
        <p className="soft" style={{ fontSize: "0.85rem", margin: 0 }}>Nenhum acidente com esses filtros.</p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th style={{ width: 100 }}>Data</th>
              <th style={{ width: 80 }}>Classe</th>
              <th style={{ width: 100 }}>Tipo</th>
              <th>Colaborador</th>
              <th style={{ width: 130 }}>Setor</th>
              <th style={{ width: 160 }}>Função</th>
              <th style={{ width: 120 }}>Local</th>
              <th style={{ width: 110 }}>Área</th>
              <th style={{ width: 110 }}>Afastamento</th>
              <th style={{ width: 130 }}>Situação</th>
            </tr>
          </thead>
          <tbody>
            {lista.map((r) => (
              <tr key={r.id} onClick={() => { setAberto(r.id); setRetorno(r.retornoEm ?? ""); setFotos({}); carregarFotos(r.id); }} style={{ cursor: "pointer" }} title="Abrir o caso">
                <td>{dataBr(r.occurredOn)}</td>
                <td>
                  {/* taxonomia fala baixo: a cor da severidade vira ponto */}
                  <Badge variant="quiet" tone={SEG_ACIDENTE_CLASS_TONE[r.classe]}>{SEG_ACIDENTE_CLASS[r.classe]}</Badge>
                </td>
                <td>
                  <Badge variant="quiet" tone={SEG_ACIDENTE_TIPO_TONE[r.tipo]}>{SEG_ACIDENTE_TIPO[r.tipo]}</Badge>
                </td>
                <td style={{ fontWeight: 600 }}>{shortName(r.pessoa)}</td>
                <td className="muted" style={{ fontSize: "0.82rem" }}>{r.setor ?? "—"}</td>
                <td className="muted" style={{ fontSize: "0.82rem" }}>{r.funcao ?? "—"}</td>
                <td className="muted" style={{ fontSize: "0.82rem" }}>
                  {(r.localId && nomeLocal.get(r.localId)) || "—"}
                </td>
                <td className="muted" style={{ fontSize: "0.82rem" }}>
                  {(r.areaId && nomeArea.get(r.areaId)) || "—"}
                </td>
                <td className="muted" style={{ fontSize: "0.82rem" }}>
                  {r.diasAfastamento ? `${r.diasAfastamento} dia${r.diasAfastamento > 1 ? "s" : ""}` : r.classe === "lti" ? "A confirmar" : "—"}
                </td>
                <td><Badge tone={SEG_ACIDENTE_STATUS_TONE[r.status]}>{SEG_ACIDENTE_STATUS[r.status]}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {detalhe && (
        <DetailModal
          open onClose={() => setAberto(null)} width="lg"
          title={`${shortName(detalhe.pessoa)} · ${dataBr(detalhe.occurredOn)}`}
          badges={
            <>
              {/* um acento só: o status. Classe e tipo são taxonomia e falam
                  baixo, com a cor reduzida ao ponto (DESIGN.md) */}
              <Badge tone={SEG_ACIDENTE_STATUS_TONE[detalhe.status]}>{SEG_ACIDENTE_STATUS[detalhe.status]}</Badge>
              <Badge variant="quiet" tone={SEG_ACIDENTE_CLASS_TONE[detalhe.classe]}>{SEG_ACIDENTE_CLASS_LONGO[detalhe.classe]}</Badge>
              <Badge variant="quiet" tone={SEG_ACIDENTE_TIPO_TONE[detalhe.tipo]}>{SEG_ACIDENTE_TIPO[detalhe.tipo]}</Badge>
            </>
          }
          footer={
            <>
              <div style={{ display: "flex", gap: "0.5rem" }}>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setForm({ open: true, editando: detalhe })}>
                  <Pencil size={14} /> Editar
                </button>
                {detalhe.status === "encerrado" && (
                  <button type="button" className="btn btn-ghost btn-sm" disabled={pendente} onClick={reabrir}>
                    <RotateCcw size={14} /> Reabrir
                  </button>
                )}
                {ehProprietario && (
                  <button
                    type="button" className="btn btn-ghost btn-sm" disabled={pendente}
                    style={{ color: "var(--mh-danger)" }} onClick={() => setExcluindo(true)}
                  >
                    <Trash2 size={14} /> Excluir
                  </button>
                )}
              </div>
              <button type="button" className="btn btn-ghost" onClick={() => setAberto(null)}>Fechar</button>
            </>
          }
        >
          <p style={{ margin: 0, fontSize: "0.9rem", whiteSpace: "pre-wrap" }}>{detalhe.descricao}</p>
          {/* com data retroativa liberada, a data do fato não conta a história
              toda: esta linha diz quando o caso entrou no sistema e por quem */}
          <p className="soft" style={{ fontSize: "0.75rem", margin: "-0.4rem 0 0" }}>
            Lançado no sistema em {dataHoraBr(detalhe.criadoEm)}
            {detalhe.criadoPor ? ` por ${shortName(detalhe.criadoPor)}` : ""}.
          </p>

          <DetailSection title="Vínculo">
            <FieldGrid>
              <Field label="Setor">{detalhe.setor}</Field>
              <Field label="Função">{detalhe.funcao}</Field>
              <Field label="Gestor">{detalhe.gestor ? shortName(detalhe.gestor) : null}</Field>
              <Field label="Unidade">{detalhe.unidade}</Field>
            </FieldGrid>
          </DetailSection>

          <DetailSection title="O ocorrido">
            <FieldGrid>
              <Field label="Hora e turno">{[detalhe.occurredAt?.slice(0, 5), detalhe.turno].filter(Boolean).join(" · ")}</Field>
              <Field label="Local">{detalhe.localId ? nomeLocal.get(detalhe.localId) : null}</Field>
              <Field label="Área">{detalhe.areaId ? nomeArea.get(detalhe.areaId) : null}</Field>
              <Field label="Parte do corpo">{detalhe.parteCorpo}</Field>
              <Field label="Agente causador">{detalhe.agenteCausador}</Field>
              <Field label="Natureza da lesão">{detalhe.naturezaLesao}</Field>
              <Field label="Potencial de SIF">{detalhe.potencialSif ? SEG_POTENCIAL_SIF[detalhe.potencialSif] : "Não houve"}</Field>
              <Field label="Encaminhado ao hospital">{detalhe.encaminhadoHospital == null ? null : detalhe.encaminhadoHospital ? "Sim" : "Não"}</Field>
              <Field label="Veículo">
                {detalhe.comVeiculo
                  ? [detalhe.veiculo || "Sim", detalhe.direcaoDefensiva == null ? null : detalhe.direcaoDefensiva ? "com direção defensiva" : "sem direção defensiva"].filter(Boolean).join(", ")
                  : "Não envolveu"}
              </Field>
              {detalhe.testemunhas && (
                <div style={{ gridColumn: "1 / -1" }}>
                  <Field label="Testemunhas">{detalhe.testemunhas}</Field>
                </div>
              )}
            </FieldGrid>
          </DetailSection>

          <DetailSection title="Registro legal e apuração">
            <FieldGrid>
              <Field label="CAT">{detalhe.catNumero ? `${detalhe.catNumero} · ${dataBr(detalhe.catEmitidaEm)}` : null}</Field>
              <Field label="CID-10">{detalhe.cidCode ? `${detalhe.cidCode} ${detalhe.cidDescricao ?? ""}` : null}</Field>
              <Field label="Causa-raiz">{(detalhe.causaId && nomeCausa.get(detalhe.causaId)) || "Não apontada"}</Field>
              <Field label="Afastamento">
                {detalhe.diasAfastamento
                  ? `${detalhe.diasAfastamento} dias, retorno ${dataBr(detalhe.retornoEm)}`
                  : detalhe.classe === "lti" ? "Dias a confirmar" : null}
              </Field>
              {detalhe.analiseCausa && (
                <div style={{ gridColumn: "1 / -1" }}>
                  <Field label="Análise da causa">
                    <span style={{ whiteSpace: "pre-wrap" }}>{detalhe.analiseCausa}</span>
                  </Field>
                </div>
              )}
            </FieldGrid>
          </DetailSection>

          {detalhe.houvePerdas && (
            <DetailSection title="Perdas materiais">
              <FieldGrid min={200}>
                <Field label="Valor apurado">
                  {detalhe.perdasValor != null
                    ? formatValorComUnidade(detalhe.perdasValor, "R$")
                    : "Ainda não apurado"}
                </Field>
                <div style={{ gridColumn: "1 / -1" }}>
                  <Field label="O que foi perdido ou danificado">
                    <span style={{ whiteSpace: "pre-wrap" }}>{detalhe.perdasDescricao}</span>
                  </Field>
                </div>
              </FieldGrid>
            </DetailSection>
          )}

          <DetailSection title="Ações de tratamento">
            {detalhe.acoes.length === 0 ? (
              <p className="soft" style={{ fontSize: "0.8rem", margin: "0 0 0.5rem" }}>
                Nenhuma ação aberta. O que a empresa vai mudar para não repetir vira ação aqui,
                com responsável e prazo.
              </p>
            ) : (
              <ul style={{ margin: "0 0 0.5rem", padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: "0.35rem" }}>
                {detalhe.acoes.map((a) => (
                  <li key={a.id} style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", fontSize: "0.82rem" }}>
                    {/* a ação mora no módulo de Ações: aqui vai o ponteiro,
                        não uma segunda cópia do acompanhamento */}
                    <Link href={`/acoes?q=%23${a.codigo}&minhas=todas&st=todos`} className="btn btn-ghost btn-sm">
                      <ExternalLink size={13} /> Ação #{a.codigo}
                    </Link>
                    <Badge tone={a.concluida ? "green" : "amber"}>
                      {a.concluida ? "Concluída" : `${a.pendentes} demanda${a.pendentes === 1 ? "" : "s"} em aberto`}
                    </Badge>
                    {a.prazo && <span className="soft">prazo {dataBr(a.prazo)}</span>}
                  </li>
                ))}
              </ul>
            )}
            <button type="button" className="btn btn-ghost btn-sm" disabled={pendente} onClick={() => setAcao(true)}>
              <ListChecks size={14} /> Criar ação de tratamento
            </button>
          </DetailSection>

          {/* Fotos e documentos vivem na mesma tabela e no mesmo bucket, mas
              olhar para eles é diferente: foto de cena se entende de relance, e
              nome de arquivo não mostra nada. Daí a galeria separada da lista. */}
          <DetailSection title="Fotos">
            {anexosFoto.length === 0 ? (
              <p className="soft" style={{ fontSize: "0.8rem", margin: 0 }}>Nenhuma foto anexada.</p>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(108px, 1fr))", gap: "0.5rem" }}>
                {anexosFoto.map((x) => (
                  <div key={x.id} style={{ position: "relative" }}>
                    <button
                      type="button"
                      title={`Abrir ${x.nome}`}
                      onClick={() => abrirAnexo(x.id)}
                      style={{
                        display: "block", width: "100%", aspectRatio: "1 / 1", padding: 0,
                        border: "1px solid var(--border)", borderRadius: 8, overflow: "hidden",
                        background: "var(--surface-2)", cursor: "pointer",
                      }}
                    >
                      {fotos[x.id] ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={fotos[x.id]} alt={x.nome}
                          style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                        />
                      ) : (
                        <span className="soft" style={{ fontSize: "0.7rem" }}>carregando…</span>
                      )}
                    </button>
                    <button
                      type="button" className="icon-btn icon-btn-danger" title="Remover foto"
                      disabled={pendente} onClick={() => excluirAnexo(x)}
                      style={{
                        position: "absolute", top: 4, right: 4,
                        background: "var(--mh-surface-1)", borderRadius: 6,
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <button
              type="button" className="btn btn-ghost btn-sm" style={{ marginTop: "0.5rem" }}
              disabled={pendente} onClick={() => inputAnexo.current?.click()}
            >
              <ImagePlus size={14} /> Adicionar fotos
            </button>
          </DetailSection>

          <DetailSection title="Documentos">
            {anexosDoc.length === 0 ? (
              <p className="soft" style={{ fontSize: "0.8rem", margin: 0 }}>Nenhum documento anexado.</p>
            ) : (
              <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: "0.35rem" }}>
                {anexosDoc.map((x) => (
                  <li key={x.id} style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                    <button
                      type="button" className="btn btn-ghost btn-sm" disabled={pendente}
                      onClick={() => abrirAnexo(x.id)} style={{ flex: 1, justifyContent: "flex-start" }}
                    >
                      <Paperclip size={14} /> {x.nome}
                    </button>
                    <button type="button" className="icon-btn icon-btn-danger" title="Remover" disabled={pendente} onClick={() => excluirAnexo(x)}>
                      <Trash2 size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <button
              type="button" className="btn btn-ghost btn-sm" style={{ marginTop: "0.5rem" }}
              disabled={pendente} onClick={() => inputAnexo.current?.click()}
            >
              <Paperclip size={14} /> Anexar CAT ou laudo
            </button>
          </DetailSection>

          {detalhe.status === "aberto" && (
            <DetailSection title="Retorno ao trabalho">
              <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
                <input className="input" type="date" value={retorno} onChange={(e) => setRetorno(e.target.value)} style={{ maxWidth: 180 }} />
                <button type="button" className="btn btn-primary btn-sm" disabled={pendente} onClick={encerrar}>
                  Encerrar caso
                </button>
                {detalhe.classe === "lti" && (
                  <span className="soft" style={{ fontSize: "0.75rem" }}>
                    Acidente com afastamento só encerra com a data de retorno.
                  </span>
                )}
                {/* encerrar o caso é sobre o retorno ao trabalho; a ação
                    corretiva pode levar meses e não trava o encerramento */}
                {pendentesDoCaso > 0 && (
                  <span className="soft" style={{ fontSize: "0.75rem" }}>
                    {pendentesDoCaso === 1 ? "Há 1 ação de tratamento em aberto" : `Há ${pendentesDoCaso} ações de tratamento em aberto`}.
                    O caso encerra assim mesmo, e ela continua sendo cobrada em Ações.
                  </span>
                )}
              </div>
            </DetailSection>
          )}
        </DetailModal>
      )}

      {detalhe && (
        <SegAcaoDialog
          open={acao} onClose={() => setAcao(false)}
          alvo={{ tipo: "acidente", id: detalhe.id }}
          problema={`${SEG_ACIDENTE_CLASS_LONGO[detalhe.classe]} em ${dataBr(detalhe.occurredOn)}: ${detalhe.descricao}`}
          // o gestor da época do acidentado é quem tem alçada para corrigir
          sugestaoResponsaveis={detalhe.gestorId ? [detalhe.gestorId] : []}
          pessoas={pessoas}
          unitId={detalhe.unitId}
          departmentId={detalhe.setorId}
          subdepartmentId={detalhe.subsetorId}
          itemPrograma={itemPrograma}
          unidades={unidades}
          setores={setores}
          subsetores={subsetores}
          solicitantePadrao={solicitantePadrao}
        />
      )}

      {/* montado só quando abre, com `key` por registro: cada abertura começa
          limpa, sem efeito de reset e sem rascunho do acidente anterior */}
      {form.open && (
        <SegAcidenteDialog
          key={form.editando?.id ?? "novo"}
          onClose={() => setForm({ open: false, editando: null })}
          editando={form.editando} pessoas={pessoas} locais={locais} areas={areas} causas={causas}
        />
      )}

      {excluindo && detalhe && (
        <ExclusaoDialog
          pessoa={shortName(detalhe.pessoa)}
          data={dataBr(detalhe.occurredOn)}
          salvando={pendente}
          onConfirmar={confirmarExclusao}
          onFechar={() => setExcluindo(false)}
        />
      )}

      <input
        ref={inputAnexo} type="file" multiple style={{ display: "none" }}
        onChange={(e) => anexar(e.target.files)}
      />
    </div>
  );
}

/**
 * A justificativa da exclusão.
 *
 * Fecha por X ou Cancelar, nunca por clique no fundo: quem chegou até aqui está
 * apagando registro legal, e perder o texto por um clique fora seria pior que o
 * incômodo de fechar à mão.
 */
function ExclusaoDialog({
  pessoa, data, salvando, onConfirmar, onFechar,
}: {
  pessoa: string;
  data: string;
  salvando: boolean;
  onConfirmar: (motivo: string) => void;
  onFechar: () => void;
}) {
  const [motivo, setMotivo] = useState("");
  const curto = motivo.trim().length < 10;

  return (
    <div
      style={{
        position: "fixed", inset: 0, background: "rgba(3, 6, 14, 0.6)",
        backdropFilter: "blur(4px)", WebkitBackdropFilter: "blur(4px)",
        display: "flex", alignItems: "flex-start", justifyContent: "center",
        padding: "8vh 1rem", zIndex: 70, overflowY: "auto",
      }}
    >
      <div className="card" style={{ width: "100%", maxWidth: 520, boxShadow: "var(--mh-shadow-e3)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "1rem 1.25rem", borderBottom: "1px solid var(--border)" }}>
          <h2 style={{ fontSize: "1rem", fontWeight: 700, margin: 0 }}>Excluir o acidente</h2>
          <button
            type="button" onClick={onFechar} className="muted" aria-label="Fechar"
            style={{ background: "none", border: "none", fontSize: "1.3rem", cursor: "pointer", lineHeight: 1 }}
          >
            ×
          </button>
        </div>

        <div style={{ padding: "1.15rem 1.25rem", display: "flex", flexDirection: "column", gap: "0.85rem" }}>
          <p className="soft" style={{ fontSize: "0.82rem", margin: 0, lineHeight: 1.55 }}>
            O registro de <strong>{pessoa}</strong> em {data} sai da base, junto com os
            documentos anexados. A pirâmide e os dias perdidos são recalculados.
            O motivo abaixo fica guardado nos Logs do sistema com o que foi apagado.
          </p>

          <div>
            <label className="label" htmlFor="motivo_exclusao">
              Motivo da exclusão <span style={{ color: "var(--mh-danger)" }}>*</span>
            </label>
            <textarea
              id="motivo_exclusao"
              className="input"
              rows={3}
              value={motivo}
              autoFocus
              placeholder="Ex.: lançamento em duplicidade do acidente do dia 12, registrado duas vezes."
              onChange={(e) => setMotivo(e.target.value)}
            />
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.6rem", padding: "1rem 1.25rem", borderTop: "1px solid var(--border)" }}>
          <button type="button" className="btn btn-ghost" onClick={onFechar}>Cancelar</button>
          <button
            type="button"
            className="btn btn-primary"
            style={{ background: "var(--mh-danger)", borderColor: "var(--mh-danger)" }}
            disabled={salvando || curto}
            onClick={() => onConfirmar(motivo)}
          >
            {salvando ? "Excluindo…" : "Excluir"}
          </button>
        </div>
      </div>
    </div>
  );
}
