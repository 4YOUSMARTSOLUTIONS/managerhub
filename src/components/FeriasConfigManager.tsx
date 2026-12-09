"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Badge } from "@/components/ui/Badge";
import { setAntecedenciaFerias, setPrazosLegaisFerias, setRegimeFeriasNivel, setRegraInicioSindicato, type RegimeFeriasNivel } from "@/lib/actions/ferias";
import type { ModoPrazo, PrazosLegais, RegraInicio } from "@/lib/ferias";

const REGRAS_DE_PRAZO: { chave: "abono" | "decimo"; rotulo: string; ajuda: string }[] = [
  {
    chave: "abono", rotulo: "Abono pecuniário",
    ajuda: "Pedido até 15 dias antes do fim do período aquisitivo (art. 143 §1º). Ex.: aquisitivo termina em 01/02, pedido até 18/01.",
  },
  {
    chave: "decimo", rotulo: "Adiantamento do 13º",
    ajuda: "A lei garante o pedido feito até 31 de janeiro do ano das férias (Lei 4.749/65). A empresa pode aceitar até mais tarde, nunca antes. Vale para o pedido de férias e para a escolha anual dos operacionais.",
  },
];

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
/** dias possíveis no mês (29/02 vale); janeiro só a partir do dia 31, o prazo da lei */
const diasDoMes = (mes: number) => {
  const ultimo = new Date(Date.UTC(2000, mes, 0)).getUTCDate();
  const primeiro = mes === 1 ? 31 : 1;
  return Array.from({ length: ultimo - primeiro + 1 }, (_, i) => primeiro + i);
};
const doisDigitos = (n: number) => String(n).padStart(2, "0");

/**
 * O que acontece quando o COLABORADOR pede fora do prazo. O gestor e o DP
 * sempre conseguem lançar (é o aceite da empresa), e o pedido fica marcado.
 * O prazo do 13º é da empresa, a partir de 31/01 (o da lei).
 */
function PrazosLegaisDoPedido({ atual, canEdit }: { atual: PrazosLegais; canEdit: boolean }) {
  const [valores, setValores] = useState<PrazosLegais>(atual);
  const [salvando, iniciar] = useTransition();
  const mudou = valores.abono !== atual.abono || valores.decimo !== atual.decimo || valores.decimoAte !== atual.decimoAte;
  const mesAte = Number(valores.decimoAte.slice(0, 2)) || 1;
  const diaAte = Number(valores.decimoAte.slice(3, 5)) || 31;

  const mudarAte = (mes: number, dia: number) => {
    const dias = diasDoMes(mes);
    const d = Math.min(Math.max(dia, dias[0]), dias[dias.length - 1]);
    setValores((v) => ({ ...v, decimoAte: `${doisDigitos(mes)}-${doisDigitos(d)}` }));
  };

  const salvar = () => {
    iniciar(async () => {
      const r = await setPrazosLegaisFerias(valores);
      if (r.error) { toast.error(r.error); return; }
      toast.success(r.message ?? "Salvo.");
    });
  };

  return (
    <div className="card card-pad" style={{ marginBottom: "1rem" }}>
      <h3 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0 }}>Prazos do abono e do 13º</h3>
      <p className="soft" style={{ fontSize: "0.8rem", margin: "0.25rem 0 0.8rem" }}>
        O que acontece quando o colaborador pede fora do prazo. O gestor e o departamento pessoal
        sempre conseguem lançar: o lançamento deles vale como aceite da empresa, e o pedido fica
        marcado como fora do prazo.
      </p>
      <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
        {REGRAS_DE_PRAZO.map((r) => (
          <div
            key={r.chave}
            style={{
              display: "flex", alignItems: "center", gap: "0.8rem", flexWrap: "wrap",
              padding: "0.5rem 0.6rem", border: "1px solid var(--border)", borderRadius: 8,
            }}
          >
            <div style={{ flex: "1 1 260px", minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: "0.86rem" }}>{r.rotulo}</div>
              <div className="soft" style={{ fontSize: "0.76rem" }}>{r.ajuda}</div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem", alignItems: "flex-start" }}>
              {r.chave === "decimo" && (
                <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap", fontSize: "0.82rem" }}>
                  <span className="soft">Aceitar até</span>
                  <select
                    className="select" value={diaAte} disabled={!canEdit || salvando}
                    onChange={(e) => mudarAte(mesAte, Number(e.target.value))}
                    aria-label="Dia do prazo do 13º" style={{ width: 70 }}
                  >
                    {diasDoMes(mesAte).map((d) => <option key={d} value={d}>{d}</option>)}
                  </select>
                  <span className="soft">de</span>
                  <select
                    className="select" value={mesAte} disabled={!canEdit || salvando}
                    onChange={(e) => mudarAte(Number(e.target.value), diaAte)}
                    aria-label="Mês do prazo do 13º" style={{ width: 130 }}
                  >
                    {MESES.map((nome, i) => <option key={nome} value={i + 1}>{nome}</option>)}
                  </select>
                  <span className="soft">do ano das férias</span>
                </div>
              )}
              <select
                className="select" value={valores[r.chave]} disabled={!canEdit || salvando}
                onChange={(e) => setValores((v) => ({ ...v, [r.chave]: e.target.value as ModoPrazo }))}
                style={{ maxWidth: 300 }}
                aria-label={`${r.rotulo} fora do prazo`}
              >
                <option value="bloquear">Depois do prazo: bloquear o colaborador</option>
                <option value="alerta">Depois do prazo: aceitar com alerta para quem aprova</option>
              </select>
            </div>
          </div>
        ))}
      </div>
      {canEdit && (
        <div style={{ marginTop: "0.7rem" }}>
          <button type="button" className="btn btn-primary btn-sm" disabled={!mudou || salvando} onClick={salvar}>
            {salvando ? "Salvando…" : "Salvar"}
          </button>
        </div>
      )}
    </div>
  );
}

export type AntecedenciaFerias = { colaborador: number; gestor: number; dp: number };

const CAMPOS: { chave: keyof AntecedenciaFerias; rotulo: string; ajuda: string }[] = [
  {
    chave: "colaborador", rotulo: "Colaborador",
    ajuda: "O pedido das próprias férias, a correção de um pedido devolvido e o reagendamento que ele mesmo faz.",
  },
  {
    chave: "gestor", rotulo: "Gestor",
    ajuda: "O lançamento para a equipe, na tela ou pela planilha, e a correção ou o reagendamento do que ele lançou.",
  },
  {
    chave: "dp", rotulo: "Departamento pessoal",
    ajuda: "O lançamento feito por proprietário, administrador ou DP. Deixe 0 para regularizações de última hora.",
  },
];

/**
 * Antecedência mínima, em dias, por quem lança. A regra roda no banco
 * (`ferias_checar_antecedencia`), com o mesmo critério de papel.
 */
function AntecedenciaMinima({ atual, canEdit }: { atual: AntecedenciaFerias; canEdit: boolean }) {
  const [valores, setValores] = useState<Record<keyof AntecedenciaFerias, string>>({
    colaborador: String(atual.colaborador), gestor: String(atual.gestor), dp: String(atual.dp),
  });
  const [salvando, iniciar] = useTransition();
  const numeros = {
    colaborador: Number(valores.colaborador), gestor: Number(valores.gestor), dp: Number(valores.dp),
  };
  const valido = (Object.keys(valores) as (keyof AntecedenciaFerias)[]).every((k) =>
    valores[k].trim() !== "" && Number.isInteger(numeros[k]) && numeros[k] >= 0 && numeros[k] <= 180);
  const mudou = valido && (Object.keys(numeros) as (keyof AntecedenciaFerias)[]).some((k) => numeros[k] !== atual[k]);

  const salvar = () => {
    iniciar(async () => {
      const r = await setAntecedenciaFerias(numeros);
      if (r.error) { toast.error(r.error); return; }
      toast.success(r.message ?? "Salvo.");
    });
  };

  return (
    <div className="card card-pad" style={{ marginBottom: "1rem" }}>
      <h3 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0 }}>Antecedência mínima</h3>
      <p className="soft" style={{ fontSize: "0.8rem", margin: "0.25rem 0 0.8rem" }}>
        Quantos dias antes da saída as férias precisam ser pedidas ou lançadas, para o departamento
        pessoal calcular e pagar a tempo. Cada um tem o seu prazo. Use 0 para não exigir antecedência.
      </p>
      <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
        {CAMPOS.map((c) => (
          <div
            key={c.chave}
            style={{
              display: "flex", alignItems: "center", gap: "0.8rem", flexWrap: "wrap",
              padding: "0.5rem 0.6rem", border: "1px solid var(--border)", borderRadius: 8,
            }}
          >
            <div style={{ flex: "1 1 260px", minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: "0.86rem" }}>{c.rotulo}</div>
              <div className="soft" style={{ fontSize: "0.76rem" }}>{c.ajuda}</div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
              <input
                className="input" type="number" min={0} max={180} step={1} value={valores[c.chave]}
                disabled={!canEdit || salvando}
                onChange={(e) => setValores((v) => ({ ...v, [c.chave]: e.target.value }))}
                style={{ width: 90 }}
                aria-label={`Antecedência mínima do ${c.rotulo.toLowerCase()}, em dias`}
              />
              <span className="soft" style={{ fontSize: "0.82rem" }}>dias</span>
            </div>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", marginTop: "0.7rem", flexWrap: "wrap" }}>
        {canEdit && (
          <button type="button" className="btn btn-primary btn-sm" disabled={!mudou || salvando} onClick={salvar}>
            {salvando ? "Salvando…" : "Salvar"}
          </button>
        )}
        {!valido && (
          <span style={{ color: "var(--mh-danger)", fontSize: "0.78rem" }}>
            Informe um número inteiro de 0 a 180 em cada campo.
          </span>
        )}
      </div>
    </div>
  );
}

/** Os regimes de férias de um nível, na ordem do seletor (LUIZ, 27/11/2026). */
const REGIMES: { valor: RegimeFeriasNivel; rotulo: string; tom: "green" | "amber" | "gray" }[] = [
  { valor: "solicita", rotulo: "Solicita as próprias férias", tom: "green" },
  { valor: "gestor", rotulo: "Programado pelo gestor, escolhe o 13º no ano", tom: "amber" },
  { valor: "gestor_sem_decimo", rotulo: "Programado pelo gestor, sem 13º", tom: "amber" },
  { valor: "sem_ferias", rotulo: "Não tira férias", tom: "gray" },
];

/**
 * O regime de férias de cada nível de hierarquia.
 *
 * Programado pelo gestor não vê o botão de solicitar: a previsão é lançada pelo
 * gestor (o caso do operacional) e a pessoa escolhe, por ano, o adiantamento do
 * 13º. "Sem 13º" tira a escolha (estagiário). "Não tira férias" tira o nível de
 * todo o módulo: o contrato termina antes de completar o período aquisitivo e as
 * férias são pagas na rescisão (aprendiz). A lista vem na ordem da hierarquia.
 */
export type SindicatoDaRegra = { id: string; nome: string; codigo: string | null; regra: RegraInicio; ativos: number };

export function FeriasConfigManager({
  niveis, regimes, antecedencia, prazos, sindicatos, semSindicato, canEdit,
}: {
  niveis: { id: string; name: string; active: boolean }[];
  /** o regime de cada nível que não "solicita"; ausente = solicita */
  regimes: Record<string, RegimeFeriasNivel>;
  /** antecedência mínima atual, em dias, por quem lança (0 = sem) */
  antecedencia: AntecedenciaFerias;
  /** o que fazer com abono e 13º pedidos fora do prazo legal */
  prazos: PrazosLegais;
  /** os sindicatos da empresa (vêm da importação do Domínio), com os ativos de cada um */
  sindicatos: SindicatoDaRegra[];
  /** ativos sem sindicato no cadastro (seguem a CLT) */
  semSindicato: number;
  canEdit: boolean;
}) {
  const [atual, setAtual] = useState<Record<string, RegimeFeriasNivel>>(regimes);
  const [salvando, iniciar] = useTransition();
  const router = useRouter();

  const mudar = (id: string, regime: RegimeFeriasNivel) => {
    const antes = atual[id] ?? "solicita";
    // otimista: o seletor responde na hora e o servidor confirma
    setAtual((s) => ({ ...s, [id]: regime }));
    iniciar(async () => {
      const r = await setRegimeFeriasNivel({ hierarchyLevelId: id, regime });
      if (r.error) {
        toast.error(r.error);
        setAtual((s) => ({ ...s, [id]: antes }));
        return;
      }
      router.refresh();
    });
  };

  return (
    <>
    <AntecedenciaMinima atual={antecedencia} canEdit={canEdit} />
    <PrazosLegaisDoPedido atual={prazos} canEdit={canEdit} />
    <InicioPorSindicato sindicatos={sindicatos} semSindicato={semSindicato} canEdit={canEdit} />
    <div className="card card-pad" style={{ marginBottom: "1rem" }}>
      <h3 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0 }}>Férias por nível</h3>
      <p className="soft" style={{ fontSize: "0.8rem", margin: "0.25rem 0 0.8rem" }}>
        <strong>Programado pelo gestor</strong>: não solicita pelo sistema, o gestor lança a previsão, e a
        pessoa escolhe por ano o adiantamento do 13º (ou não escolhe, no <strong>sem 13º</strong>, como o
        estagiário). <strong>Não tira férias</strong>: o contrato termina antes de completar o período
        aquisitivo e as férias são pagas na rescisão (como o aprendiz); o nível sai de todo o módulo Férias.
      </p>
      {niveis.length === 0 ? (
        <p className="soft" style={{ fontSize: "0.85rem", margin: 0 }}>
          Nenhum nível de hierarquia cadastrado. Crie os níveis na aba Hierarquia; sem
          marcação, todo colaborador pode solicitar.
        </p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
          {niveis.map((n) => {
            const regime = atual[n.id] ?? "solicita";
            const r = REGIMES.find((x) => x.valor === regime) ?? REGIMES[0];
            return (
              <div
                key={n.id}
                style={{
                  display: "flex", alignItems: "center", gap: "0.6rem",
                  padding: "0.45rem 0.6rem", border: "1px solid var(--border)", borderRadius: 8,
                }}
              >
                <span style={{ fontWeight: 600, fontSize: "0.86rem" }}>{n.name}</span>
                {!n.active && <Badge variant="quiet" tone="gray">Inativo</Badge>}
                <span style={{ marginLeft: "auto" }}>
                  {canEdit ? (
                    <select
                      className="select" value={regime} disabled={salvando}
                      aria-label={`Regime de férias do nível ${n.name}`}
                      style={{ width: "auto", padding: "0.3rem 0.5rem", fontSize: "0.82rem" }}
                      onChange={(e) => mudar(n.id, e.target.value as RegimeFeriasNivel)}
                    >
                      {REGIMES.map((x) => <option key={x.valor} value={x.valor}>{x.rotulo}</option>)}
                    </select>
                  ) : (
                    <Badge variant="quiet" tone={r.tom}>{r.rotulo}</Badge>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
    </>
  );
}

const REGRAS_DE_INICIO: { valor: RegraInicio; rotulo: string }[] = [
  { valor: "clt", rotulo: "CLT: segunda a quinta" },
  { valor: "convencao", rotulo: "Convenção: qualquer dia, exceto domingo e feriado" },
];

/**
 * A regra de início das férias de cada sindicato (LUIZ, 09/12/2026). A CLT
 * (art. 134 §3º) é a regra de todos; a convenção do Transporte Rodoviário libera
 * qualquer dia, exceto domingo e feriado, para qualquer período. O sindicato de
 * cada pessoa vem da importação do Domínio. O banco confere de novo no pedido.
 */
function InicioPorSindicato({ sindicatos, semSindicato, canEdit }: {
  sindicatos: SindicatoDaRegra[]; semSindicato: number; canEdit: boolean;
}) {
  const [atual, setAtual] = useState<Record<string, RegraInicio>>(
    () => Object.fromEntries(sindicatos.map((s) => [s.id, s.regra])),
  );
  const [salvando, iniciar] = useTransition();
  const router = useRouter();

  const mudar = (id: string, regra: RegraInicio) => {
    const antes = atual[id] ?? "clt";
    setAtual((s) => ({ ...s, [id]: regra }));
    iniciar(async () => {
      const r = await setRegraInicioSindicato({ sindicatoId: id, regra });
      if (r.error) {
        toast.error(r.error);
        setAtual((s) => ({ ...s, [id]: antes }));
        return;
      }
      toast.success("Regra de início salva.");
      router.refresh();
    });
  };

  return (
    <div className="card card-pad" style={{ marginBottom: "1rem" }}>
      <h3 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0 }}>Início das férias por sindicato</h3>
      <p className="soft" style={{ fontSize: "0.8rem", margin: "0.25rem 0 0.8rem" }}>
        <strong>CLT</strong> (art. 134): as férias começam de segunda a quinta, fora de feriado e dos 2 dias antes
        de um feriado. <strong>Convenção</strong>: o acordo coletivo libera o início em qualquer dia, exceto domingo e
        feriado, para qualquer período. O sindicato de cada colaborador vem da importação do Domínio.
      </p>
      {sindicatos.length === 0 ? (
        <p className="soft" style={{ fontSize: "0.85rem", margin: 0 }}>
          Nenhum sindicato cadastrado ainda. Eles entram na próxima importação do arquivo do Domínio; até lá, todos
          seguem a CLT.
        </p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
          {sindicatos.map((s) => {
            const regra = atual[s.id] ?? "clt";
            const r = REGRAS_DE_INICIO.find((x) => x.valor === regra) ?? REGRAS_DE_INICIO[0];
            return (
              <div
                key={s.id}
                style={{
                  display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap",
                  padding: "0.45rem 0.6rem", border: "1px solid var(--border)", borderRadius: 8,
                }}
              >
                <span style={{ fontWeight: 600, fontSize: "0.86rem", minWidth: 0, flex: "1 1 260px" }}>{s.nome}</span>
                <span className="soft" style={{ fontSize: "0.78rem", whiteSpace: "nowrap" }}>
                  {s.codigo ? `cód. ${s.codigo} · ` : ""}{s.ativos === 1 ? "1 ativo" : `${s.ativos} ativos`}
                </span>
                <span style={{ marginLeft: "auto" }}>
                  {canEdit ? (
                    <select
                      className="select" value={regra} disabled={salvando}
                      aria-label={`Regra de início das férias do sindicato ${s.nome}`}
                      style={{ width: "auto", padding: "0.3rem 0.5rem", fontSize: "0.82rem" }}
                      onChange={(e) => mudar(s.id, e.target.value as RegraInicio)}
                    >
                      {REGRAS_DE_INICIO.map((x) => <option key={x.valor} value={x.valor}>{x.rotulo}</option>)}
                    </select>
                  ) : (
                    <Badge variant="quiet" tone="gray">{r.rotulo}</Badge>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      )}
      {semSindicato > 0 && (
        <p className="soft" style={{ fontSize: "0.76rem", margin: "0.5rem 0 0" }}>
          {semSindicato === 1 ? "1 colaborador ativo está" : `${semSindicato} colaboradores ativos estão`} sem sindicato no
          cadastro e {semSindicato === 1 ? "segue" : "seguem"} a CLT.
        </p>
      )}
    </div>
  );
}
