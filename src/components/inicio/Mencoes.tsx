"use client";

import {
  createContext, useContext, useMemo, useRef, useState,
  type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject,
} from "react";
import { X } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { DetailModal } from "@/components/ui/DetailModal";
import { LinkDaPessoa } from "@/components/pessoas/LinkDaPessoa";
import { nomesSemHomonimo, shortName } from "@/lib/format";
import { plural, type Mencionado, type PessoaDoFeed } from "@/lib/feed";

/**
 * Marcar pessoas e mencionar com @ no Feed (LUIZ, 09/12/2026).
 *
 * - `PessoasDoFeedProvider`: os colaboradores ativos, para as sugestões.
 * - `CampoComMencao`: textarea ou input em que "@" abre a lista de pessoas;
 *   escolher insere "@Nome" e guarda quem foi mencionado.
 * - `EscolherPessoas`: busca com fichas (reconhecer e marcar).
 * - `ComQuem`: o "com Ana, Pedro e mais 3" da publicação.
 */

const normalizar = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

type PessoasDoFeed = {
  pessoas: Mencionado[];
  meuId: string;
  /** como o nome entra no texto: reduzido, ou inteiro se houver homônimo reduzido */
  rotulo: (nome: string) => string;
};

const Contexto = createContext<PessoasDoFeed>({ pessoas: [], meuId: "", rotulo: shortName });

export function PessoasDoFeedProvider({ pessoas, meuId, children }: { pessoas: Mencionado[]; meuId: string; children: ReactNode }) {
  const valor = useMemo(() => ({ pessoas, meuId, rotulo: nomesSemHomonimo(pessoas.map((p) => p.nome)) }), [pessoas, meuId]);
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export const usePessoasDoFeed = () => useContext(Contexto);

/**
 * Cada palavra do termo é o começo de uma palavra do nome (sem acento, sem
 * caixa): "ana" acha ANA MARIA, não JULIANA; "ana sil" acha ANA MARIA SILVA.
 */
function casa(nome: string, termo: string): boolean {
  const palavras = normalizar(nome).split(/\s+/);
  return normalizar(termo).split(/\s+/).filter(Boolean).every((p) => palavras.some((w) => w.startsWith(p)));
}

/** O "@termo" que está sendo digitado logo antes do cursor (até 3 palavras). */
const DIGITANDO = /(?:^|[\s(])@([\p{L}\p{N}'.-]*(?: [\p{L}\p{N}'.-]*){0,2})$/u;

type Campo = HTMLTextAreaElement | HTMLInputElement;

export function CampoComMencao({
  como, campoRef, valor, onValor, mencionados, onMencionados, onKeyDown,
  className = "input", rows, maxLength, placeholder, disabled, style, autoFocus,
}: {
  como: "textarea" | "input";
  campoRef: RefObject<Campo | null>;
  valor: string;
  onValor: (v: string) => void;
  mencionados: Mencionado[];
  onMencionados: (m: Mencionado[]) => void;
  onKeyDown?: (e: KeyboardEvent<Campo>) => void;
  className?: string;
  rows?: number;
  maxLength?: number;
  placeholder?: string;
  disabled?: boolean;
  style?: CSSProperties;
  autoFocus?: boolean;
}) {
  const { pessoas, meuId, rotulo } = usePessoasDoFeed();
  const [busca, setBusca] = useState<{ inicio: number; termo: string } | null>(null);
  const [ativo, setAtivo] = useState(0);

  const achados = useMemo(() => {
    if (!busca || !busca.termo.trim()) return [];
    return pessoas.filter((p) => p.id !== meuId && casa(p.nome, busca.termo)).slice(0, 6);
  }, [busca, pessoas, meuId]);
  const aberta = achados.length > 0;

  function conferir(texto: string, cursor: number | null) {
    if (cursor === null) { setBusca(null); return; }
    const m = texto.slice(0, cursor).match(DIGITANDO);
    if (!m) { setBusca(null); return; }
    const termo = m[1];
    setBusca({ inicio: cursor - termo.length - 1, termo });
    setAtivo(0);
  }

  function escolher(p: Mencionado) {
    if (!busca) return;
    const r = rotulo(p.nome);
    const fim = busca.inicio + 1 + busca.termo.length;
    const depois = valor.slice(fim);
    const inserido = `@${r}${depois.startsWith(" ") ? "" : " "}`;
    const novo = valor.slice(0, busca.inicio) + inserido + depois;
    onValor(maxLength ? novo.slice(0, maxLength) : novo);
    if (!mencionados.some((x) => x.id === p.id)) onMencionados([...mencionados, { id: p.id, nome: p.nome }]);
    setBusca(null);
    const pos = busca.inicio + inserido.length + (depois.startsWith(" ") ? 1 : 0);
    requestAnimationFrame(() => {
      const el = campoRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(pos, pos);
    });
  }

  function tecla(e: KeyboardEvent<Campo>) {
    if (aberta) {
      if (e.key === "ArrowDown") { e.preventDefault(); setAtivo((i) => (i + 1) % achados.length); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); setAtivo((i) => (i - 1 + achados.length) % achados.length); return; }
      if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); escolher(achados[Math.min(ativo, achados.length - 1)]); return; }
      if (e.key === "Escape") { e.preventDefault(); setBusca(null); return; }
    }
    onKeyDown?.(e);
  }

  const comum = {
    className, maxLength, placeholder, disabled, style, autoFocus,
    value: valor,
    onChange: (e: React.ChangeEvent<Campo>) => { onValor(e.target.value); conferir(e.target.value, e.target.selectionStart); },
    onKeyDown: tecla,
    onKeyUp: (e: KeyboardEvent<Campo>) => {
      if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) conferir(e.currentTarget.value, e.currentTarget.selectionStart);
    },
    onClick: (e: React.MouseEvent<Campo>) => conferir(e.currentTarget.value, e.currentTarget.selectionStart),
    onBlur: () => setBusca(null),
    "aria-autocomplete": "list" as const,
    "aria-expanded": aberta,
  };

  return (
    <div style={{ position: "relative", flex: 1, minWidth: 0 }}>
      {como === "textarea"
        ? <textarea ref={campoRef as RefObject<HTMLTextAreaElement>} rows={rows} {...comum} />
        : <input ref={campoRef as RefObject<HTMLInputElement>} {...comum} />}
      {aberta && (
        <div className="card" role="listbox" aria-label="Mencionar"
          style={{ position: "absolute", left: 0, right: 0, top: "calc(100% + 4px)", zIndex: 40, padding: "0.25rem", boxShadow: "var(--mh-shadow-e3)", maxHeight: 280, overflowY: "auto" }}>
          {achados.map((p, i) => (
            <button key={p.id} type="button" role="option" aria-selected={i === ativo}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setAtivo(i)}
              onClick={() => escolher(p)}
              style={{
                display: "flex", alignItems: "center", gap: "0.5rem", width: "100%", padding: "0.35rem 0.5rem",
                background: i === ativo ? "var(--mh-surface-2)" : "none", border: "none", borderRadius: 6, cursor: "pointer",
                font: "inherit", fontSize: "0.85rem", textAlign: "left", color: "var(--mh-text-1)",
              }}>
              <Avatar name={p.nome} userId={p.id} size={24} />
              {p.nome}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Busca por nome com as escolhidas em fichas. "destaque" é o do
 * reconhecimento (fundo de destaque); "neutro" é o de marcar pessoas.
 */
export function EscolherPessoas({
  titulo, icone, tom, max, escolhidos, onMudar, onFechar, rotuloFechar, recuo = true, focar = true,
}: {
  titulo: string;
  icone: ReactNode;
  tom: "destaque" | "neutro";
  max: number;
  escolhidos: Mencionado[];
  onMudar: (p: Mencionado[]) => void;
  /** sem onFechar, não há o X (a edição da publicação) */
  onFechar?: () => void;
  rotuloFechar?: string;
  /** alinhado ao texto da caixa de publicar (depois da foto); na edição, não */
  recuo?: boolean;
  /** o cursor vai para a busca ao abrir */
  focar?: boolean;
}) {
  const { pessoas, meuId } = usePessoasDoFeed();
  const [busca, setBusca] = useState("");
  const [ativo, setAtivo] = useState(0);
  const campo = useRef<HTMLInputElement>(null);
  const termo = busca.trim();
  const ja = useMemo(() => new Set(escolhidos.map((p) => p.id)), [escolhidos]);
  const achados = useMemo(() => {
    if (termo.length < 2) return [];
    return pessoas.filter((p) => p.id !== meuId && !ja.has(p.id) && casa(p.nome, termo)).slice(0, 8);
  }, [pessoas, termo, meuId, ja]);
  const cheio = escolhidos.length >= max;

  function escolher(p: Mencionado) {
    onMudar([...escolhidos, { id: p.id, nome: p.nome }]);
    setBusca("");
    setAtivo(0);
    campo.current?.focus();
  }

  return (
    <div className={recuo ? "inicio-recuo-m" : undefined} style={{ marginTop: recuo ? "0.6rem" : 0, background: tom === "destaque" ? "var(--mh-warning-soft)" : "var(--mh-surface-2)", borderRadius: 10, padding: "0.6rem 0.7rem" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.82rem", fontWeight: 600 }}>
        {icone}
        {titulo}
        <span style={{ flex: 1 }} />
        {escolhidos.length > 0 && <span className="soft" style={{ fontWeight: 400, fontSize: "0.75rem" }}>{escolhidos.length} de {max}</span>}
        {onFechar && (
          <button type="button" onClick={onFechar} aria-label={rotuloFechar ?? "Fechar"}
            style={{ background: "none", border: "none", cursor: "pointer", color: "var(--mh-text-2)", display: "inline-flex" }}><X size={15} /></button>
        )}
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
      {cheio ? (
        <p className="soft" style={{ margin: "0.45rem 0 0", fontSize: "0.78rem" }}>Chegou ao limite de {max} pessoas.</p>
      ) : (
        <div style={{ position: "relative", marginTop: "0.45rem" }}>
          <input ref={campo} className="input" placeholder="Digite o nome" value={busca} autoFocus={focar}
            onChange={(e) => { setBusca(e.target.value); setAtivo(0); }}
            onKeyDown={(e) => {
              if (achados.length === 0) return;
              if (e.key === "ArrowDown") { e.preventDefault(); setAtivo((i) => (i + 1) % achados.length); }
              if (e.key === "ArrowUp") { e.preventDefault(); setAtivo((i) => (i - 1 + achados.length) % achados.length); }
              if (e.key === "Enter") { e.preventDefault(); escolher(achados[Math.min(ativo, achados.length - 1)]); }
            }} />
          {achados.length > 0 && (
            <div className="card" role="listbox" style={{ position: "absolute", left: 0, right: 0, top: "calc(100% + 4px)", zIndex: 30, padding: "0.25rem", boxShadow: "var(--mh-shadow-e3)", maxHeight: 280, overflowY: "auto" }}>
              {achados.map((p, i) => (
                <button key={p.id} type="button" role="option" aria-selected={i === ativo}
                  onClick={() => escolher(p)}
                  onMouseEnter={() => setAtivo(i)}
                  style={{ display: "flex", alignItems: "center", gap: "0.5rem", width: "100%", padding: "0.35rem 0.5rem", background: i === ativo ? "var(--mh-surface-2)" : "none", border: "none", borderRadius: 6, cursor: "pointer", font: "inherit", fontSize: "0.85rem", textAlign: "left", color: "var(--mh-text-1)" }}>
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

/** "com Ana Silva, Pedro Souza e mais 3", com as fotinhas; "mais 3" abre a lista. */
export function ComQuem({ pessoas }: { pessoas: PessoaDoFeed[] }) {
  const [lista, setLista] = useState(false);
  if (pessoas.length === 0) return null;
  const visiveis = pessoas.length <= 3 ? pessoas : pessoas.slice(0, 2);
  const resto = pessoas.length - visiveis.length;
  const nome = (p: PessoaDoFeed) => (
    <LinkDaPessoa key={p.id} id={p.id} title={`Ver o perfil de ${p.nome}`} style={{ color: "var(--mh-text-1)", fontWeight: 600 }}>{shortName(p.nome)}</LinkDaPessoa>
  );
  const partes: ReactNode[] = [];
  visiveis.forEach((p, i) => {
    if (i > 0) partes.push(i === visiveis.length - 1 && resto === 0 ? " e " : ", ");
    partes.push(nome(p));
  });
  return (
    <>
    <div className="soft" style={{ display: "flex", alignItems: "center", gap: "0.45rem", marginTop: "0.5rem", fontSize: "0.8rem", lineHeight: 1.4 }}>
      <button type="button" onClick={() => setLista(true)} aria-label="Ver quem está marcado"
        style={{ display: "inline-flex", background: "none", border: "none", padding: 0, cursor: "pointer", flexShrink: 0 }}>
        {pessoas.slice(0, 3).map((p, i) => (
          <span key={p.id} style={{ marginLeft: i === 0 ? 0 : -6, borderRadius: 999, boxShadow: "0 0 0 2px var(--mh-surface-1)", display: "inline-flex" }}>
            <Avatar name={p.nome} userId={p.id} path={p.avatar} size={22} />
          </span>
        ))}
      </button>
      <span style={{ minWidth: 0 }}>
        com {partes}
        {resto > 0 && (
          <>
            {" e "}
            <button type="button" onClick={() => setLista(true)}
              style={{ background: "none", border: "none", padding: 0, cursor: "pointer", font: "inherit", fontWeight: 600, color: "var(--mh-text-1)" }}>
              mais {resto}
            </button>
          </>
        )}
      </span>
    </div>
    {lista && <ListaDePessoas titulo={plural(pessoas.length, "pessoa marcada", "pessoas marcadas")} pessoas={pessoas} onFechar={() => setLista(false)} />}
    </>
  );
}

export function ListaDePessoas({ titulo, pessoas, onFechar }: { titulo: string; pessoas: PessoaDoFeed[]; onFechar: () => void }) {
  return (
    <DetailModal open onClose={onFechar} title={titulo} width="sm">
      <div style={{ maxHeight: 360, overflowY: "auto", margin: "-0.4rem 0" }}>
        {pessoas.map((p) => (
          <LinkDaPessoa key={p.id} id={p.id} title={`Ver o perfil de ${p.nome}`} style={{ display: "flex", alignItems: "center", gap: "0.6rem", padding: "0.35rem 0" }}>
            <Avatar name={p.nome} userId={p.id} path={p.avatar} size={30} />
            <span style={{ fontSize: "0.88rem" }}>{shortName(p.nome)}</span>
          </LinkDaPessoa>
        ))}
      </div>
    </DetailModal>
  );
}
