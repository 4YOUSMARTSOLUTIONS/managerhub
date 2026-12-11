// o pdfjs-dist não traz tipos para o worker; só o carregamos (ver src/lib/pdfjs-servidor.ts)
declare module "pdfjs-dist/legacy/build/pdf.worker.mjs" {
  export const WorkerMessageHandler: unknown;
}
