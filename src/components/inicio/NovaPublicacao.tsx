"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Award, ImagePlus, Loader2, X } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { DetailModal } from "@/components/ui/DetailModal";
import { EmojiPicker } from "@/components/inicio/EmojiPicker";
import { aceitarRegrasDoFeed, publicarNoFeed } from "@/lib/actions/feed";
import { juntarArquivos } from "@/lib/enviar-arquivos";
import { prepararArquivos } from "@/lib/reduzir-imagem";
import { shortName } from "@/lib/format";
import { MAX_FOTOS, MAX_TEXTO } from "@/lib/feed";

const MIMES_FOTO = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const TAMANHO_FOTO = 10 * 1024 * 1024;
const MAX_RECONHECIDOS = 10;

export type PessoaParaReconhecer = { id: string; nome: string };

const normalizar = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/**
 * Caixa de publicar do Início (LUIZ, 07/12/2026): texto, até 4 fotos
 * (reduzidas no navegador antes de subir), "Reconhecer alguém" e emoji.
 * A primeira publicação pede o aceite das regras de convivência.
 */
export function NovaPublicacao({
  eu, pessoas, regrasAceitas, onPublicada,
}: {
  eu: { id: string; nome: string; avatar: string | null };
  pessoas: PessoaParaReconhecer[];
  regrasAceitas: boolean;
  onPublicada: () => void;
}) {
  const [texto, setTexto] = useState("");
  const [fotos, setFotos] = useState<{ arquivo: File; url: string }[]>([]);
  const [preparando, setPreparando] = useState(false);
  const [reconhecendo, setReconhecendo] = useState(false);
  const [reconhecidos, setReconhecidos] = useState<PessoaParaReconhecer[]>([]);
  const [aceitas, setAceitas] = useState(regrasAceitas);
  const [regras, setRegras] = useState(false);
  const [enviando, start] = useTransition();
  const campo = useRef<HTMLTextAreaElement>(null);
  const seletor = useRef<HTMLInputElement>(null);

  // solta as prévias das fotos ao sair
  const fotosRef = useRef(fotos);
  useEffect(() => { fotosRef.current = fotos; }, [fotos]);
  useEffect(() => () => { for (const f of fotosRef.current) URL.revokeObjectURL(f.url); }, []);

  const ocupado = enviando || preparando;
  const ehReconhecimento = reconhecendo && reconhecidos.length > 0;
  const pronto = ehReconhecimento ? texto.trim().length > 0 : texto.trim().length > 0 || fotos.length > 0;

  async function escolherFotos(lista: FileList | null) {
    const escolhidas = Array.from(lista ?? []);
    if (seletor.current) seletor.current.value = "";
    if (escolhidas.length === 0) return;
    const cabem = MAX_FOTOS - fotos.length;
    if (cabem <= 0) { toast.error(`Uma publicação leva no máximo ${MAX_FOTOS} fotos.`); return; }
    if (escolhidas.length > cabem) toast.error(`Uma publicação leva no máximo ${MAX_FOTOS} fotos. Ficaram as ${cabem} primeiras.`);
    setPreparando(true);
    try {
      const { aceitos, recusas } = await prepararArquivos(escolhidas.slice(0, cabem), TAMANHO_FOTO, MIMES_FOTO);
      for (const r of recusas) toast.error(r);
      setFotos((atuais) => [...atuais, ...aceitos.map((arquivo) => ({ arquivo, url: URL.createObjectURL(arquivo) }))]);
    } finally {
      setPreparando(false);
    }
  }

  function tirarFoto(i: number) {
    setFotos((atuais) => {
      URL.revokeObjectURL(atuais[i].url);
      return atuais.filter((_, j) => j !== i);
    });
  }

  function publicar() {
    if (!pronto || ocupado) return;
    if (!aceitas) { setRegras(true); return; }
    enviar();
  }

  function enviar() {
    start(async () => {
      const fd = new FormData();
      fd.set("texto", texto);
      fd.set("tipo", ehReconhecimento ? "reconhecimento" : "post");
      fd.set("reconhecidos", JSON.stringify(ehReconhecimento ? reconhecidos.map((p) => p.id) : []));
      const naoFoi = await juntarArquivos(fd, [{ campo: "fotos", arquivos: fotos.map((f) => f.arquivo) }]);
      if (naoFoi) { toast.error(naoFoi); return; }
      const r = await publicarNoFeed(fd);
      if (r.error) { toast.error(r.error); return; }
      for (const f of fotos) URL.revokeObjectURL(f.url);
      setTexto("");
      setFotos([]);
      setReconhecidos([]);
      setReconhecendo(false);
      toast.success(ehReconhecimento ? "Reconhecimento publicado. Quem você reconheceu foi avisado." : "Publicado no Início.");
      onPublicada();
    });
  }

  return (
    <div className="card" style={{ padding: "0.85rem 1rem" }}>
      <div style={{ display: "flex", gap: "0.65rem", alignItems: "flex-start" }}>
        <Avatar name={eu.nome} userId={eu.id} path={eu.avatar} size={40} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <textarea
            ref={campo}
            className="input"
            rows={texto ? 4 : 2}
            maxLength={MAX_TEXTO}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            disabled={enviando}
            placeholder={ehReconhecimento
              ? `Conte por que ${reconhecidos.length === 1 ? shortName(reconhecidos[0].nome) : "essas pessoas"} merece${reconhecidos.length === 1 ? "" : "m"} o reconhecimento`
              : `Compartilhe algo com a equipe, ${shortName(eu.nome).split(" ")[0]}`}
            style={{ resize: "vertical", minHeight: 56 }}
          />
        </div>
      </div>

      {reconhecendo && (
        <EscolherReconhecidos
          pessoas={pessoas}
          meuId={eu.id}
          escolhidos={reconhecidos}
          onMudar={setReconhecidos}
          onFechar={() => { setReconhecendo(false); setReconhecidos([]); }}
        />
      )}

      {fotos.length > 0 && (
        <div className="inicio-recuo" style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: "0.6rem" }}>
          {fotos.map((f, i) => (
            <div key={f.url} style={{ position: "relative", width: 84, height: 84, borderRadius: 8, overflow: "hidden", background: "var(--mh-surface-2)" }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- prévia local (blob:) */}
              <img src={f.url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
              <button type="button" onClick={() => tirarFoto(i)} disabled={enviando} aria-label={`Tirar a foto ${i + 1}`}
                style={{ position: "absolute", top: 3, right: 3, width: 22, height: 22, borderRadius: 999, border: "none", background: "rgba(0,0,0,0.6)", color: "#fff", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
                <X size={13} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="inicio-recuo" style={{ display: "flex", alignItems: "center", gap: "0.25rem", marginTop: "0.6rem", flexWrap: "wrap" }}>
        <input ref={seletor} type="file" accept={MIMES_FOTO.join(",")} multiple hidden onChange={(e) => void escolherFotos(e.target.files)} />
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => seletor.current?.click()} disabled={ocupado || fotos.length >= MAX_FOTOS}
          title={`Até ${MAX_FOTOS} fotos`} style={{ gap: "0.35rem" }}>
          {preparando ? <Loader2 size={15} className="spin" /> : <ImagePlus size={15} />} Foto
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setReconhecendo((v) => !v)} disabled={enviando}
          aria-pressed={reconhecendo} style={{ gap: "0.35rem", color: reconhecendo ? "var(--mh-warning)" : undefined }}>
          <Award size={15} /> Reconhecer<span className="so-desktop">&nbsp;alguém</span>
        </button>
        <EmojiPicker campoRef={campo} onChange={setTexto} desabilitado={enviando} />
        <span style={{ flex: 1 }} />
        <button type="button" className="btn btn-primary btn-sm" onClick={publicar} disabled={!pronto || ocupado || (reconhecendo && reconhecidos.length === 0)}>
          {enviando ? "Publicando…" : "Publicar"}
        </button>
      </div>

      {regras && (
        <RegrasDeConvivencia
          onCancelar={() => setRegras(false)}
          onAceitar={async () => {
            const r = await aceitarRegrasDoFeed();
            if (r.error) { toast.error(r.error); return; }
            setAceitas(true);
            setRegras(false);
            enviar();
          }}
        />
      )}
    </div>
  );
}

function EscolherReconhecidos({
  pessoas, meuId, escolhidos, onMudar, onFechar,
}: {
  pessoas: PessoaParaReconhecer[];
  meuId: string;
  escolhidos: PessoaParaReconhecer[];
  onMudar: (p: PessoaParaReconhecer[]) => void;
  onFechar: () => void;
}) {
  const [busca, setBusca] = useState("");
  const termo = normalizar(busca.trim());
  const ja = useMemo(() => new Set(escolhidos.map((p) => p.id)), [escolhidos]);
  const achados = useMemo(() => {
    if (termo.length < 2) return [];
    return pessoas.filter((p) => p.id !== meuId && !ja.has(p.id) && normalizar(p.nome).includes(termo)).slice(0, 8);
  }, [pessoas, termo, meuId, ja]);
  const cheio = escolhidos.length >= MAX_RECONHECIDOS;

  return (
    <div className="inicio-recuo-m" style={{ marginTop: "0.6rem", background: "var(--mh-warning-soft)", borderRadius: 10, padding: "0.6rem 0.7rem" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.82rem", fontWeight: 600 }}>
        <Award size={15} style={{ color: "var(--mh-warning)" }} aria-hidden />
        Quem você quer reconhecer?
        <span style={{ flex: 1 }} />
        <button type="button" onClick={onFechar} aria-label="Desistir do reconhecimento"
          style={{ background: "none", border: "none", cursor: "pointer", color: "var(--mh-text-2)", display: "inline-flex" }}><X size={15} /></button>
      </div>
      {escolhidos.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: "0.45rem" }}>
          {escolhidos.map((p) => (
            <span key={p.id} title={p.nome} style={{ display: "inline-flex", alignItems: "center", gap: 4, background: "var(--mh-surface-1)", border: "1px solid var(--mh-border)", borderRadius: 999, padding: "0.15rem 0.3rem 0.15rem 0.2rem", fontSize: "0.8rem" }}>
              <Avatar name={p.nome} userId={p.id} size={20} />
              {shortName(p.nome)}
              <button type="button" onClick={() => onMudar(escolhidos.filter((x) => x.id !== p.id))} aria-label={`Tirar ${shortName(p.nome)}`}
                style={{ background: "none", border: "none", cursor: "pointer", color: "var(--mh-text-2)", display: "inline-flex", padding: 0 }}><X size={13} /></button>
            </span>
          ))}
        </div>
      )}
      {!cheio && (
        <div style={{ position: "relative", marginTop: "0.45rem" }}>
          <input className="input" placeholder="Digite o nome" value={busca} onChange={(e) => setBusca(e.target.value)} autoFocus />
          {achados.length > 0 && (
            <div className="card" role="listbox" style={{ position: "absolute", left: 0, right: 0, top: "calc(100% + 4px)", zIndex: 30, padding: "0.25rem", boxShadow: "var(--mh-shadow-e3)", maxHeight: 280, overflowY: "auto" }}>
              {achados.map((p) => (
                <button key={p.id} type="button" role="option" aria-selected={false}
                  onClick={() => { onMudar([...escolhidos, p]); setBusca(""); }}
                  style={{ display: "flex", alignItems: "center", gap: "0.5rem", width: "100%", padding: "0.35rem 0.5rem", background: "none", border: "none", borderRadius: 6, cursor: "pointer", font: "inherit", fontSize: "0.85rem", textAlign: "left", color: "var(--mh-text-1)" }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "var(--mh-surface-2)")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = "none")}>
                  <Avatar name={p.nome} userId={p.id} size={24} />
                  {p.nome}
                </button>
              ))}
            </div>
          )}
          {termo.length >= 2 && achados.length === 0 && (
            <p className="soft" style={{ margin: "0.3rem 0 0", fontSize: "0.78rem" }}>Ninguém com esse nome entre os colaboradores ativos.</p>
          )}
        </div>
      )}
    </div>
  );
}

function RegrasDeConvivencia({ onAceitar, onCancelar }: { onAceitar: () => Promise<void>; onCancelar: () => void }) {
  const [aceitando, start] = useTransition();
  return (
    <DetailModal
      open onClose={onCancelar} title="Regras de convivência do Início" width="sm"
      footer={
        <>
          <span />
          <div style={{ display: "flex", gap: "0.4rem" }}>
            <button type="button" className="btn btn-ghost" onClick={onCancelar} disabled={aceitando}>Cancelar</button>
            <button type="button" className="btn btn-primary" disabled={aceitando} onClick={() => start(onAceitar)}>
              {aceitando ? "Publicando…" : "Li e aceito, publicar"}
            </button>
          </div>
        </>
      }
    >
      <div style={{ fontSize: "0.88rem", lineHeight: 1.55 }}>
        <p style={{ margin: "0 0 0.6rem" }}>O Início é o espaço da empresa toda. Antes da sua primeira publicação, combine com a gente:</p>
        <ul style={{ margin: 0, paddingLeft: "1.1rem", listStyle: "disc", display: "flex", flexDirection: "column", gap: "0.35rem" }}>
          <li>Respeito sempre: nada de ofensa, preconceito, assédio ou exposição de colegas.</li>
          <li>Foto de colega só com a concordância dele. Nada de documento, tela com dado pessoal, dado de cliente ou informação interna sigilosa.</li>
          <li>Sem propaganda, política partidária ou corrente.</li>
          <li>Tudo o que você publica sai com o seu nome e é visto por toda a empresa.</li>
          <li>Qualquer pessoa pode denunciar uma publicação, e o proprietário e o administrador podem tirar do ar o que fugir destas regras.</li>
        </ul>
      </div>
    </DetailModal>
  );
}
