"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowUp, Bell, X } from "lucide-react";
import { EmptyState } from "@/components/ui/EmptyState";
import { VoltarAoTopo } from "@/components/ui/VoltarAoTopo";
import { NovaPublicacao, type PessoaParaReconhecer } from "@/components/inicio/NovaPublicacao";
import { PublicacaoCard } from "@/components/inicio/PublicacaoCard";
import { PessoasDoFeedProvider } from "@/components/inicio/Mencoes";
import { RegrasDeUsoProvider, type SituacaoDasRegras } from "@/components/inicio/RegrasDeUso";
import { novasNoFeed, paginaDoFeed } from "@/lib/actions/feed";
import { plural, type PaginaDoFeed, type Publicacao } from "@/lib/feed";

/** De quanto em quanto tempo o Feed pergunta se chegou publicação nova. */
const CONFERIR_A_CADA = 60_000;

/**
 * O Feed (LUIZ, 07/12/2026; era "Início" até 08/12): a caixa de publicar, as fixadas e as
 * publicações da mais nova para a mais antiga, em páginas. Não atualiza
 * sozinho (a página não pula enquanto a pessoa lê): avisa "N novas
 * publicações" e carrega quando ela pede. `destaque` é a publicação aberta
 * pelo aviso do sino (`?publicacao=`), mostrada no topo com os comentários.
 */
export function InicioFeed({
  inicial, carregadoEm, eu, empresa, pessoas, regras, destaque,
}: {
  inicial: PaginaDoFeed;
  carregadoEm: string;
  eu: { id: string; nome: string; avatar: string | null };
  /** os ativos da empresa: reconhecer, marcar e mencionar */
  pessoas: PessoaParaReconhecer[];
  /** nome da empresa, citado nas Regras de uso */
  empresa: string;
  regras: SituacaoDasRegras;
  destaque: Publicacao | null;
}) {
  const router = useRouter();
  const [fixadas, setFixadas] = useState(inicial.fixadas);
  const [itens, setItens] = useState(inicial.itens);
  const [cursor, setCursor] = useState(inicial.cursor);
  const [haMais, setHaMais] = useState(inicial.haMais);
  const [carregando, setCarregando] = useState(false);
  const [novas, setNovas] = useState(0);
  const [aberta, setAberta] = useState<Publicacao | null>(destaque);
  const desde = useRef(carregadoEm);
  const topo = useRef<HTMLDivElement>(null);

  const recarregar = useCallback(async () => {
    const agora = new Date().toISOString();
    const r = await paginaDoFeed(null);
    if ("error" in r) { toast.error(r.error); return; }
    desde.current = agora;
    setFixadas(r.fixadas);
    setItens(r.itens);
    setCursor(r.cursor);
    setHaMais(r.haMais);
    setNovas(0);
  }, []);

  async function carregarMais() {
    if (!cursor || carregando) return;
    setCarregando(true);
    const r = await paginaDoFeed(cursor);
    setCarregando(false);
    if ("error" in r) { toast.error(r.error); return; }
    setItens((atuais) => {
      const ja = new Set(atuais.map((p) => p.id));
      return [...atuais, ...r.itens.filter((p) => !ja.has(p.id))];
    });
    setCursor(r.cursor);
    setHaMais(r.haMais);
  }

  // pergunta de tempos em tempos (só com a aba à vista) se chegou publicação de outra pessoa
  useEffect(() => {
    let vivo = true;
    const conferir = async () => {
      if (document.visibilityState !== "visible") return;
      const n = await novasNoFeed(desde.current);
      if (vivo) setNovas(n);
    };
    const id = window.setInterval(() => void conferir(), CONFERIR_A_CADA);
    const aoVoltar = () => { if (document.visibilityState === "visible") void conferir(); };
    document.addEventListener("visibilitychange", aoVoltar);
    return () => {
      vivo = false;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", aoVoltar);
    };
  }, []);

  function remover(id: string) {
    setFixadas((xs) => xs.filter((p) => p.id !== id));
    setItens((xs) => xs.filter((p) => p.id !== id));
    if (aberta?.id === id) fecharAberta();
  }

  function fecharAberta() {
    setAberta(null);
    router.replace("/dashboard", { scroll: false });
  }

  async function verNovas() {
    await recarregar();
    topo.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const fora = (p: Publicacao) => p.id !== aberta?.id;
  const lista = [...fixadas.filter(fora), ...itens.filter(fora)];

  return (
    <RegrasDeUsoProvider empresa={empresa} inicial={regras}>
    <PessoasDoFeedProvider pessoas={pessoas} meuId={eu.id}>
    <div ref={topo} style={{ display: "flex", flexDirection: "column", gap: "0.85rem", scrollMarginTop: 80 }}>
      <NovaPublicacao eu={eu} onPublicada={() => void recarregar()} />

      {novas > 0 && (
        <button type="button" className="btn btn-primary btn-sm" onClick={() => void verNovas()}
          style={{ alignSelf: "center", position: "sticky", top: 76, zIndex: 20, borderRadius: 999, gap: "0.35rem", boxShadow: "var(--mh-shadow-e3)" }}>
          <ArrowUp size={14} /> {plural(novas, "nova publicação", "novas publicações")}
        </button>
      )}

      {aberta && (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
          <div className="soft" style={{ display: "flex", alignItems: "center", gap: "0.35rem", fontSize: "0.78rem" }}>
            <Bell size={13} aria-hidden /> Publicação aberta pelo aviso
            <span style={{ flex: 1 }} />
            <button type="button" onClick={fecharAberta} style={{ background: "none", border: "none", padding: 0, color: "inherit", cursor: "pointer", font: "inherit", display: "inline-flex", alignItems: "center", gap: 3 }}>
              <X size={13} /> Voltar ao feed
            </button>
          </div>
          <div style={{ borderRadius: 14, boxShadow: "0 0 0 2px var(--mh-primary-500)" }}>
            <PublicacaoCard key={aberta.id} pub={aberta} meuId={eu.id} comentariosAbertos onMudou={() => void recarregar()} onRemovida={remover} />
          </div>
        </div>
      )}

      {lista.length === 0 && !aberta ? (
        <div className="card">
          <EmptyState title="Ainda não há publicações" description="Compartilhe uma foto, uma conquista da equipe ou reconheça um colega. A primeira publicação pode ser a sua." />
        </div>
      ) : (
        lista.map((p) => (
          <PublicacaoCard key={p.id} pub={p} meuId={eu.id} onMudou={() => void recarregar()} onRemovida={remover} />
        ))
      )}

      {haMais && (
        <button type="button" className="btn btn-ghost" onClick={() => void carregarMais()} disabled={carregando} style={{ alignSelf: "center" }}>
          {carregando ? "Carregando…" : "Ver publicações anteriores"}
        </button>
      )}
      {!haMais && lista.length > 3 && (
        <p className="soft" style={{ textAlign: "center", fontSize: "0.8rem", margin: "0.3rem 0 1rem" }}>Você chegou ao começo do Feed.</p>
      )}
      <VoltarAoTopo />
    </div>
    </PessoasDoFeedProvider>
    </RegrasDeUsoProvider>
  );
}
