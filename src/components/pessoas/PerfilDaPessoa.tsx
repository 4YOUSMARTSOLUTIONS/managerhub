"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Award, Mail, MessageCircle, Pencil, Phone, Users } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { DetailSection, Field, FieldGrid } from "@/components/ui/Field";
import { EmptyState } from "@/components/ui/EmptyState";
import { VoltarAoTopo } from "@/components/ui/VoltarAoTopo";
import { useChatVivo } from "@/components/chat/ChatLiveProvider";
import { PublicacaoCard } from "@/components/inicio/PublicacaoCard";
import { PessoasDoFeedProvider } from "@/components/inicio/Mencoes";
import { RegrasDeUsoProvider, type SituacaoDasRegras } from "@/components/inicio/RegrasDeUso";
import type { PessoaParaReconhecer } from "@/components/inicio/NovaPublicacao";
import { EditorDoPerfilPublico } from "@/components/pessoas/EditorDoPerfilPublico";
import { LinkDaPessoa } from "@/components/pessoas/LinkDaPessoa";
import { BotaoVerComo } from "@/components/ver-como/BotaoVerComo";
import { BotaoRedefinirSenha } from "@/components/pessoas/BotaoRedefinirSenha";
import { criarDm } from "@/lib/actions/chat";
import { paginaDaPessoaNoFeed } from "@/lib/actions/feed";
import { shortName } from "@/lib/format";
import type { PaginaDoFeed, Publicacao } from "@/lib/feed";
import { aniversarioPorExtenso, naEmpresaDesde, type PerfilPessoa } from "@/lib/pessoas";

type Ativo = Extract<PerfilPessoa, { ativo: true }>;

/** Quantas pessoas da equipe aparecem antes de "Ver todas". */
const EQUIPE_VISIVEL = 12;

/**
 * O perfil de um colaborador (LUIZ, 09/12/2026): quem é, contato (e-mail
 * corporativo e ramal), onde fica na empresa, a equipe e as publicações no
 * Feed. "Chamar no chat" abre a conversa no balão do chat. No próprio perfil,
 * a pessoa edita ramal e "Sobre mim".
 */
export function PerfilDaPessoa({
  perfil, hoje, meuId, pessoas, empresa, regras, inicial, podeVerComo = false, podeRedefinirSenha = false,
}: {
  perfil: PerfilPessoa;
  hoje: string;
  meuId: string;
  pessoas: PessoaParaReconhecer[];
  empresa: string;
  regras: SituacaoDasRegras;
  /** a primeira página das publicações da pessoa */
  inicial: PaginaDoFeed;
  /** "Ver como" (09/12/2026): só o Proprietário */
  podeVerComo?: boolean;
  /** "Redefinir senha" (16/12/2026): o banco decide (`pode_redefinir_senha`) */
  podeRedefinirSenha?: boolean;
}) {
  if (!perfil.ativo) {
    return (
      <div className="card" style={{ padding: "1.25rem", display: "flex", alignItems: "center", gap: "1rem" }}>
        <Avatar name={perfil.nome} userId={perfil.id} path={perfil.avatar} size={64} />
        <div>
          <h2 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 700 }}>{perfil.nome}</h2>
          <p className="soft" style={{ margin: "0.2rem 0 0", fontSize: "0.85rem" }}>Não faz mais parte da empresa.</p>
        </div>
      </div>
    );
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem", maxWidth: 760 }}>
      <Cabecalho perfil={perfil} hoje={hoje} podeVerComo={podeVerComo} podeRedefinirSenha={podeRedefinirSenha} />
      <RegrasDeUsoProvider empresa={empresa} inicial={regras}>
        <PessoasDoFeedProvider pessoas={pessoas} meuId={meuId}>
          <NoFeed perfil={perfil} meuId={meuId} inicial={inicial} />
        </PessoasDoFeedProvider>
      </RegrasDeUsoProvider>
    </div>
  );
}

function Cabecalho({ perfil, hoje, podeVerComo, podeRedefinirSenha }: { perfil: Ativo; hoje: string; podeVerComo: boolean; podeRedefinirSenha: boolean }) {
  const { ativo: chatAtivo, abrirCanal, setBalaoAberto, recarregar } = useChatVivo();
  const [ramal, setRamal] = useState(perfil.ramal);
  const [sobreMim, setSobreMim] = useState(perfil.sobreMim);
  const [editando, setEditando] = useState(false);
  const [chamando, setChamando] = useState(false);
  const [equipeToda, setEquipeToda] = useState(false);

  async function chamarNoChat() {
    setChamando(true);
    const r = await criarDm(perfil.id);
    setChamando(false);
    if (r.error || !r.channelId) { toast.error(r.error ?? "Não foi possível abrir a conversa."); return; }
    recarregar();
    abrirCanal(r.channelId);
    setBalaoAberto(true);
  }

  const onde = [perfil.setor, perfil.subsetor].filter(Boolean).join(" · ");
  const equipe = equipeToda ? perfil.equipe : perfil.equipe.slice(0, EQUIPE_VISIVEL);

  return (
    <div className="card" style={{ padding: "1.25rem", display: "flex", flexDirection: "column", gap: "1rem" }}>
      <div style={{ display: "flex", gap: "1rem", alignItems: "flex-start", flexWrap: "wrap" }}>
        <Avatar name={perfil.nome} userId={perfil.id} path={perfil.avatar} size={88} />
        <div style={{ flex: 1, minWidth: 200 }}>
          <h2 style={{ margin: 0, fontSize: "1.2rem", fontWeight: 700, lineHeight: 1.3 }}>{perfil.nome}</h2>
          {perfil.cargo && <div style={{ fontSize: "0.92rem", marginTop: 2 }}>{perfil.cargo}</div>}
          {(onde || perfil.unidades.length > 0) && (
            <div className="soft" style={{ fontSize: "0.82rem", marginTop: 2 }}>
              {[onde, perfil.unidades.join(", ")].filter(Boolean).join(" · ")}
            </div>
          )}
          {sobreMim && !editando && (
            <p style={{ margin: "0.6rem 0 0", fontSize: "0.9rem", lineHeight: 1.5, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{sobreMim}</p>
          )}
          {!sobreMim && perfil.souEu && !editando && (
            <p className="soft" style={{ margin: "0.6rem 0 0", fontSize: "0.82rem" }}>
              Conte em uma frase o que você faz: use &quot;Editar ramal e Sobre mim&quot;.
            </p>
          )}
        </div>
        <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
          {perfil.souEu ? (
            !editando && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditando(true)} style={{ gap: "0.35rem" }}>
                <Pencil size={14} /> Editar ramal e Sobre mim
              </button>
            )
          ) : (
            <>
              {podeVerComo && <BotaoVerComo alvoId={perfil.id} nome={perfil.nome} />}
              {podeRedefinirSenha && <BotaoRedefinirSenha alvoId={perfil.id} nome={perfil.nome} />}
              {chatAtivo && (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => void chamarNoChat()} disabled={chamando} style={{ gap: "0.35rem" }}>
                  <MessageCircle size={15} /> {chamando ? "Abrindo…" : "Chamar no chat"}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {editando && (
        <div style={{ background: "var(--mh-surface-2)", borderRadius: 10, padding: "0.85rem 1rem" }}>
          <EditorDoPerfilPublico
            ramal={ramal} sobreMim={sobreMim}
            onSalvo={(v) => { setRamal(v.ramal); setSobreMim(v.sobreMim); setEditando(false); }}
            onCancelar={() => setEditando(false)}
          />
        </div>
      )}

      <DetailSection title="Contato">
        <FieldGrid min={200}>
          <Field label="E-mail">
            {perfil.email && (
              <a href={`mailto:${perfil.email}`} style={{ color: "var(--mh-primary-500)", display: "inline-flex", alignItems: "center", gap: 4 }}>
                <Mail size={13} aria-hidden /> {perfil.email}
              </a>
            )}
          </Field>
          <Field label="Ramal">
            {ramal && <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><Phone size={13} aria-hidden /> {ramal}</span>}
          </Field>
        </FieldGrid>
      </DetailSection>

      <DetailSection title="Na empresa">
        <FieldGrid>
          <Field label="Cargo">{perfil.cargo}</Field>
          <Field label="Setor">{perfil.setor}</Field>
          <Field label="Subsetor">{perfil.subsetor}</Field>
          <Field label={perfil.unidades.length > 1 ? "Unidades" : "Unidade"}>{perfil.unidades.join(", ")}</Field>
          <Field label="Gestor imediato">
            {perfil.gestor && (
              <LinkDaPessoa id={perfil.gestor.id} title={perfil.gestor.nome} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Avatar name={perfil.gestor.nome} userId={perfil.gestor.id} path={perfil.gestor.avatar} size={22} />
                {shortName(perfil.gestor.nome)}
              </LinkDaPessoa>
            )}
          </Field>
          <Field label="Na empresa desde">{naEmpresaDesde(perfil.desde, hoje)}</Field>
          <Field label="Aniversário">{aniversarioPorExtenso(perfil.aniversario)}</Field>
        </FieldGrid>
      </DetailSection>

      {perfil.equipe.length > 0 && (
        <DetailSection title={`Equipe (${perfil.equipe.length})`}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 210px), 1fr))", gap: "0.5rem" }}>
            {equipe.map((p) => (
              <LinkDaPessoa key={p.id} id={p.id} title={p.nome}
                style={{ display: "flex", alignItems: "center", gap: "0.5rem", padding: "0.4rem 0.5rem", borderRadius: 8, background: "var(--mh-surface-2)", minWidth: 0 }}>
                <Avatar name={p.nome} userId={p.id} path={p.avatar} size={32} />
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: "block", fontSize: "0.84rem", fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{shortName(p.nome)}</span>
                  {p.cargo && <span className="soft" style={{ display: "block", fontSize: "0.74rem", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.cargo}</span>}
                </span>
              </LinkDaPessoa>
            ))}
          </div>
          {perfil.equipe.length > EQUIPE_VISIVEL && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEquipeToda((v) => !v)} style={{ marginTop: "0.5rem", gap: "0.35rem" }}>
              <Users size={14} /> {equipeToda ? "Mostrar menos" : `Ver todas as ${perfil.equipe.length} pessoas`}
            </button>
          )}
        </DetailSection>
      )}
    </div>
  );
}

/** As publicações da pessoa no Feed: as que ela fez e os reconhecimentos que recebeu. */
function NoFeed({ perfil, meuId, inicial }: { perfil: Ativo; meuId: string; inicial: PaginaDoFeed }) {
  const [aba, setAba] = useState<"autor" | "reconhecido">("autor");
  const [paginas, setPaginas] = useState<Record<string, PaginaDoFeed>>({ autor: inicial });
  const [carregando, setCarregando] = useState(false);
  const atual = paginas[aba];

  async function carregar(filtro: "autor" | "reconhecido", antes: string | null) {
    setCarregando(true);
    const r = await paginaDaPessoaNoFeed(perfil.id, filtro, antes);
    setCarregando(false);
    if ("error" in r) { toast.error(r.error); return; }
    setPaginas((ps) => {
      const ja = antes ? ps[filtro]?.itens ?? [] : [];
      const ids = new Set(ja.map((p) => p.id));
      return { ...ps, [filtro]: { ...r, itens: [...ja, ...r.itens.filter((p) => !ids.has(p.id))] } };
    });
  }

  function escolher(f: "autor" | "reconhecido") {
    setAba(f);
    if (!paginas[f]) void carregar(f, null);
  }

  function remover(id: string) {
    setPaginas((ps) => Object.fromEntries(Object.entries(ps).map(([k, v]) => [k, { ...v, itens: v.itens.filter((p) => p.id !== id) }])));
  }

  const primeiro = shortName(perfil.nome).split(" ")[0];
  const abaBotao = (f: "autor" | "reconhecido", rotulo: string, n: number) => (
    <button type="button" role="tab" aria-selected={aba === f} onClick={() => escolher(f)}
      className={`btn btn-sm ${aba === f ? "btn-primary" : "btn-ghost"}`} style={{ gap: "0.35rem" }}>
      {f === "reconhecido" && <Award size={14} aria-hidden />} {rotulo} ({n})
    </button>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
      <div role="tablist" style={{ display: "flex", gap: "0.4rem", alignItems: "center", flexWrap: "wrap" }}>
        <h3 style={{ margin: "0 0.5rem 0 0", fontSize: "0.95rem", fontWeight: 700 }}>No Feed</h3>
        {abaBotao("autor", "Publicações", perfil.publicacoes)}
        {abaBotao("reconhecido", "Reconhecimentos", perfil.reconhecimentos)}
      </div>
      {!atual ? (
        <p className="soft" style={{ margin: 0, fontSize: "0.85rem" }}>Carregando…</p>
      ) : atual.itens.length === 0 ? (
        <div className="card">
          <EmptyState
            title={aba === "autor" ? "Nenhuma publicação ainda" : "Nenhum reconhecimento ainda"}
            description={aba === "autor"
              ? (perfil.souEu ? "O que você publicar no Feed aparece aqui." : `O que ${primeiro} publicar no Feed aparece aqui.`)
              : (perfil.souEu ? "Os reconhecimentos que você receber no Feed aparecem aqui." : `Reconheça ${primeiro} no Feed pelo "Reconhecer alguém".`)}
          />
        </div>
      ) : (
        <>
          {atual.itens.map((p: Publicacao) => (
            <PublicacaoCard key={p.id} pub={p} meuId={meuId} onMudou={() => void carregar(aba, null)} onRemovida={remover} />
          ))}
          {atual.haMais && (
            <button type="button" className="btn btn-ghost" onClick={() => void carregar(aba, atual.cursor)} disabled={carregando} style={{ alignSelf: "center" }}>
              {carregando ? "Carregando…" : "Ver anteriores"}
            </button>
          )}
        </>
      )}
      <VoltarAoTopo />
    </div>
  );
}
