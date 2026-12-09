"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Award, ImagePlus, Loader2, UserPlus, X } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { EmojiPicker } from "@/components/inicio/EmojiPicker";
import { CampoComMencao, EscolherPessoas } from "@/components/inicio/Mencoes";
import { LinkRegrasDeUso, useRegrasDeUso } from "@/components/inicio/RegrasDeUso";
import { publicarNoFeed } from "@/lib/actions/feed";
import { juntarArquivos } from "@/lib/enviar-arquivos";
import { prepararArquivos } from "@/lib/reduzir-imagem";
import { shortName } from "@/lib/format";
import { MAX_FOTOS, MAX_MARCADOS, MAX_TEXTO, mencoesNoTexto, type Mencionado } from "@/lib/feed";

const MIMES_FOTO = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const TAMANHO_FOTO = 10 * 1024 * 1024;
const MAX_RECONHECIDOS = 10;

export type PessoaParaReconhecer = { id: string; nome: string };

/**
 * Caixa de publicar do Início (LUIZ, 07/12/2026): texto, até 4 fotos
 * (reduzidas no navegador antes de subir), "Reconhecer alguém" e emoji.
 * Desde 09/12/2026, "Marcar pessoas" (até 20) e "@" no texto para mencionar.
 * A primeira publicação pede o aceite das Regras de uso do Feed. As pessoas
 * das sugestões vêm de PessoasDoFeedProvider.
 */
export function NovaPublicacao({
  eu, onPublicada,
}: {
  eu: { id: string; nome: string; avatar: string | null };
  onPublicada: () => void;
}) {
  const [texto, setTexto] = useState("");
  const [fotos, setFotos] = useState<{ arquivo: File; url: string }[]>([]);
  const [preparando, setPreparando] = useState(false);
  const [reconhecendo, setReconhecendo] = useState(false);
  const [reconhecidos, setReconhecidos] = useState<PessoaParaReconhecer[]>([]);
  const [marcando, setMarcando] = useState(false);
  const [marcados, setMarcados] = useState<Mencionado[]>([]);
  const [mencionados, setMencionados] = useState<Mencionado[]>([]);
  const { garantir } = useRegrasDeUso();
  const [enviando, start] = useTransition();
  const campo = useRef<HTMLTextAreaElement>(null);
  const seletor = useRef<HTMLInputElement>(null);

  // solta as prévias das fotos ao sair
  const fotosRef = useRef(fotos);
  useEffect(() => { fotosRef.current = fotos; }, [fotos]);
  useEffect(() => () => { for (const f of fotosRef.current) URL.revokeObjectURL(f.url); }, []);

  const ocupado = enviando || preparando;
  const ehReconhecimento = reconhecendo && reconhecidos.length > 0;
  const temAlgo = texto.trim().length > 0 || fotos.length > 0 || reconhecidos.length > 0 || marcados.length > 0;
  // o que falta para publicar, dito na tela ao clicar (o botão apagado sem
  // explicação confundia: LUIZ, 07/12/2026)
  const [falta, setFalta] = useState<string | null>(null);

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

  async function publicar() {
    if (ocupado) return;
    if (reconhecendo && reconhecidos.length === 0) {
      setFalta("Escolha quem você quer reconhecer.");
      return;
    }
    if (ehReconhecimento && !texto.trim()) {
      setFalta("Para publicar o reconhecimento, escreva o motivo no campo de texto.");
      campo.current?.focus();
      return;
    }
    if (!texto.trim() && fotos.length === 0) {
      setFalta("Escreva algo ou escolha uma foto.");
      campo.current?.focus();
      return;
    }
    setFalta(null);
    if (!(await garantir("publicar"))) return;
    enviar();
  }

  function enviar() {
    start(async () => {
      const fd = new FormData();
      fd.set("texto", texto);
      fd.set("tipo", ehReconhecimento ? "reconhecimento" : "post");
      fd.set("reconhecidos", JSON.stringify(ehReconhecimento ? reconhecidos.map((p) => p.id) : []));
      const mencoes = mencoesNoTexto(texto, mencionados);
      fd.set("marcados", JSON.stringify(marcando ? marcados.map((p) => p.id) : []));
      fd.set("mencoes", JSON.stringify(mencoes.map((p) => p.id)));
      const avisou = (marcando && marcados.length > 0) || mencoes.length > 0;
      const naoFoi = await juntarArquivos(fd, [{ campo: "fotos", arquivos: fotos.map((f) => f.arquivo) }]);
      if (naoFoi) { toast.error(naoFoi); return; }
      const r = await publicarNoFeed(fd);
      if (r.error) { toast.error(r.error); return; }
      for (const f of fotos) URL.revokeObjectURL(f.url);
      setTexto("");
      setFotos([]);
      setReconhecidos([]);
      setReconhecendo(false);
      setMarcados([]);
      setMarcando(false);
      setMencionados([]);
      toast.success(ehReconhecimento
        ? "Reconhecimento publicado. Quem você reconheceu foi avisado."
        : avisou ? "Publicado no Feed. Quem você marcou ou mencionou foi avisado." : "Publicado no Feed.");
      onPublicada();
    });
  }

  return (
    <div className="card" style={{ padding: "0.85rem 1rem" }}>
      <div style={{ display: "flex", gap: "0.65rem", alignItems: "flex-start" }}>
        <Avatar name={eu.nome} userId={eu.id} path={eu.avatar} size={40} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <CampoComMencao
            como="textarea"
            campoRef={campo}
            rows={texto ? 4 : 2}
            maxLength={MAX_TEXTO}
            valor={texto}
            onValor={(v) => { setTexto(v); setFalta(null); }}
            mencionados={mencionados}
            onMencionados={setMencionados}
            disabled={enviando}
            placeholder={ehReconhecimento
              ? `Conte por que ${reconhecidos.length === 1 ? shortName(reconhecidos[0].nome) : "essas pessoas"} merece${reconhecidos.length === 1 ? "" : "m"} o reconhecimento`
              : `Compartilhe algo com a equipe, ${shortName(eu.nome).split(" ")[0]}. Use @ para mencionar alguém`}
            style={{ resize: "vertical", minHeight: 56, width: "100%" }}
          />
        </div>
      </div>

      {reconhecendo && (
        <EscolherPessoas
          titulo="Quem você quer reconhecer?"
          icone={<Award size={15} style={{ color: "var(--mh-warning)" }} aria-hidden />}
          tom="destaque"
          max={MAX_RECONHECIDOS}
          escolhidos={reconhecidos}
          onMudar={(p) => { setReconhecidos(p); setFalta(null); }}
          onFechar={() => { setReconhecendo(false); setReconhecidos([]); setFalta(null); }}
          rotuloFechar="Desistir do reconhecimento"
        />
      )}

      {marcando && (
        <EscolherPessoas
          titulo="Quem está com você?"
          icone={<UserPlus size={15} style={{ color: "var(--mh-primary-500)" }} aria-hidden />}
          tom="neutro"
          max={MAX_MARCADOS}
          escolhidos={marcados}
          onMudar={(p) => { setMarcados(p); setFalta(null); }}
          onFechar={() => { setMarcando(false); setMarcados([]); }}
          rotuloFechar="Desistir de marcar pessoas"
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
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setReconhecendo((v) => !v); setFalta(null); }} disabled={enviando}
          aria-pressed={reconhecendo} style={{ gap: "0.35rem", color: reconhecendo ? "var(--mh-warning)" : undefined }}>
          <Award size={15} /> <span>Reconhecer<span className="so-desktop"> alguém</span></span>
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMarcando((v) => !v)} disabled={enviando}
          aria-pressed={marcando} style={{ gap: "0.35rem", color: marcando ? "var(--mh-primary-500)" : undefined }}>
          <UserPlus size={15} /> <span>Marcar<span className="so-desktop"> pessoas</span></span>
        </button>
        <EmojiPicker campoRef={campo} onChange={setTexto} desabilitado={enviando} />
        <span style={{ flex: 1 }} />
        <button type="button" className="btn btn-primary btn-sm" onClick={() => void publicar()} disabled={ocupado || !temAlgo}>
          {enviando ? "Publicando…" : "Publicar"}
        </button>
      </div>

      {falta && (
        <p className="inicio-recuo" role="alert" style={{ margin: "0.45rem 0 0", fontSize: "0.8rem", color: "var(--mh-warning)" }}>{falta}</p>
      )}
      <div className="inicio-recuo" style={{ marginTop: "0.45rem" }}>
        <LinkRegrasDeUso />
      </div>
    </div>
  );
}

