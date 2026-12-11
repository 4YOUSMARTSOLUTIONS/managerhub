"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, FileUp, Info, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { formatDate } from "@/lib/format";
import { juntarArquivos } from "@/lib/enviar-arquivos";
import { enviarMinhaCnh, type MinhaCnh, type ResultadoDoEnvio } from "@/lib/actions/seg-documentos";
import { BotaoDoArquivo } from "@/components/seguranca/CnhToxicologicoManager";
import { categoriaAtende, dataBr, situacaoDoVencimento, textoDoPrazo, ROTULO_SITUACAO, TOM_SITUACAO } from "@/lib/seg-documentos";

/**
 * A tela do colaborador: a CNH e o toxicológico que estão no sistema, e o envio
 * da CNH digital. Pensada para o celular (o aviso chega pelo app instalado).
 */
export function MinhaCnhView({ minha, userId }: { minha: MinhaCnh | null; userId: string }) {
  const router = useRouter();
  const campo = useRef<HTMLInputElement>(null);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [resultado, setResultado] = useState<ResultadoDoEnvio | null>(null);
  const [pending, start] = useTransition();

  if (!minha) return <p className="soft">Não foi possível carregar os seus documentos.</p>;
  const { hoje, cnh, toxicologico: toxi } = minha;
  const sitCnh = situacaoDoVencimento(cnh?.vencimento, hoje);
  const sitToxi = situacaoDoVencimento(toxi?.vencimento, hoje);
  const categoriaBaixa = minha.exige_cnh && !!cnh?.categoria && !categoriaAtende(cnh.categoria, minha.categoria_minima);
  const envio = minha.ultimo_envio;

  const enviar = () => {
    if (!arquivo) return;
    start(async () => {
      setResultado(null);
      const fd = new FormData();
      const naoFoi = await juntarArquivos(fd, [{ campo: "arquivo", arquivos: [arquivo] }]);
      if (naoFoi) { setResultado({ error: naoFoi }); return; }
      const r = await enviarMinhaCnh(fd);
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
          <li>Escolha o arquivo aqui e toque em <strong>Enviar</strong>. A leitura é automática.</li>
        </ol>
        <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--mh-warning)" }}>
          Só o PDF do aplicativo é aceito. Foto ou print da CNH não são aceitos.
        </p>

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
          {pending ? "Lendo a CNH…" : "Enviar"}
        </button>

        {resultado?.error && <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--mh-danger)" }}>{resultado.error}</p>}
        {resultado?.status === "aplicado" && (
          <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--mh-success)", display: "flex", gap: "0.35rem", alignItems: "flex-start" }}>
            <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 1 }} />
            Pronto! A sua CNH foi lida e atualizada.{resultado.vencida ? " Atenção: ela está vencida." : ""}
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
    </div>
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
