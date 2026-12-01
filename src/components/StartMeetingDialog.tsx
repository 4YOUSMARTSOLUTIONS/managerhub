"use client";

import { useEffect, useState } from "react";
import { getDataSeguinte } from "@/lib/actions/meeting-records";
import { formatDate } from "@/lib/format";
import type { Room, Unit } from "./SeriesDialog";
import { SalasPorUnidade } from "./SalasPorUnidade";

/** O dia seguinte ao de hoje, no fuso da pessoa (YYYY-MM-DD). */
function amanha(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function StartMeetingDialog({
  open,
  seriesId,
  seriesName,
  defaultRoomIds,
  rooms,
  todasUnidades,
  unitIds = [],
  pending,
  onConfirm,
  onClose,
  anticipate = false,
  scheduledDate = "",
  scheduledLabel,
  defaultTime = "",
}: {
  open: boolean;
  seriesId: string;
  seriesName: string;
  defaultRoomIds: string[];
  rooms: Room[];
  /** todas as da empresa: dão nome ao campo de cada sala */
  todasUnidades: Unit[];
  /** unidades da reunião: uma sala para cada (01/12/2026) */
  unitIds?: string[];
  pending: boolean;
  onConfirm: (roomIds: string[], link: string, nextDate?: string, nextTime?: string) => void;
  onClose: () => void;
  anticipate?: boolean;
  /** a data prevista, quando a reunião está sendo antecipada */
  scheduledDate?: string;
  scheduledLabel?: string | null;
  /** o horário de sempre da reunião */
  defaultTime?: string;
}) {
  const [roomIds, setRoomIds] = useState<string[]>([]);
  const [link, setLink] = useState("");
  const [nextDate, setNextDate] = useState("");
  const [nextTime, setNextTime] = useState("");
  /** a data que vem depois da prevista: vazia enquanto carrega, nula se não houver */
  const [sugerida, setSugerida] = useState<string | null>("");

  useEffect(() => {
    if (open) {
      setRoomIds(defaultRoomIds);
      setLink("");
      setNextDate("");
      setNextTime(defaultTime.slice(0, 5));
      setSugerida("");
    }
    // só ao abrir: a página pode se atualizar com o diálogo aberto
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, seriesId]);

  useEffect(() => {
    if (!open || !anticipate) return;
    let vivo = true;
    getDataSeguinte(seriesId).then((data) => {
      if (!vivo) return;
      setSugerida(data);
      // não apaga a data que a pessoa já tenha digitado
      setNextDate((atual) => atual || data || "");
    });
    return () => { vivo = false; };
  }, [open, anticipate, seriesId]);

  if (!open) return null;

  const minima = amanha();
  const dataInvalida = !!nextDate && nextDate < minima;
  const canConfirm = !pending && (!anticipate || (!!nextDate && !dataInvalida));
  const mudouHorario = !!nextTime && nextTime !== defaultTime.slice(0, 5);

  const efeito = !nextDate
    ? ""
    : dataInvalida
      ? "A próxima reunião precisa ser depois de hoje."
      // sob demanda não tem dia de sempre
      : sugerida === null ? "" : nextDate === sugerida
        ? `Esta reunião fica no lugar da prevista para ${formatDate(scheduledDate)}.`
        : nextDate === scheduledDate
          ? `A reunião de ${formatDate(scheduledDate)} continua marcada. Esta será uma reunião a mais.`
          : "Esta data está fora dos dias de sempre. As reuniões seguintes passam a contar a partir dela.";

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(3, 6, 14, 0.6)", backdropFilter: "blur(4px)", WebkitBackdropFilter: "blur(4px)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "10vh 1rem", zIndex: 70, overflowY: "auto" }}>
      <div className="card" style={{ width: "100%", maxWidth: 440, boxShadow: "var(--mh-shadow-e3)" }}>
        <div style={{ padding: "1.1rem 1.25rem 0.5rem" }}>
          <h2 style={{ fontSize: "1.05rem", fontWeight: 700, margin: 0 }}>{anticipate ? "Antecipar reunião" : "Iniciar reunião"}</h2>
          {anticipate ? (
            <p className="muted" style={{ fontSize: "0.9rem", marginTop: "0.4rem", marginBottom: 0 }}>
              {scheduledLabel ? <>Esta reunião está agendada para <strong>{scheduledLabel}</strong>. </> : null}
              Deseja iniciar <strong>{seriesName}</strong> agora? Confira abaixo quando será a próxima reunião.
            </p>
          ) : (
            <p className="muted" style={{ fontSize: "0.9rem", marginTop: "0.4rem", marginBottom: 0 }}>
              Iniciar <strong>{seriesName}</strong> agora? O cronômetro começará a contar.
            </p>
          )}
        </div>

        <div style={{ padding: "0.75rem 1.25rem", display: "flex", flexDirection: "column", gap: "0.8rem" }}>
          {anticipate && (
            <div style={{ background: "var(--surface-2)", padding: "0.75rem", borderRadius: 9 }}>
              <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 130px", gap: "0.8rem" }}>
                <div>
                  <label className="label" htmlFor="antecipar-proxima">Próxima reunião <span style={{ color: "var(--mh-danger)" }}>*</span></label>
                  <input id="antecipar-proxima" type="date" className="input" min={minima} value={nextDate} onChange={(e) => setNextDate(e.target.value)} disabled={pending} />
                </div>
                <div>
                  <label className="label" htmlFor="antecipar-horario">Horário</label>
                  <input id="antecipar-horario" type="time" className="input" value={nextTime} onChange={(e) => setNextTime(e.target.value)} disabled={pending} />
                </div>
              </div>
              <p
                role="status"
                className={dataInvalida ? undefined : "soft"}
                style={{ fontSize: "0.78rem", margin: "0.4rem 0 0", color: dataInvalida ? "var(--mh-danger)" : undefined }}
              >
                {sugerida === "" && !nextDate ? "Buscando a próxima data…" : efeito}
                {mudouHorario && !dataInvalida && " O novo horário vale para todas as próximas reuniões."}
              </p>
            </div>
          )}

          <div>
            <span className="label" style={{ display: "block" }}>{unitIds.length > 1 ? "Salas utilizadas" : "Sala utilizada"}</span>
            <SalasPorUnidade
              salas={rooms}
              unidades={todasUnidades}
              marcadas={unitIds}
              value={roomIds}
              onChange={setRoomIds}
              vazio={unitIds.length > 1 ? "Sem sala" : "Nenhuma (online / sem sala)"}
              rotulo="Sala utilizada"
              disabled={pending}
            />
            <p className="soft" style={{ fontSize: "0.78rem", marginTop: "0.3rem" }}>
              {unitIds.length > 1
                ? "As salas ficam reservadas durante a reunião. Se você trocar ou retirar uma sala, a reserva dela é liberada."
                : "A sala fica reservada durante a reunião. Se você trocar de sala, a reserva da anterior é liberada."}
            </p>
          </div>

          <div>
            <label className="label" htmlFor="iniciar-link">Link da reunião (opcional)</label>
            <input id="iniciar-link" type="url" className="input" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…" disabled={pending} />
            <p className="soft" style={{ fontSize: "0.78rem", marginTop: "0.3rem" }}>
              Para reuniões online, informe o link (Teams, Meet, Zoom…).
            </p>
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.6rem", padding: "0.85rem 1.25rem 1.15rem" }}>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={pending}>Cancelar</button>
          <button type="button" className="btn btn-primary" onClick={() => onConfirm(roomIds, link, anticipate ? nextDate : undefined, anticipate ? nextTime : undefined)} disabled={!canConfirm}>
            {pending ? (anticipate ? "Antecipando…" : "Iniciando…") : (anticipate ? "Antecipar e iniciar" : "Iniciar")}
          </button>
        </div>
      </div>
    </div>
  );
}
