"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ExportButton } from "@/components/ui/ExportButton";
import { shortName } from "@/lib/format";
import {
  atingimento, farolDe, somar, SOMAS_VAZIAS, type MetaNoMes, type Somas,
} from "@/lib/resultados-equipe";
import type { FarolStatus } from "@/lib/goals-farol";

/** Uma pessoa com meta no ano: os números de cada mês (null = sem meta no mês). */
export type PessoaResultado = {
  id: string;
  nome: string;
  matricula: string | null;
  funcao: string | null;
  /** gestor no cadastro de hoje (decisão do LUIZ: a equipe é a atual) */
  gestorId: string | null;
  ativo: boolean;
  meses: (Somas | null)[];
  metas: MetaNoMes[][];
};

export type GestorOpcao = { id: string; nome: string };

const MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const MESES_LONGOS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const TODOS = "__todos";

const brl = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(v);
const pct = (v: number | null) => (v == null ? "—" : `${v}%`);

/** a cor do farol, a mesma linguagem da tela de metas individuais */
const COR_FAROL: Record<FarolStatus, string> = {
  atingida: "var(--mh-success)", parcial: "var(--mh-warning)", nao_atingida: "var(--mh-danger)", pendente: "var(--mh-text-3)",
};

const somarMeses = (p: PessoaResultado, idxs: number[]) =>
  idxs.reduce((s, i) => (p.meses[i] ? somar(s, p.meses[i]!) : s), SOMAS_VAZIAS);

type Coluna = "nome" | "atingimento" | "pago" | "possivel";

/** cabeçalho que ordena: parece texto de cabeçalho, age como botão */
const BOTAO_TH: React.CSSProperties = {
  background: "none", border: "none", padding: 0, font: "inherit", color: "inherit", cursor: "pointer",
  display: "inline-flex", alignItems: "center", gap: 3, textTransform: "inherit", letterSpacing: "inherit",
};

export function ResultadosEquipe({
  ano, anos, hoje, meuId, vejoEmpresa, pessoas, chefes, gestores,
}: {
  ano: string;
  anos: string[];
  /** AAAA-MM-DD no fuso de São Paulo */
  hoje: string;
  meuId: string;
  /** proprietário, administrador, Gerencial e DP: comparam os gestores */
  vejoEmpresa: boolean;
  pessoas: PessoaResultado[];
  /** pessoa → gestor dela, de todo o alcance (inclusive gestores sem meta) */
  chefes: Record<string, string | null>;
  gestores: GestorOpcao[];
}) {
  const router = useRouter();
  // abre na equipe direta de quem olha (LUIZ); quem não tem equipe e vê a
  // empresa abre na comparação entre gestores
  const souGestor = gestores.some((g) => g.id === meuId);
  const [gestor, setGestor] = useState<string>(souGestor ? meuId : vejoEmpresa ? TODOS : gestores[0]?.id ?? TODOS);
  const [alcance, setAlcance] = useState<"direta" | "cadeia">("direta");
  // 0 = o ano inteiro; 1..12 = um mês
  const [mes, setMes] = useState(0);
  const [ordem, setOrdem] = useState<{ col: Coluna; desc: boolean }>({ col: "nome", desc: false });

  // até onde os meses já passaram: lançamento sem realizado só é pendência em mês fechado
  const anoAtual = hoje.slice(0, 4);
  const mesesPassados = ano < anoAtual ? 12 : ano > anoAtual ? 0 : Number(hoje.slice(5, 7)) - 1;

  const abaixoDe = useMemo(() => {
    const filhos = new Map<string, string[]>();
    for (const [id, chefe] of Object.entries(chefes)) {
      if (!chefe) continue;
      const arr = filhos.get(chefe) ?? [];
      arr.push(id);
      filhos.set(chefe, arr);
    }
    return (raiz: string) => {
      const out = new Set<string>();
      const fila = [raiz];
      while (fila.length) {
        for (const f of filhos.get(fila.shift()!) ?? []) {
          if (out.has(f)) continue;
          out.add(f);
          fila.push(f);
        }
      }
      return out;
    };
  }, [chefes]);

  const equipeDe = useMemo(() => (g: string, modo: "direta" | "cadeia") => {
    if (modo === "direta") return pessoas.filter((p) => p.gestorId === g);
    const desc = abaixoDe(g);
    return pessoas.filter((p) => desc.has(p.id));
  }, [pessoas, abaixoDe]);

  const doRecorte = useMemo(
    () => (gestor === TODOS ? pessoas : equipeDe(gestor, alcance)),
    [gestor, alcance, pessoas, equipeDe],
  );
  const naCadeia = useMemo(() => (gestor === TODOS ? 0 : equipeDe(gestor, "cadeia").length), [gestor, equipeDe]);

  const idxs = useMemo(() => (mes === 0 ? MESES.map((_, i) => i) : [mes - 1]), [mes]);
  const totalDe = (lista: PessoaResultado[]) => lista.reduce((s, p) => somar(s, somarMeses(p, idxs)), SOMAS_VAZIAS);
  const total = totalDe(doRecorte);
  // lançamento sem realizado só é pendência em mês que já passou
  const semRealizadoDe = (lista: PessoaResultado[]) => lista.reduce(
    (s, p) => s + idxs.filter((i) => i < mesesPassados).reduce((t, i) => t + (p.meses[i]?.pendentes ?? 0), 0), 0);
  const semRealizado = semRealizadoDe(doRecorte);

  // quantas pessoas bateram tudo no período, quantas no parcial, quantas abaixo
  // (só quem tem meta no período: em um mês escolhido, nem todos têm)
  const porFarol = { atingida: 0, parcial: 0, nao_atingida: 0, pendente: 0 } as Record<FarolStatus, number>;
  let comMetaNoPeriodo = 0;
  for (const p of doRecorte) {
    const s = somarMeses(p, idxs);
    if (s.metas === 0) continue;
    comMetaNoPeriodo += 1;
    porFarol[farolDe(s)] += 1;
  }

  // evolução: a equipe em cada mês do ano
  const evolucao = MESES.map((_, i) => {
    const s = doRecorte.reduce((t, p) => (p.meses[i] ? somar(t, p.meses[i]!) : t), SOMAS_VAZIAS);
    return { i, s, at: atingimento(s) };
  });
  const maxRv = Math.max(1, ...evolucao.map((e) => e.s.possivel + e.s.semCalculo));

  // indicadores que mais pesam: metas (pelo nome) com mais meses não atingidos
  const indicadores = useMemo(() => {
    const m = new Map<string, { nome: string; lancados: number; atingidos: number; parciais: number; nao: number }>();
    for (const p of doRecorte) for (const i of idxs) for (const x of p.metas[i] ?? []) {
      if (x.status === "pendente") continue;
      const k = x.nome.trim().toUpperCase();
      const it = m.get(k) ?? { nome: x.nome.trim(), lancados: 0, atingidos: 0, parciais: 0, nao: 0 };
      it.lancados += 1;
      if (x.status === "atingida") it.atingidos += 1;
      else if (x.status === "parcial") it.parciais += 1;
      else it.nao += 1;
      m.set(k, it);
    }
    return [...m.values()].filter((x) => x.nao + x.parciais > 0)
      .sort((a, b) => b.nao - a.nao || b.parciais - a.parciais || a.nome.localeCompare(b.nome, "pt-BR"))
      .slice(0, 8);
  }, [doRecorte, idxs]);

  const linhas = useMemo(() => {
    const ls = doRecorte.map((p) => {
      const s = somarMeses(p, idxs);
      return { p, s, at: atingimento(s) };
    });
    const dir = ordem.desc ? -1 : 1;
    return ls.sort((a, b) => {
      if (ordem.col === "nome") return dir * a.p.nome.localeCompare(b.p.nome, "pt-BR");
      if (ordem.col === "atingimento") return dir * ((a.at ?? -1) - (b.at ?? -1));
      if (ordem.col === "pago") return dir * (a.s.pago - b.s.pago);
      return dir * (a.s.possivel - b.s.possivel);
    });
  }, [doRecorte, idxs, ordem]);

  // poucos gestores: a conta é direta, sem memo
  const porGestor = !(vejoEmpresa && gestor === TODOS) ? [] : (() => {
    return gestores.map((g) => {
      const eq = equipeDe(g.id, alcance);
      const s = eq.reduce((t, p) => somar(t, somarMeses(p, idxs)), SOMAS_VAZIAS);
      return { g, pessoas: eq.length, s, at: atingimento(s), semRealizado: semRealizadoDe(eq) };
    }).filter((x) => x.pessoas > 0)
      .sort((a, b) => (a.at ?? 999) - (b.at ?? 999) || a.g.nome.localeCompare(b.g.nome, "pt-BR"));
  })();

  const periodoTexto = mes === 0 ? `em ${ano}` : `em ${MESES_LONGOS[mes - 1]} de ${ano}`;
  const perdaAusencia = total.cheio - total.possivel;
  const perdaAtingimento = Math.max(0, total.possivel - total.pago - total.aApurar - total.semCalculo);

  const ordenar = (col: Coluna) => setOrdem((o) => (o.col === col ? { col, desc: !o.desc } : { col, desc: col !== "nome" }));
  const seta = (col: Coluna) => (ordem.col === col ? (ordem.desc ? <ArrowDown size={11} /> : <ArrowUp size={11} />) : null);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.1rem" }}>
      {/* filtros numa linha só */}
      <div style={{ display: "flex", gap: "0.6rem", alignItems: "center", flexWrap: "wrap" }}>
        <select className="input" aria-label="Equipe de" value={gestor} onChange={(e) => setGestor(e.target.value)}
          style={{ width: 280, fontSize: "0.84rem" }}>
          {vejoEmpresa && <option value={TODOS}>Todos os gestores (comparar)</option>}
          {gestores.map((g) => (
            <option key={g.id} value={g.id}>{g.id === meuId ? `Minha equipe (${shortName(g.nome)})` : `Equipe de ${shortName(g.nome)}`}</option>
          ))}
        </select>
        <div role="group" aria-label="Alcance" style={{ display: "inline-flex", gap: "0.3rem" }}>
          {([["direta", "Equipe direta"], ["cadeia", `Cadeia inteira${gestor !== TODOS && naCadeia ? ` (${naCadeia})` : ""}`]] as const).map(([v, r]) => (
            <button key={v} type="button" aria-pressed={alcance === v} onClick={() => setAlcance(v)}
              className={`btn btn-xs ${alcance === v ? "btn-primary" : "btn-ghost"}`}
              title={v === "direta" ? "Só quem responde direto ao gestor" : "Todos abaixo do gestor, inclusive as equipes dos gestores dele"}>
              {r}
            </button>
          ))}
        </div>
        <select className="input" aria-label="Ano" value={ano} onChange={(e) => router.push(`?ano=${e.target.value}`)}
          style={{ width: 100, fontSize: "0.84rem" }}>
          {anos.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        <select className="input" aria-label="Período" value={mes} onChange={(e) => setMes(Number(e.target.value))}
          style={{ width: 170, fontSize: "0.84rem" }}>
          <option value={0}>Ano inteiro</option>
          {MESES_LONGOS.map((m, i) => <option key={m} value={i + 1}>{m.charAt(0).toUpperCase() + m.slice(1)}</option>)}
        </select>
      </div>

      {doRecorte.length === 0 ? (
        <EmptyState title="Nenhuma meta nesta equipe" description={`Ninguém deste recorte tem meta individual lançada em ${ano}.`} />
      ) : (
        <>
          {/* cartões do período */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: "0.8rem" }}>
            <Cartao titulo={`Atingimento ${periodoTexto}`}>
              <Numero>{pct(atingimento(total))}</Numero>
              <Nota>{total.atingidas} atingidas e {total.parciais} parciais em {total.lancadas} metas lançadas</Nota>
            </Cartao>
            <Cartao titulo="RV a pagar">
              <Numero>{brl(total.pago)}</Numero>
              <Nota>de {brl(total.possivel)} possíveis{total.possivel > 0 ? ` (${Math.round((total.pago / total.possivel) * 100)}%)` : ""}</Nota>
              <div style={{ display: "flex", flexDirection: "column", gap: 2, marginTop: 6, fontSize: "0.76rem" }}>
                <Quebra rotulo="RV cheia" valor={total.cheio} />
                {perdaAusencia > 0.5 && <Quebra rotulo="Ausências e punições" valor={-perdaAusencia} />}
                {perdaAtingimento > 0.5 && <Quebra rotulo="Metas não atingidas" valor={-perdaAtingimento} />}
                {total.aApurar > 0.5 && <Quebra rotulo="Aguardando realizado" valor={-total.aApurar} />}
                {total.semCalculo > 0.5 && <Quebra rotulo="Pesos que não somam 100%" valor={-total.semCalculo} />}
              </div>
            </Cartao>
            <Cartao titulo="Pessoas">
              <Numero>{comMetaNoPeriodo}</Numero>
              <Nota>
                {porFarol.atingida} bateram todas, {porFarol.parcial} no parcial, {porFarol.nao_atingida} abaixo
                {porFarol.pendente ? `, ${porFarol.pendente} sem realizado` : ""}
              </Nota>
            </Cartao>
            <Cartao titulo="Pendências">
              <div style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: "0.82rem" }}>
                <Pendencia n={semRealizado} rotulo="metas sem realizado lançado" />
                <Pendencia n={total.emApuracao} rotulo="lançamentos em apuração" />
                <Pendencia n={total.pesosIncompletos} rotulo="pessoas-mês com pesos fora de 100%" />
              </div>
            </Cartao>
          </div>

          {/* evolução mês a mês: dois gráficos, um eixo cada */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))", gap: "0.8rem" }}>
            <div className="card card-pad">
              <h3 style={{ fontSize: "0.9rem", fontWeight: 700, margin: 0 }}>Atingimento por mês</h3>
              <Barras
                meses={evolucao.map((e) => ({
                  i: e.i, rotulo: pct(e.at), valor: e.at ?? 0, vazio: e.at == null,
                  dica: e.at == null ? `${MESES_LONGOS[e.i]}: sem realizado lançado` : `${MESES_LONGOS[e.i]}: ${e.at}% (${e.s.atingidas} atingidas, ${e.s.parciais} parciais, ${e.s.naoAtingidas} não atingidas)`,
                }))}
                max={100} selecionado={mes} onEscolher={(i) => setMes(mes === i + 1 ? 0 : i + 1)}
              />
            </div>
            <div className="card card-pad">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "0.5rem", flexWrap: "wrap" }}>
                <h3 style={{ fontSize: "0.9rem", fontWeight: 700, margin: 0 }}>RV paga e possível por mês</h3>
                <span className="soft" style={{ fontSize: "0.74rem", display: "inline-flex", gap: "0.8rem" }}>
                  <Legenda cor="var(--mh-cat-1)" rotulo="Paga" />
                  <Legenda cor="color-mix(in srgb, var(--mh-cat-1) 28%, transparent)" rotulo="Possível" />
                </span>
              </div>
              <BarrasRv
                meses={evolucao.map((e) => ({ i: e.i, pago: e.s.pago, possivel: e.s.possivel + e.s.semCalculo }))}
                max={maxRv} selecionado={mes} onEscolher={(i) => setMes(mes === i + 1 ? 0 : i + 1)}
              />
            </div>
          </div>

          {porGestor.length > 0 && (
            <div className="card" style={{ overflowX: "auto" }}>
              <div style={{ padding: "0.8rem 1rem 0.2rem" }}>
                <h3 style={{ fontSize: "0.9rem", fontWeight: 700, margin: 0 }}>Por gestor</h3>
                <p className="soft" style={{ fontSize: "0.78rem", margin: "0.2rem 0 0" }}>
                  {alcance === "direta" ? "Equipe direta de cada gestor" : "Cadeia inteira de cada gestor (quem está em mais de uma cadeia conta em todas)"}, {periodoTexto}. Clique para abrir a equipe.
                </p>
              </div>
              <table className="table table-linha">
                <thead>
                  <tr>
                    <th>Gestor</th>
                    <th style={{ textAlign: "right" }}>Pessoas</th>
                    <th style={{ textAlign: "right" }}>Atingimento</th>
                    <th style={{ textAlign: "right" }}>RV paga</th>
                    <th style={{ textAlign: "right" }}>RV possível</th>
                    <th style={{ textAlign: "right" }}>Sem realizado</th>
                  </tr>
                </thead>
                <tbody>
                  {porGestor.map(({ g, pessoas: n, s, at, semRealizado: pend }) => (
                    <tr key={g.id} onClick={() => setGestor(g.id)} style={{ cursor: "pointer" }} title={`Abrir a equipe de ${g.nome}`}>
                      <td style={{ fontWeight: 600 }}><span className="cell-trunc" style={{ maxWidth: 260 }} title={g.nome}>{shortName(g.nome)}</span></td>
                      <td className="tabular" style={{ textAlign: "right" }}>{n}</td>
                      <td className="tabular" style={{ textAlign: "right", fontWeight: 600, color: at == null ? undefined : COR_FAROL[at >= 100 ? "atingida" : at > 0 ? "parcial" : "nao_atingida"] }}>{pct(at)}</td>
                      <td className="tabular" style={{ textAlign: "right" }}>{brl(s.pago)}</td>
                      <td className="tabular muted" style={{ textAlign: "right" }}>{brl(s.possivel)}</td>
                      <td className="tabular muted" style={{ textAlign: "right" }}>{pend || ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* mapa da equipe: pessoa × mês, nas cores do farol */}
          <div className="card" style={{ overflowX: "auto" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.6rem", flexWrap: "wrap", padding: "0.8rem 1rem 0.2rem" }}>
              <div>
                <h3 style={{ fontSize: "0.9rem", fontWeight: 700, margin: 0 }}>Mapa da equipe</h3>
                <p className="soft" style={{ fontSize: "0.78rem", margin: "0.2rem 0 0" }}>
                  Atingimento de cada pessoa por mês. Verde atingiu todas, amarelo parcial, vermelho não atingiu, cinza sem realizado.
                  Clique no nome para abrir as metas da pessoa.
                </p>
              </div>
              <ExportButton
                filename={`resultados-da-equipe-${ano}`}
                sheetName={`Resultados ${ano}`}
                headers={["Matrícula", "Colaborador", "Função", ...MESES, `Atingimento ${mes === 0 ? ano : MESES[mes - 1]}`, "RV paga", "RV possível"]}
                rows={linhas.map(({ p, s, at }) => [
                  p.matricula ?? "", p.nome, p.funcao ?? "",
                  ...p.meses.map((m) => (m ? atingimento(m) ?? "" : "")),
                  at ?? "", Math.round(s.pago * 100) / 100, Math.round(s.possivel * 100) / 100,
                ])}
              />
            </div>
            <table className="table table-linha">
              <thead>
                <tr>
                  <th style={{ width: 62 }}>Matrícula</th>
                  <th><button type="button" style={BOTAO_TH} onClick={() => ordenar("nome")}>Colaborador {seta("nome")}</button></th>
                  <th>Função</th>
                  {MESES.map((m, i) => (
                    <th key={m} style={{ textAlign: "center", width: 46, color: mes === i + 1 ? "var(--mh-text-1)" : undefined }}>{m}</th>
                  ))}
                  <th style={{ textAlign: "right" }}><button type="button" style={BOTAO_TH} onClick={() => ordenar("atingimento")}>{mes === 0 ? "Ano" : MESES[mes - 1]} {seta("atingimento")}</button></th>
                  <th style={{ textAlign: "right" }}><button type="button" style={BOTAO_TH} onClick={() => ordenar("pago")}>RV paga {seta("pago")}</button></th>
                  <th style={{ textAlign: "right" }}><button type="button" style={BOTAO_TH} onClick={() => ordenar("possivel")}>RV possível {seta("possivel")}</button></th>
                </tr>
              </thead>
              <tbody>
                {linhas.map(({ p, s, at }) => (
                  <tr key={p.id}>
                    <td className="tabular">{p.matricula ?? ""}</td>
                    <td style={{ fontWeight: 600 }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                        <Link href={`/metas?colaborador=${p.id}&ano=${ano}`} className="cell-trunc" style={{ maxWidth: 170 }} title={`${p.nome}: abrir as metas`}>
                          {shortName(p.nome)}
                        </Link>
                        {!p.ativo && <Badge variant="quiet" tone="gray">Desligado</Badge>}
                      </span>
                    </td>
                    <td className="muted"><span className="cell-trunc" style={{ maxWidth: 150 }} title={p.funcao ?? undefined}>{p.funcao ?? ""}</span></td>
                    {p.meses.map((m, i) => <CelulaDoMes key={i} m={m} destaque={mes === i + 1} />)}
                    <td className="tabular" style={{ textAlign: "right", fontWeight: 600 }}>{pct(at)}</td>
                    <td className="tabular" style={{ textAlign: "right" }}>{brl(s.pago)}</td>
                    <td className="tabular muted" style={{ textAlign: "right" }}>{brl(s.possivel)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {indicadores.length > 0 && (
            <div className="card card-pad">
              <h3 style={{ fontSize: "0.9rem", fontWeight: 700, margin: 0 }}>Indicadores que mais pesam</h3>
              <p className="soft" style={{ fontSize: "0.78rem", margin: "0.2rem 0 0.6rem" }}>
                As metas com mais meses não atingidos na equipe, {periodoTexto}.
              </p>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
                {indicadores.map((x) => (
                  <div key={x.nome} style={{ display: "grid", gridTemplateColumns: "minmax(160px, 1fr) 2fr auto", gap: "0.8rem", alignItems: "center", fontSize: "0.82rem" }}>
                    <span className="cell-trunc" title={x.nome}>{x.nome}</span>
                    <span style={{ display: "flex", height: 10, borderRadius: 999, overflow: "hidden", background: "var(--mh-surface-2)", gap: 2 }}>
                      <span style={{ flex: x.atingidos, background: COR_FAROL.atingida }} />
                      <span style={{ flex: x.parciais, background: COR_FAROL.parcial }} />
                      <span style={{ flex: x.nao, background: COR_FAROL.nao_atingida }} />
                    </span>
                    <span className="soft tabular" style={{ whiteSpace: "nowrap" }}>
                      {x.nao} não atingido{x.nao === 1 ? "" : "s"}{x.parciais ? `, ${x.parciais} parcia${x.parciais === 1 ? "l" : "is"}` : ""} em {x.lancados}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Cartao({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="card card-pad" style={{ display: "flex", flexDirection: "column", gap: "0.3rem" }}>
      <span className="soft" style={{ fontSize: "0.69rem", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.06em" }}>{titulo}</span>
      {children}
    </div>
  );
}
const Numero = ({ children }: { children: React.ReactNode }) => (
  <span className="tabular" style={{ fontSize: "1.6rem", fontWeight: 700, lineHeight: 1.1, letterSpacing: "-0.02em" }}>{children}</span>
);
const Nota = ({ children }: { children: React.ReactNode }) => <span className="soft" style={{ fontSize: "0.78rem" }}>{children}</span>;

function Quebra({ rotulo, valor }: { rotulo: string; valor: number }) {
  return (
    <span style={{ display: "flex", justifyContent: "space-between", gap: "0.6rem" }}>
      <span className="soft">{rotulo}</span>
      <span className="tabular">{valor < 0 ? `− ${brl(-valor)}` : brl(valor)}</span>
    </span>
  );
}

function Pendencia({ n, rotulo }: { n: number; rotulo: string }) {
  return (
    <span style={{ display: "flex", alignItems: "baseline", gap: "0.45rem" }}>
      <strong className="tabular" style={{ fontSize: "1.05rem", minWidth: "2ch", color: n > 0 ? "var(--mh-warning)" : "var(--mh-text-3)" }}>{n}</strong>
      <span className="soft">{rotulo}</span>
    </span>
  );
}

function Legenda({ cor, rotulo }: { cor: string; rotulo: string }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
      <span aria-hidden style={{ width: 10, height: 10, borderRadius: 3, background: cor, border: "1px solid var(--mh-cat-1)" }} />
      {rotulo}
    </span>
  );
}

/** A célula do mapa: o % do mês na cor do farol; sem meta no mês, vazia. */
function CelulaDoMes({ m, destaque }: { m: Somas | null; destaque: boolean }) {
  if (!m) return <td style={{ background: destaque ? "var(--mh-surface-2)" : undefined }} />;
  const f = farolDe(m);
  const at = atingimento(m);
  const dica = f === "pendente"
    ? `${m.metas} meta${m.metas === 1 ? "" : "s"} sem realizado lançado`
    : `${at}%: ${m.atingidas} atingidas, ${m.parciais} parciais, ${m.naoAtingidas} não atingidas${m.pendentes ? `, ${m.pendentes} sem realizado` : ""}`;
  return (
    <td style={{ textAlign: "center", padding: "0.2rem", background: destaque ? "var(--mh-surface-2)" : undefined }} title={dica}>
      <span className="tabular" style={{
        display: "block", borderRadius: 5, padding: "0.18rem 0", fontSize: "0.7rem", fontWeight: 600,
        background: `color-mix(in srgb, ${COR_FAROL[f]} ${f === "pendente" ? 12 : 18}%, transparent)`,
        color: f === "pendente" ? "var(--mh-text-3)" : COR_FAROL[f],
      }}>
        {f === "pendente" ? "—" : `${at}%`}
      </span>
    </td>
  );
}

const ALTURA = 130;

/** Barras do atingimento: uma por mês, clicáveis para escolher o mês. */
function Barras({ meses, max, selecionado, onEscolher }: {
  meses: { i: number; rotulo: string; valor: number; vazio: boolean; dica: string }[];
  max: number; selecionado: number; onEscolher: (i: number) => void;
}) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(12, 1fr)", gap: 6, marginTop: "0.8rem", alignItems: "end" }}>
      {meses.map((m) => (
        <button key={m.i} type="button" onClick={() => onEscolher(m.i)} title={m.dica}
          style={{ background: "none", border: "none", padding: 0, cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
          {/* o rótulo vai logo acima da barra, dentro da mesma coluna */}
          <span style={{ width: "100%", maxWidth: 30, height: ALTURA + 16, display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "center", gap: 2 }}>
            <span className="tabular soft" style={{ fontSize: "0.66rem" }}>{m.vazio ? "" : m.rotulo}</span>
            <span style={{
              width: "100%", height: m.vazio ? 2 : Math.max(2, (m.valor / max) * ALTURA), borderRadius: "4px 4px 0 0",
              background: m.vazio ? "var(--mh-border)" : "var(--mh-cat-1)",
              opacity: selecionado && selecionado !== m.i + 1 ? 0.35 : 1,
            }} />
          </span>
          <span style={{ fontSize: "0.68rem", fontWeight: selecionado === m.i + 1 ? 700 : 500, color: selecionado === m.i + 1 ? "var(--mh-text-1)" : "var(--mh-text-3)" }}>{MESES[m.i]}</span>
        </button>
      ))}
    </div>
  );
}

/** Barras da RV: a possível ao fundo, clara, e a paga por cima, cheia. */
function BarrasRv({ meses, max, selecionado, onEscolher }: {
  meses: { i: number; pago: number; possivel: number }[];
  max: number; selecionado: number; onEscolher: (i: number) => void;
}) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(12, 1fr)", gap: 6, marginTop: "0.8rem", alignItems: "end" }}>
      {meses.map((m) => (
        <button key={m.i} type="button" onClick={() => onEscolher(m.i)}
          title={m.possivel > 0 ? `${MESES_LONGOS[m.i]}: ${brl(m.pago)} pagos de ${brl(m.possivel)} possíveis` : `${MESES_LONGOS[m.i]}: sem RV`}
          style={{ background: "none", border: "none", padding: 0, cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
          <span style={{
            position: "relative", width: "100%", maxWidth: 30, height: ALTURA + 16, display: "flex", alignItems: "flex-end",
            opacity: selecionado && selecionado !== m.i + 1 ? 0.35 : 1,
          }}>
            {/* o % pago do possível, logo acima da barra possível */}
            {m.possivel > 0 && (
              <span className="tabular soft" style={{
                position: "absolute", left: "50%", transform: "translateX(-50%)", whiteSpace: "nowrap", fontSize: "0.62rem",
                bottom: Math.max(2, (m.possivel / max) * ALTURA) + 2,
              }}>
                {Math.round((m.pago / m.possivel) * 100)}%
              </span>
            )}
            <span style={{
              position: "absolute", bottom: 0, left: 0, right: 0, height: m.possivel > 0 ? Math.max(2, (m.possivel / max) * ALTURA) : 2,
              borderRadius: "4px 4px 0 0", background: m.possivel > 0 ? "color-mix(in srgb, var(--mh-cat-1) 28%, transparent)" : "var(--mh-border)",
            }} />
            {m.pago > 0 && (
              <span style={{
                position: "absolute", bottom: 0, left: 0, right: 0, height: Math.max(2, (m.pago / max) * ALTURA),
                borderRadius: "4px 4px 0 0", background: "var(--mh-cat-1)",
              }} />
            )}
          </span>
          <span style={{ fontSize: "0.68rem", fontWeight: selecionado === m.i + 1 ? 700 : 500, color: selecionado === m.i + 1 ? "var(--mh-text-1)" : "var(--mh-text-3)" }}>{MESES[m.i]}</span>
        </button>
      ))}
    </div>
  );
}
