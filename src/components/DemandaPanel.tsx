"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Paperclip, X } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { Avatar } from "@/components/ui/Avatar";
import { ACTION_STATUS, effStatus, assigneeEffStatus } from "@/lib/constants";
import { EffStatusBadge } from "@/components/ui/EffStatusBadge";
import { formatDate, formatDateTime, isOverdue, shortName } from "@/lib/format";
import {
  getDemandaTimeline, demandaComment, demandaRequest,
  demandaDecide, demandaReopen, demandaCancel, demandaReassign, getAttachmentUrl,
  demandaAssigneeSubmit, demandaAssigneeDecide, demandaAssigneeReopen,
  type TimelineEvent, type PendingReq,
} from "@/lib/actions/actions";
import { PeoplePicker, type Person } from "./PeoplePicker";
import { juntarArquivos } from "@/lib/enviar-arquivos";
import { prepararArquivos } from "@/lib/reduzir-imagem";
import { ACCEPT_ANEXO, MAX_ANEXOS_COMENTARIO, MIMES_ANEXO, TAMANHO_ANEXO } from "@/lib/uploads";
import type { Enums } from "@/types/database";

export type AssigneeState = { id: string; name: string; doneRequestedAt: string | null; completedAt: string | null };

export type DemandaInfo = {
  id: string;
  label: string;
  description: string;
  status: Enums<"action_status">;
  dueDate: string | null;
  priority: Enums<"priority_level">;
  assigneeIds: string[];
  assigneeNames: string[];
  /** estado de conclusão por responsável (conclusão por pessoa) */
  assigneeStates: AssigneeState[];
  attachments: { id: string; filename: string; path: string }[];
  requesterName: string | null;
  /** Problema/diagnóstico. É do CABEÇALHO da ação: as demandas irmãs mostram o mesmo. */
  problem: string | null;
  ccNames: string[];
  isSdpo: boolean;
  pilarName: string | null;
  secaoName: string | null;
  blocoName: string | null;
  itemName: string | null;
  kpiName: string | null;
  toolName: string | null;
  seriesName: string | null;
  occurredOn: string | null;
};

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="soft" style={{ fontSize: "0.7rem", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.03em" }}>{label}</div>
      <div style={{ fontSize: "0.85rem", marginTop: 1 }}>{children}</div>
    </div>
  );
}

function AttLink({ path, filename }: { path: string; filename: string }) {
  const open = async () => { const url = await getAttachmentUrl(path); if (url) window.open(url, "_blank"); };
  return (
    <button type="button" onClick={open} className="reg-chip" style={{ border: "1px solid var(--border)", cursor: "pointer", fontSize: "0.78rem" }}>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" /></svg>
      {filename}
    </button>
  );
}

/** A imagem que veio com um comentário: a miniatura abre o arquivo inteiro. */
function Miniatura({ path, filename, src }: { path: string; filename: string; src: string }) {
  const open = async () => { const url = await getAttachmentUrl(path); if (url) window.open(url, "_blank"); };
  return (
    <button type="button" onClick={open} title={filename} aria-label={`Abrir ${filename}`}
      style={{ padding: 0, border: "1px solid var(--border)", borderRadius: 8, overflow: "hidden", cursor: "pointer", background: "none", lineHeight: 0 }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- endereço assinado do bucket privado, de 10 minutos */}
      <img src={src} alt={filename} style={{ width: 96, height: 72, objectFit: "cover", display: "block" }} />
    </button>
  );
}

const tamanhoLegivel = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

const EVENT_LABEL: Record<string, string> = {
  created: "criou esta ação",
  status_changed: "alterou o status",
  prazo_requested: "solicitou prorrogação de prazo",
  prazo_approved: "aprovou a prorrogação",
  prazo_rejected: "reprovou a prorrogação",
  conclusao_requested: "solicitou a conclusão",
  conclusao_approved: "aprovou a conclusão",
  conclusao_rejected: "reprovou a conclusão",
  reopened: "reabriu a ação",
  cancelled: "cancelou a ação",
  reassigned: "reatribuiu os responsáveis",
};

function eventText(e: TimelineEvent): string {
  if (e.type === "status_changed") {
    const to = (e.meta.to as Enums<"action_status">) ?? null;
    return `mudou o status para ${to ? ACTION_STATUS[to] : "—"}`;
  }
  if (e.type === "prazo_requested" && e.meta.new_due_date) return `solicitou prorrogação para ${formatDate(String(e.meta.new_due_date))}`;
  if (e.type === "prazo_approved" && e.meta.new_due_date) return `aprovou a prorrogação para ${formatDate(String(e.meta.new_due_date))}`;
  return EVENT_LABEL[e.type] ?? e.type;
}

export function DemandaPanel({
  open, onClose, demanda, requesterId, createdById, currentUserId, isAdmin, people,
}: {
  open: boolean;
  onClose: () => void;
  demanda: DemandaInfo | null;
  requesterId: string | null;
  /** quem CADASTROU a ação: é quem reatribui e decide os pedidos */
  createdById?: string | null;
  currentUserId: string;
  isAdmin: boolean;
  people: Person[];
}) {
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [requests, setRequests] = useState<PendingReq[]>([]);
  const [status, setStatus] = useState<Enums<"action_status">>("open");
  const [due, setDue] = useState<string | null>(null);
  // o painel recebe um retrato da ação feito na hora do clique; sem estado local o
  // problema recém-salvo só apareceria ao reabrir
  const [problema, setProblema] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  // imagens e documentos que vão junto do comentário (LUIZ, 03/12/2026)
  const [arquivos, setArquivos] = useState<File[]>([]);
  const [preparando, setPreparando] = useState(false);
  const seletor = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<string>("");
  const [note, setNote] = useState("");
  const [dueInput, setDueInput] = useState("");
  const [reassignIds, setReassignIds] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();

  const load = (id: string) => getDemandaTimeline(id).then((r) => { setEvents(r.events); setRequests(r.requests); setStatus(r.status); setDue(r.dueDate); });

  useEffect(() => {
    if (open && demanda) {
      setComment(""); setArquivos([]); setMode(""); setNote(""); setDueInput(""); setError("");
      setStatus(demanda.status); setDue(demanda.dueDate); setProblema(demanda.problem);
      setReassignIds(demanda.assigneeIds);
      load(demanda.id);
    }
  }, [open, demanda]);

  if (!open || !demanda) return null;

  const isAssignee = demanda.assigneeIds.includes(currentUserId);
  // ação sem solicitante vinculado (importada): quem aprova é quem a criou, como no banco
  const isRequester = currentUserId === (requesterId ?? createdById);
  // reatribuir, cancelar, reabrir e decidir pedidos são de quem CADASTROU a
  // ação (mais admin/owner). O banco aplica a mesma regra em pode_gerir_acao.
  const canManage = currentUserId === createdById || isAdmin;
  // prorrogação também é do solicitante (LUIZ, 23/11/2026), como a aprovação da conclusão
  const podeDecidirPedido = (tipo: string) => canManage || (tipo === "prazo" && isRequester);
  const finalizada = status === "done" || status === "cancelled";
  const overdue = !!due && !finalizada && isOverdue(due);
  const hasPendingPrazo = requests.some((r) => r.type === "prazo");
  const hasPendingReatribuicao = requests.some((r) => r.type === "reatribuicao");
  // aguardando = pedido de prazo/reatribuição OU parte enviada sem aprovação, como
  // na lista: sem a parte enviada, o topo dizia "Atrasada" e a lista "Aguardando"
  const parteEmAprovacao = demanda.assigneeStates.some((a) => !!a.doneRequestedAt && !a.completedAt);
  const eff = effStatus(status, overdue, requests.length > 0 || parteEmAprovacao);

  // a criação vira a linha de autoria no cabeçalho; o histórico fica só com o
  // que aconteceu depois (comentários e movimentações)
  const createdEvent = events.find((e) => e.type === "created");
  const timelineEvents = events.filter((e) => e.type !== "created");

  const run = (fn: () => Promise<{ ok?: boolean; error?: string }>) => {
    setError("");
    start(async () => {
      const res = await fn();
      if (res.error) { setError(res.error); return; }
      setMode(""); setNote(""); setDueInput(""); setComment(""); setArquivos([]);
      await load(demanda.id);
      router.refresh();
    });
  };

  /**
   * Junta ao comentário os arquivos escolhidos ou colados. A foto grande é
   * reduzida e o que a regra recusa é avisado na hora, nunca descartado calado.
   */
  const adicionarArquivos = async (lista: File[]) => {
    if (lista.length === 0) return;
    const vagas = MAX_ANEXOS_COMENTARIO - arquivos.length;
    if (vagas <= 0) { toast.error(`No máximo ${MAX_ANEXOS_COMENTARIO} arquivos por comentário.`); return; }
    setPreparando(true);
    try {
      const { aceitos, recusas } = await prepararArquivos(lista.slice(0, vagas), TAMANHO_ANEXO, MIMES_ANEXO, true);
      for (const r of recusas) toast.error(r);
      if (lista.length > vagas) toast.error(`No máximo ${MAX_ANEXOS_COMENTARIO} arquivos por comentário: ${lista.length - vagas} ficaram de fora.`);
      if (aceitos.length) setArquivos((atuais) => [...atuais, ...aceitos]);
    } finally {
      setPreparando(false);
    }
  };

  const enviarComentario = () => run(async () => {
    const fd = new FormData();
    fd.set("demanda", demanda.id);
    fd.set("body", comment);
    const naoFoi = await juntarArquivos(fd, [{ campo: "files", arquivos }]);
    if (naoFoi) return { error: naoFoi };
    return demandaComment(fd);
  });

  const Btn = ({ m, label, tone }: { m: string; label: string; tone?: string }) => (
    <button type="button" className="btn btn-ghost btn-sm" style={tone === "danger" ? { color: "var(--mh-danger)" } : undefined} onClick={() => { setMode(mode === m ? "" : m); setNote(""); setDueInput(""); }}>{label}</button>
  );

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(3, 6, 14, 0.6)", backdropFilter: "blur(4px)", WebkitBackdropFilter: "blur(4px)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "4vh 1rem", zIndex: 65, overflowY: "auto" }}>
      <div className="card" style={{ width: "100%", maxWidth: 640, boxShadow: "var(--mh-shadow-e3)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", padding: "1.4rem 1.5rem", borderBottom: "1px solid var(--border)", gap: "0.75rem" }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
              <span style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontWeight: 700, fontSize: "0.78rem", background: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: 7, padding: "0.06rem 0.4rem" }}>{demanda.label}</span>
              {/* só o status. Prioridade e SDPO saíram: quem trata a ação age
                  pelo prazo e pelo que precisa ser feito, e os dois já aparecem
                  na ficha logo abaixo, sem competir com o título. */}
              <EffStatusBadge eff={eff} overdue={overdue} />
            </div>
            {/* Problema antes da descrição: primeiro por quê, depois o quê. */}
            {problema && (
              <div style={{ marginTop: "0.85rem", borderLeft: "3px solid var(--mh-primary-500)", paddingLeft: "0.8rem" }}>
                <div className="soft" style={{ fontSize: "0.7rem", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.03em" }}>Problema / Diagnóstico</div>
                <div style={{ fontSize: "0.86rem", marginTop: 3, lineHeight: 1.5, whiteSpace: "pre-wrap", color: "var(--mh-text-2)" }}>{problema}</div>
              </div>
            )}
            <h2 style={{ fontSize: "1.02rem", fontWeight: 700, margin: "0.85rem 0 0", lineHeight: 1.45, whiteSpace: "pre-wrap" }}>{demanda.description}</h2>
            {/* autoria fica aqui em cima; o histórico abaixo é só de comentários */}
            {createdEvent && (
              <div className="soft" style={{ fontSize: "0.78rem", marginTop: "0.7rem" }}>
                Criada por <strong style={{ fontWeight: 600 }}>{createdEvent.actorName ?? "—"}</strong>
                {" · "}{formatDateTime(createdEvent.createdAt)}
              </div>
            )}
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" style={{ background: "none", border: "none", fontSize: "1.3rem", cursor: "pointer", lineHeight: 1, color: "var(--text-muted)", flexShrink: 0 }}>×</button>
        </div>

        <div style={{ padding: "1.25rem 1.5rem", display: "flex", flexDirection: "column", gap: "1.1rem" }}>
          {/* informações da ação */}
          <div style={{ background: "var(--surface-2)", borderRadius: 9, padding: "1rem 1.15rem", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "0.9rem" }}>
            <Field label="Prazo"><span style={{ color: due && !finalizada && isOverdue(due) ? "var(--mh-danger)" : undefined }}>{due ? formatDate(due) : "—"}</span></Field>
            <Field label="Responsáveis">{demanda.assigneeNames.length > 0 ? demanda.assigneeNames.join(", ") : <span className="soft">Sem responsável</span>}</Field>
            <Field label="Solicitante">{demanda.requesterName ? <span title={demanda.requesterName}>{shortName(demanda.requesterName)}</span> : "—"}</Field>
            {(demanda.ccNames ?? []).length > 0 && <Field label="Em cópia"><span className="muted">{demanda.ccNames.join(", ")}</span></Field>}
            {demanda.isSdpo && (demanda.pilarName || demanda.secaoName || demanda.blocoName || demanda.itemName) && (
              <Field label="SDPO"><span className="muted">{[demanda.pilarName, demanda.secaoName, demanda.blocoName, demanda.itemName].filter(Boolean).join(" › ")}</span></Field>
            )}
            {demanda.kpiName && <Field label="KPI">{demanda.kpiName}</Field>}
            {demanda.toolName && <Field label="Ferramenta">{demanda.toolName}</Field>}
            {demanda.seriesName && <Field label="Reunião"><span className="muted">{demanda.seriesName}{demanda.occurredOn ? ` (${formatDate(demanda.occurredOn)})` : ""}</span></Field>}
            {demanda.attachments.length > 0 && (
              <div style={{ gridColumn: "1 / -1" }}>
                <div className="soft" style={{ fontSize: "0.7rem", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.03em", marginBottom: 4 }}>Anexos</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem" }}>
                  {demanda.attachments.map((at) => <AttLink key={at.id} path={at.path} filename={at.filename} />)}
                </div>
              </div>
            )}
          </div>

          {/* Pedidos pendentes */}
          {requests.map((r) => (
            <div key={r.id} style={{ border: "1px solid color-mix(in srgb, var(--mh-warning) 32%, transparent)", background: "var(--mh-warning-soft)", borderRadius: 9, padding: "0.7rem 0.9rem" }}>
              <div style={{ fontSize: "0.85rem", fontWeight: 600 }}>
                {r.type === "prazo"
                  ? `Pedido de prorrogação para ${r.newDueDate ? formatDate(r.newDueDate) : "—"}`
                  : r.type === "reatribuicao" ? "Pedido de reatribuição" : "Pedido de conclusão"}
              </div>
              <div className="muted" style={{ fontSize: "0.8rem" }}>Por {r.requestedByName ?? "—"}{r.note ? ` · ${r.note}` : ""}</div>
              {podeDecidirPedido(r.type) ? (
                <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
                  <input className="input" placeholder="Observação (opcional)" value={mode === `dec:${r.id}` ? note : ""} onChange={(e) => { setMode(`dec:${r.id}`); setNote(e.target.value); }} style={{ flex: "1 1 200px", padding: "0.35rem 0.6rem", fontSize: "0.82rem" }} />
                  <button type="button" className="btn btn-primary btn-sm" disabled={pending} onClick={() => run(() => demandaDecide(r.id, true, mode === `dec:${r.id}` ? note : ""))}>Aprovar</button>
                  <button type="button" className="btn btn-danger btn-sm" disabled={pending} onClick={() => run(() => demandaDecide(r.id, false, mode === `dec:${r.id}` ? note : ""))}>Reprovar</button>
                </div>
              ) : (
                <div className="soft" style={{ fontSize: "0.78rem", marginTop: 4 }}>
                  {r.type === "prazo" ? "Aguardando aprovação do solicitante." : "Aguardando decisão de quem criou a ação."}
                </div>
              )}
            </div>
          ))}

          {/* Conclusão por responsável */}
          {demanda.assigneeStates.length > 0 && (
            <div>
              <label className="label">Conclusão por responsável</label>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                {demanda.assigneeStates.map((a) => {
                  const aEff = assigneeEffStatus(a, due, status === "cancelled");
                  const awaiting = !!a.doneRequestedAt && !a.completedAt;
                  const aOverdue = !!due && !a.completedAt && status !== "cancelled" && isOverdue(due);
                  return (
                    <div key={a.id} style={{ border: "1px solid var(--border)", borderRadius: 8, padding: "0.5rem 0.7rem" }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem", flexWrap: "wrap" }}>
                        <span style={{ fontSize: "0.85rem", fontWeight: 600 }}>{a.name}</span>
                        {/* o botão vive na LINHA da pessoa, à direita do nome:
                            é a ação dela, e ficava solto embaixo do bloco */}
                        {a.id === currentUserId && !a.completedAt && !a.doneRequestedAt && !finalizada ? (
                          <button type="button" className="btn btn-primary btn-sm" disabled={pending} onClick={() => run(() => demandaAssigneeSubmit(demanda.id))}>
                            {/* "minha parte" só faz sentido quando há partes de
                                outras pessoas; sozinho, concluir é concluir */}
                            {demanda.assigneeStates.length > 1 ? "Concluí minha parte" : "Concluir"}
                          </button>
                        ) : (
                          /* com UM responsável o selo repete o do topo da ação;
                             com vários ele diz quem já concluiu a sua parte */
                          demanda.assigneeStates.length > 1 && <EffStatusBadge eff={aEff} overdue={aOverdue} />
                        )}
                      </div>
                      {a.id === currentUserId && awaiting && (
                        <div className="soft" style={{ fontSize: "0.78rem", marginTop: 4 }}>Aguardando aprovação do solicitante.</div>
                      )}
                      {isRequester && awaiting && (
                        <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.45rem", alignItems: "center", flexWrap: "wrap" }}>
                          <input className="input" placeholder="Observação (opcional)" value={mode === `adec:${a.id}` ? note : ""} onChange={(e) => { setMode(`adec:${a.id}`); setNote(e.target.value); }} style={{ flex: "1 1 180px", padding: "0.35rem 0.6rem", fontSize: "0.82rem" }} />
                          <button type="button" className="btn btn-primary btn-sm" disabled={pending} onClick={() => run(() => demandaAssigneeDecide(demanda.id, a.id, true, mode === `adec:${a.id}` ? note : ""))}>Aprovar</button>
                          <button type="button" className="btn btn-danger btn-sm" disabled={pending} onClick={() => run(() => demandaAssigneeDecide(demanda.id, a.id, false, mode === `adec:${a.id}` ? note : ""))}>Reprovar</button>
                        </div>
                      )}
                      {canManage && a.completedAt && status !== "cancelled" && (
                        mode === `arop:${a.id}` ? (
                          <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.45rem", alignItems: "center", flexWrap: "wrap" }}>
                            <input className="input" placeholder="Motivo (opcional)" value={note} onChange={(e) => setNote(e.target.value)} style={{ flex: "1 1 180px", padding: "0.35rem 0.6rem", fontSize: "0.82rem" }} />
                            <button type="button" className="btn btn-primary btn-sm" disabled={pending} onClick={() => run(() => demandaAssigneeReopen(demanda.id, a.id, note))}>Reabrir parte</button>
                          </div>
                        ) : (
                          <div style={{ marginTop: "0.45rem" }}>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setMode(`arop:${a.id}`); setNote(""); }}>Reabrir parte</button>
                          </div>
                        )
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Ações de tratamento */}
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center" }}>
            {isAssignee && !finalizada && !hasPendingPrazo && <Btn m="prazo" label="Solicitar prorrogação" />}
            {/* o responsável não reatribui sozinho: pede, e quem cadastrou decide */}
            {isAssignee && !canManage && !finalizada && !hasPendingReatribuicao && <Btn m="pedir-reassign" label="Solicitar reatribuição" />}
            {canManage && !finalizada && <Btn m="reassign" label="Reatribuir" />}
            {canManage && !finalizada && <Btn m="cancel" label="Cancelar" tone="danger" />}
            {canManage && status === "done" && <Btn m="reopen" label="Reabrir" />}
            {/* O problema não se edita aqui. Ele é o enunciado da ação, escrito
                no cadastro, e quem trata a demanda precisa lê-lo, não reescrevê-lo:
                mudá-lo no meio do tratamento trocaria o motivo da ação debaixo de
                quem já está executando. Fica visível no topo do painel. */}
          </div>

          {/* Mini-formulários */}
          {mode === "prazo" && (
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
              <input type="date" className="input" value={dueInput} min={due ?? undefined} onChange={(e) => setDueInput(e.target.value)} style={{ width: "auto" }} />
              <input className="input" placeholder="Justificativa (opcional)" value={note} onChange={(e) => setNote(e.target.value)} style={{ flex: "1 1 200px" }} />
              <button type="button" className="btn btn-primary btn-sm" disabled={pending} onClick={() => run(() => demandaRequest(demanda.id, "prazo", dueInput, note))}>Enviar pedido</button>
            </div>
          )}
          {mode === "cancel" && (
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
              <input className="input" placeholder="Motivo do cancelamento" value={note} onChange={(e) => setNote(e.target.value)} style={{ flex: "1 1 240px" }} />
              <button type="button" className="btn btn-danger btn-sm" disabled={pending} onClick={() => run(() => demandaCancel(demanda.id, note))}>Confirmar cancelamento</button>
            </div>
          )}
          {mode === "reopen" && (
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
              <input className="input" placeholder="Motivo da reabertura (opcional)" value={note} onChange={(e) => setNote(e.target.value)} style={{ flex: "1 1 240px" }} />
              <button type="button" className="btn btn-primary btn-sm" disabled={pending} onClick={() => run(() => demandaReopen(demanda.id, note))}>Reabrir</button>
            </div>
          )}
          {mode === "pedir-reassign" && (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
              <span className="soft" style={{ fontSize: "0.8rem" }}>Indique para quem a demanda deve passar. Quem cadastrou a ação precisa aprovar.</span>
              <PeoplePicker people={people} selected={reassignIds} onChange={setReassignIds} placeholder="Buscar responsável…" />
              <input className="input" placeholder="Motivo (opcional)" value={note} onChange={(e) => setNote(e.target.value)} />
              <button type="button" className="btn btn-primary btn-sm" disabled={pending || reassignIds.length === 0} style={{ alignSelf: "flex-start" }}
                onClick={() => run(() => demandaRequest(demanda.id, "reatribuicao", "", note, reassignIds))}>Enviar pedido</button>
            </div>
          )}
          {mode === "reassign" && (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
              <PeoplePicker people={people} selected={reassignIds} onChange={setReassignIds} placeholder="Buscar responsável…" />
              <input className="input" placeholder="Observação (opcional)" value={note} onChange={(e) => setNote(e.target.value)} />
              <button type="button" className="btn btn-primary btn-sm" disabled={pending} style={{ alignSelf: "flex-start" }} onClick={() => run(() => demandaReassign(demanda.id, reassignIds, note))}>Salvar responsáveis</button>
            </div>
          )}

          {error && <p style={{ color: "var(--mh-danger)", fontSize: "0.85rem", margin: 0, background: "var(--mh-danger-soft)", padding: "0.5rem 0.7rem", borderRadius: 8 }}>{error}</p>}

          {/* Comentário, com imagens e documentos junto */}
          <div>
            <label className="label" htmlFor="comentario-da-demanda">Comentar</label>
            <textarea
              id="comentario-da-demanda" className="textarea" value={comment} onChange={(e) => setComment(e.target.value)}
              placeholder="Escreva um comentário…" style={{ minHeight: 48 }}
              // print colado no texto vira anexo; texto colado segue como texto
              onPaste={(e) => {
                const colados = Array.from(e.clipboardData.files ?? []);
                if (colados.length === 0) return;
                if (!e.clipboardData.getData("text/plain")) e.preventDefault();
                // "image.png" de todo print vira "print 14h05m32s.png", para distinguir na lista
                const hora = new Date().toLocaleTimeString("pt-BR").replace(/^(\d+):(\d+):(\d+)$/, "$1h$2m$3s");
                void adicionarArquivos(colados.map((f, i) => (/^image\.\w+$/i.test(f.name)
                  ? new File([f], `print ${hora}${i ? ` (${i + 1})` : ""}.${f.name.split(".").pop()}`, { type: f.type })
                  : f)));
              }}
            />
            {arquivos.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem", marginTop: "0.45rem" }}>
                {arquivos.map((f, i) => (
                  <span key={`${f.name}-${i}`} className="reg-chip" style={{ border: "1px solid var(--border)", fontSize: "0.78rem", gap: "0.3rem" }}>
                    <Paperclip size={12} aria-hidden />
                    <span style={{ maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={f.name}>{f.name}</span>
                    <span className="soft">{tamanhoLegivel(f.size)}</span>
                    <button type="button" aria-label={`Tirar ${f.name}`} title="Tirar do comentário" disabled={pending}
                      onClick={() => setArquivos((atuais) => atuais.filter((_, j) => j !== i))}
                      style={{ background: "none", border: "none", padding: 0, cursor: "pointer", color: "var(--text-muted)", lineHeight: 0 }}>
                      <X size={13} />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", marginTop: "0.45rem", flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", minWidth: 0 }}>
                <input ref={seletor} type="file" multiple hidden accept={ACCEPT_ANEXO}
                  onChange={(e) => {
                    // o FileList esvazia quando o campo é limpo: copiar antes
                    const escolhidos = Array.from(e.target.files ?? []);
                    e.target.value = "";
                    void adicionarArquivos(escolhidos);
                  }} />
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => seletor.current?.click()}
                  disabled={pending || preparando || arquivos.length >= MAX_ANEXOS_COMENTARIO}>
                  <Paperclip size={14} aria-hidden /> Anexar
                </button>
                <span className="soft" style={{ fontSize: "0.74rem" }}>
                  {preparando ? "Preparando os arquivos…" : "Imagens e documentos até 10 MB. Um print pode ser colado no texto."}
                </span>
              </div>
              <button type="button" className="btn btn-primary btn-sm" disabled={pending || preparando || !comment.trim()} onClick={enviarComentario}>
                {pending && arquivos.length > 0 ? "Enviando…" : "Enviar"}
              </button>
            </div>
          </div>

          {/* Timeline */}
          <div>
            <label className="label">Histórico</label>
            <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem", maxHeight: 280, overflowY: "auto" }}>
              {timelineEvents.length === 0 ? <p className="soft" style={{ fontSize: "0.82rem", margin: 0 }}>Sem eventos.</p> : timelineEvents.slice().reverse().map((e) => (
                <div key={e.id} style={{ display: "flex", gap: "0.5rem", alignItems: "flex-start" }}>
                  <Avatar name={e.actorName ?? "?"} userId={e.actorId} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: "0.83rem" }}>
                      <strong>{e.actorName ?? "—"}</strong>{" "}
                      {e.type === "comment" ? "comentou" : eventText(e)}
                      <span className="soft" style={{ fontSize: "0.74rem" }}> · {formatDateTime(e.createdAt)}</span>
                    </div>
                    {e.body && <div className="muted" style={{ fontSize: "0.83rem", marginTop: 2, whiteSpace: "pre-wrap" }}>{e.body}</div>}
                    {e.anexos.length > 0 && (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem", marginTop: "0.4rem", alignItems: "flex-start" }}>
                        {e.anexos.map((an) => (an.miniatura
                          ? <Miniatura key={an.id} path={an.path} filename={an.filename} src={an.miniatura} />
                          : <AttLink key={an.id} path={an.path} filename={an.filename} />))}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", padding: "0.9rem 1.25rem", borderTop: "1px solid var(--border)" }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Fechar</button>
        </div>
      </div>
    </div>
  );
}
