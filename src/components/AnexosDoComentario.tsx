"use client";

import { useCallback, useRef, useState } from "react";
import { Paperclip, X } from "lucide-react";
import { toast } from "sonner";
import { MAX_ANEXOS_COMENTARIO } from "@/lib/uploads";

/**
 * Arquivos que vão junto de um comentário (LUIZ, 03/12/2026): ações e chamados.
 *
 * A tela guarda os arquivos até o envio. A preparação (reduzir a foto grande,
 * conferir tipo e tamanho) é de cada módulo, porque as regras mudam: a ação
 * aceita Office, o chamado só imagem e PDF. O que a regra recusa é avisado na
 * hora, nunca descartado calado.
 */
export type Preparo = (lista: File[]) => Promise<{ aceitos: File[]; recusas: string[] }>;

export function useAnexosDoComentario(preparar: Preparo, max = MAX_ANEXOS_COMENTARIO) {
  const [arquivos, setArquivos] = useState<File[]>([]);
  const [preparando, setPreparando] = useState(false);

  const adicionar = async (lista: File[]) => {
    if (lista.length === 0) return;
    const vagas = max - arquivos.length;
    if (vagas <= 0) { toast.error(`No máximo ${max} arquivos por comentário.`); return; }
    setPreparando(true);
    try {
      const { aceitos, recusas } = await preparar(lista.slice(0, vagas));
      for (const r of recusas) toast.error(r);
      if (lista.length > vagas) toast.error(`No máximo ${max} arquivos por comentário: ${lista.length - vagas} ficaram de fora.`);
      if (aceitos.length) setArquivos((atuais) => [...atuais, ...aceitos]);
    } finally {
      setPreparando(false);
    }
  };

  /** Print colado no texto vira anexo; texto colado segue como texto. */
  const colar = (e: React.ClipboardEvent) => {
    const colados = Array.from(e.clipboardData.files ?? []);
    if (colados.length === 0) return;
    if (!e.clipboardData.getData("text/plain")) e.preventDefault();
    // "image.png" de todo print vira "print 14h05m32s.png", para distinguir na lista
    const hora = new Date().toLocaleTimeString("pt-BR").replace(/^(\d+):(\d+):(\d+)$/, "$1h$2m$3s");
    void adicionar(colados.map((f, i) => (/^image\.\w+$/i.test(f.name)
      ? new File([f], `print ${hora}${i ? ` (${i + 1})` : ""}.${f.name.split(".").pop()}`, { type: f.type })
      : f)));
  };

  const tirar = (i: number) => setArquivos((atuais) => atuais.filter((_, j) => j !== i));
  // estável: os painéis limpam ao abrir outro item, dentro do efeito
  const limpar = useCallback(() => setArquivos([]), []);

  return { arquivos, preparando, adicionar, colar, tirar, limpar, cheio: arquivos.length >= max };
}

const tamanhoLegivel = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** Os arquivos escolhidos, cada um com o X para tirar antes de enviar. */
export function ArquivosEscolhidos({ arquivos, onTirar, desabilitado }: {
  arquivos: File[];
  onTirar: (i: number) => void;
  desabilitado?: boolean;
}) {
  if (arquivos.length === 0) return null;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem", marginTop: "0.45rem" }}>
      {arquivos.map((f, i) => (
        <span key={`${f.name}-${i}`} className="reg-chip" style={{ border: "1px solid var(--border)", fontSize: "0.78rem", gap: "0.3rem" }}>
          <Paperclip size={12} aria-hidden />
          <span style={{ maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={f.name}>{f.name}</span>
          <span className="soft">{tamanhoLegivel(f.size)}</span>
          <button type="button" aria-label={`Tirar ${f.name}`} title="Tirar do comentário" disabled={desabilitado}
            onClick={() => onTirar(i)}
            style={{ background: "none", border: "none", padding: 0, cursor: "pointer", color: "var(--text-muted)", lineHeight: 0 }}>
            <X size={13} />
          </button>
        </span>
      ))}
    </div>
  );
}

/** O botão Anexar, com a dica do que entra (e o "preparando" enquanto reduz fotos). */
export function BotaoAnexar({ accept, onEscolher, desabilitado, preparando, dica }: {
  accept: string;
  onEscolher: (arquivos: File[]) => void;
  desabilitado?: boolean;
  preparando?: boolean;
  dica: string;
}) {
  const seletor = useRef<HTMLInputElement>(null);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", minWidth: 0 }}>
      <input ref={seletor} type="file" multiple hidden accept={accept}
        onChange={(e) => {
          // o FileList esvazia quando o campo é limpo: copiar antes
          const escolhidos = Array.from(e.target.files ?? []);
          e.target.value = "";
          onEscolher(escolhidos);
        }} />
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => seletor.current?.click()} disabled={desabilitado || preparando}>
        <Paperclip size={14} aria-hidden /> Anexar
      </button>
      <span className="soft" style={{ fontSize: "0.74rem" }}>{preparando ? "Preparando os arquivos…" : dica}</span>
    </div>
  );
}
