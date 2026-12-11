"use client";

import { useState, useTransition } from "react";
import { rateTicket } from "@/lib/actions/tickets";
import { npsFace } from "@/lib/nps";

/** a faixa da nota em variáveis do tema: 0 a 6 vermelho, 7 e 8 âmbar, 9 e 10 verde */
const faixa = (n: number) => (n >= 9 ? "success" : n >= 7 ? "warning" : "danger");

/**
 * Avaliação de um toque (LUIZ, 11/12/2026): tocar na nota já grava. O comentário
 * é opcional e vem depois, com o próprio botão.
 *
 * A nota que veio do e-mail (`notaInicial`) só fica marcada, e a pessoa confirma:
 * o antivírus do e-mail corporativo abre os links sozinho, e gravar pelo link
 * avaliaria o chamado no lugar dela.
 */
export function NpsRating({
  ticketId, current, currentComment, notaInicial = null, onSaved,
}: {
  ticketId: string;
  current: number | null;
  currentComment: string | null;
  notaInicial?: number | null;
  /** depois de gravar a nota ou o comentário */
  onSaved?: (nota: number) => void;
}) {
  const [nota, setNota] = useState<number | null>(current ?? notaInicial);
  const [gravada, setGravada] = useState<number | null>(current);
  const [comentario, setComentario] = useState(currentComment ?? "");
  const [comentarioGravado, setComentarioGravado] = useState((currentComment ?? "").trim());
  const [erro, setErro] = useState("");
  const [pending, start] = useTransition();

  const gravar = (n: number, texto: string) => {
    setErro("");
    setNota(n);
    start(async () => {
      try {
        const res = await rateTicket({ ticket_id: ticketId, score: n, comment: texto });
        if (res.error) { setErro(res.error); return; }
        setGravada(n);
        setComentarioGravado(texto.trim());
        onSaved?.(n);
      } catch {
        setErro("Não foi possível gravar a avaliação. Verifique a conexão e tente de novo.");
      }
    });
  };

  const naoConfirmada = nota != null && nota !== gravada;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.6rem" }}>
        <span style={{ fontSize: "0.88rem", fontWeight: 600 }}>
          De 0 a 10, o quanto você recomendaria o atendimento?
        </span>
        {nota != null && <span style={{ fontSize: "1.25rem", lineHeight: 1 }} aria-hidden>{npsFace(nota)}</span>}
      </div>
      {/* uma linha só, em qualquer largura: a escala não pode quebrar no meio */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(11, minmax(0, 1fr))", gap: "0.25rem" }} role="radiogroup" aria-label="Nota de 0 a 10">
        {Array.from({ length: 11 }, (_, n) => {
          const ativa = nota === n;
          const f = faixa(n);
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={ativa}
              aria-label={`Nota ${n}`}
              disabled={pending}
              onClick={() => gravar(n, comentario)}
              style={{
                height: 40, minWidth: 0, padding: 0, borderRadius: 8, cursor: pending ? "wait" : "pointer",
                fontWeight: 700, fontSize: "0.88rem",
                border: `1px solid ${ativa ? `var(--mh-${f})` : "var(--border)"}`,
                background: ativa ? `var(--mh-${f}-soft)` : "var(--surface)",
                color: ativa ? `var(--mh-${f})` : "var(--text)",
              }}
            >
              {n}
            </button>
          );
        })}
      </div>
      <div className="soft" style={{ display: "flex", justifyContent: "space-between", fontSize: "0.72rem" }}>
        <span>0 = nada provável</span>
        <span>10 = muito provável</span>
      </div>

      {erro && <p style={{ color: "var(--mh-danger)", fontSize: "0.8rem", margin: 0 }}>{erro}</p>}

      {pending ? (
        <p className="soft" style={{ fontSize: "0.8rem", margin: 0 }}>Gravando…</p>
      ) : naoConfirmada ? (
        <div>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => { if (nota != null) gravar(nota, comentario); }}>
            Enviar nota {nota}
          </button>
        </div>
      ) : gravada != null ? (
        <p style={{ fontSize: "0.8rem", margin: 0, color: "var(--mh-success)" }}>✓ Nota {gravada} gravada. Obrigado!</p>
      ) : (
        <p className="soft" style={{ fontSize: "0.8rem", margin: 0 }}>Toque na nota: ela é gravada na hora.</p>
      )}

      {gravada != null && (
        <div style={{ display: "flex", gap: "0.4rem", alignItems: "center", flexWrap: "wrap" }}>
          <input
            className="input"
            value={comentario}
            onChange={(e) => setComentario(e.target.value)}
            placeholder="Quer comentar? (opcional)"
            style={{ flex: "1 1 220px" }}
          />
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={pending || comentario.trim() === comentarioGravado}
            onClick={() => gravar(gravada, comentario)}
          >
            Enviar comentário
          </button>
        </div>
      )}
    </div>
  );
}
