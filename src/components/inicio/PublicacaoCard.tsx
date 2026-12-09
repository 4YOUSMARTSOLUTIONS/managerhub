"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { Award, ChevronLeft, ChevronRight, Flag, Heart, MessageCircle, MoreHorizontal, Pencil, Pin, PinOff, Send, Trash2, UserMinus, UserPlus, X } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { DetailModal } from "@/components/ui/DetailModal";
import { confirmDialog } from "@/components/ui/confirm";
import { EmojiPicker } from "@/components/inicio/EmojiPicker";
import { useRegrasDeUso } from "@/components/inicio/RegrasDeUso";
import { TextoComLinks } from "@/components/inicio/TextoComLinks";
import { CampoComMencao, ComQuem, EscolherPessoas, ListaDePessoas } from "@/components/inicio/Mencoes";
import { LinkDaPessoa } from "@/components/pessoas/LinkDaPessoa";
import {
  comentarPublicacao, comentariosDaPublicacao, curtidasDaPublicacao, curtirPublicacao, denunciarNoFeed,
  desmarcarDaPublicacao, editarPublicacao, excluirComentarioDoFeed, excluirPublicacao, fixarPublicacao,
} from "@/lib/actions/feed";
import { shortName } from "@/lib/format";
import {
  COMENTARIOS_VISIVEIS, MAX_COMENTARIO, MAX_MARCADOS, mencoesNoTexto, plural, tempoRelativo,
  type ComentarioDoFeed, type Mencionado, type PessoaDoFeed, type Publicacao,
} from "@/lib/feed";

const LIMITE_TEXTO = 420;

/**
 * Uma publicação do Feed (LUIZ, 07/12/2026), no molde do feed da extranet
 * Berry's: autor e tempo, texto com links, fotos, contadores, Curtir e
 * Comentar, os 3 últimos comentários sempre à vista (08/12/2026) e o resto em
 * "Ver anteriores", na própria publicação. Reconhecimento ganha a
 * faixa de destaque com quem foi reconhecido. Desde 09/12/2026: "com Ana,
 * Pedro e mais 3" (marcados), "@Nome" em destaque (mencionados) e "Tirar
 * minha marcação" para quem foi marcado ou mencionado.
 */
export function PublicacaoCard({
  pub, meuId, comentariosAbertos = false, onMudou, onRemovida,
}: {
  pub: Publicacao;
  meuId: string;
  comentariosAbertos?: boolean;
  /** recarregar o feed (fixar muda a ordem) */
  onMudou: () => void;
  onRemovida: (id: string) => void;
}) {
  const [curtido, setCurtido] = useState(pub.curtidoPorMim);
  const [curtidas, setCurtidas] = useState(pub.curtidas);
  const [totalComentarios, setTotalComentarios] = useState(pub.comentarios);
  /** o campo de comentário (os 3 últimos comentários aparecem sempre) */
  const [escrevendo, setEscrevendo] = useState(comentariosAbertos);
  /** todos os comentários, não só os 3 últimos (a publicação aberta pelo aviso já vem assim) */
  const [todos, setTodos] = useState(comentariosAbertos);
  const [texto, setTexto] = useState(pub.texto);
  const [editando, setEditando] = useState(false);
  const [rascunho, setRascunho] = useState(pub.texto);
  const [marcados, setMarcados] = useState<PessoaDoFeed[]>(pub.marcados);
  const [mencionados, setMencionados] = useState<Mencionado[]>(pub.mencionados);
  const [souMarcado, setSouMarcado] = useState(pub.souMarcado);
  const [rascunhoMarcados, setRascunhoMarcados] = useState<Mencionado[]>([]);
  const [rascunhoMencionados, setRascunhoMencionados] = useState<Mencionado[]>([]);
  const [marcandoNaEdicao, setMarcandoNaEdicao] = useState(false);
  /** o painel de marcar abriu pelo botão (leva o cursor); aberto ao editar, o cursor fica no texto */
  const [focarMarcacao, setFocarMarcacao] = useState(false);
  const [verTudo, setVerTudo] = useState(false);
  const [menu, setMenu] = useState(false);
  const [quemCurtiu, setQuemCurtiu] = useState<PessoaDoFeed[] | null>(null);
  const [foto, setFoto] = useState<number | null>(null);
  const [denunciando, setDenunciando] = useState<{ comentarioId: string | null } | null>(null);
  const [pendente, start] = useTransition();
  const menuRef = useRef<HTMLDivElement>(null);
  const campoEdicao = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!menu) return;
    const fora = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenu(false); };
    document.addEventListener("mousedown", fora);
    return () => document.removeEventListener("mousedown", fora);
  }, [menu]);

  // editar abre com o cursor no fim do texto
  useEffect(() => {
    if (!editando) return;
    const id = requestAnimationFrame(() => {
      const el = campoEdicao.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
    return () => cancelAnimationFrame(id);
  }, [editando]);

  async function alternarCurtida() {
    const antes = curtido;
    setCurtido(!antes);
    setCurtidas((n) => n + (antes ? -1 : 1));
    const r = await curtirPublicacao(pub.id, !antes);
    if (r.error) {
      setCurtido(antes);
      setCurtidas((n) => n + (antes ? 1 : -1));
      toast.error(r.error);
    } else if (typeof r.total === "number") {
      setCurtidas(r.total);
    }
  }

  async function verCurtidas() {
    const r = await curtidasDaPublicacao(pub.id);
    if ("error" in r) toast.error(r.error);
    else setQuemCurtiu(r);
  }

  function abrirEdicao() {
    setMenu(false);
    setRascunho(texto);
    setRascunhoMarcados(marcados.map((p) => ({ id: p.id, nome: p.nome })));
    setRascunhoMencionados(mencionados);
    setMarcandoNaEdicao(marcados.length > 0);
    setFocarMarcacao(false);
    setEditando(true);
  }

  function salvarEdicao() {
    start(async () => {
      const novosMarcados = marcandoNaEdicao ? rascunhoMarcados : [];
      const novasMencoes = mencoesNoTexto(rascunho, rascunhoMencionados);
      const r = await editarPublicacao(pub.id, rascunho, novosMarcados.map((p) => p.id), novasMencoes.map((p) => p.id));
      if (r.error) { toast.error(r.error); return; }
      const avatar = new Map(marcados.map((p) => [p.id, p.avatar]));
      setTexto(rascunho.trim());
      setMarcados(novosMarcados.map((p) => ({ ...p, avatar: avatar.get(p.id) ?? null })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")));
      setMencionados(novasMencoes);
      setEditando(false);
      toast.success("Publicação editada.");
    });
  }

  async function desmarcar() {
    setMenu(false);
    const ok = await confirmDialog({
      title: "Tirar minha marcação",
      message: "Você sai da lista de pessoas marcadas nesta publicação e o seu nome no texto deixa de ser uma menção. A publicação continua no Feed.",
      confirmLabel: "Tirar marcação", tone: "primary",
    });
    if (!ok) return;
    const r = await desmarcarDaPublicacao(pub.id);
    if (r.error) { toast.error(r.error); return; }
    setMarcados((xs) => xs.filter((p) => p.id !== meuId));
    setMencionados((xs) => xs.filter((p) => p.id !== meuId));
    setSouMarcado(false);
    toast.success("Sua marcação foi retirada.");
  }

  async function excluir() {
    setMenu(false);
    const ok = await confirmDialog({
      title: "Excluir publicação",
      message: pub.autor.id === meuId ? "A publicação sai do Feed para todos." : `A publicação de ${shortName(pub.autor.nome)} sai do Feed para todos.`,
      confirmLabel: "Excluir", tone: "danger",
    });
    if (!ok) return;
    const r = await excluirPublicacao(pub.id);
    if (r.error) { toast.error(r.error); return; }
    toast.success("Publicação excluída.");
    onRemovida(pub.id);
  }

  async function fixar() {
    setMenu(false);
    const r = await fixarPublicacao(pub.id, !pub.fixado);
    if (r.error) { toast.error(r.error); return; }
    toast.success(pub.fixado ? "Publicação solta do topo." : "Publicação fixada no topo.");
    onMudou();
  }

  const longo = texto.length > LIMITE_TEXTO && !verTudo;
  const ehReconhecimento = pub.tipo === "reconhecimento";
  const minha = pub.autor.id === meuId;

  return (
    <article className="card" style={{ padding: "0.9rem 1rem 0.6rem" }}>
      {/* cabeçalho */}
      <div style={{ display: "flex", gap: "0.65rem", alignItems: "flex-start" }}>
        <LinkDaPessoa id={pub.autor.id} title={`Ver o perfil de ${pub.autor.nome}`} style={{ display: "inline-flex", flexShrink: 0 }}>
          <Avatar name={pub.autor.nome} userId={pub.autor.id} path={pub.autor.avatar} size={40} />
        </LinkDaPessoa>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: "0.9rem", lineHeight: 1.35 }}>
            <LinkDaPessoa id={pub.autor.id} title={`Ver o perfil de ${pub.autor.nome}`} style={{ fontWeight: 700 }}>{shortName(pub.autor.nome)}</LinkDaPessoa>
            {ehReconhecimento && pub.reconhecidos.length > 0 && (
              <>
                <span className="soft"> reconheceu </span>
                {pub.reconhecidos.map((r, i) => (
                  <span key={r.id}>
                    {i > 0 && ", "}
                    <LinkDaPessoa id={r.id} title={`Ver o perfil de ${r.nome}`} style={{ fontWeight: 700 }}>{shortName(r.nome)}</LinkDaPessoa>
                  </span>
                ))}
              </>
            )}
          </div>
          <div className="soft" style={{ fontSize: "0.74rem", display: "flex", gap: "0.35rem", alignItems: "center", flexWrap: "wrap" }}>
            {pub.autor.setor && <span>{pub.autor.setor} ·</span>}
            <span title={new Date(pub.criadoEm).toLocaleString("pt-BR")}>{tempoRelativo(pub.criadoEm)}</span>
            {pub.editadoEm && <span>· editada</span>}
            {pub.fixado && <span style={{ display: "inline-flex", alignItems: "center", gap: 2, color: "var(--mh-primary-500)" }}>· <Pin size={11} /> fixada</span>}
          </div>
        </div>
        <div ref={menuRef} style={{ position: "relative" }}>
          <button type="button" className="btn btn-ghost btn-sm" aria-label="Opções da publicação" onClick={() => setMenu((v) => !v)} style={{ padding: "0.2rem 0.35rem" }}>
            <MoreHorizontal size={16} />
          </button>
          {menu && (
            <div className="card" role="menu" style={{ position: "absolute", right: 0, top: "calc(100% + 4px)", zIndex: 30, minWidth: 190, padding: "0.3rem", boxShadow: "var(--mh-shadow-e3)" }}>
              {pub.podeEditar && <ItemMenu icone={<Pencil size={14} />} rotulo="Editar" onClick={abrirEdicao} />}
              {souMarcado && !minha && <ItemMenu icone={<UserMinus size={14} />} rotulo="Tirar minha marcação" onClick={() => void desmarcar()} />}
              {pub.podeFixar && <ItemMenu icone={pub.fixado ? <PinOff size={14} /> : <Pin size={14} />} rotulo={pub.fixado ? "Soltar do topo" : "Fixar no topo"} onClick={() => void fixar()} />}
              {!minha && <ItemMenu icone={<Flag size={14} />} rotulo="Denunciar" onClick={() => { setMenu(false); setDenunciando({ comentarioId: null }); }} />}
              {pub.podeExcluir && <ItemMenu icone={<Trash2 size={14} />} rotulo="Excluir" perigo onClick={() => void excluir()} />}
            </div>
          )}
        </div>
      </div>

      {/* texto */}
      {editando ? (
        <div style={{ marginTop: "0.6rem", display: "flex", flexDirection: "column", gap: "0.4rem" }}>
          <CampoComMencao
            como="textarea" campoRef={campoEdicao} rows={4} maxLength={5000}
            valor={rascunho} onValor={setRascunho}
            mencionados={rascunhoMencionados} onMencionados={setRascunhoMencionados}
            style={{ width: "100%" }}
          />
          {marcandoNaEdicao && (
            <EscolherPessoas
              titulo="Pessoas marcadas"
              icone={<UserPlus size={15} style={{ color: "var(--mh-primary-500)" }} aria-hidden />}
              tom="neutro"
              max={MAX_MARCADOS}
              escolhidos={rascunhoMarcados}
              onMudar={setRascunhoMarcados}
              onFechar={() => { setMarcandoNaEdicao(false); setRascunhoMarcados([]); }}
              rotuloFechar="Tirar todas as marcações"
              recuo={false}
              focar={focarMarcacao}
            />
          )}
          <div style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
            {!marcandoNaEdicao && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setFocarMarcacao(true); setMarcandoNaEdicao(true); }} disabled={pendente} style={{ gap: "0.35rem" }}>
                <UserPlus size={15} /> Marcar pessoas
              </button>
            )}
            <span style={{ flex: 1 }} />
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditando(false)} disabled={pendente}>Cancelar</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={salvarEdicao} disabled={pendente}>Salvar</button>
          </div>
        </div>
      ) : texto && (
        <div style={{
          marginTop: "0.55rem", fontSize: "0.92rem", lineHeight: 1.5,
          ...(ehReconhecimento ? {
            background: "var(--mh-warning-soft)", borderRadius: 10, padding: "0.65rem 0.8rem",
            display: "flex", gap: "0.5rem", alignItems: "flex-start",
          } : {}),
        }}>
          {ehReconhecimento && <Award size={18} style={{ color: "var(--mh-warning)", flexShrink: 0, marginTop: 2 }} aria-hidden />}
          <div style={{ minWidth: 0 }}>
            <TextoComLinks texto={longo ? `${texto.slice(0, LIMITE_TEXTO).trimEnd()}…` : texto} mencionados={mencionados} />
            {longo && (
              <button type="button" onClick={() => setVerTudo(true)} style={{ background: "none", border: "none", padding: 0, marginLeft: 4, color: "var(--mh-primary-500)", cursor: "pointer", font: "inherit" }}>ver mais</button>
            )}
          </div>
        </div>
      )}

      {/* quem está junto */}
      {!editando && <ComQuem pessoas={marcados} />}

      {/* fotos */}
      {pub.fotos.length > 0 && <GradeDeFotos fotos={pub.fotos} onAbrir={setFoto} />}

      {/* contadores */}
      {(curtidas > 0 || totalComentarios > 0) && (
        <div className="soft" style={{ display: "flex", justifyContent: "space-between", fontSize: "0.78rem", marginTop: "0.55rem" }}>
          {curtidas > 0 ? (
            <button type="button" onClick={() => void verCurtidas()} style={{ background: "none", border: "none", padding: 0, color: "inherit", cursor: "pointer", font: "inherit", display: "inline-flex", alignItems: "center", gap: 4 }}>
              <Heart size={13} fill="var(--mh-danger)" stroke="var(--mh-danger)" /> {plural(curtidas, "curtida", "curtidas")}
            </button>
          ) : <span />}
          {totalComentarios > 0 && (
            <button type="button" onClick={() => setTodos(true)} style={{ background: "none", border: "none", padding: 0, color: "inherit", cursor: "pointer", font: "inherit" }}>
              {plural(totalComentarios, "comentário", "comentários")}
            </button>
          )}
        </div>
      )}

      {/* ações */}
      <div style={{ display: "flex", borderTop: "1px solid var(--mh-border)", marginTop: "0.5rem", paddingTop: "0.3rem" }}>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void alternarCurtida()} aria-pressed={curtido}
          style={{ flex: 1, justifyContent: "center", gap: "0.35rem", color: curtido ? "var(--mh-danger)" : undefined }}>
          <Heart size={16} fill={curtido ? "var(--mh-danger)" : "none"} /> Curtir
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEscrevendo((v) => !v)} aria-expanded={escrevendo}
          style={{ flex: 1, justifyContent: "center", gap: "0.35rem" }}>
          <MessageCircle size={16} /> Comentar
        </button>
      </div>

      {/* sempre montado: a lista guarda o que mudou (excluir o último e voltar a comentar não traz o antigo) */}
      <Comentarios
        postId={pub.id} iniciais={pub.ultimosComentarios} total={totalComentarios}
        todos={todos} onVerTodos={() => setTodos(true)} campoAberto={escrevendo}
        onTotal={setTotalComentarios} onDenunciar={(id) => setDenunciando({ comentarioId: id })}
      />

      {quemCurtiu && <ListaDePessoas titulo={plural(quemCurtiu.length, "curtida", "curtidas")} pessoas={quemCurtiu} onFechar={() => setQuemCurtiu(null)} />}
      {foto !== null && <FotoAmpliada fotos={pub.fotos} indice={foto} onIndice={setFoto} onFechar={() => setFoto(null)} />}
      {denunciando && (
        <DenunciaDialog
          alvo={denunciando.comentarioId ? "o comentário" : "a publicação"}
          onFechar={() => setDenunciando(null)}
          onEnviar={async (motivo) => {
            const r = await denunciarNoFeed(pub.id, denunciando.comentarioId, motivo);
            if (r.error) return r.error;
            toast.success("Denúncia enviada a quem modera o Feed.");
            setDenunciando(null);
            return null;
          }}
        />
      )}
    </article>
  );
}

function ItemMenu({ icone, rotulo, onClick, perigo = false }: { icone: React.ReactNode; rotulo: string; onClick: () => void; perigo?: boolean }) {
  return (
    <button type="button" role="menuitem" onClick={onClick}
      style={{ display: "flex", alignItems: "center", gap: "0.5rem", width: "100%", padding: "0.45rem 0.6rem", background: "none", border: "none", borderRadius: 6, cursor: "pointer", font: "inherit", fontSize: "0.84rem", textAlign: "left", color: perigo ? "var(--mh-danger)" : "var(--mh-text-1)" }}
      onMouseEnter={(e) => (e.currentTarget.style.background = "var(--mh-surface-2)")}
      onMouseLeave={(e) => (e.currentTarget.style.background = "none")}>
      {icone} {rotulo}
    </button>
  );
}

/** 1 foto inteira; 2 lado a lado; 3 = uma grande e duas; 4 = grade 2 x 2. */
function GradeDeFotos({ fotos, onAbrir }: { fotos: string[]; onAbrir: (i: number) => void }) {
  const n = fotos.length;
  const colunas = n === 1 ? "1fr" : "1fr 1fr";
  return (
    <div style={{ display: "grid", gridTemplateColumns: colunas, gap: 4, marginTop: "0.6rem", borderRadius: 10, overflow: "hidden" }}>
      {fotos.map((url, i) => (
        <button key={url} type="button" onClick={() => onAbrir(i)} aria-label={`Ampliar a foto ${i + 1}`}
          style={{
            padding: 0, border: "none", background: "var(--mh-surface-2)", cursor: "zoom-in",
            gridRow: n === 3 && i === 0 ? "span 2" : undefined,
            height: n === 1 ? "auto" : n === 3 && i === 0 ? 324 : 160,
          }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- link assinado do bucket privado, que expira */}
          <img src={url} alt="" loading="lazy" style={{ display: "block", width: "100%", height: n === 1 ? "auto" : "100%", maxHeight: n === 1 ? 520 : undefined, objectFit: n === 1 ? "contain" : "cover", background: "var(--mh-surface-2)" }} />
        </button>
      ))}
    </div>
  );
}

/**
 * Os comentários da publicação. Por padrão mostra os 3 últimos, que já chegam
 * com o feed (LUIZ, 08/12/2026); "Ver N comentários anteriores" traz o resto.
 * O campo de escrever aparece ao clicar em Comentar.
 */
function Comentarios({
  postId, iniciais, total, todos, onVerTodos, campoAberto, onTotal, onDenunciar,
}: {
  postId: string;
  iniciais: ComentarioDoFeed[];
  total: number;
  todos: boolean;
  onVerTodos: () => void;
  campoAberto: boolean;
  onTotal: (n: number) => void;
  onDenunciar: (comentarioId: string) => void;
}) {
  const [lista, setLista] = useState<ComentarioDoFeed[]>(iniciais);
  /** a lista já tem todos os comentários da publicação */
  const [completa, setCompleta] = useState(iniciais.length >= total);
  const [erro, setErro] = useState<string | null>(null);
  const [texto, setTexto] = useState("");
  const [mencionados, setMencionados] = useState<Mencionado[]>([]);
  const [enviando, start] = useTransition();
  const campo = useRef<HTMLInputElement>(null);
  const montado = useRef(false);
  const { garantir } = useRegrasDeUso();

  // "Ver anteriores" (ou a publicação aberta pelo aviso): busca a lista toda
  useEffect(() => {
    if (!todos || completa) return;
    let vivo = true;
    comentariosDaPublicacao(postId).then((r) => {
      if (!vivo) return;
      if ("error" in r) { setErro(r.error); return; }
      setErro(null);
      setLista(r);
      setCompleta(true);
      onTotal(r.length);
    });
    return () => { vivo = false; };
  }, [todos, completa, postId, onTotal]);

  // Comentar abre o campo já com o cursor nele (não na primeira montagem, que rolaria a página)
  useEffect(() => {
    if (montado.current && campoAberto) campo.current?.focus();
    montado.current = true;
  }, [campoAberto]);

  async function recarregar() {
    const r = await comentariosDaPublicacao(postId);
    if ("error" in r) { setErro(r.error); return; }
    setErro(null);
    onTotal(r.length);
    const mostrar = todos ? r : r.slice(-COMENTARIOS_VISIVEIS);
    setLista(mostrar);
    setCompleta(mostrar.length >= r.length);
  }

  async function enviar() {
    const t = texto.trim();
    if (!t) return;
    // o primeiro comentário pede o aceite das Regras de uso, como a primeira publicação
    if (!(await garantir("comentar"))) return;
    start(async () => {
      const r = await comentarPublicacao(postId, t, mencoesNoTexto(t, mencionados).map((p) => p.id));
      if (r.error) { toast.error(r.error); return; }
      setTexto("");
      setMencionados([]);
      await recarregar();
    });
  }

  async function excluir(id: string) {
    const ok = await confirmDialog({ title: "Excluir comentário", message: "O comentário sai da publicação.", confirmLabel: "Excluir", tone: "danger" });
    if (!ok) return;
    const r = await excluirComentarioDoFeed(id);
    if (r.error) { toast.error(r.error); return; }
    await recarregar();
  }

  const anteriores = Math.max(0, total - lista.length);
  const buscando = todos && !completa && !erro;
  if (lista.length === 0 && !campoAberto && !buscando && !erro) return null;

  return (
    <div style={{ borderTop: "1px solid var(--mh-border)", marginTop: "0.3rem", paddingTop: "0.6rem", display: "flex", flexDirection: "column", gap: "0.55rem" }}>
      {erro && <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--mh-danger)" }}>{erro}</p>}
      {buscando && <p className="soft" style={{ margin: 0, fontSize: "0.8rem" }}>Carregando comentários…</p>}
      {!todos && !completa && anteriores > 0 && (
        <button type="button" onClick={onVerTodos} className="soft"
          style={{ alignSelf: "flex-start", background: "none", border: "none", padding: 0, cursor: "pointer", font: "inherit", fontSize: "0.8rem", fontWeight: 600 }}>
          Ver {plural(anteriores, "comentário anterior", "comentários anteriores")}
        </button>
      )}
      {lista.map((c) => (
        <div key={c.id} style={{ display: "flex", gap: "0.5rem", alignItems: "flex-start" }}>
          <LinkDaPessoa id={c.autor.id} title={`Ver o perfil de ${c.autor.nome}`} style={{ display: "inline-flex", flexShrink: 0 }}>
            <Avatar name={c.autor.nome} userId={c.autor.id} path={c.autor.avatar} size={30} />
          </LinkDaPessoa>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ background: "var(--mh-surface-2)", borderRadius: 12, padding: "0.4rem 0.65rem", fontSize: "0.85rem", lineHeight: 1.45 }}>
              <LinkDaPessoa id={c.autor.id} title={`Ver o perfil de ${c.autor.nome}`} style={{ fontSize: "0.8rem", fontWeight: 700 }}>{shortName(c.autor.nome)}</LinkDaPessoa>
              <div><TextoComLinks texto={c.texto} mencionados={c.mencionados} /></div>
            </div>
            <div className="soft" style={{ fontSize: "0.7rem", marginTop: 2, display: "flex", gap: "0.6rem" }}>
              <span>{tempoRelativo(c.criadoEm)}</span>
              {c.podeExcluir
                ? <button type="button" onClick={() => void excluir(c.id)} style={{ background: "none", border: "none", padding: 0, color: "inherit", cursor: "pointer", font: "inherit" }}>Excluir</button>
                : <button type="button" onClick={() => onDenunciar(c.id)} style={{ background: "none", border: "none", padding: 0, color: "inherit", cursor: "pointer", font: "inherit" }}>Denunciar</button>}
            </div>
          </div>
        </div>
      ))}
      {campoAberto && (
        <div style={{ display: "flex", gap: "0.35rem", alignItems: "center" }}>
          <CampoComMencao
            como="input" campoRef={campo} placeholder="Escreva um comentário (@ para mencionar)" maxLength={MAX_COMENTARIO}
            valor={texto} onValor={setTexto} mencionados={mencionados} onMencionados={setMencionados}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void enviar(); } }}
            disabled={enviando}
          />
          <EmojiPicker campoRef={campo} onChange={setTexto} desabilitado={enviando} />
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void enviar()} disabled={enviando || !texto.trim()} aria-label="Enviar comentário" style={{ padding: "0.35rem 0.5rem" }}>
            <Send size={15} />
          </button>
        </div>
      )}
    </div>
  );
}

function FotoAmpliada({ fotos, indice, onIndice, onFechar }: { fotos: string[]; indice: number; onIndice: (i: number) => void; onFechar: () => void }) {
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" && indice < fotos.length - 1) onIndice(indice + 1);
      if (e.key === "ArrowLeft" && indice > 0) onIndice(indice - 1);
    };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, [indice, fotos.length, onIndice]);
  if (typeof document === "undefined") return null;
  const seta = { position: "absolute" as const, top: "50%", transform: "translateY(-50%)", background: "rgba(0,0,0,0.5)", color: "#fff", border: "none", borderRadius: 999, width: 40, height: 40, display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer" };
  return createPortal(
    <div style={{ position: "fixed", inset: 0, background: "rgba(3, 6, 14, 0.88)", zIndex: 80, display: "flex", alignItems: "center", justifyContent: "center", padding: "3rem 1rem" }}>
      <button type="button" onClick={onFechar} aria-label="Fechar" style={{ position: "absolute", top: 14, right: 14, background: "rgba(0,0,0,0.5)", color: "#fff", border: "none", borderRadius: 999, width: 38, height: 38, display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><X size={20} /></button>
      {/* eslint-disable-next-line @next/next/no-img-element -- link assinado do bucket privado */}
      <img src={fotos[indice]} alt="" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", borderRadius: 6 }} />
      {indice > 0 && <button type="button" aria-label="Foto anterior" onClick={() => onIndice(indice - 1)} style={{ ...seta, left: 14 }}><ChevronLeft size={22} /></button>}
      {indice < fotos.length - 1 && <button type="button" aria-label="Próxima foto" onClick={() => onIndice(indice + 1)} style={{ ...seta, right: 14 }}><ChevronRight size={22} /></button>}
    </div>,
    document.body,
  );
}

function DenunciaDialog({ alvo, onFechar, onEnviar }: { alvo: string; onFechar: () => void; onEnviar: (motivo: string) => Promise<string | null> }) {
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, start] = useTransition();
  return (
    <DetailModal
      open onClose={onFechar} title={`Denunciar ${alvo}`} width="sm"
      footer={
        <>
          <span />
          <div style={{ display: "flex", gap: "0.4rem" }}>
            <button type="button" className="btn btn-ghost" onClick={onFechar} disabled={enviando}>Cancelar</button>
            <button type="button" className="btn btn-danger" disabled={enviando}
              onClick={() => start(async () => { const e = await onEnviar(motivo); if (e) setErro(e); })}>
              Denunciar
            </button>
          </div>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
        <p className="soft" style={{ margin: 0, fontSize: "0.82rem" }}>
          O proprietário e o administrador recebem a denúncia e decidem se tiram do ar. Quem publicou não fica sabendo quem denunciou.
        </p>
        <textarea className="input" rows={3} placeholder="O que há de errado (opcional)" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} />
        {erro && <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--mh-danger)" }}>{erro}</p>}
      </div>
    </DetailModal>
  );
}
