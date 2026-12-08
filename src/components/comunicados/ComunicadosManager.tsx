"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Eye, Megaphone, Pencil, Trash2, Undo2, Users } from "lucide-react";
import { Tabs } from "@/components/ui/Tabs";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { DetailModal } from "@/components/ui/DetailModal";
import { Field, FieldGrid, DetailSection } from "@/components/ui/Field";
import { MenuDeLinha } from "@/components/ui/MenuDeLinha";
import { confirmDialog } from "@/components/ui/confirm";
import { ComunicadoModal } from "@/components/comunicados/ComunicadoModal";
import { ComunicadoEditor } from "@/components/comunicados/ComunicadoEditor";
import {
  apagarComunicado, destinatariosDoComunicado, reenviarEmailsDoComunicado, retirarComunicado, urlDoBannerDoComunicado,
  type DestinatarioDoComunicado, type SituacaoDoEmail,
} from "@/lib/actions/comunicados";
import { tirarDaUrl } from "@/lib/abrir-pela-url";
import { aoClicarNaLinha } from "@/lib/linha-clicavel";
import { formatDate, formatDateTime, shortName } from "@/lib/format";
import { ABRIR_COMUNICADO, type ComunicadoDaGestao, type ComunicadoRecebido } from "@/lib/comunicados";
import type { OpcoesPublico } from "@/lib/formularios";

const EMAIL: Record<SituacaoDoEmail, string> = {
  enviado: "Enviado", valido: "Não saiu", invalido: "E-mail inválido", sem: "Sem e-mail",
};

const SITUACAO: Record<ComunicadoDaGestao["status"], { label: string; tone: "gray" | "green" }> = {
  rascunho: { label: "Rascunho", tone: "gray" },
  enviado: { label: "Enviado", tone: "green" },
  retirado: { label: "Retirado", tone: "gray" },
};

/**
 * Comunicados (LUIZ, 04/12/2026): a lista de quem recebe (para reler) e, para
 * o proprietário e o administrador, os enviados e rascunhos com o
 * acompanhamento de quem viu.
 */
export function ComunicadosManager({
  recebidos, gestao, abrirInicial,
}: {
  recebidos: ComunicadoRecebido[];
  gestao: { comunicados: ComunicadoDaGestao[]; opcoes: OpcoesPublico; nomes: Record<string, string> } | null;
  abrirInicial: string | null;
}) {
  const router = useRouter();
  // `?abrir=<id>` (o aviso do celular, o link do e-mail) abre o comunicado
  const [aberto, setAberto] = useState<string | null>(abrirInicial);
  const [editor, setEditor] = useState<{ inicial: ComunicadoDaGestao | null; bannerUrl: string | null } | null>(null);
  const [acompanhando, setAcompanhando] = useState<ComunicadoDaGestao | null>(null);

  function fecharComunicado() {
    setAberto(null);
    tirarDaUrl(ABRIR_COMUNICADO);
    router.refresh();
  }

  async function editar(c: ComunicadoDaGestao | null) {
    const bannerUrl = c?.banner_path ? await urlDoBannerDoComunicado(c.banner_path) : null;
    setAcompanhando(null);
    setEditor({ inicial: c, bannerUrl });
  }

  async function retirar(c: ComunicadoDaGestao) {
    const ok = await confirmDialog({
      title: "Retirar comunicado",
      message: `"${c.titulo}" sai do sininho e da lista de quem recebeu. O registro de quem viu continua aqui. Não dá para enviar de novo o mesmo comunicado.`,
      confirmLabel: "Retirar", tone: "danger",
    });
    if (!ok) return;
    const r = await retirarComunicado(c.id);
    if (r.error) { toast.error(r.error); return; }
    toast.success("Comunicado retirado.");
    setAcompanhando(null);
    router.refresh();
  }

  async function apagar(c: ComunicadoDaGestao) {
    const ok = await confirmDialog({
      title: "Apagar rascunho",
      message: `O rascunho "${c.titulo}" e a imagem dele serão apagados. Não dá para desfazer.`,
      confirmLabel: "Apagar", tone: "danger",
    });
    if (!ok) return;
    const r = await apagarComunicado(c.id);
    if (r.error) { toast.error(r.error); return; }
    toast.success("Rascunho apagado.");
    router.refresh();
  }

  const listaRecebidos = recebidos.length === 0 ? (
    <EmptyState title="Nenhum comunicado" description="Os comunicados que você receber ficam aqui para ler de novo quando quiser." />
  ) : (
    <div className="card" style={{ overflow: "hidden" }}>
      {recebidos.map((c, i) => (
        <button
          key={c.id}
          type="button"
          onClick={() => setAberto(c.id)}
          style={{
            display: "flex", alignItems: "center", gap: "0.8rem", width: "100%", textAlign: "left", cursor: "pointer",
            padding: "0.8rem 1rem", background: "none", border: "none", borderTop: i > 0 ? "1px solid var(--border)" : "none",
            color: "var(--mh-text-1)", font: "inherit",
          }}
        >
          <Megaphone size={16} style={{ flexShrink: 0, color: c.vistoEm ? "var(--mh-text-3)" : "var(--mh-primary-500)" }} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: "block", fontWeight: c.vistoEm ? 500 : 700, fontSize: "0.9rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.titulo}</span>
            <span className="soft" style={{ fontSize: "0.74rem" }}>{c.enviadoEm ? formatDate(c.enviadoEm) : ""}</span>
          </span>
          {!c.vistoEm && <Badge tone="blue">Novo</Badge>}
        </button>
      ))}
    </div>
  );

  const listaGestao = !gestao ? null : (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.8rem" }}>
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button type="button" className="btn btn-primary largo-no-celular" onClick={() => void editar(null)}>+ Novo comunicado</button>
      </div>
      {gestao.comunicados.length === 0 ? (
        <EmptyState title="Nenhum comunicado ainda" description="Escreva o primeiro: título, imagem, texto e, se quiser, um botão que leva a uma tela." />
      ) : (
        <div className="card" style={{ overflowX: "auto" }}>
          <table className="table table-linha">
            <thead>
              <tr>
                <th>Título</th>
                <th>Situação</th>
                <th className="so-desktop">Enviado em</th>
                <th className="so-desktop">No Feed até</th>
                <th style={{ textAlign: "right" }}>Viram</th>
                <th style={{ textAlign: "right" }}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {gestao.comunicados.map((c) => {
                const s = SITUACAO[c.status];
                const pct = c.destinatarios > 0 ? Math.round((c.vistos / c.destinatarios) * 100) : 0;
                const abrir = () => (c.status === "rascunho" ? void editar(c) : setAcompanhando(c));
                return (
                  <tr key={c.id} style={{ cursor: "pointer", opacity: c.status === "retirado" ? 0.6 : 1 }} onClick={(e) => aoClicarNaLinha(e, abrir)}>
                    <td style={{ fontWeight: 600 }}><span className="cell-trunc" style={{ maxWidth: 360 }} title={c.titulo}>{c.titulo}</span></td>
                    <td><Badge variant="quiet" tone={s.tone}>{s.label}</Badge></td>
                    <td className="muted so-desktop">{c.enviadoEm ? formatDate(c.enviadoEm) : ""}</td>
                    <td className="muted so-desktop" title={c.banner_some_visto ? "Sai do banner de quem já abriu" : undefined}>{c.banner_ate ? formatDate(c.banner_ate) : ""}</td>
                    <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                      {c.status === "rascunho" ? "" : `${c.vistos} de ${c.destinatarios} (${pct}%)`}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <MenuDeLinha
                        rotulo={`Opções de ${c.titulo}`}
                        itens={[
                          ...(c.status === "rascunho" ? [
                            { rotulo: "Editar", icone: <Pencil size={14} />, onClick: () => void editar(c) },
                            { rotulo: "Apagar", icone: <Trash2 size={14} />, perigo: true, onClick: () => void apagar(c) },
                          ] : [
                            { rotulo: "Acompanhar", icone: <Users size={14} />, onClick: () => setAcompanhando(c) },
                            { rotulo: "Ver comunicado", icone: <Eye size={14} />, onClick: () => setAberto(c.id) },
                          ]),
                          ...(c.status === "enviado" ? [
                            { rotulo: "Corrigir", icone: <Pencil size={14} />, onClick: () => void editar(c) },
                            { rotulo: "Retirar", icone: <Undo2 size={14} />, perigo: true, onClick: () => void retirar(c) },
                          ] : []),
                        ]}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  return (
    <>
      {gestao ? (
        <Tabs
          variant="sub"
          initialId="enviados"
          tabs={[
            { id: "enviados", label: "Enviados e rascunhos", content: listaGestao },
            { id: "recebidos", label: "Recebidos", content: listaRecebidos },
          ]}
        />
      ) : listaRecebidos}

      {aberto && <ComunicadoModal key={aberto} id={aberto} onClose={fecharComunicado} />}

      {editor && gestao && (
        <ComunicadoEditor
          inicial={editor.inicial}
          bannerUrlInicial={editor.bannerUrl}
          opcoes={gestao.opcoes}
          onClose={() => setEditor(null)}
          onSalvo={() => router.refresh()}
        />
      )}

      {acompanhando && gestao && (
        <Acompanhamento
          c={acompanhando}
          enviadoPor={acompanhando.enviadoPor ? gestao.nomes[acompanhando.enviadoPor] ?? null : null}
          onClose={() => setAcompanhando(null)}
          onVer={() => setAberto(acompanhando.id)}
          onCorrigir={() => void editar(acompanhando)}
          onRetirar={() => void retirar(acompanhando)}
          onAtualizar={() => router.refresh()}
        />
      )}
    </>
  );
}

/** Quem recebeu e quem já abriu um comunicado. */
function Acompanhamento({
  c, enviadoPor, onClose, onVer, onCorrigir, onRetirar, onAtualizar,
}: {
  c: ComunicadoDaGestao;
  enviadoPor: string | null;
  onClose: () => void;
  onVer: () => void;
  onCorrigir: () => void;
  onRetirar: () => void;
  onAtualizar: () => void;
}) {
  const [pessoas, setPessoas] = useState<DestinatarioDoComunicado[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<"todos" | "viram" | "faltam">("faltam");
  const [versao, setVersao] = useState(0);
  const [reenviando, setReenviando] = useState(false);

  useEffect(() => {
    let vivo = true;
    destinatariosDoComunicado(c.id).then((r) => {
      if (!vivo) return;
      if ("error" in r) setErro(r.error);
      else setPessoas(r.pessoas);
    });
    return () => { vivo = false; };
  }, [c.id, versao]);

  // e-mail com endereço bom que ainda não saiu (um lote que falhou, um cadastro corrigido)
  const semEmailAinda = (pessoas ?? []).filter((p) => p.email === "valido").length;
  const invalidos = (pessoas ?? []).filter((p) => p.email === "invalido").length;

  async function reenviar() {
    const ok = await confirmDialog({
      title: "Reenviar e-mails",
      message: `O comunicado vai por e-mail para ${semEmailAinda} ${semEmailAinda === 1 ? "pessoa que ainda não recebeu" : "pessoas que ainda não receberam"}. Quem já recebeu não recebe de novo.`,
      confirmLabel: "Reenviar",
    });
    if (!ok) return;
    setReenviando(true);
    const r = await reenviarEmailsDoComunicado(c.id);
    setReenviando(false);
    if (r.error) { toast.error(r.error); return; }
    toast.success(`${r.enviados ?? 0} e-mail(s) enviados.`);
    if (r.avisoEmail) toast.warning(r.avisoEmail);
    setVersao((v) => v + 1);
    onAtualizar();
  }

  const lista = (pessoas ?? []).filter((p) => filtro === "todos" || (filtro === "viram" ? !!p.vistoEm : !p.vistoEm));
  const s = SITUACAO[c.status];

  return (
    <DetailModal
      open
      onClose={onClose}
      width="lg"
      title={c.titulo}
      badges={<Badge variant="quiet" tone={s.tone}>{s.label}</Badge>}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Fechar</button>
          <button type="button" className="btn btn-ghost" onClick={onVer}>Ver comunicado</button>
          {c.status === "enviado" && (
            <>
              <button type="button" className="btn btn-ghost" onClick={onRetirar} style={{ color: "var(--mh-danger)" }}>Retirar</button>
              <button type="button" className="btn btn-primary" onClick={onCorrigir}>Corrigir</button>
            </>
          )}
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
        <FieldGrid>
          <Field label="Enviado em">{c.enviadoEm ? formatDateTime(c.enviadoEm) : null}</Field>
          <Field label="Enviado por">{enviadoPor ? shortName(enviadoPor) : null}</Field>
          <Field label="Recebeu">{String(c.destinatarios)}</Field>
          <Field label="Viram">{`${c.vistos} (${c.destinatarios > 0 ? Math.round((c.vistos / c.destinatarios) * 100) : 0}%)`}</Field>
          {c.por_email && <Field label="Por e-mail">{String(c.emails)}</Field>}
          <Field label="Destaque">{c.destaque ? "Sim, abre ao entrar" : "Não"}</Field>
          <Field label="Banner no Feed">{c.banner_ate ? `Até ${formatDate(c.banner_ate)}${c.banner_some_visto ? ", sai de quem já abriu" : ""}` : "Não aparece"}</Field>
        </FieldGrid>
        {c.por_email && c.status === "enviado" && pessoas && (semEmailAinda > 0 || invalidos > 0) && (
          <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap", background: "var(--surface-2)", borderRadius: 9, padding: "0.7rem 0.9rem", fontSize: "0.84rem" }}>
            <span style={{ flex: 1, minWidth: 220 }}>
              {semEmailAinda > 0 && <>{semEmailAinda} {semEmailAinda === 1 ? "pessoa ainda não recebeu" : "pessoas ainda não receberam"} o e-mail. </>}
              {invalidos > 0 && <>{invalidos} {invalidos === 1 ? "endereço está" : "endereços estão"} fora do formato no cadastro (corrija na ficha do colaborador e reenvie).</>}
            </span>
            {semEmailAinda > 0 && (
              <button type="button" className="btn btn-primary btn-sm" disabled={reenviando} onClick={() => void reenviar()}>
                {reenviando ? "Reenviando…" : `Reenviar e-mail para ${semEmailAinda}`}
              </button>
            )}
          </div>
        )}
        <DetailSection title="Quem recebeu">
          <div style={{ display: "flex", gap: "0.3rem", marginBottom: "0.6rem", flexWrap: "wrap" }}>
            {([["faltam", "Ainda não viram"], ["viram", "Viram"], ["todos", "Todos"]] as const).map(([v, l]) => (
              <button key={v} type="button" className={`btn btn-sm ${filtro === v ? "btn-primary" : "btn-ghost"}`} onClick={() => setFiltro(v)}>{l}</button>
            ))}
          </div>
          {erro ? (
            <p style={{ margin: 0, color: "var(--mh-danger)", fontSize: "0.86rem" }}>{erro}</p>
          ) : !pessoas ? (
            <p className="soft" style={{ margin: 0, fontSize: "0.86rem" }}>Carregando…</p>
          ) : lista.length === 0 ? (
            <p className="soft" style={{ margin: 0, fontSize: "0.86rem" }}>{filtro === "faltam" ? "Todos já viram." : "Ninguém aqui."}</p>
          ) : (
            <div style={{ maxHeight: 340, overflowY: "auto" }}>
              <table className="table table-linha" style={{ fontSize: "0.84rem" }}>
                <thead><tr><th>Colaborador</th><th>Viu em</th>{c.por_email && <th>E-mail</th>}</tr></thead>
                <tbody>
                  {lista.map((p) => (
                    <tr key={p.userId}>
                      <td><span className="cell-trunc" style={{ maxWidth: 260 }} title={p.nome}>{shortName(p.nome)}</span></td>
                      <td className="muted">{p.vistoEm ? formatDateTime(p.vistoEm) : "—"}</td>
                      {c.por_email && (
                        <td className="muted">
                          {p.email === "invalido" ? <Badge tone="amber">{EMAIL.invalido}</Badge> : EMAIL[p.email]}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </DetailSection>
      </div>
    </DetailModal>
  );
}
