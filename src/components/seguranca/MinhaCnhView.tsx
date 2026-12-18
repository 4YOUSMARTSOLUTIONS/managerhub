"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, FileUp, Info, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { DetailModal } from "@/components/ui/DetailModal";
import { formatDate } from "@/lib/format";
import { juntarArquivos } from "@/lib/enviar-arquivos";
import { confirmarMinhaCnh, enviarMinhaCnh, type DadosParaConferir, type MinhaCnh, type ResultadoDoEnvio } from "@/lib/actions/seg-documentos";
import { BotaoDoArquivo } from "@/components/seguranca/CnhToxicologicoManager";
import {
  CATEGORIAS_CNH, categoriaAtende, dataBr, situacaoDoVencimento, textoDoPrazo, validadeCoerente, ROTULO_SITUACAO, TOM_SITUACAO,
} from "@/lib/seg-documentos";

type Conferindo = { envioId: string; lido: DadosParaConferir };

/**
 * A tela do colaborador: a CNH e o toxicológico que estão no sistema, e o envio
 * da CNH digital. Pensada para o celular (o aviso chega pelo app instalado).
 */
export function MinhaCnhView({ minha, userId }: { minha: MinhaCnh | null; userId: string }) {
  const router = useRouter();
  const campo = useRef<HTMLInputElement>(null);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [resultado, setResultado] = useState<ResultadoDoEnvio | null>(null);
  const [conferindo, setConferindo] = useState<Conferindo | null>(null);
  const [salvo, setSalvo] = useState<{ vencida: boolean } | null>(null);
  const [pending, start] = useTransition();

  if (!minha) return <p className="soft">Não foi possível carregar os seus documentos.</p>;
  const { hoje, cnh, toxicologico: toxi } = minha;
  const sitCnh = situacaoDoVencimento(cnh?.vencimento, hoje);
  const sitToxi = situacaoDoVencimento(toxi?.vencimento, hoje);
  const categoriaBaixa = minha.exige_cnh && !!cnh?.categoria && !categoriaAtende(cnh.categoria, minha.categoria_minima);
  const envio = minha.ultimo_envio;
  // a leitura que ficou esperando a conferência (fechou sem salvar, recarregou a página)
  const pendente: Conferindo | null = envio?.status === "leitura" && envio.lido
    ? { envioId: envio.id, lido: { ...envio.lido, incertos: envio.lido.incertos ?? [] } }
    : null;

  const enviar = () => {
    if (!arquivo) return;
    start(async () => {
      setResultado(null);
      const fd = new FormData();
      const naoFoi = await juntarArquivos(fd, [{ campo: "arquivo", arquivos: [arquivo] }]);
      if (naoFoi) { setResultado({ error: naoFoi }); return; }
      const r = await enviarMinhaCnh(fd);
      setSalvo(null);
      if (r.status === "leitura" && r.envioId && r.lido) {
        // a leitura volta para o colaborador conferir antes de gravar
        setArquivo(null);
        setConferindo({ envioId: r.envioId, lido: r.lido });
        router.refresh();
        return;
      }
      setResultado(r);
      if (!r.error) { setArquivo(null); router.refresh(); }
    });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem", maxWidth: 640 }}>
      <section className="card" style={{ padding: "1rem 1.1rem", display: "flex", flexDirection: "column", gap: "0.6rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
          <h2 style={{ margin: 0, fontSize: "1rem" }}>CNH</h2>
          <Badge tone={TOM_SITUACAO[sitCnh]}>{sitCnh === "valido" ? "Em dia" : ROTULO_SITUACAO[sitCnh]}</Badge>
        </div>
        {cnh ? (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: "0.6rem" }}>
            <Dado rotulo="Vencimento" valor={cnh.vencimento ? `${dataBr(cnh.vencimento)}` : "—"} extra={textoDoPrazo(cnh.vencimento, hoje)} />
            <Dado rotulo="Categoria" valor={cnh.categoria ?? "—"} />
            <Dado rotulo="Número de registro" valor={cnh.numero ?? "—"} />
            <Dado rotulo="Expedição" valor={cnh.expedicao ? dataBr(cnh.expedicao) : "—"} />
          </div>
        ) : (
          <p className="soft" style={{ margin: 0, fontSize: "0.88rem" }}>A sua CNH ainda não está no sistema. Envie o PDF da CNH digital abaixo.</p>
        )}
        {minha.exige_cnh && (
          <p className="soft" style={{ margin: 0, fontSize: "0.8rem" }}>
            A sua função exige CNH{minha.categoria_minima ? ` categoria ${minha.categoria_minima} ou acima` : ""}.
          </p>
        )}
        {cnh?.tem_arquivo && (
          <div><BotaoDoArquivo userId={userId} rotulo="Ver a CNH que eu enviei" /></div>
        )}
        {categoriaBaixa && (
          <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--mh-warning)", display: "flex", gap: "0.35rem", alignItems: "flex-start" }}>
            <TriangleAlert size={15} style={{ flexShrink: 0, marginTop: 2 }} /> A categoria cadastrada está abaixo da exigida. Se a sua CNH já mudou, envie a nova.
          </p>
        )}
      </section>

      {(minha.exige_toxicologico || toxi) && (
        <section className="card" style={{ padding: "1rem 1.1rem", display: "flex", flexDirection: "column", gap: "0.6rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
            <h2 style={{ margin: 0, fontSize: "1rem" }}>Exame toxicológico</h2>
            <Badge tone={TOM_SITUACAO[sitToxi]}>{sitToxi === "valido" ? "Em dia" : ROTULO_SITUACAO[sitToxi]}</Badge>
          </div>
          {toxi ? (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: "0.6rem" }}>
              <Dado rotulo="Vencimento" valor={dataBr(toxi.vencimento)} extra={textoDoPrazo(toxi.vencimento, hoje)} />
              <Dado rotulo="Último exame" valor={toxi.data_exame ? dataBr(toxi.data_exame) : "—"} />
            </div>
          ) : (
            <p className="soft" style={{ margin: 0, fontSize: "0.88rem" }}>O seu exame ainda não está no sistema.</p>
          )}
          <p className="soft" style={{ margin: 0, fontSize: "0.8rem" }}>Quando fizer um exame novo, entregue o comprovante à Segurança, que atualiza aqui.</p>
        </section>
      )}

      <section className="card" style={{ padding: "1rem 1.1rem", display: "flex", flexDirection: "column", gap: "0.7rem" }}>
        <h2 style={{ margin: 0, fontSize: "1rem" }}>Atualizar a minha CNH</h2>
        <ol style={{ margin: 0, paddingLeft: "1.2rem", fontSize: "0.86rem", display: "flex", flexDirection: "column", gap: "0.2rem" }}>
          <li>Abra o aplicativo <strong>CNH do Brasil</strong> no celular.</li>
          <li>Abra a sua CNH e toque em <strong>Exportar</strong> (ou Compartilhar) em <strong>PDF</strong>.</li>
          <li>Escolha o arquivo aqui e toque em <strong>Enviar e conferir</strong>. A leitura é automática, e você confere os dados antes de salvar.</li>
        </ol>
        <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--mh-warning)" }}>
          Só o PDF do aplicativo é aceito. Foto ou print da CNH não são aceitos.
        </p>

        {pendente && !conferindo && !salvo && (
          <div style={{ display: "flex", gap: "0.6rem", alignItems: "center", flexWrap: "wrap", fontSize: "0.85rem" }}>
            <span style={{ display: "flex", gap: "0.35rem", alignItems: "flex-start", flex: "1 1 240px" }}>
              <Info size={15} style={{ flexShrink: 0, marginTop: 2, color: "var(--mh-info)" }} />
              Falta conferir os dados da CNH que você enviou em {formatDate(envio!.criado_em)}. Ela só é atualizada depois disso.
            </span>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setConferindo(pendente)}>Conferir e salvar</button>
          </div>
        )}
        {envio?.status === "conferencia" && (
          <p style={{ margin: 0, fontSize: "0.82rem", display: "flex", gap: "0.35rem", alignItems: "flex-start" }}>
            <Info size={15} style={{ flexShrink: 0, marginTop: 2, color: "var(--mh-info)" }} />
            A CNH que você enviou em {formatDate(envio.criado_em)} está com a Segurança para conferir.
          </p>
        )}
        {envio?.status === "recusado" && (
          <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--mh-danger)" }}>
            O seu último envio não foi aceito{envio.motivo ? `: ${envio.motivo}` : "."}
          </p>
        )}

        <input ref={campo} type="file" hidden accept="application/pdf,.pdf"
          onChange={(e) => {
            const f = e.target.files?.[0] ?? null;
            e.target.value = "";
            // alguns celulares deixam escolher foto mesmo com o filtro de PDF
            if (f && f.type !== "application/pdf" && !/\.pdf$/i.test(f.name)) {
              setArquivo(null);
              setResultado({ error: "Foto não é aceita. Envie o PDF exportado do app CNH do Brasil." });
              return;
            }
            setArquivo(f); setResultado(null);
          }} />
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
          <button type="button" className="btn btn-ghost largo-no-celular" style={{ minHeight: 44 }} onClick={() => campo.current?.click()} disabled={pending}>
            <FileUp size={16} /> {arquivo ? "Trocar o arquivo" : "Escolher o PDF da CNH"}
          </button>
          {arquivo && <span className="soft" style={{ fontSize: "0.82rem", wordBreak: "break-all" }}>{arquivo.name}</span>}
        </div>
        <button type="button" className="btn btn-primary largo-no-celular" style={{ minHeight: 46, alignSelf: "flex-start" }}
          onClick={enviar} disabled={!arquivo || pending}>
          {pending ? "Lendo a CNH…" : "Enviar e conferir"}
        </button>

        {resultado?.error && <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--mh-danger)" }}>{resultado.error}</p>}
        {salvo && (
          <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--mh-success)", display: "flex", gap: "0.35rem", alignItems: "flex-start" }}>
            <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 1 }} />
            Pronto! A sua CNH foi atualizada.{salvo.vencida ? " Atenção: ela está vencida." : ""}
          </p>
        )}
        {resultado?.status === "conferencia" && (
          <p style={{ margin: 0, fontSize: "0.85rem" }}>
            Recebemos a sua CNH. A leitura automática não confirmou tudo ({resultado.motivos?.join("; ")}), então a Segurança vai conferir e atualizar.
          </p>
        )}
        <p className="soft" style={{ margin: 0, fontSize: "0.76rem" }}>
          O arquivo fica guardado em segurança com o departamento pessoal. A CNH precisa ser sua: o CPF é conferido contra CPF do seu cadastro.
        </p>
      </section>

      {conferindo && (
        <ConferirCnh
          key={conferindo.envioId}
          dados={conferindo}
          onFechar={() => setConferindo(null)}
          onSalvo={(vencida) => { setConferindo(null); setResultado(null); setSalvo({ vencida }); router.refresh(); }}
        />
      )}
    </div>
  );
}

/**
 * A conferência do colaborador (LUIZ, 18/12/2026): o que a IA leu, já
 * preenchido, para ele comparar com a CNH e corrigir antes de gravar. Campo que
 * a leitura não confirmou vem em branco. As regras de datas são as mesmas do
 * servidor e do banco (`validadeCoerente`).
 */
function ConferirCnh({ dados, onFechar, onSalvo }: {
  dados: Conferindo; onFechar: () => void; onSalvo: (vencida: boolean) => void;
}) {
  const { lido } = dados;
  const [numero, setNumero] = useState(lido.numero ?? "");
  const [categoria, setCategoria] = useState(lido.categoria ?? "");
  const [emissao, setEmissao] = useState(lido.emissao ?? "");
  const [validade, setValidade] = useState(lido.validade ?? "");
  const [conferi, setConferi] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, iniciar] = useTransition();

  const salvar = () => {
    setErro(null);
    const digitos = numero.replace(/\D/g, "");
    if (digitos.length !== 11) { setErro("O número de registro tem 11 dígitos. Confira o Nº REGISTRO na sua CNH."); return; }
    if (!categoria) { setErro("Escolha a categoria da sua CNH."); return; }
    if (!emissao || !validade) { setErro("Preencha a data de emissão e a validade."); return; }
    if (!validadeCoerente(emissao, validade)) {
      setErro(validade <= emissao
        ? "A validade precisa ser depois da data de emissão. Confira as duas datas na sua CNH."
        : "A validade passa de 10 anos depois da emissão, o que não existe. Confira as duas datas na sua CNH.");
      return;
    }
    iniciar(async () => {
      const r = await confirmarMinhaCnh({ envioId: dados.envioId, numero: digitos, categoria, emissao, validade });
      if (r.error) { setErro(r.error); return; }
      onSalvo(!!r.vencida);
    });
  };

  const naoLido = (v: string | null) => (v ? null : (
    <span style={{ display: "block", fontSize: "0.76rem", color: "var(--mh-warning)", marginTop: 3 }}>
      Não conseguimos ler com certeza. Preencha olhando a sua CNH.
    </span>
  ));

  return (
    <DetailModal
      open
      onClose={onFechar}
      title="Confira os dados da sua CNH"
      width="md"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onFechar} disabled={salvando}>Cancelar</button>
          <button type="button" className="btn btn-primary" onClick={salvar} disabled={salvando || !conferi}>
            {salvando ? "Salvando…" : "Salvar"}
          </button>
        </>
      }
    >
      <form onSubmit={(e) => { e.preventDefault(); if (conferi) salvar(); }} style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
        <p style={{ margin: 0, fontSize: "0.86rem", lineHeight: 1.5 }}>
          A leitura foi automática. Compare cada dado com a sua CNH e corrija o que estiver diferente.
          A CNH só é atualizada no sistema depois que você salvar.
        </p>
        {lido.nome && <p className="soft" style={{ margin: 0, fontSize: "0.8rem" }}>Nome lido: {lido.nome}</p>}

        <div style={{ border: "1px solid var(--mh-primary-500)", borderRadius: "var(--mh-radius-md)", padding: "0.7rem 0.8rem" }}>
          <label className="label" htmlFor="cnh-validade">Validade</label>
          <input id="cnh-validade" type="date" className="input" value={validade} onChange={(e) => setValidade(e.target.value)} style={{ maxWidth: 220 }} />
          <span className="soft" style={{ display: "block", fontSize: "0.76rem", marginTop: 3 }}>
            Confira com atenção: é a data que libera você para dirigir.
          </span>
          {naoLido(lido.validade)}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "0.75rem" }}>
          <div>
            <label className="label" htmlFor="cnh-emissao">Data de emissão</label>
            <input id="cnh-emissao" type="date" className="input" value={emissao} onChange={(e) => setEmissao(e.target.value)} />
            {naoLido(lido.emissao)}
          </div>
          <div>
            <label className="label" htmlFor="cnh-categoria">Categoria</label>
            <select id="cnh-categoria" className="select" value={categoria} onChange={(e) => setCategoria(e.target.value)}>
              <option value="">Escolha</option>
              {CATEGORIAS_CNH.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            {naoLido(lido.categoria)}
          </div>
        </div>
        <div>
          <label className="label" htmlFor="cnh-numero">Número de registro</label>
          <input id="cnh-numero" className="input" inputMode="numeric" maxLength={14} value={numero}
            onChange={(e) => setNumero(e.target.value)} placeholder="11 dígitos" style={{ maxWidth: 220 }} />
          {naoLido(lido.numero)}
        </div>

        <label style={{ display: "flex", gap: "0.5rem", alignItems: "flex-start", fontSize: "0.86rem", cursor: "pointer" }}>
          <input type="checkbox" checked={conferi} onChange={(e) => setConferi(e.target.checked)} style={{ marginTop: 3 }} />
          Conferi os dados com a minha CNH.
        </label>
        {erro && (
          <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--mh-danger)", background: "var(--mh-danger-soft)", padding: "0.5rem 0.7rem", borderRadius: 8 }}>
            {erro}
          </p>
        )}
      </form>
    </DetailModal>
  );
}

function Dado({ rotulo, valor, extra }: { rotulo: string; valor: string; extra?: string }) {
  return (
    <div style={{ background: "var(--surface-2)", borderRadius: "var(--mh-radius-md)", padding: "0.5rem 0.65rem", minWidth: 0 }}>
      <div className="soft" style={{ fontSize: "0.72rem" }}>{rotulo}</div>
      <div style={{ fontWeight: 600, fontSize: "0.92rem", wordBreak: "break-word" }}>{valor}</div>
      {extra && <div className="soft" style={{ fontSize: "0.74rem" }}>{extra}</div>}
    </div>
  );
}
