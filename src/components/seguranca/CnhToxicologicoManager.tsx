"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FileText, Pencil } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatCard } from "@/components/ui/StatCard";
import { Tabs, type Tab } from "@/components/ui/Tabs";
import { DetailModal } from "@/components/ui/DetailModal";
import { DetailSection, Field, FieldGrid } from "@/components/ui/Field";
import { formatDateTime, shortName } from "@/lib/format";
import {
  CATEGORIAS_CNH, CATEGORIAS_MINIMAS, ROTULO_ORIGEM, TOM_CATEGORIA_ABAIXO, TOM_SITUACAO, categoriaAtende, dataBr, diasEntre,
  situacaoDoVencimento, vencimentoComPrazo, type LinhaDoPainel, type Origem, type Painel, type Situacao,
} from "@/lib/seg-documentos";
import {
  enviosParaConferir, historicoDaPessoa, lerResumo, ligarAvisos, listarFuncoes, resolverEnvio, salvarCnh, salvarResumo,
  salvarFuncao, salvarToxicologico, urlDoArquivoDaCnh, urlDoArquivoDoEnvio,
  type EnvioParaConferir, type FuncaoDoParametro, type ItemDoHistorico, type ParametrosDoResumo,
} from "@/lib/actions/seg-documentos";

/**
 * CNH e toxicológico (LUIZ, 11/12/2026), no grupo Segurança.
 *
 * - Situação: CNH e toxicológico em subabas, com os cartões (vencidos, a
 *   vencer, sem cadastro, categoria abaixo) que filtram a lista. Mostra quem a
 *   função exige; "Todos com cadastro" inclui quem tem o documento sem precisar.
 * - Envios para conferir: o PDF que o colaborador mandou e a leitura não
 *   confirmou sozinha (Segurança, DP e owner/admin).
 * - Parâmetros: que função exige CNH (e a categoria mínima) e toxicológico, e o
 *   interruptor dos avisos automáticos.
 *
 * O gestor vê só a cadeia, sem o número da CNH: o recorte é do banco.
 */

type Doc = "cnh" | "toxicologico";
type Filtro = Situacao | "categoria" | null;

const ORDEM: Record<string, number> = { vencido: 0, sem: 1, categoria: 2, vence30: 3, vence60: 4, valido: 5 };

export function CnhToxicologicoManager({ painel, abaInicial }: { painel: Painel; abaInicial?: string }) {
  const nConferir = painel.linhas.filter((l) => l.envio_conferir).length;
  const tabs: Tab[] = [
    {
      id: "situacao", label: "Situação",
      content: (
        <Tabs
          variant="sub"
          tabs={[
            { id: "doc-cnh", label: "CNH", content: <ListaDoDocumento doc="cnh" painel={painel} /> },
            { id: "doc-toxi", label: "Toxicológico", content: <ListaDoDocumento doc="toxicologico" painel={painel} /> },
          ]}
        />
      ),
    },
    ...(painel.pode_gerir
      ? [
          { id: "envios", label: `Envios para conferir${nConferir ? ` (${nConferir})` : ""}`, content: <EnviosParaConferirView /> },
          { id: "parametros", label: "Parâmetros", content: <Parametros avisosDesde={painel.avisos_desde} /> },
        ]
      : []),
  ];
  return <Tabs tabs={tabs} initialId={abaInicial ?? "situacao"} />;
}

// ------------------------------------------------------------------ situação

function ListaDoDocumento({ doc, painel }: { doc: Doc; painel: Painel }) {
  const { linhas, hoje, pode_gerir: gere } = painel;
  const [filtro, setFiltro] = useState<Filtro>(null);
  const [mostrar, setMostrar] = useState<"precisam" | "todos">("precisam");
  // filtro de origem (LUIZ, 11/12/2026): de onde veio o registro; "sem" = sem cadastro
  const [origem, setOrigem] = useState<Origem | "sem" | "">("");
  const [busca, setBusca] = useState("");
  const [aberta, setAberta] = useState<string | null>(null);

  const exige = (l: LinhaDoPainel) => (doc === "cnh" ? l.exige_cnh : l.exige_toxicologico);
  const registro = (l: LinhaDoPainel) => (doc === "cnh" ? l.cnh : l.toxicologico);
  const situacao = (l: LinhaDoPainel) => situacaoDoVencimento(registro(l)?.vencimento, hoje);
  const categoriaAbaixo = (l: LinhaDoPainel) =>
    doc === "cnh" && l.exige_cnh && !!l.cnh?.vencimento && !categoriaAtende(l.cnh.categoria, l.categoria_minima);
  /** a situação que a linha mostra: vencido > sem > categoria abaixo > a vencer > em dia */
  const gravidade = (l: LinhaDoPainel): string => {
    const s = situacao(l);
    if (s === "vencido" || s === "sem") return s;
    return categoriaAbaixo(l) ? "categoria" : s;
  };

  const precisam = useMemo(() => linhas.filter((l) => (doc === "cnh" ? l.exige_cnh : l.exige_toxicologico)), [linhas, doc]);
  const contar = (f: (l: LinhaDoPainel) => boolean) => precisam.filter(f).length;
  const n = {
    vencido: contar((l) => situacao(l) === "vencido"),
    vence30: contar((l) => situacao(l) === "vence30"),
    vence60: contar((l) => situacao(l) === "vence60"),
    sem: contar((l) => situacao(l) === "sem"),
    categoria: contar(categoriaAbaixo),
  };
  // aderência (LUIZ, 11/12/2026): em dia ÷ quem a função exige. Em dia = com
  // cadastro, não vencido e, na CNH, com a categoria exigida (a vencer ainda vale)
  const emDia = contar((l) => situacao(l) !== "vencido" && situacao(l) !== "sem" && !categoriaAbaixo(l));
  const aderencia = precisam.length ? Math.round((emDia * 100) / precisam.length) : null;
  const tomDaAderencia = aderencia === null ? "gray" : aderencia >= 95 ? "green" : aderencia >= 80 ? "amber" : "red";

  const termo = busca.trim().toLowerCase();
  const lista = linhas
    .filter((l) => (mostrar === "todos" ? exige(l) || !!registro(l) : exige(l)))
    .filter((l) => !filtro || (filtro === "categoria" ? categoriaAbaixo(l) : situacao(l) === filtro && exige(l)))
    .filter((l) => !origem || (origem === "sem" ? !registro(l) : registro(l)?.origem === origem))
    .filter((l) => !termo || l.nome.toLowerCase().includes(termo) || (l.matricula ?? "").includes(termo)
      || (l.funcao ?? "").toLowerCase().includes(termo))
    .sort((a, b) => (ORDEM[gravidade(a)] - ORDEM[gravidade(b)]) || a.nome.localeCompare(b.nome, "pt-BR"));

  const alternar = (f: Exclude<Filtro, null>) => setFiltro((atual) => (atual === f ? null : f));
  const linhaAberta = aberta ? linhas.find((l) => l.user_id === aberta) ?? null : null;
  const nome = doc === "cnh" ? "CNH" : "toxicológico";

  if (precisam.length === 0 && linhas.every((l) => !registro(l))) {
    return (
      <EmptyState
        title={doc === "cnh" ? "Nenhuma função exige CNH ainda" : "Nenhuma função exige toxicológico ainda"}
        description={gere ? "Marque as funções em Parâmetros." : "A Segurança define as funções que exigem o documento."}
      />
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: "0.6rem" }}>
        {/* cores por criticidade (LUIZ, 11/12/2026), sempre pintadas: vencido e
            categoria abaixo roxo, até 30 dias vermelho, 31 a 60 amarelo, sem cadastro azul */}
        {/* Categoria abaixo primeiro (LUIZ, 11/12/2026) */}
        {doc === "cnh" && (
          <StatCard label="Categoria abaixo" value={n.categoria} tone={TOM_CATEGORIA_ABAIXO} hint="da exigida pela função"
            destaque={TOM_CATEGORIA_ABAIXO} onClick={() => alternar("categoria")} acao="Ver quem tem categoria abaixo da exigida" />
        )}
        <StatCard label={doc === "cnh" ? "Vencidas" : "Vencidos"} value={n.vencido} tone={TOM_SITUACAO.vencido}
          destaque={TOM_SITUACAO.vencido} onClick={() => alternar("vencido")} acao={`Ver ${nome} vencido`} />
        <StatCard label="Vencem em até 30 dias" value={n.vence30} tone={TOM_SITUACAO.vence30}
          destaque={TOM_SITUACAO.vence30} onClick={() => alternar("vence30")} acao="Ver os que vencem em até 30 dias" />
        <StatCard label="Vencem em 31 a 60 dias" value={n.vence60} tone={TOM_SITUACAO.vence60}
          destaque={TOM_SITUACAO.vence60} onClick={() => alternar("vence60")} acao="Ver os que vencem em 31 a 60 dias" />
        <StatCard label="Sem cadastro" value={n.sem} tone={TOM_SITUACAO.sem} hint="a função exige"
          destaque={TOM_SITUACAO.sem} onClick={() => alternar("sem")} acao="Ver quem está sem cadastro" />
        <StatCard label="Aderência" value={aderencia === null ? "—" : `${aderencia}%`} tone={tomDaAderencia}
          destaque={tomDaAderencia} hint={`${emDia} de ${precisam.length} em dia`}
          dica={doc === "cnh"
            ? "Quem a função exige e está com a CNH cadastrada, dentro da validade e na categoria exigida. Quem vence em breve ainda conta como em dia."
            : "Quem a função exige e está com o exame toxicológico cadastrado e dentro da validade. Quem vence em breve ainda conta como em dia."} />
      </div>

      <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", alignItems: "center" }}>
        <input className="input" placeholder="Buscar por nome, matrícula ou função" value={busca}
          onChange={(e) => setBusca(e.target.value)} style={{ flex: "1 1 220px", maxWidth: 340 }} />
        <select className="select" value={mostrar} onChange={(e) => setMostrar(e.target.value as typeof mostrar)} style={{ width: "auto" }}>
          <option value="precisam">Quem a função exige</option>
          <option value="todos">Todos com cadastro</option>
        </select>
        <select className="select" value={origem} onChange={(e) => setOrigem(e.target.value as typeof origem)} style={{ width: "auto" }} aria-label="Origem">
          <option value="">Todas as origens</option>
          {(Object.keys(ROTULO_ORIGEM) as Origem[]).map((o) => <option key={o} value={o}>{ROTULO_ORIGEM[o]}</option>)}
          <option value="sem">Sem cadastro</option>
        </select>
        {filtro && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFiltro(null)}>
            Tirar o filtro: {filtro === "categoria" ? "Categoria abaixo" : filtro === "sem" ? "Sem cadastro" : filtro === "vencido" ? "Vencidos" : filtro === "vence30" ? "Até 30 dias" : "31 a 60 dias"} ×
          </button>
        )}
        <span className="soft" style={{ fontSize: "0.8rem", marginLeft: "auto" }}>{lista.length} {lista.length === 1 ? "pessoa" : "pessoas"}</span>
      </div>

      {lista.length === 0 ? (
        <EmptyState title="Ninguém aqui" description="Nenhuma pessoa com este filtro." />
      ) : (
        <>
          {/* celular: um cartão por pessoa */}
          <div className="so-celular" style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
            {lista.map((l) => (
              <button key={l.user_id} type="button" className="card" onClick={() => setAberta(l.user_id)}
                style={{ display: "flex", flexDirection: "column", gap: "0.3rem", width: "100%", padding: "0.75rem 0.85rem", textAlign: "left", cursor: "pointer", color: "inherit", font: "inherit" }}>
                <span style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.5rem", width: "100%" }}>
                  <strong style={{ fontSize: "0.92rem" }}>{shortName(l.nome)}</strong>
                  <PilulaDaSituacao l={l} doc={doc} hoje={hoje} />
                </span>
                <span className="soft" style={{ fontSize: "0.78rem" }}>
                  {[l.unidades, l.matricula, l.funcao, doc === "cnh" && l.cnh?.categoria ? `Cat. ${l.cnh.categoria}` : null,
                    registro(l)?.vencimento ? `vence ${dataBr(registro(l)!.vencimento)}` : null].filter(Boolean).join(" · ")}
                </span>
              </button>
            ))}
          </div>

          <div className="card so-desktop" style={{ overflowX: "auto" }}>
            <table className="table table-linha">
              <thead>
                <tr>
                  {/* ordem pedida pelo LUIZ (11/12/2026): Unidade, Matrícula, Colaborador, Função e o resto */}
                  <th>Unidade</th><th>Matrícula</th><th>Colaborador</th><th>Função</th>
                  {doc === "cnh" ? <th>Categoria</th> : <th>Último exame</th>}
                  <th>Vencimento</th><th>Situação</th><th>Origem</th>
                  {gere && <th style={{ width: "1%" }}></th>}
                </tr>
              </thead>
              <tbody>
                {lista.map((l) => {
                  const r = registro(l);
                  return (
                    <tr key={l.user_id} style={{ cursor: "pointer" }} onClick={() => setAberta(l.user_id)}>
                      <td className="muted">{l.unidades ?? "—"}</td>
                      <td className="muted">{l.matricula ?? "—"}</td>
                      <td><span className="cell-trunc" title={l.nome} style={{ fontWeight: 600 }}>{shortName(l.nome)}</span></td>
                      <td className="muted"><span className="cell-trunc" title={l.funcao ?? ""}>{l.funcao ?? "—"}</span></td>
                      {doc === "cnh" ? (
                        <td className="muted" title={l.categoria_minima ? `A função exige ${l.categoria_minima}` : undefined}>
                          {l.cnh?.categoria ?? "—"}{l.exige_cnh && l.categoria_minima ? <span className="soft"> / exige {l.categoria_minima}</span> : null}
                        </td>
                      ) : (
                        <td className="muted">{l.toxicologico?.data_exame ? dataBr(l.toxicologico.data_exame) : "—"}</td>
                      )}
                      <td className="muted" style={{ whiteSpace: "nowrap" }}>
                        {r?.vencimento ? vencimentoComPrazo(r.vencimento, hoje) : "—"}
                      </td>
                      <td><PilulaDaSituacao l={l} doc={doc} hoje={hoje} /></td>
                      <td className="muted">{r ? <span className="cell-trunc">{ROTULO_ORIGEM[r.origem as Origem] ?? r.origem}</span> : "—"}</td>
                      {gere && (
                        <td style={{ textAlign: "right" }}>
                          <button type="button" className="icon-btn" title={`Atualizar ${nome}`} aria-label={`Atualizar ${nome}`}
                            onClick={(e) => { e.stopPropagation(); setAberta(l.user_id); }}>
                            <Pencil size={15} />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {linhaAberta && <FichaDaPessoa l={linhaAberta} hoje={hoje} gere={gere} onClose={() => setAberta(null)} />}
    </div>
  );
}

/** UMA pílula tintada por linha, só para o que pede ação (DESIGN.md) */
function PilulaDaSituacao({ l, doc, hoje }: { l: LinhaDoPainel; doc: Doc; hoje: string }) {
  const exige = doc === "cnh" ? l.exige_cnh : l.exige_toxicologico;
  const venc = (doc === "cnh" ? l.cnh : l.toxicologico)?.vencimento ?? null;
  const s = situacaoDoVencimento(venc, hoje);
  if (!exige) return <Badge variant="quiet" tone="gray">A função não exige</Badge>;
  // as mesmas cores dos cartões
  if (s === "sem") return <Badge tone={TOM_SITUACAO.sem}>Sem cadastro</Badge>;
  if (s === "vencido") return <Badge tone={TOM_SITUACAO.vencido}>Vencido</Badge>;
  if (doc === "cnh" && !categoriaAtende(l.cnh?.categoria, l.categoria_minima)) return <Badge tone={TOM_CATEGORIA_ABAIXO}>Categoria abaixo</Badge>;
  const d = diasEntre(hoje, venc!);
  if (s === "vence30") return <Badge tone={TOM_SITUACAO.vence30}>{d === 0 ? "Vence hoje" : `Vence em ${d} ${d === 1 ? "dia" : "dias"}`}</Badge>;
  if (s === "vence60") return <Badge tone={TOM_SITUACAO.vence60}>{`Vence em ${d} dias`}</Badge>;
  // "Em dia" pintado de verde como os demais status (pedido do LUIZ, 11/12/2026)
  return <Badge tone="green">Em dia</Badge>;
}

// --------------------------------------------------------- ficha da pessoa

function FichaDaPessoa({ l, hoje, gere, onClose }: { l: LinhaDoPainel; hoje: string; gere: boolean; onClose: () => void }) {
  const [editando, setEditando] = useState<Doc | null>(null);
  const [historico, setHistorico] = useState<ItemDoHistorico[] | null>(null);

  useEffect(() => {
    if (!gere) return;
    let vivo = true;
    void historicoDaPessoa(l.user_id).then((r) => { if (vivo) setHistorico(r.data ?? []); });
    return () => { vivo = false; };
  }, [gere, l.user_id, l.cnh?.atualizado_em, l.toxicologico?.atualizado_em]);

  const cnhVenc = l.cnh?.vencimento ?? null;
  const toxiVenc = l.toxicologico?.vencimento ?? null;

  return (
    <>
      <DetailModal open onClose={onClose} width="md" title={l.nome}
        badges={<Badge variant="quiet" tone="gray">{[l.matricula, l.funcao].filter(Boolean).join(" · ") || "—"}</Badge>}
        footer={<button type="button" className="btn btn-ghost" onClick={onClose}>Fechar</button>}>
        <div style={{ display: "flex", flexDirection: "column", gap: "0.9rem" }}>
          <FieldGrid>
            <Field label="Unidade">{l.unidades}</Field>
            <Field label="Setor">{l.setor}</Field>
            <Field label="Gestor">{l.gestor}</Field>
          </FieldGrid>

          <DetailSection title="CNH">
            <FieldGrid>
              {gere && <Field label="Número">{l.cnh?.numero}</Field>}
              <Field label="Categoria">
                {l.cnh?.categoria ? <>{l.cnh.categoria}{l.exige_cnh && l.categoria_minima ? <span className="soft"> (a função exige {l.categoria_minima})</span> : null}</> : null}
              </Field>
              <Field label="Expedição">{dataBr(l.cnh?.expedicao)}</Field>
              <Field label="Vencimento">{vencimentoComPrazo(cnhVenc, hoje) || null}</Field>
              <Field label="Origem">{l.cnh ? ROTULO_ORIGEM[l.cnh.origem] : null}</Field>
            </FieldGrid>
            {!l.exige_cnh && <p className="soft" style={{ fontSize: "0.78rem", margin: "0.4rem 0 0" }}>A função desta pessoa não exige CNH.</p>}
            {gere && (
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.6rem" }}>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditando("cnh")}>
                  <Pencil size={14} /> {l.cnh ? "Atualizar CNH" : "Registrar CNH"}
                </button>
                {l.cnh?.tem_arquivo && <BotaoDoArquivo userId={l.user_id} />}
              </div>
            )}
          </DetailSection>

          <DetailSection title="Exame toxicológico">
            <FieldGrid>
              <Field label="Data do exame">{dataBr(l.toxicologico?.data_exame)}</Field>
              <Field label="Vencimento">{vencimentoComPrazo(toxiVenc, hoje) || null}</Field>
              <Field label="Origem">{l.toxicologico ? ROTULO_ORIGEM[l.toxicologico.origem] : null}</Field>
            </FieldGrid>
            {!l.exige_toxicologico && <p className="soft" style={{ fontSize: "0.78rem", margin: "0.4rem 0 0" }}>A função desta pessoa não exige toxicológico.</p>}
            {gere && (
              <button type="button" className="btn btn-ghost btn-sm" style={{ marginTop: "0.6rem" }} onClick={() => setEditando("toxicologico")}>
                <Pencil size={14} /> {l.toxicologico ? "Atualizar toxicológico" : "Registrar toxicológico"}
              </button>
            )}
          </DetailSection>

          {gere && (
            <DetailSection title="Histórico">
              {historico === null ? <p className="soft" style={{ margin: 0, fontSize: "0.82rem" }}>Carregando…</p>
                : historico.length === 0 ? <p className="soft" style={{ margin: 0, fontSize: "0.82rem" }}>Sem alterações registradas.</p>
                : (
                  <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: "0.45rem" }}>
                    {historico.slice(0, 12).map((h, i) => (
                      <li key={i} style={{ fontSize: "0.82rem" }}>
                        <strong>{h.tipo === "cnh" ? "CNH" : "Toxicológico"}</strong>
                        {": "}
                        {h.antes?.vencimento ? `${dataBr(h.antes.vencimento)} → ` : ""}{dataBr(h.depois?.vencimento ?? null) || "—"}
                        {h.depois?.categoria && h.depois.categoria !== h.antes?.categoria ? ` · cat. ${h.depois.categoria}` : ""}
                        <span className="soft"> · {ROTULO_ORIGEM[h.origem as Origem] ?? h.origem}{h.por ? ` por ${shortName(h.por)}` : ""} · {formatDateTime(h.em)}</span>
                      </li>
                    ))}
                  </ul>
                )}
            </DetailSection>
          )}
        </div>
      </DetailModal>
      {editando === "cnh" && <FormDaCnh l={l} onClose={() => setEditando(null)} />}
      {editando === "toxicologico" && <FormDoToxicologico l={l} onClose={() => setEditando(null)} />}
    </>
  );
}

/** Abre o PDF (ou a foto) da CNH que está valendo, num link que expira em 5 minutos. */
export function BotaoDoArquivo({ userId, rotulo = "Abrir o PDF da CNH" }: { userId: string; rotulo?: string }) {
  const [pending, start] = useTransition();
  const abrir = () => start(async () => {
    const r = await urlDoArquivoDaCnh(userId);
    if (r.error || !r.url) { toast.error(r.error ?? "Não foi possível abrir o arquivo."); return; }
    window.open(r.url, "_blank", "noopener");
  });
  return (
    <button type="button" className="btn btn-ghost btn-sm" onClick={abrir} disabled={pending}>
      <FileText size={14} /> {pending ? "Abrindo…" : rotulo}
    </button>
  );
}

function FormDaCnh({ l, onClose }: { l: LinhaDoPainel; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [numero, setNumero] = useState(l.cnh?.numero ?? "");
  const [categoria, setCategoria] = useState(l.cnh?.categoria ?? "");
  const [expedicao, setExpedicao] = useState(l.cnh?.expedicao ?? "");
  const [vencimento, setVencimento] = useState(l.cnh?.vencimento ?? "");
  const [erro, setErro] = useState<string | null>(null);
  const salvar = () => start(async () => {
    const r = await salvarCnh({ userId: l.user_id, numero, categoria, expedicao, vencimento });
    if (r.error) { setErro(r.error); return; }
    toast.success("CNH salva.");
    router.refresh();
    onClose();
  });
  return (
    <DetailModal open onClose={onClose} width="sm" zIndex={70} title={`CNH · ${shortName(l.nome)}`}
      footer={<>
        <button type="button" className="btn btn-ghost" onClick={onClose} disabled={pending}>Cancelar</button>
        <button type="button" className="btn btn-primary" onClick={salvar} disabled={pending}>{pending ? "Salvando…" : "Salvar"}</button>
      </>}>
      <div style={{ display: "flex", flexDirection: "column", gap: "0.8rem" }}>
        <div><label className="label">Número de registro</label>
          <input className="input" inputMode="numeric" maxLength={14} value={numero} onChange={(e) => setNumero(e.target.value)} placeholder="11 dígitos" /></div>
        <div><label className="label">Categoria</label>
          <select className="select" value={categoria} onChange={(e) => setCategoria(e.target.value)}>
            <option value="">—</option>{CATEGORIAS_CNH.map((c) => <option key={c} value={c}>{c}</option>)}
          </select></div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
          <div><label className="label">Expedição</label><input className="input" type="date" value={expedicao} onChange={(e) => setExpedicao(e.target.value)} /></div>
          <div><label className="label">Vencimento *</label><input className="input" type="date" value={vencimento} onChange={(e) => setVencimento(e.target.value)} /></div>
        </div>
        {erro && <p style={{ color: "var(--mh-danger)", fontSize: "0.85rem", margin: 0 }}>{erro}</p>}
      </div>
    </DetailModal>
  );
}

function FormDoToxicologico({ l, onClose }: { l: LinhaDoPainel; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [dataExame, setDataExame] = useState(l.toxicologico?.data_exame ?? "");
  const [vencimento, setVencimento] = useState(l.toxicologico?.vencimento ?? "");
  const [erro, setErro] = useState<string | null>(null);
  // o vencimento sugerido: 2 anos e 6 meses depois da coleta (CTB, art. 148-A)
  const sugerido = (d: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return "";
    const [y, m, dia] = d.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1 + 30, dia));
    return dt.toISOString().slice(0, 10);
  };
  const salvar = () => start(async () => {
    const r = await salvarToxicologico({ userId: l.user_id, dataExame, vencimento });
    if (r.error) { setErro(r.error); return; }
    toast.success("Exame toxicológico salvo.");
    router.refresh();
    onClose();
  });
  return (
    <DetailModal open onClose={onClose} width="sm" zIndex={70} title={`Toxicológico · ${shortName(l.nome)}`}
      footer={<>
        <button type="button" className="btn btn-ghost" onClick={onClose} disabled={pending}>Cancelar</button>
        <button type="button" className="btn btn-primary" onClick={salvar} disabled={pending}>{pending ? "Salvando…" : "Salvar"}</button>
      </>}>
      <div style={{ display: "flex", flexDirection: "column", gap: "0.8rem" }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
          <div><label className="label">Data do exame</label>
            <input className="input" type="date" value={dataExame}
              onChange={(e) => { setDataExame(e.target.value); setVencimento(sugerido(e.target.value) || vencimento); }} /></div>
          <div><label className="label">Vencimento</label><input className="input" type="date" value={vencimento} onChange={(e) => setVencimento(e.target.value)} /></div>
        </div>
        <p className="soft" style={{ fontSize: "0.78rem", margin: 0 }}>
          Pela lei, o exame vale 2 anos e 6 meses para as categorias C, D e E. Ao informar a data do exame, o vencimento é calculado. O resultado do exame não é guardado no sistema.
        </p>
        {erro && <p style={{ color: "var(--mh-danger)", fontSize: "0.85rem", margin: 0 }}>{erro}</p>}
      </div>
    </DetailModal>
  );
}

// ------------------------------------------------------ envios para conferir

function EnviosParaConferirView() {
  const [envios, setEnvios] = useState<EnvioParaConferir[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  useEffect(() => {
    let vivo = true;
    void enviosParaConferir().then((r) => {
      if (!vivo) return;
      if (r.error) setErro(r.error);
      setEnvios(r.data ?? []);
    });
    return () => { vivo = false; };
  }, [versao]);

  if (erro) return <EmptyState title="Não foi possível carregar" description={erro} />;
  if (envios === null) return <p className="soft" style={{ fontSize: "0.85rem" }}>Carregando…</p>;
  if (envios.length === 0) {
    return <EmptyState title="Nada para conferir" description="Quando a leitura automática não confirmar a CNH enviada por um colaborador, ela aparece aqui." />;
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.8rem" }}>
      {envios.map((e) => <CartaoDoEnvio key={e.id} e={e} onResolvido={() => setVersao((v) => v + 1)} />)}
    </div>
  );
}

function CartaoDoEnvio({ e, onResolvido }: { e: EnvioParaConferir; onResolvido: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [numero, setNumero] = useState(e.lido?.numero ?? "");
  const [categoria, setCategoria] = useState(e.lido?.categoria ?? "");
  const [expedicao, setExpedicao] = useState(e.lido?.emissao ?? "");
  const [vencimento, setVencimento] = useState(e.lido?.validade ?? "");
  const [motivo, setMotivo] = useState("");
  const [recusando, setRecusando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const abrir = () => start(async () => {
    const r = await urlDoArquivoDoEnvio(e.id);
    if (r.error || !r.url) { toast.error(r.error ?? "Não foi possível abrir o arquivo."); return; }
    window.open(r.url, "_blank", "noopener");
  });
  const resolver = (aplicar: boolean) => start(async () => {
    const r = await resolverEnvio({ envioId: e.id, aplicar, numero, categoria, expedicao, vencimento, motivo });
    if (r.error) { setErro(r.error); return; }
    toast.success(aplicar ? "CNH aplicada." : "Envio recusado. O colaborador foi avisado.");
    router.refresh();
    onResolvido();
  });

  return (
    <div className="card" style={{ padding: "0.9rem 1rem", display: "flex", flexDirection: "column", gap: "0.7rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: "0.6rem", flexWrap: "wrap", alignItems: "flex-start" }}>
        <div>
          <strong>{e.nome}</strong>{e.matricula ? <span className="soft"> · {e.matricula}</span> : null}
          <div className="soft" style={{ fontSize: "0.78rem" }}>Enviado em {formatDateTime(e.criado_em)}</div>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={abrir} disabled={pending}><FileText size={14} /> Abrir o arquivo</button>
      </div>
      {e.motivo && <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--mh-warning)" }}>{e.motivo}</p>}
      {e.lido?.cpf_confere === true && <p className="soft" style={{ margin: 0, fontSize: "0.78rem" }}>O CPF da CNH confere com o do cadastro.</p>}
      {e.atual?.vencimento && (
        <p className="soft" style={{ margin: 0, fontSize: "0.78rem" }}>
          Hoje no sistema: categoria {e.atual.categoria ?? "—"}, vence {dataBr(e.atual.vencimento)}.
        </p>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "0.6rem" }}>
        <div><label className="label">Número de registro</label><input className="input" inputMode="numeric" value={numero} onChange={(ev) => setNumero(ev.target.value)} /></div>
        <div><label className="label">Categoria</label>
          <select className="select" value={categoria} onChange={(ev) => setCategoria(ev.target.value)}>
            <option value="">—</option>{CATEGORIAS_CNH.map((c) => <option key={c} value={c}>{c}</option>)}
          </select></div>
        <div><label className="label">Expedição</label><input className="input" type="date" value={expedicao} onChange={(ev) => setExpedicao(ev.target.value)} /></div>
        <div><label className="label">Vencimento *</label><input className="input" type="date" value={vencimento} onChange={(ev) => setVencimento(ev.target.value)} /></div>
      </div>
      {recusando && (
        <div><label className="label">Motivo da recusa (o colaborador recebe)</label>
          <input className="input" value={motivo} onChange={(ev) => setMotivo(ev.target.value)} placeholder="Ex.: a foto está cortada, envie o PDF do app" autoFocus /></div>
      )}
      {erro && <p style={{ color: "var(--mh-danger)", fontSize: "0.85rem", margin: 0 }}>{erro}</p>}
      <div style={{ display: "flex", gap: "0.5rem", justifyContent: "flex-end", flexWrap: "wrap" }}>
        {recusando ? (
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setRecusando(false)} disabled={pending}>Voltar</button>
            <button type="button" className="btn btn-danger" onClick={() => resolver(false)} disabled={pending || !motivo.trim()}>Recusar o envio</button>
          </>
        ) : (
          <>
            <button type="button" className="btn btn-ghost" style={{ color: "var(--mh-danger)" }} onClick={() => setRecusando(true)} disabled={pending}>Recusar</button>
            <button type="button" className="btn btn-primary" onClick={() => resolver(true)} disabled={pending || !vencimento}>Conferi, aplicar</button>
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- parâmetros

function Parametros({ avisosDesde }: { avisosDesde: string | null }) {
  const router = useRouter();
  const [funcoes, setFuncoes] = useState<FuncaoDoParametro[] | null>(null);
  const [busca, setBusca] = useState("");
  const [salvandoAvisos, startAvisos] = useTransition();

  useEffect(() => {
    let vivo = true;
    void listarFuncoes().then((r) => { if (vivo) setFuncoes(r.data ?? []); });
    return () => { vivo = false; };
  }, []);

  const salvar = async (f: FuncaoDoParametro, patch: Partial<FuncaoDoParametro>) => {
    const nova = { ...f, ...patch };
    if (nova.exige_cnh && !nova.categoria_minima) nova.categoria_minima = "B";
    setFuncoes((lista) => lista?.map((x) => (x.funcao === f.funcao ? nova : x)) ?? null);
    const r = await salvarFuncao({ funcao: nova.funcao, exigeCnh: nova.exige_cnh, categoriaMinima: nova.categoria_minima, exigeToxicologico: nova.exige_toxicologico });
    if (r.error) {
      toast.error(r.error);
      setFuncoes((lista) => lista?.map((x) => (x.funcao === f.funcao ? f : x)) ?? null);
      return;
    }
    router.refresh();
  };

  const alternarAvisos = () => startAvisos(async () => {
    const r = await ligarAvisos(!avisosDesde);
    if (r.error) { toast.error(r.error); return; }
    toast.success(avisosDesde ? "Avisos desligados." : "Avisos ligados. A primeira rodada sai amanhã às 07:00.");
    router.refresh();
  });

  const termo = busca.trim().toLowerCase();
  const lista = (funcoes ?? [])
    .filter((f) => !termo || f.funcao.toLowerCase().includes(termo))
    .sort((a, b) => (Number(b.exige_cnh || b.exige_toxicologico) - Number(a.exige_cnh || a.exige_toxicologico)) || b.ativos - a.ativos || a.funcao.localeCompare(b.funcao, "pt-BR"));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.2rem" }}>
      <div className="card" style={{ padding: "1rem 1.1rem", display: "flex", flexDirection: "column", gap: "0.5rem" }}>
        <label style={{ display: "flex", alignItems: "center", gap: "0.6rem", fontWeight: 600, cursor: "pointer" }}>
          <input type="checkbox" className="mh-switch" role="switch" checked={!!avisosDesde} onChange={alternarAvisos} disabled={salvandoAvisos} />
          Avisos automáticos {avisosDesde ? "ligados" : "desligados"}
        </label>
        <p className="soft" style={{ margin: 0, fontSize: "0.8rem" }}>
          Todo dia às 07:00, no sininho, no celular e por e-mail (quando houver): o colaborador é avisado aos 60, 30, 15 e 7 dias antes do vencimento,
          no dia e, depois de vencido, uma vez por semana; o gestor, aos 30 dias e no vencimento; a Equipe de Segurança recebe um resumo às segundas.
          Só entra quem a função exige.
        </p>
      </div>

      <QuemRecebeOResumo />

      <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
        <div style={{ display: "flex", gap: "0.6rem", alignItems: "center", flexWrap: "wrap" }}>
          <strong>Funções</strong>
          <span className="soft" style={{ fontSize: "0.8rem" }}>O nível fica de fora: MOTORISTA vale para Motorista I, II, Júnior, Pleno e Sênior.</span>
          <input className="input" placeholder="Buscar função" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ marginLeft: "auto", maxWidth: 260 }} />
        </div>
        {funcoes === null ? <p className="soft" style={{ fontSize: "0.85rem" }}>Carregando…</p> : (
          <div className="card" style={{ overflowX: "auto" }}>
            <table className="table table-linha">
              <thead><tr><th>Função</th><th style={{ textAlign: "right" }}>Ativos</th><th>Exige CNH</th><th>Categoria mínima</th><th>Exige toxicológico</th></tr></thead>
              <tbody>
                {lista.map((f) => (
                  <tr key={f.funcao}>
                    <td><span className="cell-trunc" title={f.funcao} style={{ fontWeight: f.exige_cnh || f.exige_toxicologico ? 600 : 400 }}>{f.funcao}</span></td>
                    <td className="muted" style={{ textAlign: "right" }}>{f.ativos}</td>
                    <td><input type="checkbox" className="mh-switch" role="switch" aria-label={`${f.funcao} exige CNH`} checked={f.exige_cnh}
                      onChange={(e) => void salvar(f, { exige_cnh: e.target.checked })} /></td>
                    <td>
                      <select className="select" value={f.categoria_minima ?? ""} disabled={!f.exige_cnh} style={{ width: "auto", padding: "0.2rem 0.5rem", height: "auto" }}
                        onChange={(e) => void salvar(f, { categoria_minima: (e.target.value || null) as FuncaoDoParametro["categoria_minima"] })}>
                        {!f.exige_cnh && <option value="">—</option>}
                        {CATEGORIAS_MINIMAS.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </td>
                    <td><input type="checkbox" className="mh-switch" role="switch" aria-label={`${f.funcao} exige toxicológico`} checked={f.exige_toxicologico}
                      onChange={(e) => void salvar(f, { exige_toxicologico: e.target.checked })} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Quem recebe o resumo semanal (LUIZ, 11/12/2026): a Equipe de Segurança sempre,
 * mais os níveis de hierarquia marcados (na Cervantes: Diretoria, Sucessão e
 * Gerência). Grava a cada clique.
 */
function QuemRecebeOResumo() {
  const [dados, setDados] = useState<ParametrosDoResumo | null>(null);
  const [salvando, start] = useTransition();
  useEffect(() => {
    let vivo = true;
    void lerResumo().then((r) => { if (vivo && r.data) setDados(r.data); });
    return () => { vivo = false; };
  }, []);
  if (!dados) return null;

  const alternar = (id: string) => {
    const antes = dados;
    const niveis = dados.niveis.map((n) => (n.id === id ? { ...n, recebe: !n.recebe } : n));
    setDados({ ...dados, niveis });
    start(async () => {
      const r = await salvarResumo(niveis.filter((n) => n.recebe).map((n) => n.id));
      if (r.error) { toast.error(r.error); setDados(antes); }
    });
  };
  const pessoas = dados.niveis.filter((n) => n.recebe).reduce((t, n) => t + n.ativos, 0);

  return (
    <div className="card" style={{ padding: "1rem 1.1rem", display: "flex", flexDirection: "column", gap: "0.55rem" }}>
      <strong>Quem recebe o resumo semanal</strong>
      <p className="soft" style={{ margin: 0, fontSize: "0.8rem" }}>
        Às segundas, com a lista das pendências (no sininho os números; no e-mail a lista). A Equipe de Segurança
        ({dados.equipe_seguranca} {dados.equipe_seguranca === 1 ? "pessoa" : "pessoas"}) recebe sempre. Marque também os níveis:
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem 1.1rem" }}>
        {dados.niveis.map((n) => (
          <label key={n.id} style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", fontSize: "0.86rem", cursor: "pointer" }}>
            <input type="checkbox" checked={n.recebe} disabled={salvando} onChange={() => alternar(n.id)} />
            {n.nome} <span className="soft">({n.ativos})</span>
          </label>
        ))}
      </div>
      <p className="soft" style={{ margin: 0, fontSize: "0.76rem" }}>
        Hoje: a Equipe de Segurança e mais {pessoas} {pessoas === 1 ? "pessoa" : "pessoas"} dos níveis marcados (quem está nos dois recebe uma vez só).
      </p>
    </div>
  );
}
