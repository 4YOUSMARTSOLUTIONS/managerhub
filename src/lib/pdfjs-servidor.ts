/**
 * O pdfjs no servidor (Vercel). Dois cuidados:
 *
 * - SÓ por import dinâmico, dentro da função: no topo de um módulo de actions
 *   ele derruba TODAS as actions em produção (memória "módulo nativo").
 * - O worker vai junto e carregado à mão. Sem isto o pdfjs monta o "fake
 *   worker" importando `pdf.worker.mjs` por um caminho calculado, que o
 *   empacotamento da Vercel não enxerga: em 11/12/2026 a leitura da CNH falhou
 *   em produção com "Cannot find module .../pdf.worker.mjs" (no computador
 *   funcionava, porque o node_modules está inteiro). Com o import literal o
 *   arquivo entra no pacote, e com `globalThis.pdfjsWorker` o pdfjs usa o worker
 *   no próprio processo, sem procurar o arquivo.
 */
export async function carregarPdfjs() {
  const g = globalThis as { pdfjsWorker?: unknown };
  if (!g.pdfjsWorker) g.pdfjsWorker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  return import("pdfjs-dist/legacy/build/pdf.mjs");
}
