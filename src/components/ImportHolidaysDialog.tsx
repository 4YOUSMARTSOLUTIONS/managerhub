"use client";

import { useState } from "react";
import { toast } from "sonner";
import { loadXlsx } from "@/lib/xlsx-lazy";
import { importHolidays, type HolidayImportRow } from "@/lib/actions/holidays";
import { formatDate } from "@/lib/format";
import { IconImport } from "@/components/ui/ImpExpIcons";
import { useLeituraDePlanilha, AvisoLendoPlanilha } from "@/components/ui/LeituraDePlanilha";

const norm = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
const pad = (n: number) => String(n).padStart(2, "0");

/** Tipo pela coluna Tipo ou, sem ela, pelo nome: sábado de folga, ponte,
 *  recesso e ponto facultativo não são feriado (LUIZ, 27/11/2026). */
function tipoDaLinha(tipo: string, nome: string): HolidayImportRow["tipo"] {
  const t = norm(tipo);
  if (t) return t.includes("trabalh") || t.startsWith("nao") ? "nao_trabalhado" : "feriado";
  return /nao trabalhad|ponto facultativo|recesso|ponte|folga/.test(norm(nome)) ? "nao_trabalhado" : "feriado";
}

/** Converte um valor de célula (Date, número ou texto) em YYYY-MM-DD, ou "". */
function toISODay(v: unknown): string {
  if (v == null) return "";
  if (v instanceof Date) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  const s = String(v).trim();
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); // dd/mm/aaaa
  if (m) return `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/); // aaaa-mm-dd
  if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  return "";
}

export function ImportHolidaysDialog({ open: openProp, onClose, hideTrigger }: { open?: boolean; onClose?: () => void; hideTrigger?: boolean } = {}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const { lendo, ler } = useLeituraDePlanilha();
  const controlled = openProp !== undefined;
  const open = controlled ? openProp : internalOpen;
  const [rows, setRows] = useState<HolidayImportRow[]>([]);
  const [ignored, setIgnored] = useState(0);
  const [fileName, setFileName] = useState("");
  const [parseError, setParseError] = useState("");
  const [importing, setImporting] = useState(false);
  const [summary, setSummary] = useState<{ imported: number; skipped: number; error?: string } | null>(null);

  function reset() {
    setRows([]); setIgnored(0); setFileName(""); setParseError(""); setSummary(null);
  }
  function close() { if (controlled) onClose?.(); else setInternalOpen(false); reset(); }

  async function downloadTemplate() {
    const XLSX = await loadXlsx();
    const ws = XLSX.utils.aoa_to_sheet([
      ["Data", "Nome", "Tipo", "Unidade"],
      ["20/01/2026", "Aniversário da cidade", "Feriado", "MATRIZ"],
      ["09/07/2026", "Revolução Constitucionalista (SP)", "Feriado", ""],
      ["16/02/2026", "Carnaval", "Dia não trabalhado", ""],
      ["04/07/2026", "Sábado não trabalhado", "Dia não trabalhado", ""],
    ]);
    ws["!cols"] = [{ wch: 16 }, { wch: 44 }, { wch: 22 }, { wch: 18 }];
    const wsI = XLSX.utils.aoa_to_sheet([
      ["Coluna", "Obrigatório", "Como preencher"],
      ["Data", "Sim", "Formato dd/mm/aaaa (ex.: 20/01/2026)"],
      ["Nome", "Sim", "Nome do feriado ou do dia não trabalhado"],
      ["Tipo", "Não", "Feriado ou Dia não trabalhado. Em branco, o nome decide: sábado não trabalhado, ponte, recesso, folga e ponto facultativo viram dia não trabalhado; o resto, feriado."],
      ["Unidade", "Não", "Nome da unidade, como está em Configurações. Em branco (ou Todas), vale para todas as unidades."],
      ["", "", "Feriado: sem expediente e, nas férias, o início não cai nele nem nos 2 dias antes (art. 134)."],
      ["", "", "Dia não trabalhado: sem expediente, mas não barra o início de férias."],
      ["", "", "Feriados nacionais já são automáticos; cadastre aqui só os próprios."],
    ]);
    wsI["!cols"] = [{ wch: 14 }, { wch: 12 }, { wch: 60 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Feriados");
    XLSX.utils.book_append_sheet(wb, wsI, "Instruções");
    XLSX.writeFile(wb, "modelo_feriados.xlsx");
  }

  async function onFile(file: File) {
    const XLSX = await loadXlsx();
    setParseError(""); setSummary(null);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array", cellDates: true });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, blankrows: false });
      if (aoa.length < 2) { setParseError("Planilha vazia."); return; }

      const headers = (aoa[0] as unknown[]).map((h) => norm(String(h ?? "")));
      let dayIdx = headers.findIndex((h) => h.includes("data") || h.includes("dia"));
      let nameIdx = headers.findIndex((h) => h.includes("nome") || h.includes("feriado") || h.includes("descri"));
      const tipoIdx = headers.findIndex((h) => h === "tipo" || h.startsWith("tipo "));
      const unidadeIdx = headers.findIndex((h) => h.startsWith("unidade"));
      // fallback: sem cabeçalho reconhecido, assume coluna 0 = data, 1 = nome
      if (dayIdx === -1) dayIdx = 0;
      if (nameIdx === -1) nameIdx = 1;

      const parsed: HolidayImportRow[] = [];
      let ign = 0;
      for (let i = 1; i < aoa.length; i++) {
        const r = aoa[i] as unknown[];
        const day = toISODay(r[dayIdx]);
        const name = String(r[nameIdx] ?? "").trim();
        if (!day || !name) { ign++; continue; }
        parsed.push({
          day, name, tipo: tipoDaLinha(tipoIdx >= 0 ? String(r[tipoIdx] ?? "") : "", name),
          unidade: unidadeIdx >= 0 ? String(r[unidadeIdx] ?? "").trim() : "",
        });
      }
      setRows(parsed); setIgnored(ign); setFileName(file.name);
    } catch (e) {
      setParseError("Não consegui ler o arquivo: " + (e as Error).message);
    }
  }

  async function doImport() {
    setImporting(true);
    const res = await importHolidays(rows);
    setImporting(false);
    // com linhas importadas e aviso (unidade não encontrada), mostra o resumo
    if (res.error) { setSummary(res); return; }
    const parts = [`${res.imported} importado(s)`];
    if (res.skipped > 0) parts.push(`${res.skipped} ignorado(s)`);
    toast.success(`Importação concluída: ${parts.join(", ")}.`);
    close();
  }

  return (
    <>
      {!hideTrigger && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setInternalOpen(true)}><IconImport /> Importar planilha</button>}
      {open && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(3, 6, 14, 0.6)", backdropFilter: "blur(4px)", WebkitBackdropFilter: "blur(4px)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "5vh 1rem", zIndex: 70, overflowY: "auto" }}>
          <div className="card" style={{ width: "100%", maxWidth: 540, boxShadow: "var(--mh-shadow-e3)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "1rem 1.25rem", borderBottom: "1px solid var(--border)" }}>
              <h2 style={{ fontSize: "1.05rem", fontWeight: 700, margin: 0 }}>Importar feriados (.xlsx)</h2>
              <button type="button" onClick={close} aria-label="Fechar" style={{ background: "none", border: "none", fontSize: "1.3rem", cursor: "pointer", lineHeight: 1, color: "var(--text-muted)" }}>×</button>
            </div>

            <div style={{ padding: "1.25rem", display: "flex", flexDirection: "column", gap: "1rem" }}>
              <div style={{ background: "var(--surface-2)", borderRadius: 9, padding: "0.85rem 1rem", fontSize: "0.85rem" }}>
                <p style={{ margin: "0 0 0.5rem" }} className="muted">
                  Planilha com as colunas <strong>Data</strong> (dd/mm/aaaa), <strong>Nome</strong> e, se quiser,
                  <strong>Tipo</strong> (Feriado ou Dia não trabalhado) e <strong>Unidade</strong> (em branco, vale
                  para todas). A mesma data na mesma unidade é atualizada.
                </p>
                <button type="button" className="btn btn-ghost btn-sm" onClick={downloadTemplate}>↓ Baixar modelo</button>
              </div>

              <div>
                <label className="label">Arquivo</label>
                <input type="file" accept=".xlsx,.xls,.csv" className="input" disabled={lendo}
                  // limpa o value depois de ler: sem isso, reescolher o MESMO
                  // arquivo nao dispara o onChange e parece que nada aconteceu
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) ler(() => onFile(f)); }} />
                <AvisoLendoPlanilha lendo={lendo} />
              </div>

              {parseError && <p style={{ color: "var(--mh-danger)", fontSize: "0.85rem", margin: 0 }}>{parseError}</p>}

              {fileName && !summary && (
                <div className="card card-pad" style={{ fontSize: "0.88rem" }}>
                  <strong>{fileName}</strong>
                  <div className="muted" style={{ marginTop: 4 }}>
                    {rows.length} data(s) a importar{ignored > 0 && ` · ${ignored} linha(s) ignorada(s) (sem data/nome)`}
                  </div>
                  {rows.length > 0 && (
                    <ul className="muted" style={{ margin: "0.5rem 0 0", paddingLeft: "1.1rem", fontSize: "0.8rem", maxHeight: 150, overflow: "auto" }}>
                      {rows.slice(0, 12).map((r, i) => (
                        <li key={i}>{formatDate(r.day)}: {r.name}{r.tipo === "nao_trabalhado" && " (dia não trabalhado)"}{r.unidade ? ` · ${r.unidade}` : ""}</li>
                      ))}
                      {rows.length > 12 && <li>… e mais {rows.length - 12}</li>}
                    </ul>
                  )}
                </div>
              )}

              {summary && (
                <div className="card card-pad" style={{ fontSize: "0.9rem" }}>
                  {summary.error ? (
                    <span className="badge badge-red">{summary.error}</span>
                  ) : (
                    <>
                      <span className="badge badge-green">{summary.imported} importado(s)</span>{" "}
                      {summary.skipped > 0 && <span className="badge badge-amber">{summary.skipped} ignorado(s)</span>}
                    </>
                  )}
                </div>
              )}
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.6rem", padding: "1rem 1.25rem", borderTop: "1px solid var(--border)" }}>
              <button type="button" className="btn btn-ghost" onClick={close}>{summary && !summary.error ? "Fechar" : "Cancelar"}</button>
              <button type="button" className="btn btn-primary" disabled={!rows.length || importing || (!!summary && !summary.error)} onClick={doImport}>
                {importing ? "Importando…" : `Importar ${rows.length || ""}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
