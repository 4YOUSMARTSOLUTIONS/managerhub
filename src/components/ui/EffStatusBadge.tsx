import { Clock } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { EFF_STATUS_LABEL, EFF_STATUS_TONE, type EffStatus } from "@/lib/constants";

/**
 * Selo de status efetivo da ação/demanda.
 *
 * "Aguardando aprovação" com o prazo vencido: o "Atrasada" vem SEMPRE primeiro,
 * na mesma pílula das ações só atrasadas, e o "Aguardando aprovação" depois,
 * em quiet (LUIZ, 08/12/2026: com o atraso à direita, numa pílula menor, a
 * coluna ficava desalinhada). Continua uma pílula tintada por linha.
 *
 * `compacto` (tabela de Ações): o atraso vira só o relógio, porque a coluna
 * Prazo ao lado já fica vermelha e a segunda pílula empurrava a linha para fora.
 */
export function EffStatusBadge({ eff, overdue = false, compacto = false }: { eff: EffStatus; overdue?: boolean; compacto?: boolean }) {
  const showOverdue = eff === "aguardando" && overdue;
  if (showOverdue && !compacto) {
    return (
      <span style={{ display: "inline-flex", gap: "0.3rem", alignItems: "center", whiteSpace: "nowrap" }} title="O prazo venceu enquanto aguarda aprovação">
        <Badge tone={EFF_STATUS_TONE.atrasada}>{EFF_STATUS_LABEL.atrasada}</Badge>
        <Badge variant="quiet" tone={EFF_STATUS_TONE.aguardando}>{EFF_STATUS_LABEL.aguardando}</Badge>
      </span>
    );
  }
  return (
    <span style={{ display: "inline-flex", gap: "0.3rem", alignItems: "center", whiteSpace: "nowrap" }}>
      <Badge tone={EFF_STATUS_TONE[eff]}>{EFF_STATUS_LABEL[eff]}</Badge>
      {showOverdue && compacto && (
        <span role="img" aria-label="Atrasada" title="O prazo venceu enquanto aguarda aprovação" style={{ display: "inline-flex", color: "var(--mh-danger)" }}>
          <Clock size={13} />
        </span>
      )}
    </span>
  );
}
