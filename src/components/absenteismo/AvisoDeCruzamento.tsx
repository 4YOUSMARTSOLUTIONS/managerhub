"use client";

import { useEffect, useState } from "react";
import { conferirPeriodo } from "@/lib/actions/absenteismos";
import {
  porExtenso, type ConferenciaDePeriodo, type Cruzamento, type DiasNovos, type ItemDoCruzamento, type PedidoDeConferencia,
} from "@/lib/absenteismo-cruzamento";
import { shortName } from "@/lib/format";

/**
 * Pergunta ao banco o que já está lançado no período, a cada mudança. Nulo
 * enquanto não há resposta para ESTE período: a de um período anterior nunca
 * aparece no lugar dela.
 */
export function useConferencia(pedido: PedidoDeConferencia | null): ConferenciaDePeriodo | null {
  const chave = pedido ? JSON.stringify(pedido) : null;
  const [resposta, setResposta] = useState<{ chave: string; dados: ConferenciaDePeriodo | null } | null>(null);
  useEffect(() => {
    if (!chave) return;
    let vivo = true;
    // espera a pessoa terminar de digitar a data
    const espera = setTimeout(() => {
      conferirPeriodo(JSON.parse(chave) as PedidoDeConferencia).then(
        (dados) => { if (vivo) setResposta({ chave, dados }); },
        // sem resposta, a tela segue: o banco confere de novo no envio
        () => undefined,
      );
    }, 250);
    return () => { vivo = false; clearTimeout(espera); };
  }, [chave]);
  return chave !== null && resposta?.chave === chave ? resposta.dados : null;
}

const SITUACAO: Record<ItemDoCruzamento["tipo"], string> = {
  ausencia: "já vale no cadastro",
  falta: "já vale no cadastro",
  pendente: "aguardando o DP",
  aberto: "em aberto",
  reprovado: "reprovado, com quem lançou",
  horas: "ausência de horas",
  ferias: "aprovadas pelo gestor",
};

/** O que fazer com o que cruza e não impede o envio. */
function dicaDoAviso(itens: ItemDoCruzamento[]): string[] {
  const tem = (...tipos: ItemDoCruzamento["tipo"][]) => itens.some((i) => tipos.includes(i.tipo));
  return [
    tem("aberto", "reprovado") && "Se for a mesma ausência, use o lançamento que já existe ou cancele o que não vale.",
    tem("horas") && "Confira se a ausência de horas e esta valem no mesmo dia.",
    tem("ferias") && "As férias caem neste período. Avise o DP, que pode precisar remarcá-las.",
    // só chega aqui quando o lançamento é de horas, que nada bloqueia
    tem("ausencia", "falta", "pendente") && "A pessoa já tem ausência neste dia. Confira se a de horas vale.",
  ].filter((t): t is string => Boolean(t));
}

function Itens({ itens }: { itens: ItemDoCruzamento[] }) {
  return (
    <ul style={{ margin: 0, paddingLeft: "1.1rem", display: "flex", flexDirection: "column", gap: "0.15rem" }}>
      {itens.map((i, n) => (
        <li key={n}>
          <strong>{i.nome}</strong>, {porExtenso(i.inicio, i.fim)}
          {/* nas férias o nome já diz que estão aprovadas */}
          <span className="muted">
            {i.tipo !== "ferias" && ` · ${SITUACAO[i.tipo]}`}
            {i.autor && <span title={i.autor}> · lançado por {shortName(i.autor)}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

const caixa: React.CSSProperties = {
  fontSize: "0.82rem", color: "var(--mh-text-1)", padding: "0.65rem 0.75rem", borderRadius: 8,
  display: "flex", flexDirection: "column", gap: "0.45rem",
};
const caixaAlerta: React.CSSProperties = { ...caixa, background: "var(--mh-warning-soft)", borderLeft: "3px solid var(--mh-warning)" };

/** Para quem lança: o que já existe, os dias novos e o que fazer. */
export function AvisoDeCruzamento({ dados, onUsar }: {
  dados: ConferenciaDePeriodo | null;
  /** aplica os dias novos no formulário; sem ele, não há o que ajustar */
  onUsar?: (dias: DiasNovos) => void;
}) {
  if (!dados?.itens.length) return null;
  const bloqueios = dados.itens.filter((i) => i.bloqueia);
  const avisos = dados.itens.filter((i) => !i.bloqueia);
  return (
    <>
      {bloqueios.length > 0 && (
        <div role="alert" style={caixaAlerta}>
          <strong>{onUsar ? "Este período cruza com o que já está lançado" : "Este dia já está lançado"}</strong>
          <Itens itens={bloqueios} />
          {/* num dia só, o título já diz tudo */}
          {onUsar && dados.orientacao && <span>{dados.orientacao}</span>}
          {onUsar && dados.sugestoes.length > 0 && (
            <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
              {dados.sugestoes.map((s) => (
                <button key={s.inicio} type="button" className="btn btn-primary btn-sm" onClick={() => onUsar(s)}>
                  {dados.sugestoes.length === 1 ? "Usar estas datas" : `Usar ${porExtenso(s.inicio, s.fim).replace(/^(de|em) /, "")}`}
                  {s.dias !== null && ` (${s.dias} dia${s.dias === 1 ? "" : "s"})`}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {avisos.length > 0 && (
        <div style={{ ...caixa, background: "var(--surface-2)" }}>
          <strong>Confira: há outro registro neste período</strong>
          <Itens itens={avisos} />
          {dicaDoAviso(avisos).map((t) => <span key={t} className="muted">{t}</span>)}
        </div>
      )}
    </>
  );
}

/** Para o DP: por que não dá para aprovar, e o motivo pronto para a reprovação. */
export function AprovacaoBloqueada({ dados, onUsarMotivo }: {
  dados: Cruzamento;
  onUsarMotivo: (texto: string) => void;
}) {
  return (
    <div role="alert" style={caixaAlerta}>
      <strong>Não dá para aprovar: o período cruza com outro registro</strong>
      <Itens itens={dados.itens.filter((i) => i.bloqueia)} />
      {dados.orientacaoDp && <span>{dados.orientacaoDp}</span>}
      <div>
        <button
          type="button" className="btn btn-ghost btn-xs"
          onClick={() => onUsarMotivo([dados.cruza, dados.orientacao].filter(Boolean).join(" "))}
        >
          Usar como motivo da reprovação
        </button>
      </div>
    </div>
  );
}
