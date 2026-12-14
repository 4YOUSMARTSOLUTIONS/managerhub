"use client";

/**
 * Transferir ações em lote (LUIZ, 14/12/2026): administrador e proprietário
 * passam de uma pessoa para outra o que está aberto, como responsável, como
 * solicitante ou os dois. Nasceu do desligamento, em que o gestor imediato
 * assume sozinho, para os casos que sobram: troca de função, férias longas e
 * quem saiu sem gestor.
 *
 * As travas e os avisos estão no banco (`acoes_transferir`). Quem recebe ganha
 * um aviso só, com a lista, e cada ação registra a troca na linha do tempo.
 */

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { DetailModal } from "@/components/ui/DetailModal";
import { confirmDialog } from "@/components/ui/confirm";
import { formatDate, isOverdue, shortName } from "@/lib/format";
import {
  acoesParaTransferir, pessoasParaTransferir, transferirAcoes,
  type AcaoParaTransferir, type AcoesParaTransferir, type PessoaParaTransferir,
} from "@/lib/actions/acoes-transferir";
import { SearchSelect } from "./SearchSelect";

type Papel = "responsavel" | "solicitante";
const TITULO: Record<Papel, string> = { responsavel: "Como responsável", solicitante: "Como solicitante" };
const OUTRO: Record<Papel, string> = { responsavel: "Solicitante", solicitante: "Responsável" };

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const rotulo = (p: PessoaParaTransferir) =>
  `${p.matricula ? `${p.matricula} · ` : ""}${p.nome}${p.ativo ? "" : " (saiu da empresa)"}`;
/** "6 como responsável e 1 como solicitante" */
const partes = (resp: number, sol: number) =>
  [resp > 0 && `${resp} como responsável`, sol > 0 && `${sol} como solicitante`].filter(Boolean).join(" e ");

export function AcoesTransferirDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [pessoas, setPessoas] = useState<PessoaParaTransferir[] | null>(null);
  const [de, setDe] = useState("");
  const [para, setPara] = useState("");
  const [lista, setLista] = useState<AcoesParaTransferir | null>(null);
  const [marcadas, setMarcadas] = useState<Record<Papel, Set<string>>>({ responsavel: new Set(), solicitante: new Set() });
  const [busca, setBusca] = useState("");
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState("");
  const [pendente, iniciar] = useTransition();
  /** a pessoa cuja lista foi pedida por último */
  const pedido = useRef("");

  useEffect(() => {
    let vivo = true;
    pessoasParaTransferir().then((r) => {
      if (!vivo) return;
      if (r.error) setErro(r.error);
      setPessoas(r.pessoas ?? []);
    });
    return () => { vivo = false; };
  }, []);

  const origem = pessoas?.find((p) => p.id === de);
  const destino = pessoas?.find((p) => p.id === para);
  // quem saiu vem primeiro: é por quem mais se procura aqui
  const opcoesDe = useMemo(() => (pessoas ?? [])
    .filter((p) => p.responsavel + p.solicitante > 0)
    .sort((a, b) => Number(a.ativo) - Number(b.ativo) || a.nome.localeCompare(b.nome, "pt-BR"))
    .map((p) => ({ id: p.id, name: rotulo(p) })), [pessoas]);
  const opcoesPara = useMemo(() => (pessoas ?? [])
    .filter((p) => p.ativo && p.id !== de).map((p) => ({ id: p.id, name: rotulo(p) })), [pessoas, de]);

  const escolherDe = (id: string) => {
    const p = pessoas?.find((x) => x.id === id);
    setDe(id);
    // só de quem saiu o gestor já vem preenchido: nos demais, é quem administra que sabe
    setPara(p && !p.ativo && p.gestor ? p.gestor : para === id ? "" : para);
    setErro(""); setBusca(""); setLista(null);
    pedido.current = id;
    if (!id) return;
    acoesParaTransferir(id).then((r) => {
      // a pessoa foi trocada enquanto a lista vinha: a resposta velha não entra
      if (pedido.current !== id) return;
      if (r.error) setErro(r.error);
      const l = r.lista ?? { responsavel: [], solicitante: [] };
      setLista(l);
      setMarcadas({ responsavel: new Set(l.responsavel.map((a) => a.id)), solicitante: new Set(l.solicitante.map((a) => a.id)) });
    });
  };

  const termo = norm(busca.trim());
  const visiveis = (papel: Papel) => (lista?.[papel] ?? [])
    .filter((a) => !termo || norm(`${a.numero} ${a.titulo} ${a.outro ?? ""}`).includes(termo));
  const alternar = (papel: Papel, ids: string[], marcar: boolean) => setMarcadas((m) => {
    const s = new Set(m[papel]);
    for (const id of ids) { if (marcar) s.add(id); else s.delete(id); }
    return { ...m, [papel]: s };
  });

  const nResp = marcadas.responsavel.size;
  const nSol = marcadas.solicitante.size;
  const total = lista ? nResp + nSol : 0;
  const muitas = (lista?.responsavel.length ?? 0) + (lista?.solicitante.length ?? 0) > 8;

  const transferir = async () => {
    setErro("");
    if (!origem) { setErro("Escolha de quem são as ações."); return; }
    if (!destino) { setErro("Escolha quem vai assumir."); return; }
    if (total === 0) { setErro("Marque ao menos uma ação."); return; }
    const ok = await confirmDialog({
      title: "Transferir ações",
      tone: "primary",
      confirmLabel: "Transferir",
      message: `${destino.nome} assume ${partes(nResp, nSol)}, no lugar de ${origem.nome}, e recebe um aviso com a lista.`,
    });
    if (!ok) return;
    iniciar(async () => {
      const r = await transferirAcoes({
        de, para, motivo,
        demandas: [...marcadas.responsavel], acoes: [...marcadas.solicitante],
      });
      if (r.error) { setErro(r.error); return; }
      const feitas = (r.responsavel ?? 0) + (r.solicitante ?? 0);
      if (feitas === 0) { setErro("Nenhuma ação foi transferida: a lista mudou. Escolha a pessoa de novo."); return; }
      toast.success(`${feitas === 1 ? "1 ação transferida" : `${feitas} ações transferidas`} para ${shortName(destino.nome)}.`);
      onClose();
      router.refresh();
    });
  };

  return (
    <DetailModal
      open
      width="lg"
      onClose={() => { if (!pendente) onClose(); }}
      title="Transferir ações"
      footer={
        <>
          <span className="soft" style={{ fontSize: "0.8rem" }}>
            {lista ? (total === 0 ? "Nenhuma ação marcada" : `${total} ${total === 1 ? "ação marcada" : "ações marcadas"}`) : ""}
          </span>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <button type="button" className="btn btn-ghost" disabled={pendente} onClick={onClose}>Cancelar</button>
            <button type="button" className="btn btn-primary" disabled={pendente || total === 0 || !para} onClick={transferir}>
              {pendente ? "Transferindo…" : "Transferir"}
            </button>
          </div>
        </>
      }
    >
      <p className="soft" style={{ fontSize: "0.82rem", margin: 0 }}>
        Só entram as ações abertas. No desligamento, o gestor imediato já assume sozinho.
      </p>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))", gap: "0.8rem 1rem" }}>
        <div>
          <label className="label">De</label>
          <SearchSelect options={opcoesDe} value={de} onChange={escolherDe} disabled={!pessoas || pendente} placeholder={pessoas ? "Quem tem as ações hoje" : "Carregando…"} />
        </div>
        <div>
          <label className="label">Para</label>
          <SearchSelect options={opcoesPara} value={para} onChange={(v) => { setPara(v); setErro(""); }} disabled={!pessoas || pendente} placeholder="Quem vai assumir" />
          {origem && !origem.ativo && para && para === origem.gestor && (
            <p className="soft" style={{ fontSize: "0.76rem", margin: "0.3rem 0 0" }}>Gestor imediato de quem saiu.</p>
          )}
        </div>
      </div>

      {de && !lista && <p className="soft" style={{ fontSize: "0.84rem", margin: 0 }}>Carregando as ações…</p>}

      {lista && (
        <>
          {muitas && (
            <input
              className="input" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Filtrar a lista"
              placeholder="Filtrar por número, descrição ou pessoa" style={{ maxWidth: 340, fontSize: "0.84rem" }}
            />
          )}
          {(["responsavel", "solicitante"] as const).map((papel) => (
            <Bloco
              key={papel} papel={papel} total={lista[papel].length} itens={visiveis(papel)} marcadas={marcadas[papel]}
              travado={pendente} onAlternar={(ids, marcar) => alternar(papel, ids, marcar)}
            />
          ))}
          <div>
            <label className="label" htmlFor="transferir-motivo">Motivo (opcional)</label>
            <input
              id="transferir-motivo" className="input" value={motivo} maxLength={500} onChange={(e) => setMotivo(e.target.value)}
              placeholder="Aparece no aviso e na linha do tempo de cada ação"
            />
          </div>
        </>
      )}

      {erro && (
        <p role="alert" style={{ color: "var(--mh-danger)", fontSize: "0.85rem", margin: 0, background: "var(--mh-danger-soft)", padding: "0.5rem 0.7rem", borderRadius: 8 }}>
          {erro}
        </p>
      )}
    </DetailModal>
  );
}

/** As ações de um papel, com a caixa de marcar todas as que estão à vista. */
function Bloco({ papel, total, itens, marcadas, travado, onAlternar }: {
  papel: Papel;
  total: number;
  itens: AcaoParaTransferir[];
  marcadas: Set<string>;
  travado: boolean;
  onAlternar: (ids: string[], marcar: boolean) => void;
}) {
  if (total === 0) return null;
  const marcadasAqui = itens.filter((a) => marcadas.has(a.id)).length;
  const todas = itens.length > 0 && marcadasAqui === itens.length;
  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: 10, overflow: "hidden" }}>
      <label style={{ display: "flex", alignItems: "center", gap: "0.6rem", padding: "0.55rem 0.75rem", background: "var(--surface-2)", fontSize: "0.84rem", fontWeight: 700, cursor: "pointer" }}>
        <input
          type="checkbox" checked={todas} disabled={travado || itens.length === 0}
          ref={(el) => { if (el) el.indeterminate = marcadasAqui > 0 && !todas; }}
          onChange={() => onAlternar(itens.map((a) => a.id), !todas)}
        />
        {TITULO[papel]}
        <span className="soft" style={{ fontWeight: 400 }}>{marcadas.size} de {total}</span>
      </label>
      <div style={{ maxHeight: 260, overflowY: "auto" }}>
        {itens.length === 0 && <p className="soft" style={{ fontSize: "0.8rem", margin: 0, padding: "0.6rem 0.75rem" }}>Nenhuma ação com esse filtro.</p>}
        {itens.map((a) => {
          const atrasada = !!a.prazo && !a.enviada && isOverdue(a.prazo);
          return (
            <label key={a.id} style={{ display: "flex", gap: "0.6rem", padding: "0.5rem 0.75rem", borderTop: "1px solid var(--border)", cursor: "pointer", alignItems: "flex-start" }}>
              <input type="checkbox" checked={marcadas.has(a.id)} disabled={travado} onChange={(e) => onAlternar([a.id], e.target.checked)} style={{ marginTop: 3 }} />
              <span style={{ minWidth: 0, flex: 1 }}>
                <span style={{ display: "block", fontSize: "0.84rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={a.titulo}>
                  <strong>{a.numero}</strong> {a.titulo}
                </span>
                <span className="soft" style={{ display: "block", fontSize: "0.76rem" }}>
                  <span style={atrasada ? { color: "var(--mh-danger)" } : undefined}>
                    {a.prazo ? `Prazo ${formatDate(a.prazo)}${atrasada ? ", atrasada" : ""}` : "Sem prazo"}
                  </span>
                  {a.enviada && " · conclusão aguardando aprovação"}
                  {a.outro && ` · ${OUTRO[papel]}: ${a.outro.split(", ").map(shortName).join(", ")}`}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
