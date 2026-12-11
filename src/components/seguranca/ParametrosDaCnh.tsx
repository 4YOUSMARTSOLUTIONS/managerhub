"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { EmptyState } from "@/components/ui/EmptyState";
import { CATEGORIAS_MINIMAS } from "@/lib/seg-documentos";
import {
  lerResumo, ligarAvisos, listarFuncoes, salvarFuncao, salvarResumo,
  type FuncaoDoParametro, type ParametrosDoResumo,
} from "@/lib/actions/seg-documentos";

/**
 * Os parâmetros de CNH e Toxicológico (LUIZ, 11/12/2026), em Configurações >
 * Segurança > CNH e Toxicológico (antes eram uma aba da tela da Segurança):
 * o interruptor dos avisos, quem recebe o resumo semanal e que função exige CNH
 * (com a categoria mínima) e toxicológico. Carrega e grava tudo pelas RPCs seg_*,
 * que deixam a Equipe de Segurança, o DP e a administração.
 */
export function ParametrosDaCnh() {
  const router = useRouter();
  const [avisosDesde, setAvisosDesde] = useState<string | null>(null);
  const [semAcesso, setSemAcesso] = useState<string | null>(null);
  const [funcoes, setFuncoes] = useState<FuncaoDoParametro[] | null>(null);
  const [busca, setBusca] = useState("");
  const [salvandoAvisos, startAvisos] = useTransition();

  useEffect(() => {
    let vivo = true;
    void listarFuncoes().then((r) => { if (!vivo) return; if (r.error) setSemAcesso(r.error); setFuncoes(r.data ?? []); });
    void lerResumo().then((r) => { if (vivo && r.data) setAvisosDesde(r.data.avisos_desde); });
    return () => { vivo = false; };
  }, []);

  const salvar = async (f: FuncaoDoParametro, patch: Partial<FuncaoDoParametro>) => {
    const nova = { ...f, ...patch };
    if (nova.exige_cnh && !nova.categoria_minima) nova.categoria_minima = "B";
    setFuncoes((lista) => lista?.map((x) => (x.funcao === f.funcao ? nova : x)) ?? null);
    const r = await salvarFuncao({ funcao: nova.funcao, exigeCnh: nova.exige_cnh, categoriaMinima: nova.categoria_minima, exigeToxicologico: nova.exige_toxicologico });
    if (r.error) {
      toast.error(r.error);
      setFuncoes((lista) => lista?.map((x) => (x.funcao === f.funcao ? f : x)) ?? null);
      return;
    }
    router.refresh();
  };

  const alternarAvisos = () => startAvisos(async () => {
    const r = await ligarAvisos(!avisosDesde);
    if (r.error) { toast.error(r.error); return; }
    toast.success(avisosDesde ? "Avisos desligados." : "Avisos ligados. A primeira rodada sai amanhã às 07:00.");
    setAvisosDesde(avisosDesde ? null : new Date().toISOString().slice(0, 10));
    router.refresh();
  });

  const termo = busca.trim().toLowerCase();
  const lista = (funcoes ?? [])
    .filter((f) => !termo || f.funcao.toLowerCase().includes(termo))
    .sort((a, b) => (Number(b.exige_cnh || b.exige_toxicologico) - Number(a.exige_cnh || a.exige_toxicologico)) || b.ativos - a.ativos || a.funcao.localeCompare(b.funcao, "pt-BR"));

  if (semAcesso) {
    return <EmptyState title="Só a Segurança, o DP e a administração" description="Estes parâmetros são alterados pela Equipe de Segurança, pelo departamento pessoal e pela administração." />;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.2rem" }}>
      <div className="card" style={{ padding: "1rem 1.1rem", display: "flex", flexDirection: "column", gap: "0.5rem" }}>
        <label style={{ display: "flex", alignItems: "center", gap: "0.6rem", fontWeight: 600, cursor: "pointer" }}>
          <input type="checkbox" className="mh-switch" role="switch" checked={!!avisosDesde} onChange={alternarAvisos} disabled={salvandoAvisos} />
          Avisos automáticos {avisosDesde ? "ligados" : "desligados"}
        </label>
        <p className="soft" style={{ margin: 0, fontSize: "0.8rem" }}>
          Todo dia às 07:00, no sininho, no celular e por e-mail (quando houver): o colaborador é avisado aos 60, 30, 15 e 7 dias antes do vencimento,
          no dia e, depois de vencido, uma vez por semana; o gestor, aos 30 dias e no vencimento; e às segundas sai o resumo com a lista das pendências para quem está marcado abaixo.
          Só entra quem a função exige.
        </p>
      </div>

      <QuemRecebeOResumo />

      <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
        <div style={{ display: "flex", gap: "0.6rem", alignItems: "center", flexWrap: "wrap" }}>
          <strong>Funções</strong>
          <span className="soft" style={{ fontSize: "0.8rem" }}>O nível fica de fora: MOTORISTA vale para Motorista I, II, Júnior, Pleno e Sênior.</span>
          <input className="input" placeholder="Buscar função" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ marginLeft: "auto", maxWidth: 260 }} />
        </div>
        {funcoes === null ? <p className="soft" style={{ fontSize: "0.85rem" }}>Carregando…</p> : (
          <div className="card" style={{ overflowX: "auto" }}>
            <table className="table table-linha">
              <thead><tr><th>Função</th><th style={{ textAlign: "right" }}>Ativos</th><th>Exige CNH</th><th>Categoria mínima</th><th>Exige toxicológico</th></tr></thead>
              <tbody>
                {lista.map((f) => (
                  <tr key={f.funcao}>
                    <td><span className="cell-trunc" title={f.funcao} style={{ fontWeight: f.exige_cnh || f.exige_toxicologico ? 600 : 400 }}>{f.funcao}</span></td>
                    <td className="muted" style={{ textAlign: "right" }}>{f.ativos}</td>
                    <td><input type="checkbox" className="mh-switch" role="switch" aria-label={`${f.funcao} exige CNH`} checked={f.exige_cnh}
                      onChange={(e) => void salvar(f, { exige_cnh: e.target.checked })} /></td>
                    <td>
                      <select className="select" value={f.categoria_minima ?? ""} disabled={!f.exige_cnh} style={{ width: "auto", padding: "0.2rem 0.5rem", height: "auto" }}
                        onChange={(e) => void salvar(f, { categoria_minima: (e.target.value || null) as FuncaoDoParametro["categoria_minima"] })}>
                        {!f.exige_cnh && <option value="">—</option>}
                        {CATEGORIAS_MINIMAS.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </td>
                    <td><input type="checkbox" className="mh-switch" role="switch" aria-label={`${f.funcao} exige toxicológico`} checked={f.exige_toxicologico}
                      onChange={(e) => void salvar(f, { exige_toxicologico: e.target.checked })} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Quem recebe o resumo semanal (LUIZ, 11/12/2026): a Equipe de Segurança sempre,
 * mais os níveis de hierarquia marcados (na Cervantes: Diretoria, Sucessão e
 * Gerência). Grava a cada clique.
 */
function QuemRecebeOResumo() {
  const [dados, setDados] = useState<ParametrosDoResumo | null>(null);
  const [salvando, start] = useTransition();
  useEffect(() => {
    let vivo = true;
    void lerResumo().then((r) => { if (vivo && r.data) setDados(r.data); });
    return () => { vivo = false; };
  }, []);
  if (!dados) return null;

  const alternar = (id: string) => {
    const antes = dados;
    const niveis = dados.niveis.map((n) => (n.id === id ? { ...n, recebe: !n.recebe } : n));
    setDados({ ...dados, niveis });
    start(async () => {
      const r = await salvarResumo(niveis.filter((n) => n.recebe).map((n) => n.id));
      if (r.error) { toast.error(r.error); setDados(antes); }
    });
  };
  const pessoas = dados.niveis.filter((n) => n.recebe).reduce((t, n) => t + n.ativos, 0);

  return (
    <div className="card" style={{ padding: "1rem 1.1rem", display: "flex", flexDirection: "column", gap: "0.55rem" }}>
      <strong>Quem recebe o resumo semanal</strong>
      <p className="soft" style={{ margin: 0, fontSize: "0.8rem" }}>
        Às segundas, com a lista das pendências (no sininho os números; no e-mail a lista). A Equipe de Segurança
        ({dados.equipe_seguranca} {dados.equipe_seguranca === 1 ? "pessoa" : "pessoas"}) recebe sempre. Marque também os níveis:
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem 1.1rem" }}>
        {dados.niveis.map((n) => (
          <label key={n.id} style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", fontSize: "0.86rem", cursor: "pointer" }}>
            <input type="checkbox" checked={n.recebe} disabled={salvando} onChange={() => alternar(n.id)} />
            {n.nome} <span className="soft">({n.ativos})</span>
          </label>
        ))}
      </div>
      <p className="soft" style={{ margin: 0, fontSize: "0.76rem" }}>
        Hoje: a Equipe de Segurança e mais {pessoas} {pessoas === 1 ? "pessoa" : "pessoas"} dos níveis marcados (quem está nos dois recebe uma vez só).
      </p>
    </div>
  );
}
