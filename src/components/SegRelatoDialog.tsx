"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ImageOff, MoreHorizontal, ShieldAlert } from "lucide-react";
import { PeoplePicker, type Person } from "@/components/PeoplePicker";
import { Badge } from "@/components/ui/Badge";
import { SEG_NATUREZA, SEG_NATUREZA_TONE } from "@/lib/constants";
import { hojeYmd, normalizar } from "@/lib/format";
import { segIconeSrc } from "@/lib/avatar";
import { criarRelato, editarRelato } from "@/lib/actions/seguranca";
import type { Enums } from "@/types/database";

export type TipoOpt = {
  id: string; name: string; natureza: Enums<"seg_relato_natureza">;
  description: string | null; imagePath: string | null; active: boolean;
};
export type LocalOpt = {
  id: string; name: string; imagePath: string | null; active: boolean;
  /** vazio = aparece em qualquer classificacao */
  tipoIds: string[];
};
export type AreaOpt = {
  id: string; name: string; localId: string | null; imagePath: string | null; active: boolean;
  tipoIds: string[];
};
/** O foco vigente da área, para o formulário lembrar a orientação. */
export type FocoOpt = { areaId: string; titulo: string; orientacao: string | null };
export type OcorrenciaOpt = {
  id: string; name: string; description: string | null; imagePath: string | null; active: boolean;
  tipoIds: string[]; localIds: string[]; areaIds: string[];
};

/** Lado da figura no cartão. Com 44 as cenas detalhadas (incidentes) não se liam. */
const FIGURA = 64;

/** Cartão de escolha: figura quando o cliente cadastrou, ícone neutro quando não. */
function Cartao({
  nome, imagePath, marcado, onClick, saida = false,
}: {
  nome: string; imagePath: string | null; marcado: boolean; onClick: () => void;
  /** a saída da lista ("Outra área"): não é item do cadastro, então leva as reticências */
  saida?: boolean;
}) {
  const [quebrou, setQuebrou] = useState(false);
  const src = segIconeSrc(imagePath);

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={marcado}
      style={{
        display: "flex", flexDirection: "column", alignItems: "center", gap: "0.4rem",
        padding: "0.6rem 0.35rem", cursor: "pointer", textAlign: "center",
        background: marcado ? "var(--mh-primary-soft)" : "var(--surface-2)",
        border: "1px solid " + (marcado ? "var(--mh-primary-500)" : "var(--border)"),
        borderRadius: "var(--mh-radius-lg)", color: "var(--mh-text-1)",
        fontSize: "0.78rem", fontWeight: marcado ? 600 : 500, minWidth: 0,
      }}
    >
      {src && !quebrou ? (
        // eslint-disable-next-line @next/next/no-img-element -- bucket público, mesmo racional do Avatar
        <img
          src={src} alt="" loading="lazy" onError={() => setQuebrou(true)}
          style={{ width: FIGURA, height: FIGURA, borderRadius: "50%", objectFit: "cover" }}
        />
      ) : (
        <span
          aria-hidden
          style={{
            width: FIGURA, height: FIGURA, borderRadius: "50%", background: "var(--mh-surface-1)",
            display: "flex", alignItems: "center", justifyContent: "center", color: "var(--mh-text-3)",
          }}
        >
          {saida ? <MoreHorizontal size={30} /> : <ImageOff size={22} />}
        </span>
      )}
      <span style={{ lineHeight: 1.2, maxWidth: "100%", overflowWrap: "break-word" }}>{nome}</span>
    </button>
  );
}

/** O cadastro já tem a própria saída ("Outro", "Outra área")? Então a tela não oferece outra. */
const temSaida = (itens: { name: string }[]) => itens.some((i) => /^outr[oa]s?\b/.test(normalizar(i.name)));

/** Os blocos, na ordem em que aparecem. */
type Passo = "local" | "area" | "ocorrencia" | "fato";
const PASSOS: Passo[] = ["local", "area", "ocorrencia", "fato"];

const obrigatorio = <span style={{ color: "var(--mh-danger)" }}>*</span>;

/**
 * O formulário do relato.
 *
 * Escolha por cartão, e não por select, porque quem preenche costuma estar no
 * chão da operação e no celular. A figura é opcional: sem nenhuma cadastrada a
 * tela continua legível, só com o nome.
 *
 * EM PASSOS (LUIZ, 14/12/2026): cada bloco só aparece depois que o anterior foi
 * escolhido (classificação, local, área, o que aconteceu, o fato). Trocar uma
 * escolha fecha tudo o que vem abaixo dela, e a pessoa escolhe de novo. O que já
 * foi digitado (descrição, envolvidos, data) não se perde: some da tela e volta
 * quando ela chega ao fim outra vez. Passo sem nada cadastrado é pulado sozinho.
 *
 * Como o passo agora é obrigatório, ninguém pode ficar preso numa lista que não
 * tem o seu caso: sem um "Outro" no cadastro, a tela oferece a saída, que grava
 * o campo vazio em vez de empurrar a pessoa para uma opção errada.
 *
 * No celular é folha de tela cheia (mh-folha*, o padrão da Blitz), com o enviar
 * sempre à vista, e a tela desce sozinha até o bloco que acabou de abrir.
 *
 * O modal fecha por X ou Cancelar, nunca por clique fora: perder um relato
 * digitado por um clique errado é o tipo de coisa que faz a pessoa não relatar
 * de novo.
 */
/** O que o formulário precisa saber para reabrir um relato em edição. */
export type RelatoEmEdicao = {
  id: string;
  occurredOn: string;
  tipoId: string;
  localId: string | null;
  areaId: string | null;
  ocorrenciaId: string | null;
  descricao: string;
  envolvidos: string[];
};

export function SegRelatoDialog({
  open, onClose, pessoas, tipos, locais, areas, ocorrencias, focos, editando,
}: {
  open: boolean;
  onClose: () => void;
  pessoas: Person[];
  tipos: TipoOpt[];
  locais: LocalOpt[];
  areas: AreaOpt[];
  ocorrencias: OcorrenciaOpt[];
  focos: FocoOpt[];
  /** null = novo relato. O pai monta com `key`, então cada abertura começa
   *  no estado certo sem efeito de reset. */
  editando?: RelatoEmEdicao | null;
}) {
  // `hojeYmd` e não `toISOString`: o segundo devolve UTC, e depois das 21h o
  // formulário abriria com a data de amanhã
  const hoje = hojeYmd();
  const [data, setData] = useState(editando?.occurredOn ?? hoje);
  const [tipoId, setTipoId] = useState(editando?.tipoId ?? "");
  const [localId, setLocalId] = useState(editando?.localId ?? "");
  const [areaId, setAreaId] = useState(editando?.areaId ?? "");
  const [ocorrenciaId, setOcorrenciaId] = useState(editando?.ocorrenciaId ?? "");
  // passo resolvido SEM item do cadastro: a pessoa tocou na saída da lista, ou o
  // relato em edição foi gravado assim
  const [semLocal, setSemLocal] = useState(!!editando && !editando.localId);
  const [semArea, setSemArea] = useState(!!editando && !editando.areaId);
  const [semOcorrencia, setSemOcorrencia] = useState(!!editando && !editando.ocorrenciaId);
  const [envolvidos, setEnvolvidos] = useState<string[]>(editando?.envolvidos ?? []);
  const [descricao, setDescricao] = useState(editando?.descricao ?? "");
  const [erro, setErro] = useState("");
  const [pendente, iniciar] = useTransition();
  const router = useRouter();
  const blocos = useRef<Partial<Record<Passo, HTMLDivElement | null>>>({});

  const tiposAtivos = useMemo(() => tipos.filter((t) => t.active), [tipos]);
  const foco = useMemo(() => focos.find((f) => f.areaId === areaId) ?? null, [focos, areaId]);
  // A CASCATA. A regra é uma só e vale para os três níveis: item SEM vínculo
  // aparece sempre; item COM vínculo aparece só onde foi amarrado. É o que faz
  // "Comportamento seguro" abrir duas ocorrências em vez de trinta.
  const serve = (ids: string[], escolhido: string) =>
    ids.length === 0 || (!!escolhido && ids.includes(escolhido));

  const locaisAtivos = useMemo(
    () => locais.filter((l) => l.active && serve(l.tipoIds, tipoId)),
    [locais, tipoId],
  );
  // área sem local vale para qualquer um; com local, só aparece no local dela
  const areasVisiveis = useMemo(
    () => areas.filter((a) => a.active && (!a.localId || a.localId === localId) && serve(a.tipoIds, tipoId)),
    [areas, localId, tipoId],
  );
  const ocorrenciasVisiveis = useMemo(
    () => ocorrencias.filter((o) =>
      o.active
      && serve(o.tipoIds, tipoId)
      && (o.localIds.length === 0 || (!!localId && o.localIds.includes(localId)))
      && (o.areaIds.length === 0 || (!!areaId && o.areaIds.includes(areaId)))
    ),
    [ocorrencias, tipoId, localId, areaId],
  );
  const tipoEscolhido = tiposAtivos.find((t) => t.id === tipoId);

  // até onde os passos já foram resolvidos; lista vazia conta como resolvida
  const localOk = !!tipoId && (locaisAtivos.length === 0 || !!localId || semLocal);
  const areaOk = localOk && (areasVisiveis.length === 0 || !!areaId || semArea);
  const ocorrenciaOk = areaOk && (ocorrenciasVisiveis.length === 0 || !!ocorrenciaId || semOcorrencia);

  /** Depois de cada escolha, a tela desce até o bloco que abriu (o último visível). */
  const descer = () => {
    window.setTimeout(() => {
      const aberto = PASSOS.map((p) => blocos.current[p]).filter(Boolean).at(-1);
      const calmo = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      aberto?.scrollIntoView({ behavior: calmo ? "auto" : "smooth", block: "nearest" });
    }, 60);
  };

  // Tocar de novo no que já está marcado não faz nada: no celular, o toque duplo
  // sem querer fecharia o formulário inteiro.
  const fecharDaOcorrencia = () => { setOcorrenciaId(""); setSemOcorrencia(false); setErro(""); };
  const fecharDaArea = () => { setAreaId(""); setSemArea(false); fecharDaOcorrencia(); };
  const fecharDoLocal = () => { setLocalId(""); setSemLocal(false); fecharDaArea(); };

  const escolherTipo = (id: string) => {
    if (id === tipoId) return;
    setTipoId(id); fecharDoLocal(); descer();
  };
  const escolherLocal = (id: string) => {
    if (id === localId) return;
    setLocalId(id); setSemLocal(false); fecharDaArea(); descer();
  };
  const escolherArea = (id: string) => {
    if (id ? id === areaId : semArea) return;
    setAreaId(id); setSemArea(!id); fecharDaOcorrencia(); descer();
  };
  const escolherOcorrencia = (id: string) => {
    if (id ? id === ocorrenciaId : semOcorrencia) return;
    setOcorrenciaId(id); setSemOcorrencia(!id); setErro(""); descer();
  };

  const limpar = () => {
    setData(hoje); setTipoId(""); fecharDoLocal(); setEnvolvidos([]); setDescricao("");
  };

  const fechar = () => { limpar(); onClose(); };

  const enviar = () => {
    setErro("");
    if (!tipoId) { setErro("Escolha a classificação do relato."); return; }
    if (!localOk) { setErro("Escolha o local do ocorrido."); descer(); return; }
    if (!areaOk) { setErro("Escolha a área."); descer(); return; }
    if (!ocorrenciaOk) { setErro("Escolha o que aconteceu."); descer(); return; }
    if (!descricao.trim()) { setErro("Descreva o que aconteceu."); descer(); return; }
    const payload = {
      occurred_on: data,
      tipo_id: tipoId,
      local_id: localId || null,
      area_id: areaId || null,
      ocorrencia_id: ocorrenciaId || null,
      descricao,
      envolvidos,
    };
    iniciar(async () => {
      const r = editando
        ? await editarRelato(editando.id, payload)
        : await criarRelato(payload);
      if (r.error) { setErro(r.error); return; }
      toast.success(r.message ?? "Relato registrado.");
      limpar();
      onClose();
      router.refresh();
    });
  };

  if (!open) return null;

  return (
    <div
      className="mh-folha-fundo"
      style={{
        position: "fixed", inset: 0, background: "rgba(3, 6, 14, 0.6)",
        backdropFilter: "blur(4px)", WebkitBackdropFilter: "blur(4px)",
        display: "flex", alignItems: "flex-start", justifyContent: "center",
        padding: "5vh 1rem", zIndex: 60, overflowY: "auto",
      }}
    >
      <div className="card mh-folha" style={{ width: "100%", maxWidth: 760, boxShadow: "var(--mh-shadow-e3)" }}>
        <div className="mh-folha-topo" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "0.9rem 1.25rem", borderBottom: "1px solid var(--border)" }}>
          <h2 style={{ fontSize: "1.05rem", fontWeight: 700, margin: 0 }}>
            {editando ? "Editar relato" : "Novo relato"}
          </h2>
          <button
            type="button" onClick={fechar} className="icon-btn" aria-label="Fechar"
            style={{ fontSize: "1.3rem", lineHeight: 1, minWidth: 40, minHeight: 40 }}
          >
            ×
          </button>
        </div>

        <div className="mh-folha-corpo" style={{ padding: "1.1rem 1.25rem", display: "flex", flexDirection: "column", gap: "1.1rem" }}>
          <div
            style={{
              display: "flex", gap: "0.55rem", alignItems: "flex-start",
              background: "var(--surface-2)", borderRadius: "var(--mh-radius-lg)",
              padding: "0.7rem 0.85rem", fontSize: "0.8rem",
            }}
          >
            <ShieldAlert size={16} style={{ color: "var(--mh-primary-500)", flexShrink: 0, marginTop: 2 }} />
            <span className="muted">
              Seu nome fica visível apenas para a equipe de segurança. O gestor e a pessoa
              citada recebem o encaminhamento sem saber quem relatou.
            </span>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "0.8rem" }}>
            <div>
              <label className="label" htmlFor="relato-data">Data do ocorrido {obrigatorio}</label>
              {/* `max` no dia de hoje: relato é do que já aconteceu */}
              <input id="relato-data" className="input" type="date" value={data} max={hoje} onChange={(e) => setData(e.target.value)} />
            </div>
          </div>

          <div>
            <label className="label">Classificação {obrigatorio}</label>
            {tiposAtivos.length === 0 ? (
              <p className="soft" style={{ fontSize: "0.82rem", margin: 0 }}>
                Nenhum tipo de relato cadastrado. Peça ao administrador para cadastrar em Configurações, aba Segurança.
              </p>
            ) : (
              <>
                <div className="grade-de-figuras">
                  {tiposAtivos.map((t) => (
                    <Cartao
                      key={t.id} nome={t.name} imagePath={t.imagePath}
                      marcado={tipoId === t.id}
                      onClick={() => escolherTipo(t.id)}
                    />
                  ))}
                </div>
                {tipoEscolhido && (
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginTop: "0.5rem", flexWrap: "wrap" }}>
                    <Badge tone={SEG_NATUREZA_TONE[tipoEscolhido.natureza]}>{SEG_NATUREZA[tipoEscolhido.natureza]}</Badge>
                    {tipoEscolhido.description && (
                      <span className="soft" style={{ fontSize: "0.76rem" }}>{tipoEscolhido.description}</span>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {tipoId && locaisAtivos.length > 0 && (
            <div ref={(el) => { blocos.current.local = el; }} className="surgir-no-celular">
              <label className="label">Local do ocorrido {obrigatorio}</label>
              <div className="grade-de-figuras">
                {locaisAtivos.map((l) => (
                  <Cartao
                    key={l.id} nome={l.name} imagePath={l.imagePath}
                    marcado={localId === l.id} onClick={() => escolherLocal(l.id)}
                  />
                ))}
              </div>
            </div>
          )}

          {localOk && areasVisiveis.length > 0 && (
            <div ref={(el) => { blocos.current.area = el; }} className="surgir-no-celular">
              <label className="label">Área {obrigatorio}</label>
              <div className="grade-de-figuras">
                {areasVisiveis.map((a) => (
                  <Cartao
                    key={a.id} nome={a.name} imagePath={a.imagePath}
                    marcado={areaId === a.id} onClick={() => escolherArea(a.id)}
                  />
                ))}
                {!temSaida(areasVisiveis) && (
                  <Cartao saida nome="Outra área" imagePath={null} marcado={semArea} onClick={() => escolherArea("")} />
                )}
              </div>
            </div>
          )}

          {/* O foco aparece DEPOIS da área escolhida e ANTES da descrição: é o
              momento em que a orientação ainda muda o que a pessoa vai escrever. */}
          {foco && (
            <div
              style={{
                border: "1px solid var(--mh-primary-500)", borderRadius: 10,
                background: "var(--mh-primary-soft)", padding: "0.6rem 0.75rem",
              }}
            >
              <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--mh-primary-600)" }}>
                Foco de segurança desta área
              </div>
              <div style={{ fontWeight: 600, fontSize: "0.88rem" }}>{foco.titulo}</div>
              {foco.orientacao && (
                <p style={{ fontSize: "0.8rem", margin: "0.25rem 0 0" }}>{foco.orientacao}</p>
              )}
            </div>
          )}

          {areaOk && ocorrenciasVisiveis.length > 0 && (
            <div ref={(el) => { blocos.current.ocorrencia = el; }} className="surgir-no-celular">
              <label className="label">O que aconteceu {obrigatorio}</label>
              <div className="grade-de-figuras">
                {ocorrenciasVisiveis.map((o) => (
                  <Cartao
                    key={o.id} nome={o.name} imagePath={o.imagePath}
                    marcado={ocorrenciaId === o.id} onClick={() => escolherOcorrencia(o.id)}
                  />
                ))}
                {!temSaida(ocorrenciasVisiveis) && (
                  <Cartao saida nome="Outro" imagePath={null} marcado={semOcorrencia} onClick={() => escolherOcorrencia("")} />
                )}
              </div>
              {ocorrenciaId && (
                <p className="soft" style={{ fontSize: "0.74rem", margin: "0.35rem 0 0" }}>
                  {ocorrencias.find((o) => o.id === ocorrenciaId)?.description ?? ""}
                </p>
              )}
            </div>
          )}

          {ocorrenciaOk && (
            <div
              ref={(el) => { blocos.current.fato = el; }} className="surgir-no-celular"
              style={{ display: "flex", flexDirection: "column", gap: "1.1rem" }}
            >
              <div>
                <label className="label">Colaboradores envolvidos</label>
                <PeoplePicker
                  people={pessoas} selected={envolvidos} onChange={setEnvolvidos}
                  placeholder="Buscar colaborador…"
                />
                <p className="soft" style={{ fontSize: "0.74rem", margin: "0.35rem 0 0" }}>
                  Opcional. Condição insegura costuma ser sobre o lugar, não sobre alguém.
                  A unidade do relato vem do vínculo de quem foi citado; sem citação, do seu.
                </p>
              </div>

              <div>
                <label className="label" htmlFor="relato-descricao">Descreva o fato {obrigatorio}</label>
                <textarea
                  id="relato-descricao" className="input" rows={4} value={descricao}
                  placeholder="Descreva o fato como você viu, sem opinião. Ex.: empilhadeira circulando com o garfo elevado na área de picking."
                  onChange={(e) => { setDescricao(e.target.value); if (erro) setErro(""); }}
                />
              </div>
            </div>
          )}
        </div>

        <div className="mh-folha-rodape" style={{ display: "flex", flexDirection: "column", gap: "0.6rem", padding: "0.9rem 1.25rem", borderTop: "1px solid var(--border)" }}>
          {/* o que falta fica no rodapé, sempre à vista no celular */}
          {erro && (
            <p role="alert" style={{ color: "var(--mh-danger)", fontSize: "0.85rem", margin: 0, background: "var(--mh-danger-soft)", padding: "0.5rem 0.7rem", borderRadius: 8 }}>
              {erro}
            </p>
          )}
          <div className="grade-2-no-celular" style={{ display: "flex", justifyContent: "flex-end", gap: "0.6rem" }}>
            <button type="button" className="btn btn-ghost" disabled={pendente} onClick={fechar}>Cancelar</button>
            <button type="button" className="btn btn-primary" disabled={pendente} onClick={enviar}>
              {pendente ? "Enviando…" : editando ? "Salvar alterações" : "Enviar relato"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
