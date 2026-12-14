/**
 * Comunicados (LUIZ, 04/12/2026): tipos e regras puras, usados pela página
 * (servidor), pelas actions e pelas telas (cliente).
 */

/** O parâmetro que abre um comunicado na tela (`/comunicados?abrir=<id>`), como o aviso do celular. */
export const ABRIR_COMUNICADO = "abrir";

/**
 * Para onde o botão do comunicado leva. Lista fechada de propósito: o botão
 * nunca aponta para fora do portal (o banco também recusa link de fora).
 * `acao:` abre algo na própria tela, sem trocar de página.
 */
export const DESTINOS_DO_BOTAO: { value: string; label: string }[] = [
  { value: "acao:meus_tamanhos", label: "Meus tamanhos (abre a janela de tamanhos)" },
  // 14/12/2026: a foto de perfil se troca ali
  { value: "acao:meu_perfil", label: "Meu perfil (abre a janela com a foto)" },
  { value: "/ferias", label: "Férias" },
  { value: "/formularios", label: "Formulários" },
  { value: "/treinamentos", label: "Treinamentos" },
  { value: "/chamados", label: "Chamados" },
  { value: "/acoes", label: "Ações" },
  { value: "/reunioes", label: "Reuniões" },
  { value: "/sugestoes", label: "Sugestões" },
  { value: "/conhecimento", label: "Banco de conhecimento" },
  { value: "/instalar", label: "Instalar o aplicativo" },
  // 10/12/2026: a entrevista de absenteísmo e o calendário da empresa
  { value: "/absenteismos?aba=entrevistas", label: "Entrevistas de absenteísmo" },
  { value: "/calendario", label: "Calendário" },
  // 11/12/2026: o colaborador envia a CNH digital
  { value: "/minha-cnh", label: "Minha CNH" },
  // 12/12/2026: o acompanhamento da equipe. Só gestor, DP e Segurança abrem a tela
  { value: "/seguranca/cnh", label: "CNH e Toxicológico (só para gestores)" },
];

export type StatusComunicado = "rascunho" | "enviado" | "retirado";

/** O que o editor manda salvar (a forma de `p_dados` em `comunicado_salvar`). */
export type DadosDoComunicado = {
  titulo: string;
  texto: string;
  banner_path: string | null;
  /** até que dia ("YYYY-MM-DD") o banner aparece no topo do Feed; null = não aparece */
  banner_ate: string | null;
  /** o banner sai do Feed de quem já abriu o comunicado */
  banner_some_visto: boolean;
  botao_rotulo: string | null;
  botao_destino: string | null;
  destaque: boolean;
  por_email: boolean;
  publico_todos: boolean;
  publico_niveis: string[];
  publico_cargos: string[];
  publico_pessoas: string[];
  unidades: string[];
};

/** Um comunicado como quem gere o vê (lista de enviados e rascunhos). */
export type ComunicadoDaGestao = DadosDoComunicado & {
  id: string;
  status: StatusComunicado;
  enviadoEm: string | null;
  enviadoPor: string | null;
  editadoEm: string | null;
  retiradoEm: string | null;
  criadoEm: string;
  destinatarios: number;
  vistos: number;
  emails: number;
};

/** Um comunicado como quem recebeu o vê na lista. */
export type ComunicadoRecebido = {
  id: string;
  titulo: string;
  enviadoEm: string | null;
  vistoEm: string | null;
};

/** O que a janela do comunicado desenha. */
export type ComunicadoAberto = {
  id: string;
  titulo: string;
  texto: string;
  /** link assinado do banner (1 h), ou null */
  bannerUrl: string | null;
  botaoRotulo: string | null;
  botaoDestino: string | null;
  enviadoEm: string | null;
  editadoEm: string | null;
  status: StatusComunicado;
};

export function rotuloDoDestino(destino: string | null): string | null {
  if (!destino) return null;
  return DESTINOS_DO_BOTAO.find((d) => d.value === destino)?.label ?? destino;
}

/**
 * Endereço que o Resend aceita. Um só fora do formato derruba o LOTE inteiro
 * (422): no primeiro comunicado, 1 endereço mal cadastrado levou 99 e-mails
 * válidos junto (05/12/2026). Por isso ele é separado antes de mandar.
 */
export function emailValido(email: string | null | undefined): boolean {
  return !!email && /^[^\s@,;<>()"]+@[^\s@,;<>()"]+\.[^\s@,;<>()"]+$/.test(email.trim());
}

/** O começo do texto sem as marcações, para listas e para o e-mail. */
export function resumoDoTexto(texto: string, max = 140): string {
  const limpo = texto
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_#>`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return limpo.length > max ? `${limpo.slice(0, max - 3)}...` : limpo;
}
