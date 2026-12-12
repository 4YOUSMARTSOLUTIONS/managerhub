"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { ImagePlus, Trash2, Users } from "lucide-react";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { confirmDialog } from "@/components/ui/confirm";
import { ComunicadoModal } from "@/components/comunicados/ComunicadoModal";
import { ausentesNoPeriodo, enviarBannerDoComunicado, enviarComunicado, salvarComunicado } from "@/lib/actions/comunicados";
import { juntarArquivos } from "@/lib/enviar-arquivos";
import { publicoDe, type OpcoesPublico } from "@/lib/formularios";
import { formatDate, shortName } from "@/lib/format";
import { DESTINOS_DO_BOTAO, type ComunicadoDaGestao, type DadosDoComunicado } from "@/lib/comunicados";
import { hojeEmSaoPaulo, somarDias } from "@/lib/inicio";

const secao: React.CSSProperties = { display: "flex", flexDirection: "column", gap: "0.75rem", borderTop: "1px solid var(--border)", paddingTop: "1rem" };
const tituloSecao: React.CSSProperties = { fontSize: "0.74rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", color: "var(--text-soft)", margin: 0 };

/**
 * Escrever ou corrigir um comunicado (LUIZ, 04/12/2026). Só proprietário e
 * administrador chegam aqui (o banco também confere).
 *
 * Depois de enviado, só o conteúdo muda (título, texto, banner e botão): o
 * público, o destaque e o e-mail já foram usados no envio.
 *
 * Fecha só pelo X ou por Cancelar. No celular vira folha de tela cheia.
 */
export function ComunicadoEditor({
  inicial, bannerUrlInicial, opcoes, onClose, onSalvo,
}: {
  inicial: ComunicadoDaGestao | null;
  bannerUrlInicial: string | null;
  opcoes: OpcoesPublico;
  onClose: () => void;
  onSalvo: () => void;
}) {
  const enviado = inicial?.status === "enviado";
  const [id, setId] = useState<string | null>(inicial?.id ?? null);
  const [titulo, setTitulo] = useState(inicial?.titulo ?? "");
  const [texto, setTexto] = useState(inicial?.texto ?? "");
  const [bannerPath, setBannerPath] = useState<string | null>(inicial?.banner_path ?? null);
  const [bannerUrl, setBannerUrl] = useState<string | null>(bannerUrlInicial);
  // banner no Feed (LUIZ, 08/12/2026): só com data, e opcionalmente some de quem já abriu
  const [noFeed, setNoFeed] = useState(!!inicial?.banner_ate);
  const [bannerAte, setBannerAte] = useState(inicial?.banner_ate ?? "");
  const [someVisto, setSomeVisto] = useState(inicial?.banner_some_visto ?? false);
  const [hoje] = useState(() => hojeEmSaoPaulo());
  const [comBotao, setComBotao] = useState(!!inicial?.botao_rotulo);
  const [botaoRotulo, setBotaoRotulo] = useState(inicial?.botao_rotulo ?? "");
  const [botaoDestino, setBotaoDestino] = useState(inicial?.botao_destino ?? DESTINOS_DO_BOTAO[0].value);
  const [destaque, setDestaque] = useState(inicial?.destaque ?? false);
  const [porEmail, setPorEmail] = useState(inicial?.por_email ?? false);
  const [todos, setTodos] = useState(inicial?.publico_todos ?? true);
  const [niveis, setNiveis] = useState<string[]>(inicial?.publico_niveis ?? []);
  const [cargos, setCargos] = useState<string[]>(inicial?.publico_cargos ?? []);
  const [pessoas, setPessoas] = useState<string[]>(inicial?.publico_pessoas ?? []);
  const [unidades, setUnidades] = useState<string[]>(inicial?.unidades ?? []);
  const [verLista, setVerLista] = useState(false);
  const [previa, setPrevia] = useState(false);
  const [subindo, setSubindo] = useState(false);
  const [trabalhando, start] = useTransition();
  const arquivoRef = useRef<HTMLInputElement>(null);
  // o banner que estava salvo: trocar ou tirar apaga o arquivo antigo depois de salvar
  const bannerSalvo = useRef<string | null>(inicial?.banner_path ?? null);

  // Quem fica ausente de hoje até o fim do período não recebe (LUIZ, 12/12/2026).
  // O período acaba na data do banner no Feed; sem ela, o comunicado não vence.
  // Quem aplica a regra é o banco, no envio: aqui é para a pessoa ver antes.
  const fimDoPeriodo = bannerPath && noFeed && bannerAte ? bannerAte : null;
  const [ausentes, setAusentes] = useState<Map<string, string | null> | null>(null);
  const [verAusentes, setVerAusentes] = useState(false);
  useEffect(() => {
    if (enviado) return;
    let vale = true;
    ausentesNoPeriodo(fimDoPeriodo)
      .then((r) => { if (vale) setAusentes("error" in r ? null : new Map(r.ausentes.map((a) => [a.id, a.ate]))); })
      .catch(() => { if (vale) setAusentes(null); });
    return () => { vale = false; };
  }, [fimDoPeriodo, enviado]);

  const escolhidos = useMemo(
    () => publicoDe({ publicoTodos: todos, publicoNiveis: niveis, publicoCargos: cargos, publicoPessoas: pessoas, unidades }, opcoes.pessoas),
    [todos, niveis, cargos, pessoas, unidades, opcoes.pessoas],
  );
  const publico = useMemo(() => escolhidos.filter((p) => !ausentes?.has(p.id)), [escolhidos, ausentes]);
  const foraPorAusencia = useMemo(() => escolhidos.filter((p) => ausentes?.has(p.id)), [escolhidos, ausentes]);

  const dados = (): DadosDoComunicado => ({
    titulo: titulo.trim(),
    texto,
    banner_path: bannerPath,
    banner_ate: bannerPath && noFeed && bannerAte ? bannerAte : null,
    banner_some_visto: !!bannerPath && noFeed && someVisto,
    botao_rotulo: comBotao && botaoRotulo.trim() ? botaoRotulo.trim() : null,
    botao_destino: comBotao && botaoRotulo.trim() ? botaoDestino : null,
    destaque, por_email: porEmail,
    publico_todos: todos, publico_niveis: niveis, publico_cargos: cargos, publico_pessoas: pessoas, unidades,
  });

  async function escolherBanner(arquivo: File | undefined) {
    if (!arquivo) return;
    setSubindo(true);
    try {
      const fd = new FormData();
      const recusa = await juntarArquivos(fd, [{ campo: "banner", arquivos: [arquivo] }]);
      if (recusa) { toast.error(recusa); return; }
      const r = await enviarBannerDoComunicado(fd);
      if (r.error || !r.path) { toast.error(r.error ?? "Não foi possível enviar a imagem."); return; }
      setBannerPath(r.path);
      setBannerUrl(r.url ?? null);
    } finally {
      setSubindo(false);
      if (arquivoRef.current) arquivoRef.current.value = "";
    }
  }

  /** Salva e devolve o id (ou null, com o erro já avisado). */
  async function gravar(): Promise<string | null> {
    if (!titulo.trim()) { toast.error("Dê um título ao comunicado."); return null; }
    if (comBotao && !botaoRotulo.trim()) { toast.error("Escreva o texto do botão ou desmarque o botão."); return null; }
    if (bannerPath && noFeed && !bannerAte) { toast.error("Escolha até quando o banner fica no Feed, ou desmarque essa opção."); return null; }
    const r = await salvarComunicado(id, dados(), bannerSalvo.current);
    if (r.error || !r.id) { toast.error(r.error ?? "Não foi possível salvar."); return null; }
    setId(r.id);
    bannerSalvo.current = bannerPath;
    return r.id;
  }

  function salvar() {
    start(async () => {
      const salvo = await gravar();
      if (!salvo) return;
      toast.success(enviado ? "Correção salva. Quem abrir o comunicado já vê o texto novo." : "Rascunho salvo.");
      onSalvo();
      onClose();
    });
  }

  function enviar() {
    start(async () => {
      if (!texto.trim() && !bannerPath) { toast.error("Escreva o texto ou ponha uma imagem antes de enviar."); return; }
      if (publico.length === 0) {
        toast.error(foraPorAusencia.length > 0 ? "Todos do público escolhido ficam ausentes o período inteiro." : "Ninguém está no público escolhido.");
        return;
      }
      const salvo = await gravar();
      if (!salvo) return;
      const ok = await confirmDialog({
        title: "Enviar comunicado",
        message: (
          <>
            <p style={{ margin: "0 0 0.5rem" }}>
              &quot;{titulo.trim()}&quot; vai para <strong>{publico.length} {publico.length === 1 ? "pessoa" : "pessoas"}</strong>, no sininho e no celular de quem ligou as notificações.
            </p>
            {foraPorAusencia.length > 0 && (
              <p style={{ margin: "0 0 0.5rem" }}>
                {foraPorAusencia.length === 1 ? "1 pessoa não recebe" : `${foraPorAusencia.length} pessoas não recebem`}, por ausência no período inteiro.
              </p>
            )}
            {destaque && <p style={{ margin: "0 0 0.5rem" }}>Em destaque: abre sozinho na próxima vez que cada pessoa entrar.</p>}
            {porEmail && <p style={{ margin: "0 0 0.5rem" }}>Também por e-mail, para quem tem e-mail cadastrado.</p>}
            <p style={{ margin: 0 }}>Depois de enviado, dá para corrigir o texto ou retirar, mas não mudar o público.</p>
          </>
        ),
        confirmLabel: "Enviar",
      });
      if (!ok) { onSalvo(); return; }
      const r = await enviarComunicado(salvo);
      if (r.error) { toast.error(r.error); onSalvo(); return; }
      toast.success(`Comunicado enviado para ${r.destinatarios} ${r.destinatarios === 1 ? "pessoa" : "pessoas"}${r.emails ? `, ${r.emails} por e-mail` : ""}.`);
      if (r.avisoEmail) toast.warning(r.avisoEmail);
      onSalvo();
      onClose();
    });
  }

  const ocupado = trabalhando || subindo;
  const nomesUnidades = new Map(opcoes.unidades.map((u) => [u.id, u.nome]));

  return (
    <>
      <div
        className="mh-folha-fundo"
        style={{
          position: "fixed", inset: 0, background: "rgba(3, 6, 14, 0.6)", backdropFilter: "blur(4px)", WebkitBackdropFilter: "blur(4px)",
          display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "4vh 1rem", zIndex: 70, overflowY: "auto",
        }}
      >
        <div className="card mh-folha" style={{ width: "100%", maxWidth: 760, boxShadow: "var(--mh-shadow-e3)" }}>
          <div className="mh-folha-topo" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.8rem", padding: "1rem 1.25rem", borderBottom: "1px solid var(--border)" }}>
            <h2 style={{ fontSize: "1.02rem", fontWeight: 700, margin: 0 }}>
              {enviado ? "Corrigir comunicado" : inicial ? "Editar rascunho" : "Novo comunicado"}
            </h2>
            <button type="button" onClick={onClose} aria-label="Fechar" style={{ background: "none", border: "none", fontSize: "1.3rem", cursor: "pointer", lineHeight: 1, color: "var(--text-muted)" }}>×</button>
          </div>

          <div className="mh-folha-corpo" style={{ padding: "1.1rem 1.25rem", display: "flex", flexDirection: "column", gap: "1rem" }}>
            {enviado && (
              <p className="soft" style={{ margin: 0, fontSize: "0.8rem" }}>
                Este comunicado já foi enviado: dá para corrigir o título, o texto, a imagem, o banner no Feed e o botão. O público, o destaque e o e-mail ficam como foram.
              </p>
            )}

            {/* conteúdo */}
            <div>
              <label className="label" htmlFor="com-titulo">Título</label>
              <input id="com-titulo" className="input" value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={120} placeholder="Ex.: Informe seus tamanhos de uniforme" />
            </div>

            <div>
              <span className="label">Imagem do banner (opcional)</span>
              {bannerUrl ? (
                <div style={{ position: "relative", borderRadius: 10, overflow: "hidden", border: "1px solid var(--border)" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- link assinado do bucket privado */}
                  <img src={bannerUrl} alt="" style={{ display: "block", width: "100%", maxHeight: 220, objectFit: "cover" }} />
                  <div style={{ position: "absolute", top: 8, right: 8, display: "flex", gap: "0.4rem" }}>
                    <button type="button" className="btn btn-sm" disabled={ocupado} onClick={() => arquivoRef.current?.click()}>Trocar</button>
                    <button type="button" className="btn btn-sm" disabled={ocupado} onClick={() => { setBannerPath(null); setBannerUrl(null); }} aria-label="Remover a imagem">
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={ocupado}
                  onClick={() => arquivoRef.current?.click()}
                  style={{ width: "100%", minHeight: 90, border: "1px dashed var(--border-strong)", display: "flex", alignItems: "center", justifyContent: "center", gap: "0.5rem" }}
                >
                  <ImagePlus size={16} /> {subindo ? "Enviando a imagem…" : "Escolher imagem"}
                </button>
              )}
              <input ref={arquivoRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => void escolherBanner(e.target.files?.[0])} />
              <p className="soft" style={{ margin: "0.3rem 0 0", fontSize: "0.74rem" }}>
                JPG, PNG ou WebP, até 5 MB. Uma imagem larga fica melhor (por exemplo, 1200 × 400).
              </p>
              {bannerPath && (
                <div style={{ marginTop: "0.6rem", display: "flex", flexDirection: "column", gap: "0.5rem", background: "var(--surface-2)", borderRadius: 9, padding: "0.7rem 0.85rem" }}>
                  <label style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem", fontSize: "0.86rem" }}>
                    <input
                      type="checkbox" className="mh-switch" role="switch" checked={noFeed}
                      onChange={(e) => { setNoFeed(e.target.checked); if (e.target.checked && !bannerAte) setBannerAte(somarDias(hoje, 7)); }}
                    />
                    Mostrar no banner do Feed
                  </label>
                  {noFeed && (
                    <>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", paddingLeft: "1.5rem" }}>
                        <label htmlFor="com-banner-ate" style={{ fontSize: "0.84rem" }}>Até</label>
                        <input id="com-banner-ate" type="date" className="input" value={bannerAte} min={hoje} onChange={(e) => setBannerAte(e.target.value)} style={{ maxWidth: 180 }} />
                      </div>
                      <label style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem", fontSize: "0.86rem", paddingLeft: "1.5rem" }}>
                        <input type="checkbox" className="mh-switch" role="switch" checked={someVisto} onChange={(e) => setSomeVisto(e.target.checked)} />
                        Tirar do banner de quem já abriu o comunicado
                      </label>
                      <p className="soft" style={{ margin: 0, fontSize: "0.74rem", paddingLeft: "1.5rem" }}>
                        O banner sai do Feed depois do dia escolhido. O comunicado continua em Comunicados para quem quiser reler.
                      </p>
                    </>
                  )}
                </div>
              )}
            </div>

            <div>
              <label className="label" htmlFor="com-texto">Texto</label>
              <textarea id="com-texto" className="input" rows={8} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Escreva o comunicado." />
              <p className="soft" style={{ margin: "0.3rem 0 0", fontSize: "0.74rem" }}>
                Negrito: **texto**. Lista: comece a linha com &quot;- &quot;. Link para uma tela: [Férias](/ferias). Linha em branco separa parágrafos.
              </p>
            </div>

            {/* botão */}
            <div style={secao}>
              <p style={tituloSecao}>Botão</p>
              <label style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem", fontSize: "0.86rem" }}>
                <input type="checkbox" className="mh-switch" role="switch" checked={comBotao} onChange={(e) => setComBotao(e.target.checked)} />
                Incluir um botão de ação no comunicado
              </label>
              {comBotao && (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))", gap: "0.8rem" }}>
                  <div>
                    <label className="label" htmlFor="com-botao">Texto do botão</label>
                    <input id="com-botao" className="input" value={botaoRotulo} onChange={(e) => setBotaoRotulo(e.target.value)} maxLength={40} placeholder="Ex.: Informar meus tamanhos" />
                  </div>
                  <div>
                    <label className="label" htmlFor="com-destino">Ao tocar, abre</label>
                    <select id="com-destino" className="select" value={botaoDestino} onChange={(e) => setBotaoDestino(e.target.value)} style={{ width: "100%" }}>
                      {DESTINOS_DO_BOTAO.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
                    </select>
                  </div>
                </div>
              )}
            </div>

            {/* público */}
            <div style={secao}>
              <p style={tituloSecao}>Quem recebe</p>
              {/* a escolha à vista (LUIZ, 10/12/2026): com o interruptor, os níveis de
                  hierarquia só apareciam ao desligá-lo, e ninguém achava */}
              <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem", opacity: enviado ? 0.6 : 1 }}>
                <div role="radiogroup" aria-label="Quem recebe" style={{ display: "inline-flex", alignSelf: "flex-start", border: "1px solid var(--mh-border)", borderRadius: "var(--mh-radius-md)", overflow: "hidden" }}>
                  <button type="button" role="radio" aria-checked={todos} disabled={enviado} onClick={() => setTodos(true)}
                    className={`btn btn-sm ${todos ? "btn-primary" : "btn-ghost"}`} style={{ borderRadius: 0 }}>Todos da empresa</button>
                  <button type="button" role="radio" aria-checked={!todos} disabled={enviado} onClick={() => setTodos(false)}
                    className={`btn btn-sm ${!todos ? "btn-primary" : "btn-ghost"}`} style={{ borderRadius: 0 }}>Escolher o público</button>
                </div>
                <span className="soft" style={{ fontSize: "0.78rem" }}>
                  {todos
                    ? "Todos da empresa, respeitando as unidades escolhidas abaixo."
                    : "Escolha por nível de hierarquia, função ou pessoa. Recebe quem estiver em qualquer um dos escolhidos."}
                </span>
              </div>
              <fieldset disabled={enviado} style={{ border: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: "0.8rem", opacity: enviado ? 0.6 : 1 }}>
                {!todos && (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))", gap: "0.8rem" }}>
                    <MultiSelect label="Níveis de hierarquia" allLabel="Nenhum" options={opcoes.niveis.map((n) => ({ value: n.id, label: n.nome }))} selected={niveis} onChange={setNiveis} />
                    <MultiSelect label="Funções" allLabel="Nenhuma" searchable options={opcoes.cargos.map((n) => ({ value: n.id, label: n.nome }))} selected={cargos} onChange={setCargos} />
                  </div>
                )}
                <MultiSelect label="Unidades" allLabel="Todas as unidades" options={opcoes.unidades.map((n) => ({ value: n.id, label: n.nome }))} selected={unidades} onChange={setUnidades} />
                <MultiSelect label="Pessoas específicas" allLabel="Nenhuma" searchable options={opcoes.pessoas.map((p) => ({ value: p.id, label: p.nome }))} selected={pessoas} onChange={setPessoas} />
              </fieldset>
              {!enviado && (
                <div style={{ background: "var(--surface-2)", borderRadius: 9, padding: "0.75rem 0.9rem" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                    <Users size={16} />
                    <strong>{publico.length} {publico.length === 1 ? "pessoa recebe" : "pessoas recebem"}</strong>
                    {unidades.length > 0 && (
                      <span className="soft" style={{ fontSize: "0.78rem" }}>· {unidades.map((u) => nomesUnidades.get(u) ?? "").filter(Boolean).join(", ")}</span>
                    )}
                    {publico.length > 0 && (
                      <button type="button" className="btn btn-ghost btn-sm" style={{ marginLeft: "auto" }} onClick={() => setVerLista((v) => !v)}>
                        {verLista ? "Esconder lista" : "Ver lista"}
                      </button>
                    )}
                  </div>
                  <span className="soft" style={{ fontSize: "0.76rem", display: "block", marginTop: 4 }}>
                    O público é fixado no envio: quem entrar na empresa depois não recebe este comunicado. Quem está ausente mas volta dentro do período recebe.
                  </span>
                  {verLista && (
                    <div style={{ marginTop: "0.6rem", columns: "3 180px", fontSize: "0.8rem", lineHeight: 1.6 }}>
                      {publico.slice(0, 500).map((p) => <div key={p.id} title={p.nome}>{shortName(p.nome)}</div>)}
                      {publico.length > 500 && <div className="soft">e mais {publico.length - 500}</div>}
                    </div>
                  )}
                  {foraPorAusencia.length > 0 && (
                    <div style={{ borderTop: "1px solid var(--border)", marginTop: "0.6rem", paddingTop: "0.6rem" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", fontSize: "0.84rem" }}>
                        <span>
                          {foraPorAusencia.length === 1 ? "1 pessoa não recebe" : `${foraPorAusencia.length} pessoas não recebem`}:{" "}
                          {fimDoPeriodo ? `ausência de hoje até ${formatDate(fimDoPeriodo)}, sem retorno antes` : "ausência sem data de retorno"}.
                        </span>
                        <button type="button" className="btn btn-ghost btn-sm" style={{ marginLeft: "auto" }} onClick={() => setVerAusentes((v) => !v)}>
                          {verAusentes ? "Esconder" : "Ver quem"}
                        </button>
                      </div>
                      {verAusentes && (
                        <div style={{ marginTop: "0.5rem", columns: "2 240px", fontSize: "0.8rem", lineHeight: 1.6 }}>
                          {foraPorAusencia.map((p) => {
                            const ate = ausentes?.get(p.id);
                            return (
                              <div key={p.id} title={p.nome}>
                                {shortName(p.nome)} <span className="soft">{ate ? `até ${formatDate(ate)}` : "sem retorno previsto"}</span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* envio */}
            <div style={secao}>
              <p style={tituloSecao}>Envio</p>
              <label style={{ display: "inline-flex", alignItems: "flex-start", gap: "0.45rem", fontSize: "0.86rem", opacity: enviado ? 0.6 : 1 }}>
                <input type="checkbox" className="mh-switch" role="switch" checked={destaque} disabled={enviado} onChange={(e) => setDestaque(e.target.checked)} style={{ marginTop: 3 }} />
                <span>Destaque: abre sozinho na próxima vez que a pessoa entrar no sistema (uma vez por pessoa)</span>
              </label>
              <label style={{ display: "inline-flex", alignItems: "flex-start", gap: "0.45rem", fontSize: "0.86rem", opacity: enviado ? 0.6 : 1 }}>
                <input type="checkbox" className="mh-switch" role="switch" checked={porEmail} disabled={enviado} onChange={(e) => setPorEmail(e.target.checked)} style={{ marginTop: 3 }} />
                <span>Enviar também por e-mail (para quem tem e-mail cadastrado; a imagem do banner vai no topo)</span>
              </label>
            </div>
          </div>

          <div className="mh-folha-rodape" style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem", flexWrap: "wrap", padding: "0.9rem 1.25rem", borderTop: "1px solid var(--border)" }}>
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={ocupado}>Cancelar</button>
            <button type="button" className="btn btn-ghost" onClick={() => setPrevia(true)} disabled={ocupado || !titulo.trim()}>Prévia</button>
            {enviado ? (
              <button type="button" className="btn btn-primary" onClick={salvar} disabled={ocupado}>Salvar correção</button>
            ) : (
              <>
                <button type="button" className="btn btn-ghost" onClick={salvar} disabled={ocupado}>Salvar rascunho</button>
                <button type="button" className="btn btn-primary" onClick={enviar} disabled={ocupado}>Enviar</button>
              </>
            )}
          </div>
        </div>
      </div>

      {previa && (
        <ComunicadoModal
          zIndex={85}
          onClose={() => setPrevia(false)}
          previa={{
            id: id ?? "", titulo: titulo.trim(), texto, bannerUrl,
            botaoRotulo: comBotao && botaoRotulo.trim() ? botaoRotulo.trim() : null,
            botaoDestino: comBotao && botaoRotulo.trim() ? botaoDestino : null,
            enviadoEm: inicial?.enviadoEm ?? null, editadoEm: null, status: inicial?.status ?? "rascunho",
          }}
        />
      )}
    </>
  );
}
