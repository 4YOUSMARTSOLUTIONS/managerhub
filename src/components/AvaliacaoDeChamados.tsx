"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Star } from "lucide-react";
import { toast } from "sonner";
import { DetailModal } from "@/components/ui/DetailModal";
import { NpsRating } from "@/components/NpsRating";
import { formatDate, numeroChamado, shortName } from "@/lib/format";
import { tirarDaUrl } from "@/lib/abrir-pela-url";
import { ABRIR_AVALIACAO, AVALIAR_TODOS, NOTA_DO_EMAIL } from "@/lib/notificacao-destino";

/** o que a janela de avaliação precisa de um chamado */
export type ChamadoParaAvaliar = {
  id: string;
  code: string | null;
  title: string;
  assigneeName: string | null;
  sectorName: string | null;
  resolvedAt: string | null;
  npsScore: number | null;
  npsComment: string | null;
};

/**
 * A janela de avaliação (LUIZ, 11/12/2026): um chamado só, ou a fila de quem tem
 * vários. Tocar na nota grava; "Próximo" segue a fila, e quem não quer avaliar
 * agora passa adiante sem nota.
 */
export function DialogoDeAvaliacao({
  fila, inicio = 0, notaInicial = null, intro, onClose,
}: {
  fila: ChamadoParaAvaliar[];
  inicio?: number;
  /** a nota tocada no e-mail, já marcada no chamado em que a fila começa */
  notaInicial?: number | null;
  /** a frase de cima, por exemplo logo depois do de acordo */
  intro?: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [i, setI] = useState(Math.min(Math.max(inicio, 0), Math.max(fila.length - 1, 0)));
  const [avaliados, setAvaliados] = useState<Set<string>>(new Set());
  const t = fila[i];
  if (!t) return null;
  const ultimo = i >= fila.length - 1;
  const avaliado = avaliados.has(t.id) || t.npsScore != null;

  // a lista e a faixa só se atualizam ao fechar: no meio da fila, a ordem não muda
  const fechar = () => {
    if (avaliados.size > 0) router.refresh();
    onClose();
  };

  const detalhes = [
    t.assigneeName ? `Atendido por ${shortName(t.assigneeName)}` : null,
    t.sectorName,
    t.resolvedAt ? `resolvido em ${formatDate(t.resolvedAt)}` : null,
  ].filter(Boolean).join(" · ");

  return (
    <DetailModal
      open
      onClose={fechar}
      width="sm"
      title={`Avaliar o chamado ${numeroChamado(t.code)}`}
      footer={(
        <>
          <span className="soft" style={{ fontSize: "0.78rem" }}>
            {fila.length > 1 ? `${i + 1} de ${fila.length}` : ""}
          </span>
          {ultimo ? (
            <button type="button" className={avaliado ? "btn btn-primary" : "btn btn-ghost"} onClick={fechar}>
              {avaliado ? "Concluir" : "Agora não"}
            </button>
          ) : (
            <button type="button" className={avaliado ? "btn btn-primary" : "btn btn-ghost"} onClick={() => setI(i + 1)}>
              {avaliado ? "Próximo chamado" : "Pular"}
            </button>
          )}
        </>
      )}
    >
      {intro && (
        <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--mh-success)", background: "var(--mh-success-soft)", padding: "0.6rem 0.7rem", borderRadius: 8 }}>
          {intro}
        </p>
      )}
      <div>
        <div style={{ fontWeight: 600, fontSize: "0.92rem" }}>{t.title}</div>
        {detalhes && <div className="muted" style={{ fontSize: "0.78rem", marginTop: "0.15rem" }}>{detalhes}</div>}
      </div>
      <NpsRating
        key={t.id}
        ticketId={t.id}
        current={t.npsScore}
        currentComment={t.npsComment}
        notaInicial={i === inicio ? notaInicial : null}
        onSaved={() => setAvaliados((s) => new Set(s).add(t.id))}
      />
    </DetailModal>
  );
}

type Aberta = { fila: ChamadoParaAvaliar[]; inicio: number; nota: number | null };

/** a nota do e-mail vale só de 0 a 10 */
const notaDaUrl = (v: string | null) => {
  const n = v != null && /^\d{1,2}$/.test(v) ? Number(v) : NaN;
  return n >= 0 && n <= 10 ? n : null;
};

/**
 * A faixa do topo de Chamados: quem tem chamado resolvido sem nota vê quantos são
 * e avalia todos de uma vez. Também abre a avaliação pedida pela URL, que é para
 * onde levam o aviso do sino e o e-mail (`?avaliar=<id>&nota=9` ou `?avaliar=todos`).
 */
export function AvaliacoesPendentes({ pendentes }: { pendentes: ChamadoParaAvaliar[] }) {
  const params = useSearchParams();
  const pedido = params.get(ABRIR_AVALIACAO);
  const notaPedida = notaDaUrl(params.get(NOTA_DO_EMAIL));

  const abrirPeloPedido = (p: string | null): Aberta | null => {
    if (!p || pendentes.length === 0) return null;
    if (p === AVALIAR_TODOS) return { fila: pendentes, inicio: 0, nota: null };
    const i = pendentes.findIndex((t) => t.id === p);
    return i < 0 ? null : { fila: pendentes, inicio: i, nota: notaPedida };
  };

  const [aberta, setAberta] = useState<Aberta | null>(() => abrirPeloPedido(pedido));
  // abre uma vez por pedido novo: outro aviso clicado com a tela aberta troca a fila
  const [pedidoVisto, setPedidoVisto] = useState(pedido);
  if (pedido !== pedidoVisto) {
    setPedidoVisto(pedido);
    const nova = abrirPeloPedido(pedido);
    if (nova) setAberta(nova);
  }

  // já avaliado, fechado ou de outra pessoa: avisa em vez de abrir a tela calada
  useEffect(() => {
    if (!pedido || abrirPeloPedido(pedido)) return;
    toast.info(pedido === AVALIAR_TODOS
      ? "Você não tem chamados para avaliar. Obrigado!"
      : "Este chamado já foi avaliado ou não está mais aberto para avaliação.");
    tirarDaUrl(NOTA_DO_EMAIL);
    tirarDaUrl(ABRIR_AVALIACAO);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedido]);

  const fechar = () => {
    setAberta(null);
    tirarDaUrl(NOTA_DO_EMAIL);
    tirarDaUrl(ABRIR_AVALIACAO);
  };

  const n = pendentes.length;
  return (
    <>
      {n > 0 && (
        <div
          className="card"
          style={{
            display: "flex", alignItems: "center", gap: "0.8rem", flexWrap: "wrap",
            padding: "0.8rem 1rem", marginBottom: "1rem",
            background: "var(--mh-primary-soft)", borderLeft: "3px solid var(--mh-primary)",
          }}
        >
          <Star size={18} aria-hidden style={{ color: "var(--mh-primary)", flexShrink: 0 }} />
          <div style={{ flex: "1 1 260px", fontSize: "0.88rem" }}>
            <strong>
              {n === 1 ? "Você tem 1 chamado esperando a sua avaliação." : `Você tem ${n} chamados esperando a sua avaliação.`}
            </strong>{" "}
            <span className="muted">Leva 10 segundos {n === 1 ? "" : "cada "}e ajuda a melhorar o atendimento.</span>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setAberta({ fila: pendentes, inicio: 0, nota: null })}>
            Avaliar agora
          </button>
        </div>
      )}
      {aberta && (
        <DialogoDeAvaliacao
          key={`${aberta.fila[aberta.inicio]?.id}-${aberta.nota}`}
          fila={aberta.fila}
          inicio={aberta.inicio}
          notaInicial={aberta.nota}
          onClose={fechar}
        />
      )}
    </>
  );
}
