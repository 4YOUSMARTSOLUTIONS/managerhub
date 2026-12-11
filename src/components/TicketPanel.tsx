"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileText } from "lucide-react";
import { toast } from "sonner";
import { ACCEPT_CHAMADO, ehImagemDeAnexo } from "@/lib/uploads";
import { enviarAnexosDoChamado, prepararAnexosDeChamado } from "@/lib/anexos-de-chamado";
import { ArquivosEscolhidos, BotaoAnexar, useAnexosDoComentario } from "@/components/AnexosDoComentario";
import { updateTicketTriage, requestTicketConclusion, decideTicketConclusion, getTicketAttachmentUrl, getTicketComments, getTicketDetalhe, addTicketComment, type TicketComment } from "@/lib/actions/tickets";
import { Avatar } from "@/components/ui/Avatar";
import { SearchSelect } from "@/components/SearchSelect";
import { NpsRating } from "@/components/NpsRating";
import { PRIORITY, TICKET_STATUS, options } from "@/lib/constants";
import { formatDateTime, numeroChamado, shortName } from "@/lib/format";
import { npsColor, npsFace } from "@/lib/nps";
import type { Enums } from "@/types/database";
import type { TicketRow, Opt, CatOpt, Member } from "./TicketsManager";

/**
 * Um anexo em quadradinho: a imagem em miniatura, o documento (PDF, Word,
 * Excel...) com o ícone e o nome.
 * Abre o arquivo inteiro em outra aba. Sem endereço ainda, fica o lugar vazio.
 */
function QuadroDeAnexo({ url, filename, contentType, lado = 80 }: {
  url: string | null | undefined; filename: string; contentType: string | null; lado?: number;
}) {
  if (!url) return <div style={{ width: lado, height: lado, borderRadius: 8, border: "1px solid var(--border)", background: "var(--surface-2)" }} />;
  return (
    <a href={url} target="_blank" rel="noreferrer" title={filename}>
      {!ehImagemDeAnexo(filename, contentType) ? (
        <span style={{ width: lado, height: lado, boxSizing: "border-box", padding: "0 6px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--surface-2)", color: "var(--text-muted)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4 }}>
          <FileText size={lado > 70 ? 22 : 18} />
          <span style={{ fontSize: "0.66rem", maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{filename}</span>
        </span>
      ) : (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img src={url} alt={filename} style={{ width: lado, height: lado, objectFit: "cover", borderRadius: 8, border: "1px solid var(--border)", display: "block" }} />
      )}
    </a>
  );
}

export function TicketPanel({
  open, onClose, ticket, sectors, categories, members, slaMode, canEdit, canComment, canRate, canApprove, onAprovado,
}: {
  open: boolean;
  onClose: () => void;
  ticket: TicketRow | null;
  sectors: Opt[];
  categories: CatOpt[];
  members: Member[];
  slaMode: "priority" | "category";
  canEdit: boolean;
  canComment: boolean;
  canRate: boolean;
  canApprove: boolean;
  /** depois do de acordo: quem abriu a ficha pede a avaliação (sem isso, só fecha) */
  onAprovado?: () => void;
}) {
  const [status, setStatus] = useState<Enums<"ticket_status">>("open");
  const [priority, setPriority] = useState<Enums<"priority_level">>("medium");
  const [sectorId, setSectorId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [comments, setComments] = useState<TicketComment[]>([]);
  const [detalhe, setDetalhe] = useState<{ id: string; description: string | null; emCopia: string | null } | null>(null);
  const [commentText, setCommentText] = useState("");
  // imagens e PDF que vão junto do comentário (LUIZ, 03/12/2026)
  const anexos = useAnexosDoComentario(prepararAnexosDeChamado);
  const limparAnexos = anexos.limpar;
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();

  useEffect(() => {
    if (open && ticket) {
      setStatus(ticket.status);
      setPriority(ticket.priority);
      setSectorId(ticket.sectorId ?? "");
      setCategoryId(ticket.categoryId ?? "");
      setAssigneeId(ticket.assigneeId ?? "");
      setError("");
      setUrls({});
      setComments([]);
      setCommentText("");
      limparAnexos();
      // gera URLs assinadas dos anexos
      (async () => {
        const entries = await Promise.all(
          ticket.attachments.map(async (a) => [a.id, (await getTicketAttachmentUrl(a.path)) ?? ""] as const),
        );
        setUrls(Object.fromEntries(entries.filter(([, u]) => u)));
      })();
      getTicketComments(ticket.id).then(setComments);
      getTicketDetalhe(ticket.id).then((d) => setDetalhe({ id: ticket.id, ...d }));
    }
  }, [open, ticket, limparAnexos]);

  const cats = useMemo(() => categories.filter((c) => c.sectorId === sectorId), [categories, sectorId]);

  if (!open || !ticket) return null;

  const awaitingApproval = !!ticket.approvalRequestedAt;
  // o id confere: trocar de chamado não mostra por um instante o texto do anterior
  const descricao = detalhe?.id === ticket.id ? detalhe.description : null;
  const emCopia = detalhe?.id === ticket.id ? detalhe.emCopia : null;

  /**
   * Grava o comentário e sobe os arquivos dele, como na abertura do chamado. O
   * comentário salvo com algum arquivo de fora vira aviso, não erro: o texto já
   * está no chamado. Devolve a mensagem de erro, ou null.
   */
  const comentar = async (ticketId: string, texto: string): Promise<string | null> => {
    const arquivos = anexos.arquivos;
    const res = await addTicketComment(ticketId, texto, arquivos.map((f) => ({ name: f.name, size: f.size, type: f.type })));
    if (res.error) return res.error;
    const falhas = res.commentId ? await enviarAnexosDoChamado(ticketId, arquivos, res.envios ?? [], res.commentId) : arquivos.length;
    if (falhas) toast.warning(`O comentário foi salvo, mas ${falhas === 1 ? "1 anexo não foi enviado" : `${falhas} anexos não foram enviados`}.`);
    setCommentText("");
    anexos.limpar();
    return null;
  };
  // arquivo escolhido não pode sumir calado quando a pessoa age por outro botão
  const SEM_TEXTO = "Escreva um comentário para enviar os arquivos anexados.";

  const save = () => {
    if (!ticket) return;
    setError("");
    const pendingComment = commentText.trim();
    if (anexos.arquivos.length > 0 && !pendingComment) { setError(SEM_TEXTO); return; }
    // concluir (Resolvido) exige ao menos um comentário/tratamento
    if (status === "resolved" && comments.length === 0 && !pendingComment) {
      setError("Registre ao menos um comentário/tratamento antes de concluir o chamado.");
      return;
    }
    start(async () => {
      // com arquivos o comentário vai em qualquer status: senão eles se perderiam ao fechar
      if (pendingComment && (status === "resolved" || anexos.arquivos.length > 0)) {
        const erro = await comentar(ticket.id, pendingComment);
        if (erro) { setError(erro); return; }
      }
      const res = await updateTicketTriage({
        ticket_id: ticket.id,
        status,
        priority,
        sector_id: sectorId || null,
        category_id: categoryId || null,
        assignee_id: assigneeId || null,
      });
      if (res.error) { setError(res.error); return; }
      onClose();
    });
  };

  // conclui o chamado: NÃO encerra direto — fica "aguardando de acordo" do solicitante.
  // exige ao menos um comentário/tratamento (envia o texto pendente, se houver).
  const conclude = () => {
    if (!ticket) return;
    const pendingComment = commentText.trim();
    if (!assigneeId) {
      setError("Atribua um responsável antes de concluir o chamado.");
      return;
    }
    if (comments.length === 0 && !pendingComment) {
      setError("Registre ao menos um comentário/tratamento antes de concluir o chamado.");
      return;
    }
    if (anexos.arquivos.length > 0 && !pendingComment) { setError(SEM_TEXTO); return; }
    setError("");
    start(async () => {
      if (pendingComment) {
        const erro = await comentar(ticket.id, pendingComment);
        if (erro) { setError(erro); return; }
      }
      // persiste a triagem (inclui o responsável selecionado) antes de solicitar a conclusão
      const saved = await updateTicketTriage({
        ticket_id: ticket.id,
        priority,
        sector_id: sectorId || null,
        category_id: categoryId || null,
        assignee_id: assigneeId || null,
      });
      if (saved.error) { setError(saved.error); return; }
      const res = await requestTicketConclusion(ticket.id);
      if (res.error) { setError(res.error); return; }
      onClose();
    });
  };

  // solicitante dá o "de acordo" (encerra) ou recusa (reabre p/ atendimento)
  const approve = () => {
    if (!ticket) return;
    if (anexos.arquivos.length > 0) { setError("Envie o comentário com os arquivos anexados antes de aprovar, ou tire os arquivos."); return; }
    setError("");
    start(async () => {
      const res = await decideTicketConclusion(ticket.id, true, "");
      if (res.error) { setError(res.error); return; }
      if (onAprovado) onAprovado(); else onClose();
    });
  };
  const reopen = () => {
    if (!ticket) return;
    const note = commentText.trim();
    if (!note) { setError("Explique o motivo ao reabrir (recusar a conclusão)."); return; }
    if (anexos.arquivos.length > 0) { setError("Os arquivos vão com um comentário: clique em Enviar antes de reabrir, ou tire os arquivos."); return; }
    setError("");
    start(async () => {
      const res = await decideTicketConclusion(ticket.id, false, note);
      if (res.error) { setError(res.error); return; }
      setCommentText("");
      onClose();
    });
  };

  const sendComment = () => {
    const text = commentText.trim();
    if (!text || !ticket) return;
    setError("");
    start(async () => {
      const erro = await comentar(ticket.id, text);
      if (erro) { setError(erro); return; }
      setComments(await getTicketComments(ticket.id));
      router.refresh();
    });
  };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(3, 6, 14, 0.6)", backdropFilter: "blur(4px)", WebkitBackdropFilter: "blur(4px)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "5vh 1rem", zIndex: 60, overflowY: "auto" }}>
      <div className="card" style={{ width: "100%", maxWidth: 560, boxShadow: "var(--mh-shadow-e3)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", padding: "1rem 1.25rem", borderBottom: "1px solid var(--border)" }}>
          <div>
            <h2 style={{ fontSize: "1.05rem", fontWeight: 700, margin: 0 }}>{ticket.code ? `${numeroChamado(ticket.code)} · ` : ""}{ticket.title}</h2>
            <p className="muted" style={{ margin: "0.15rem 0 0", fontSize: "0.83rem" }}>
              Solicitante: <span title={ticket.requesterName ?? undefined}>{ticket.requesterName ? shortName(ticket.requesterName) : "—"}</span> · pediu prioridade <strong>{ticket.requestedPriority ? PRIORITY[ticket.requestedPriority] : "—"}</strong>
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" style={{ background: "none", border: "none", fontSize: "1.3rem", cursor: "pointer", lineHeight: 1, color: "var(--text-muted)" }}>×</button>
        </div>

        <div style={{ padding: "1.25rem", display: "flex", flexDirection: "column", gap: "1rem" }}>
          {/* o chamado resolvido abre já na avaliação, para o solicitante não procurar */}
          {canRate && (
            <div style={{ border: "1px solid var(--mh-primary)", background: "var(--mh-primary-soft)", borderRadius: 10, padding: "0.8rem 0.9rem" }}>
              <NpsRating ticketId={ticket.id} current={ticket.npsScore} currentComment={ticket.npsComment} onSaved={() => router.refresh()} />
            </div>
          )}
          {ticket.status === "closed" && !ticket.importado && (
            <p className="soft" style={{ margin: 0, fontSize: "0.8rem" }}>
              Fechado sem avaliação: passaram 7 dias do pedido de avaliação sem a nota do solicitante.
            </p>
          )}

          {descricao && (
            <div>
              <label className="label">Descrição</label>
              <p style={{ margin: 0, fontSize: "0.88rem", whiteSpace: "pre-wrap" }}>{descricao}</p>
            </div>
          )}

          {emCopia && (
            <div>
              <label className="label">Em cópia</label>
              <p className="muted" style={{ margin: 0, fontSize: "0.82rem" }}>{emCopia}</p>
            </div>
          )}

          {ticket.attachments.length > 0 && (
            <div>
              <label className="label">Anexos</label>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
                {ticket.attachments.map((a) => (
                  <QuadroDeAnexo key={a.id} url={urls[a.id]} filename={a.filename} contentType={a.contentType} />
                ))}
              </div>
            </div>
          )}

          {canEdit ? (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.8rem" }}>
                <div>
                  <label className="label">Status</label>
                  <select className="select" value={status} onChange={(e) => setStatus(e.target.value as Enums<"ticket_status">)}>
                    {options(TICKET_STATUS).filter((o) => o.value !== "closed" && (o.value !== "resolved" || status === "resolved")).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                  <p className="soft" style={{ fontSize: "0.72rem", margin: "0.3rem 0 0" }}>Para encerrar, use “Concluir” — o chamado só é resolvido após o de acordo do solicitante.</p>
                </div>
                {slaMode !== "category" && (
                  <div>
                    <label className="label">Prioridade</label>
                    <select className="select" value={priority} onChange={(e) => setPriority(e.target.value as Enums<"priority_level">)}>
                      {options(PRIORITY).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </div>
                )}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.8rem" }}>
                <div>
                  <label className="label">Setor</label>
                  <select className="select" value={sectorId} onChange={(e) => { setSectorId(e.target.value); setCategoryId(""); }}>
                    <option value="">—</option>
                    {sectors.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label">Categoria</label>
                  <select className="select" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} disabled={!sectorId}>
                    <option value="">—</option>
                    {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="label">Responsável <span className="soft">(busque pelo nome)</span></label>
                <SearchSelect options={members} value={assigneeId} onChange={setAssigneeId} placeholder="Buscar responsável…" emptyHint="Nenhum colaborador" />
              </div>
              <p className="soft" style={{ fontSize: "0.78rem", margin: 0 }}>
                {slaMode === "category"
                  ? "Ao mudar a categoria, o prazo é recalculado pelo SLA da categoria e o solicitante é notificado."
                  : "Ao mudar a prioridade ou a categoria, o prazo é recalculado pelo SLA e o solicitante é notificado."}
              </p>
              {error && <p style={{ color: "var(--mh-danger)", fontSize: "0.85rem", margin: 0 }}>{error}</p>}
            </>
          ) : (
            <p className="soft" style={{ fontSize: "0.85rem", margin: 0 }}>Somente o gestor de chamados (ou owner/admin) pode tratar este chamado.</p>
          )}

          {/* Avaliação (NPS): quem avalia vê a escala no topo; os outros, a nota dada */}
          {!canRate && ticket.npsScore != null ? (
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.85rem" }}>
              <span className="label" style={{ margin: 0 }}>Avaliação do solicitante:</span>
              <span style={{ fontWeight: 700, color: npsColor(ticket.npsScore) }}>{npsFace(ticket.npsScore)} {ticket.npsScore}/10</span>
              {ticket.npsComment && <span className="muted">· {ticket.npsComment}</span>}
            </div>
          ) : null}

          {/* Comentários */}
          <div>
            <label className="label">Comentários</label>
            <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem", maxHeight: 240, overflowY: "auto" }}>
              {comments.length === 0 ? (
                <p className="soft" style={{ fontSize: "0.82rem", margin: 0 }}>Sem comentários.</p>
              ) : comments.map((c) => (
                <div key={c.id} style={{ display: "flex", gap: "0.5rem", alignItems: "flex-start" }}>
                  <Avatar name={c.authorName ?? "?"} userId={c.authorId} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: "0.83rem" }}>
                      <strong>{c.authorName ?? "—"}</strong>
                      <span className="soft" style={{ fontSize: "0.74rem" }}> · {formatDateTime(c.createdAt)}</span>
                    </div>
                    <div className="muted" style={{ fontSize: "0.83rem", marginTop: 2, whiteSpace: "pre-wrap" }}>{c.body}</div>
                    {c.anexos.length > 0 && (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem", marginTop: "0.4rem" }}>
                        {c.anexos.map((a) => (
                          <QuadroDeAnexo key={a.id} url={a.url} filename={a.filename} contentType={a.contentType} lado={64} />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {canComment && (
              <div style={{ marginTop: "0.6rem" }}>
                <textarea className="textarea" value={commentText} onChange={(e) => setCommentText(e.target.value)} onPaste={anexos.colar}
                  placeholder="Escreva um comentário…" style={{ minHeight: 46 }} />
                <ArquivosEscolhidos arquivos={anexos.arquivos} onTirar={anexos.tirar} desabilitado={pending} />
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", marginTop: "0.45rem", flexWrap: "wrap" }}>
                  <BotaoAnexar accept={ACCEPT_CHAMADO} onEscolher={(l) => void anexos.adicionar(l)}
                    desabilitado={pending || anexos.cheio} preparando={anexos.preparando}
                    dica="Imagens e PDF até 10 MB. Um print pode ser colado no texto." />
                  <button type="button" className="btn btn-primary btn-sm" disabled={pending || anexos.preparando || !commentText.trim()} onClick={sendComment}>
                    {pending && anexos.arquivos.length > 0 ? "Enviando…" : "Enviar"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* solicitante: dar o "de acordo" ou reabrir */}
        {canApprove && (
          <div style={{ padding: "0.9rem 1.25rem", background: "var(--mh-warning-soft)", borderTop: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: "0.6rem" }}>
            <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--mh-warning)" }}>
              O atendimento foi concluído e aguarda o seu <strong>de acordo</strong>. Se resolveu, aprove; caso contrário, reabra explicando o motivo no comentário.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.6rem" }}>
              <button type="button" className="btn btn-ghost" disabled={pending} onClick={reopen} title="Recusar a conclusão e reabrir o chamado">↩ Reabrir</button>
              <button type="button" className="btn" style={{ background: "var(--mh-success)", color: "#fff" }} disabled={pending} onClick={approve} title="Concordar com a conclusão e encerrar">{pending ? "…" : "✓ Aprovar conclusão"}</button>
            </div>
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.6rem", padding: "1rem 1.25rem", borderTop: "1px solid var(--border)" }}>
          <span className="soft" style={{ fontSize: "0.78rem" }}>
            {awaitingApproval ? "Aguardando o de acordo do solicitante." : ""}
          </span>
          <div style={{ display: "flex", gap: "0.6rem" }}>
            <button type="button" className="btn btn-ghost" onClick={onClose}>{canEdit ? "Cancelar" : "Fechar"}</button>
            {canEdit && !awaitingApproval && status !== "resolved" && status !== "cancelled" && (
              <button type="button" className="btn" style={{ background: "var(--mh-success)", color: "#fff" }} disabled={pending || anexos.preparando} onClick={conclude} title="Conclui o atendimento e envia para o de acordo do solicitante">
                {pending ? "…" : "✓ Concluir"}
              </button>
            )}
            {canEdit && <button type="button" className="btn btn-primary" disabled={pending || anexos.preparando} onClick={save}>{pending ? "Salvando…" : "Salvar"}</button>}
          </div>
        </div>
      </div>
    </div>
  );
}
