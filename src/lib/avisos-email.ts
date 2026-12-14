/**
 * Os e-mails de acompanhamento das ações e dos chamados (LUIZ, 30/11/2026).
 *
 * Só monta assunto, HTML e texto: quem recebe e quando sai é decidido no banco
 * (fila `avisos_email`). Sem nada de servidor aqui, para a prévia que o LUIZ
 * valida sair deste mesmo código.
 *
 * Regras de conteúdo:
 *  - um e-mail por pessoa e por item, com tudo o que mudou em 5 minutos;
 *  - ação: o comentário vai inteiro. Chamado: NUNCA a descrição nem o texto dos
 *    comentários (conversa de chamado já teve senha escrita); só o motivo da
 *    recusa do de acordo, que chega aqui com as senhas cobertas;
 *  - amarelo só quando depende de quem recebe; vermelho só no prazo vencido.
 */

import { ACTION_STATUS, PRIORITY, TICKET_STATUS } from "@/lib/constants";
import { COR, FONTE, botao, moldura, tituloDeSecao } from "@/lib/email-moldura";

// ---------------------------------------------------------------------------
// O que chega da fila
// ---------------------------------------------------------------------------

export type PapelNoAviso =
  | "responsavel" | "solicitante" | "copia" | "criador" | "ex_responsavel" | "gestor_setor";

export type EventoDaAcao =
  | "criada" | "entrou" | "saiu" | "copia" | "editada" | "comentario" | "status"
  | "pedido_conclusao" | "pedido_prazo" | "pedido_reatribuicao"
  | "conclusao_aprovada" | "conclusao_reprovada"
  | "prazo_aprovado" | "prazo_reprovado"
  | "reatribuicao_aprovada" | "reatribuicao_reprovada"
  | "concluida" | "reaberta" | "cancelada" | "prazo_proximo" | "prazo_hoje";

export type EventoDoChamado =
  | "aberto" | "confirmacao" | "responsavel" | "status" | "classificacao" | "comentario"
  | "aguardando_acordo" | "lembrete_acordo" | "acordo_dado" | "acordo_recusado"
  | "prazo_proximo" | "prazo_vencido" | "avaliar" | "lembrete_avaliar";

/** Uma mudança de campo. Datas em ISO; prioridade e status no valor do banco. */
export type CampoMudado = {
  campo: "prazo" | "prioridade" | "descricao" | "contexto" | "solicitante" | "categoria" | "setor";
  de: string | null;
  para: string | null;
};

export type LinhaDoAviso = {
  evento: EventoDaAcao | EventoDoChamado;
  /** quem fez; nulo = o sistema (lembretes e prazos) */
  ator: string | null;
  quando: string;
  /** "#20984.2", só quando a ação tem mais de uma parte */
  parte?: string | null;
  /** a linha fala de quem está recebendo */
  voce?: boolean;
  /** a pessoa de quem a linha fala, quando não é quem recebe */
  quem?: string | null;
  de?: string | null;
  para?: string | null;
  /** comentário ou motivo, já pronto para ser lido */
  texto?: string | null;
  /** os nomes dos arquivos que vieram com o comentário (o arquivo fica no sistema) */
  anexos?: string[] | null;
  campos?: CampoMudado[];
};

export type ItemDoAviso = {
  id: string;
  /** "#20984", "#20984.2" ou "#2165" */
  numero: string;
  titulo: string;
  status: string;
  prioridade: string | null;
  /** ISO: só a data na ação; data e hora no chamado */
  prazo: string | null;
  vencido: boolean;
  /** chamado concluído pelo atendimento, à espera do solicitante */
  aguardandoAcordo?: boolean;
  responsaveis: string[];
  solicitante: string | null;
  setor?: string | null;
  categoria?: string | null;
};

export type AvisoDeItem = {
  tipo: "acao" | "chamado";
  empresa: string;
  papel: PapelNoAviso;
  item: ItemDoAviso;
  linhas: LinhaDoAviso[];
};

export type LinhaDoResumo = { id: string; numero: string; titulo: string; prazo: string; dias: number };
export type AprovacaoDoResumo = { id: string; numero: string; titulo: string; quem: string; desde: string; dias: number };

export type ResumoSemanal = {
  empresa: string;
  nome: string;
  /** as mais antigas, já cortadas; `totalVencidas` é o número cheio */
  vencidas: LinhaDoResumo[];
  totalVencidas: number;
  aprovacoes: AprovacaoDoResumo[];
  totalAprovacoes: number;
};

/** Uma ação que mudou de mãos: `dias` positivo = vencida há tantos dias. */
export type AcaoRecebida = {
  id: string; numero: string; titulo: string; prazo: string | null; dias: number | null;
  /** como responsável: a conclusão já foi enviada e espera a aprovação */
  enviada?: boolean;
  /** como solicitante: quem são os responsáveis */
  quem?: string | null;
};

export type TransferenciaDeAcoes = {
  empresa: string;
  /** quem recebe e de quem vieram */
  nome: string;
  de: string;
  /** quem transferiu (ou desligou); nulo quando foi o próprio sistema */
  por: string | null;
  origem: "manual" | "desligamento" | "retorno";
  motivo: string | null;
  /** já cortadas; os totais são o número cheio */
  responsavel: AcaoRecebida[];
  totalResponsavel: number;
  solicitante: AcaoRecebida[];
  totalSolicitante: number;
};

export type EmailPronto = { assunto: string; html: string; texto: string };

// ---------------------------------------------------------------------------
// Formatação
// ---------------------------------------------------------------------------

const FUSO = "America/Sao_Paulo";
const MAX_COMENTARIO = 2000;

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const cortar = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** Uma linha só: o assunto não aceita quebra, e um texto colado traz várias. */
const umaLinha = (s: string) => s.replace(/\s+/g, " ").trim();

const PARTICULAS = new Set(["da", "de", "do", "das", "dos", "e"]);

/** "BEATRIZ SANTANA DA SILVA" vira "Beatriz Santana da Silva". */
export function nomeProprio(nome: string | null | undefined): string {
  const partes = (nome ?? "").trim().toLocaleLowerCase("pt-BR").split(/\s+/).filter(Boolean);
  return partes
    .map((p, i) => (i > 0 && PARTICULAS.has(p) ? p : p.charAt(0).toLocaleUpperCase("pt-BR") + p.slice(1)))
    .join(" ");
}

/** Primeiro e último nome, para o assunto. */
function nomeCurto(nome: string | null | undefined): string {
  const p = nomeProprio(nome).split(" ").filter(Boolean);
  return p.length <= 1 ? (p[0] ?? "") : `${p[0]} ${p[p.length - 1]}`;
}

/** "a, b e c" */
function listar(nomes: string[]): string {
  if (nomes.length <= 1) return nomes[0] ?? "";
  return `${nomes.slice(0, -1).join(", ")} e ${nomes[nomes.length - 1]}`;
}

/** Data pura (AAAA-MM-DD) sem passar por fuso; instante no fuso do Brasil, com hora. */
function dataBr(iso: string | null | undefined): string {
  if (!iso) return "sem prazo";
  const pura = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (pura) return `${pura[3]}/${pura[2]}/${pura[1]}`;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const data = d.toLocaleDateString("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit", year: "numeric" });
  const hora = d.toLocaleTimeString("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" });
  return `${data} às ${hora}`;
}

const dias = (n: number) => `${n} dia${n === 1 ? "" : "s"}`;

function rotuloDeStatus(tipo: "acao" | "chamado", valor: string | null | undefined): string {
  if (!valor) return "";
  const mapa: Record<string, string> = tipo === "acao" ? ACTION_STATUS : TICKET_STATUS;
  return mapa[valor] ?? valor;
}

const rotuloDePrioridade = (v: string | null | undefined) =>
  (v ? (PRIORITY as Record<string, string>)[v] ?? v : "");

const NOME_DO_CAMPO: Record<CampoMudado["campo"], string> = {
  prazo: "Prazo", prioridade: "Prioridade", descricao: "Descrição", contexto: "Problema",
  solicitante: "Solicitante", categoria: "Categoria", setor: "Setor",
};

function valorDoCampo(campo: CampoMudado["campo"], v: string | null): string {
  if (campo === "prazo") return dataBr(v);
  if (!v) return "vazio";
  if (campo === "prioridade") return rotuloDePrioridade(v);
  if (campo === "solicitante") return nomeProprio(v);
  return v;
}

// ---------------------------------------------------------------------------
// O que cada evento diz
// ---------------------------------------------------------------------------

type Dizeres = {
  /** depois de "Ação #20984: " */
  assunto: string;
  /** o título dentro do e-mail */
  titulo: string;
  /** depois do nome de quem fez (ou sozinha, quando é o sistema) */
  frase: string;
  /** o que depende de quem recebe; só então o quadro amarelo aparece */
  pendencia?: string;
  rotuloDoTexto?: string;
};

/** Na soma de vários eventos, o mais importante dá o título: menor vem antes. */
const PESO: Partial<Record<LinhaDoAviso["evento"], number>> = {
  pedido_conclusao: 0, pedido_prazo: 0, pedido_reatribuicao: 0, aguardando_acordo: 0, lembrete_acordo: 0,
  avaliar: 0, lembrete_avaliar: 0,
  acordo_recusado: 1, conclusao_reprovada: 1, cancelada: 2, aberto: 2, criada: 2, confirmacao: 2,
  concluida: 3, acordo_dado: 3, reaberta: 3,
};

function dizeresDaAcao(l: LinhaDoAviso, papel: PapelNoAviso): Dizeres {
  const ator = nomeCurto(l.ator);
  const quem = nomeProprio(l.quem);
  switch (l.evento) {
    case "criada":
      return {
        assunto: papel === "responsavel" ? "nova ação para você"
          : papel === "copia" ? "nova ação, com você em cópia"
          : "nova ação, com você como solicitante",
        titulo: papel === "responsavel" ? "Você tem uma nova ação"
          : papel === "copia" ? "Você está em cópia em uma nova ação"
          : "Foi criada uma ação com você como solicitante",
        frase: "criou a ação",
      };
    case "entrou":
      return l.voce
        ? { assunto: "você agora é responsável", titulo: "Você agora é responsável por esta ação", frase: "colocou você como responsável", rotuloDoTexto: "Motivo" }
        : { assunto: "novo responsável", titulo: "A ação tem um novo responsável", frase: `colocou ${quem} como responsável`, rotuloDoTexto: "Motivo" };
    case "saiu":
      return l.voce
        ? { assunto: "você não é mais responsável", titulo: "Você não é mais responsável por esta ação", frase: "retirou você dos responsáveis", rotuloDoTexto: "Motivo" }
        : { assunto: "responsável retirado", titulo: "Um responsável saiu da ação", frase: `retirou ${quem} dos responsáveis`, rotuloDoTexto: "Motivo" };
    case "copia":
      return { assunto: "você está em cópia", titulo: "Você está em cópia nesta ação", frase: "colocou você em cópia" };
    case "editada":
      return { assunto: "ação editada", titulo: "A ação foi editada", frase: "editou a ação" };
    case "comentario":
      return { assunto: `novo comentário de ${ator}`, titulo: "Novo comentário na ação", frase: "comentou" };
    case "status":
      return {
        assunto: `status mudou para ${rotuloDeStatus("acao", l.para)}`,
        titulo: "O status da ação mudou",
        frase: `mudou o status de ${rotuloDeStatus("acao", l.de)} para ${rotuloDeStatus("acao", l.para)}`,
      };
    case "pedido_conclusao":
      return {
        assunto: "conclusão aguarda a sua aprovação", titulo: "Uma conclusão aguarda a sua aprovação",
        frase: "enviou a parte como concluída", pendencia: "Abra a ação para aprovar ou reprovar a conclusão.",
        rotuloDoTexto: "Observação",
      };
    case "pedido_prazo":
      return {
        assunto: "pedido de prorrogação aguarda você", titulo: "Um pedido de prorrogação aguarda a sua decisão",
        frase: `pediu para mudar o prazo de ${dataBr(l.de)} para ${dataBr(l.para)}`,
        pendencia: "Abra a ação para aprovar ou reprovar o novo prazo.", rotuloDoTexto: "Motivo",
      };
    case "pedido_reatribuicao":
      return {
        assunto: "pedido de reatribuição aguarda você", titulo: "Um pedido de reatribuição aguarda a sua decisão",
        frase: quem ? `pediu para passar a ação para ${quem}` : "pediu para passar a ação para outra pessoa",
        pendencia: "Abra a ação para aprovar ou reprovar a troca de responsável.", rotuloDoTexto: "Motivo",
      };
    case "conclusao_aprovada":
      return {
        assunto: "a sua conclusão foi aprovada", titulo: "A sua conclusão foi aprovada",
        frase: "aprovou a sua conclusão", rotuloDoTexto: "Observação",
      };
    case "conclusao_reprovada":
      return {
        assunto: "a sua conclusão foi reprovada", titulo: "A sua conclusão foi reprovada",
        frase: "reprovou a sua conclusão", pendencia: "A ação voltou para você. Ajuste o que falta e envie de novo.",
        rotuloDoTexto: "Motivo",
      };
    case "prazo_aprovado":
      return {
        assunto: `novo prazo, ${dataBr(l.para)}`,
        titulo: l.voce ? "O seu pedido de prorrogação foi aprovado" : "O prazo da ação mudou",
        frase: `aprovou a prorrogação do prazo para ${dataBr(l.para)}`, rotuloDoTexto: "Observação",
      };
    case "prazo_reprovado":
      return {
        assunto: "prorrogação reprovada", titulo: "O seu pedido de prorrogação foi reprovado",
        frase: "reprovou o pedido de prorrogação, e o prazo continua o mesmo", rotuloDoTexto: "Motivo",
      };
    case "reatribuicao_aprovada":
      return {
        assunto: "reatribuição aprovada", titulo: "O seu pedido de reatribuição foi aprovado",
        frase: "aprovou a troca de responsável", rotuloDoTexto: "Observação",
      };
    case "reatribuicao_reprovada":
      return {
        assunto: "reatribuição reprovada", titulo: "O seu pedido de reatribuição foi reprovado",
        frase: "reprovou a troca de responsável, e a ação continua com você", rotuloDoTexto: "Motivo",
      };
    case "concluida":
      return { assunto: "ação concluída", titulo: "A ação foi concluída", frase: "encerrou a ação como concluída" };
    case "reaberta":
      if (l.voce) {
        return {
          assunto: "a sua parte foi reaberta", titulo: "A sua parte da ação foi reaberta", frase: "reabriu a sua parte",
          pendencia: "A ação voltou para você.", rotuloDoTexto: "Motivo",
        };
      }
      return {
        assunto: "ação reaberta", titulo: "A ação foi reaberta",
        frase: quem ? `reabriu a parte de ${quem}` : "reabriu a ação", rotuloDoTexto: "Motivo",
      };
    case "cancelada":
      return { assunto: "ação cancelada", titulo: "A ação foi cancelada", frase: "cancelou a ação", rotuloDoTexto: "Motivo" };
    case "prazo_proximo":
      return {
        assunto: `prazo em ${dataBr(l.para)}`, titulo: "O prazo da ação está chegando",
        frase: `O prazo termina em ${dataBr(l.para)}.`,
        pendencia: "Envie a sua parte até o prazo ou peça uma prorrogação.",
      };
    case "prazo_hoje":
      return {
        assunto: `o prazo termina ${l.texto ?? "hoje"}`, titulo: `O prazo da ação termina ${l.texto ?? "hoje"}`,
        frase: `O prazo termina ${l.texto ?? "hoje"}, ${dataBr(l.para)}.`,
        pendencia: "Envie a sua parte até o prazo ou peça uma prorrogação.",
      };
    default:
      return { assunto: "ação atualizada", titulo: "A ação foi atualizada", frase: "atualizou a ação" };
  }
}

const SEM_RESPONSAVEL = "O chamado ainda não tem responsável. Defina quem vai atender.";

function dizeresDoChamado(l: LinhaDoAviso, papel: PapelNoAviso, item: ItemDoAviso): Dizeres {
  const ator = nomeCurto(l.ator);
  const para = nomeProprio(l.para);
  switch (l.evento) {
    case "aberto":
      return {
        assunto: papel === "responsavel" ? "novo chamado para você" : `novo chamado em ${item.setor ?? "seu setor"}`,
        titulo: papel === "responsavel" ? "Você tem um novo chamado" : "Um novo chamado foi aberto",
        frase: "abriu o chamado",
        pendencia: papel === "gestor_setor" ? SEM_RESPONSAVEL : undefined,
      };
    case "confirmacao":
      return {
        assunto: "recebemos o seu chamado", titulo: "Recebemos o seu chamado",
        frase: item.prazo
          ? `O chamado foi registrado com o número ${item.numero}. Prazo de atendimento: ${dataBr(item.prazo)}.`
          : `O chamado foi registrado com o número ${item.numero}.`,
      };
    case "responsavel":
      if (!l.para) {
        return {
          assunto: l.voce ? "chamado não está mais com você" : "chamado sem responsável",
          titulo: l.voce ? "O chamado não está mais com você" : "O chamado ficou sem responsável",
          frase: `retirou ${l.voce ? "você" : nomeProprio(l.de)} do atendimento`,
          pendencia: papel === "gestor_setor" ? SEM_RESPONSAVEL : undefined,
        };
      }
      if (l.voce) {
        return { assunto: "chamado com você", titulo: "Você é o responsável por este chamado", frase: "colocou você como responsável pelo atendimento" };
      }
      if (papel === "ex_responsavel") {
        return { assunto: "chamado passou para outra pessoa", titulo: "O chamado passou para outra pessoa", frase: `passou o atendimento para ${para}` };
      }
      return { assunto: `${nomeCurto(l.para)} vai atender`, titulo: "O chamado tem um responsável", frase: `colocou ${para} como responsável pelo atendimento` };
    case "status":
      return {
        assunto: `status mudou para ${rotuloDeStatus("chamado", l.para)}`, titulo: "O status do chamado mudou",
        frase: `mudou o status de ${rotuloDeStatus("chamado", l.de)} para ${rotuloDeStatus("chamado", l.para)}`,
      };
    case "classificacao":
      // o gestor só recebe quando o chamado chega ao setor dele sem responsável
      return papel === "gestor_setor"
        ? {
            assunto: `chamado chegou em ${item.setor ?? "seu setor"}`, titulo: "Um chamado chegou ao seu setor",
            frase: "atualizou o chamado", pendencia: SEM_RESPONSAVEL,
          }
        : { assunto: "chamado atualizado", titulo: "O chamado foi atualizado", frase: "atualizou o chamado" };
    case "comentario":
      return {
        assunto: `novo comentário de ${ator}`, titulo: "Novo comentário no chamado",
        frase: "comentou no chamado. Abra o chamado para ler e responder.",
      };
    case "aguardando_acordo":
      return {
        assunto: "aguardando o seu de acordo", titulo: "O atendimento terminou e aguarda o seu de acordo",
        frase: "concluiu o atendimento",
        pendencia: "Se estiver tudo certo, dê o de acordo para encerrar. Se não estiver, recuse e diga o que faltou.",
      };
    case "lembrete_acordo":
      return {
        assunto: "lembrete, falta o seu de acordo", titulo: "Falta o seu de acordo",
        frase: `O atendimento terminou em ${dataBr(l.de)} e o chamado só será encerrado com o seu de acordo.`,
        pendencia: "Se estiver tudo certo, dê o de acordo para encerrar. Se não estiver, recuse e diga o que faltou.",
      };
    case "acordo_dado":
      return { assunto: "de acordo dado, chamado encerrado", titulo: "O chamado foi encerrado", frase: "deu o de acordo e encerrou o chamado" };
    case "acordo_recusado":
      return {
        assunto: "conclusão recusada", titulo: "A conclusão foi recusada", frase: "recusou a conclusão",
        pendencia: "O chamado voltou para atendimento.", rotuloDoTexto: "Motivo",
      };
    case "prazo_proximo":
      return {
        assunto: "prazo chegando", titulo: "O prazo do chamado está chegando",
        frase: `O prazo termina em ${dataBr(l.para)}.`,
        pendencia: papel === "gestor_setor" ? SEM_RESPONSAVEL : "Atualize o chamado ou conclua o atendimento até o prazo.",
      };
    case "avaliar":
      return {
        assunto: "como foi o atendimento?", titulo: "Como foi o atendimento?",
        frase: "O chamado foi resolvido. Conte como foi: toque na nota abaixo, leva 10 segundos.",
      };
    case "lembrete_avaliar":
      return {
        assunto: "falta a sua avaliação", titulo: "Falta a sua avaliação",
        frase: `O chamado fecha em ${dataBr(l.para)} sem a sua nota. Toque na nota abaixo, leva 10 segundos.`,
      };
    case "prazo_vencido":
      return {
        assunto: "prazo vencido", titulo: "O prazo do chamado venceu",
        frase: `O prazo terminou em ${dataBr(l.para)}.`,
        pendencia: papel === "gestor_setor" ? SEM_RESPONSAVEL : "Atualize o chamado ou conclua o atendimento.",
      };
    default:
      return { assunto: "chamado atualizado", titulo: "O chamado foi atualizado", frase: "atualizou o chamado" };
  }
}

/**
 * Um ícone por passo (LUIZ, 30/11/2026), para a pessoa reconhecer o assunto
 * antes de abrir. Só emojis que já nascem coloridos: os que dependem de um
 * caractere extra (como o lápis e a engrenagem) saem em preto e branco em
 * alguns programas de e-mail.
 */
const ICONE_DA_ACAO: Record<EventoDaAcao, string> = {
  criada: "🆕", entrou: "👤", saiu: "👋", copia: "👀", editada: "📝", comentario: "💬", status: "📋",
  pedido_conclusao: "🔔", pedido_prazo: "📅", pedido_reatribuicao: "🔀",
  conclusao_aprovada: "👍", conclusao_reprovada: "🔁",
  prazo_aprovado: "👍", prazo_reprovado: "🚫",
  reatribuicao_aprovada: "👍", reatribuicao_reprovada: "🚫",
  concluida: "✅", reaberta: "🔓", cancelada: "❌", prazo_proximo: "⏳", prazo_hoje: "⏰",
};
const ICONE_DO_CHAMADO: Record<EventoDoChamado, string> = {
  aberto: "🆕", confirmacao: "📨", responsavel: "👤", status: "📋", classificacao: "📝", comentario: "💬",
  aguardando_acordo: "🤝", lembrete_acordo: "🔔", acordo_dado: "✅", acordo_recusado: "🔁",
  prazo_proximo: "⏳", prazo_vencido: "🚨", avaliar: "⭐", lembrete_avaliar: "🔔",
};
/** na mudança de status, o ícone é o do status novo */
const ICONE_DO_STATUS: Record<"acao" | "chamado", Record<string, string>> = {
  acao: { open: "📂", in_progress: "🚧", blocked: "⛔", done: "✅", cancelled: "❌" },
  chamado: { open: "📂", in_progress: "🔧", waiting: "⌛", resolved: "✅", closed: "🔒", cancelled: "❌" },
};
const ICONE_DE_VARIAS = "📋";

function iconeDe(l: LinhaDoAviso, tipo: "acao" | "chamado", papel: PapelNoAviso): string {
  if (l.evento === "status") return ICONE_DO_STATUS[tipo][l.para ?? ""] ?? "📋";
  if (tipo === "acao") {
    // para os outros responsáveis, a prorrogação aprovada é um prazo novo
    if (l.evento === "prazo_aprovado" && !l.voce) return "📅";
    return ICONE_DA_ACAO[l.evento as EventoDaAcao] ?? ICONE_DE_VARIAS;
  }
  if (l.evento === "responsavel" && !l.para) return l.voce ? "👋" : "❗";
  if (l.evento === "responsavel" && papel === "ex_responsavel") return "👋";
  if (l.evento === "classificacao" && papel === "gestor_setor") return "📥";
  return ICONE_DO_CHAMADO[l.evento as EventoDoChamado] ?? ICONE_DE_VARIAS;
}

const PORQUE: Record<"acao" | "chamado", Partial<Record<PapelNoAviso, string>>> = {
  acao: {
    responsavel: "você é responsável por esta ação",
    solicitante: "você é o solicitante desta ação",
    copia: "você está em cópia nesta ação",
    criador: "você criou esta ação",
    ex_responsavel: "você era responsável por esta ação",
  },
  chamado: {
    responsavel: "você é o responsável por este chamado",
    solicitante: "você abriu este chamado",
    ex_responsavel: "você era o responsável por este chamado",
    gestor_setor: "você é gestor de chamados deste setor, e o chamado está sem responsável",
  },
};

// ---------------------------------------------------------------------------
// HTML: tabelas e estilo na própria tag, que é o que o Outlook entende
// ---------------------------------------------------------------------------

function quadroDePendencia(texto: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px"><tr>
<td bgcolor="${COR.alerta}" style="background:${COR.alerta};border-left:4px solid ${COR.alertaBorda};padding:10px 14px;${FONTE};font-size:14px;color:${COR.texto}"><strong>Depende de você.</strong> ${esc(texto)}</td>
</tr></table>`;
}

function camposEmHtml(campos: CampoMudado[]): string {
  return campos.map((c) => {
    const de = valorDoCampo(c.campo, c.de);
    const para = valorDoCampo(c.campo, c.para);
    // texto longo: só o novo, porque antes e depois lado a lado ninguém compara
    const mudanca = c.campo === "descricao" || c.campo === "contexto"
      ? esc(cortar(para, 600))
      : `<span style="color:${COR.suave}">${esc(de)}</span> &rarr; <strong>${esc(para)}</strong>`;
    return `<div style="margin-top:4px">${esc(NOME_DO_CAMPO[c.campo])}: ${mudanca}</div>`;
  }).join("");
}

/** "2 anexos: foto.png e laudo.pdf. Abra a ação para ver." O arquivo não vai no e-mail. */
function rotuloDosAnexos(nomes: string[]): string {
  const n = nomes.length;
  return `${n === 1 ? "1 anexo" : `${n} anexos`}: ${listar(nomes.map((x) => cortar(x, 80)))}. Abra a ação para ver.`;
}

function linhaEmHtml(l: LinhaDoAviso, d: Dizeres, icone: string): string {
  const quemFez = l.ator ? `<strong>${esc(nomeProprio(l.ator))}</strong> ` : "";
  const parte = l.parte ? `<span style="color:${COR.suave}">${esc(l.parte)}</span> &nbsp;` : "";
  const ponto = /[.!?]$/.test(d.frase) || (l.evento === "comentario" && l.texto) || l.campos?.length ? "" : ".";
  const dois = (l.evento === "comentario" && l.texto) || l.campos?.length ? ":" : "";
  const texto = l.texto && l.evento !== "prazo_hoje"
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:8px"><tr><td bgcolor="${COR.citacao}" style="background:${COR.citacao};border-left:3px solid ${COR.borda};padding:10px 14px;${FONTE};font-size:14px;color:${COR.texto}">${
        d.rotuloDoTexto ? `<strong>${esc(d.rotuloDoTexto)}:</strong> ` : ""
      }${esc(cortar(l.texto.trim(), MAX_COMENTARIO)).replace(/\r?\n/g, "<br>")}</td></tr></table>`
    : "";
  const anexos = l.anexos?.length
    ? `<div style="margin-top:6px;font-size:13px;color:${COR.texto}">&#128206;&nbsp; ${esc(rotuloDosAnexos(l.anexos))}</div>`
    : "";
  const quando = `<div style="margin-top:4px;font-size:12px;color:${COR.suave}">${esc(dataBr(l.quando))}</div>`;
  return `<tr><td style="padding:10px 0;border-top:1px solid ${COR.borda};${FONTE};font-size:14px;line-height:1.5;color:${COR.texto}">${icone}&nbsp; ${parte}${quemFez}${esc(d.frase)}${dois}${ponto}${
    l.campos?.length ? camposEmHtml(l.campos) : ""
  }${texto}${anexos}${quando}</td></tr>`;
}

function situacaoDoItem(a: AvisoDeItem): string {
  if (a.item.aguardandoAcordo) return "Aguardando de acordo";
  return rotuloDeStatus(a.tipo, a.item.status);
}

function camposDoItem(a: AvisoDeItem): [string, string, boolean?][] {
  const { item, tipo } = a;
  const campos: [string, string, boolean?][] = [];
  if (tipo === "chamado" && item.setor) campos.push(["Setor", [item.setor, item.categoria].filter(Boolean).join(", ")]);
  campos.push([
    tipo === "acao" && item.responsaveis.length > 1 ? "Responsáveis" : "Responsável",
    item.responsaveis.length ? listar(item.responsaveis.map(nomeProprio)) : "Ainda sem responsável",
  ]);
  campos.push(["Solicitante", item.solicitante ? nomeProprio(item.solicitante) : "Não informado"]);
  campos.push(["Prazo", item.vencido ? `${dataBr(item.prazo)} (vencido)` : dataBr(item.prazo), item.vencido]);
  if (item.prioridade) campos.push(["Prioridade", rotuloDePrioridade(item.prioridade)]);
  campos.push(["Situação", situacaoDoItem(a)]);
  return campos;
}

/**
 * A escala de 0 a 10 no próprio e-mail (LUIZ, 11/12/2026): cada nota é um link
 * que abre a avaliação com a nota já marcada. A pessoa confirma na tela, de
 * propósito: o antivírus do e-mail corporativo abre os links sozinho, e um link
 * que gravasse a nota avaliaria o chamado por ela.
 */
function escalaDaAvaliacao(url: string): string {
  const nota = (n: number) =>
    `<td style="padding:0 2px 0 0"><a href="${esc(`${url}&nota=${n}`)}" style="display:block;width:26px;line-height:30px;text-align:center;border:1px solid ${COR.borda};border-radius:6px;${FONTE};font-size:14px;font-weight:bold;color:${COR.texto};text-decoration:none">${n}</a></td>`;
  return `<p style="margin:16px 0 8px;font-size:14px;color:${COR.texto}"><strong>De 0 a 10, o quanto você recomendaria o atendimento?</strong></p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${Array.from({ length: 11 }, (_, n) => nota(n)).join("")}</tr></table>
<p style="margin:6px 0 0;font-size:12px;color:${COR.suave}">0 = nada provável &nbsp;&middot;&nbsp; 10 = muito provável</p>`;
}

/** O e-mail de uma ação ou de um chamado, com tudo o que mudou na janela de 5 minutos. */
export function montarAvisoDeItem(a: AvisoDeItem, appUrl: string): EmailPronto {
  const ehAcao = a.tipo === "acao";
  const nomeDoItem = ehAcao ? "Ação" : "Chamado";
  const dizer = (l: LinhaDoAviso) => (ehAcao ? dizeresDaAcao(l, a.papel) : dizeresDoChamado(l, a.papel, a.item));

  const linhas = [...a.linhas].sort((x, y) => x.quando.localeCompare(y.quando));
  const principal = [...linhas].sort((x, y) => (PESO[x.evento] ?? 9) - (PESO[y.evento] ?? 9))[0];
  const d0 = dizer(principal);
  const varias = linhas.length > 1;
  const pesa = (PESO[principal.evento] ?? 9) < 9;
  const extras = linhas.length - 1;
  const eMais = `e mais ${extras} ${extras === 1 ? "atualização" : "atualizações"}`;
  const icone = varias && !pesa ? ICONE_DE_VARIAS : iconeDe(principal, a.tipo, a.papel);

  const assunto = umaLinha(
    !varias ? `${icone} ${nomeDoItem} ${a.item.numero}: ${d0.assunto}`
      : pesa ? `${icone} ${nomeDoItem} ${a.item.numero}: ${d0.assunto} (${eMais})`
      : `${icone} ${nomeDoItem} ${a.item.numero}: ${linhas.length} atualizações`,
  );
  const titulo = varias && !pesa
    ? `${linhas.length} atualizações ${ehAcao ? "nesta ação" : "neste chamado"}`
    : d0.titulo;

  // uma pendência só, a da linha mais importante que tenha uma
  const pendencia = d0.pendencia ?? linhas.map(dizer).find((d) => d.pendencia)?.pendencia;

  // o pedido de avaliação leva à avaliação, não à ficha do chamado
  const avaliacao = !ehAcao && (principal.evento === "avaliar" || principal.evento === "lembrete_avaliar");
  const url = ehAcao ? `${appUrl}/acoes?demanda=${a.item.id}`
    : avaliacao ? `${appUrl}/chamados?avaliar=${a.item.id}`
    : `${appUrl}/chamados?chamado=${a.item.id}`;
  const rotuloDoBotao = ehAcao ? "Abrir a ação" : avaliacao ? "Avaliar o atendimento" : "Abrir o chamado";
  const tituloDoItem = cortar(a.item.titulo.trim(), 400);
  // na avaliação, prazo e prioridade não dizem nada: fica quem atendeu e onde
  const campos = avaliacao
    ? camposDoItem(a).filter(([r]) => r !== "Prazo" && r !== "Prioridade" && r !== "Solicitante")
    : camposDoItem(a);

  const corpo = `<p style="margin:0 0 14px;font-size:19px;line-height:1.35;font-weight:bold;color:${COR.texto}">${icone}&nbsp; ${esc(titulo)}</p>
${pendencia ? quadroDePendencia(pendencia) : ""}
<p style="margin:0 0 2px;font-size:13px;color:${COR.suave}">${nomeDoItem} ${esc(a.item.numero)}</p>
<p style="margin:0 0 4px;font-size:15px;font-weight:bold">${esc(tituloDoItem).replace(/\r?\n/g, "<br>")}</p>
${avaliacao
    ? `<p style="margin:12px 0 0;font-size:14px;line-height:1.5;color:${COR.texto}">${esc(d0.frase)}</p>${escalaDaAvaliacao(url)}`
    : `${tituloDeSecao(varias ? "O que mudou" : "Detalhe")}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${linhas.map((l) => linhaEmHtml(l, dizer(l), iconeDe(l, a.tipo, a.papel))).join("")}</table>`}
${tituloDeSecao(avaliacao ? "O chamado" : "Como está agora")}
<table role="presentation" cellpadding="0" cellspacing="0" border="0">${campos.map(([r, v, perigo]) =>
    `<tr><td valign="top" style="padding:3px 16px 3px 0;${FONTE};font-size:14px;color:${COR.suave};white-space:nowrap">${esc(r)}</td><td style="padding:3px 0;${FONTE};font-size:14px;color:${perigo ? COR.perigo : COR.texto}"><strong>${esc(v)}</strong></td></tr>`).join("")}</table>
${botao(url, rotuloDoBotao)}`;

  const porque = PORQUE[a.tipo][a.papel] ?? "você participa deste item";
  const comentar = ehAcao ? "abra a ação e comente por lá" : "abra o chamado e comente por lá";
  const rodape = `Você recebeu este e-mail porque ${esc(porque)}.<br>E-mail automático: as respostas não são lidas. Para responder, ${comentar}.`;

  const texto = [
    `${icone} ${titulo}`, "",
    ...(pendencia ? [`Depende de você. ${pendencia}`, ""] : []),
    `${nomeDoItem} ${a.item.numero}`, tituloDoItem, "",
    ...(avaliacao ? [d0.frase, "De 0 a 10, o quanto você recomendaria o atendimento?", ""] : [varias ? "O que mudou:" : "Detalhe:"]),
    ...(avaliacao ? [] : linhas).flatMap((l) => {
      const d = dizer(l);
      return [
        `${iconeDe(l, a.tipo, a.papel)} ${l.parte ? `${l.parte} ` : ""}${l.ator ? `${nomeProprio(l.ator)} ` : ""}${d.frase} (${dataBr(l.quando)})`,
        ...(l.campos ?? []).map((c) => `  ${NOME_DO_CAMPO[c.campo]}: ${c.campo === "descricao" || c.campo === "contexto"
          ? cortar(valorDoCampo(c.campo, c.para), 600)
          : `${valorDoCampo(c.campo, c.de)} -> ${valorDoCampo(c.campo, c.para)}`}`),
        ...(l.texto && l.evento !== "prazo_hoje"
          ? [`  ${d.rotuloDoTexto ? `${d.rotuloDoTexto}: ` : ""}${cortar(l.texto.trim(), MAX_COMENTARIO)}`] : []),
        ...(l.anexos?.length ? [`  ${rotuloDosAnexos(l.anexos)}`] : []),
      ];
    }),
    "", avaliacao ? "O chamado:" : "Como está agora:", ...campos.map(([r, v]) => `${r}: ${v}`),
    "", `${rotuloDoBotao}: ${url}`,
    "", `Você recebeu este e-mail porque ${porque}.`,
    `E-mail automático: as respostas não são lidas. Para responder, ${comentar}.`,
  ].join("\n");

  return {
    assunto,
    html: moldura({ empresa: a.empresa, resumo: `${cortar(umaLinha(a.item.titulo), 110)}`, corpo, rodape }),
    texto,
  };
}

// ---------------------------------------------------------------------------
// O resumo de segunda-feira
// ---------------------------------------------------------------------------

function tabelaDoResumo(linhas: { url: string; numero: string; titulo: string; detalhe: string; perigo: boolean }[]): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${linhas.map((l) =>
    `<tr><td style="padding:10px 0;border-top:1px solid ${COR.borda};${FONTE};font-size:14px;line-height:1.45;color:${COR.texto}"><a href="${esc(l.url)}" style="color:${COR.marca};font-weight:bold;text-decoration:none">${esc(l.numero)}</a> &nbsp;${esc(cortar(umaLinha(l.titulo), 140))}<div style="margin-top:2px;font-size:12px;color:${l.perigo ? COR.perigo : COR.suave}">${esc(l.detalhe)}</div></td></tr>`).join("")}</table>`;
}

const sobra = (n: number, um: string, varios: string) =>
  (n > 0 ? `<p style="margin:8px 0 0;font-size:13px;color:${COR.suave}">E mais ${n} ${n === 1 ? um : varios}, no Manager HUB.</p>` : "");

/** Toda segunda-feira, um e-mail só por pessoa: as vencidas dela e as conclusões que esperam por ela. */
export function montarResumoSemanal(r: ResumoSemanal, appUrl: string): EmailPronto {
  const partes = [
    r.totalVencidas > 0 && `${r.totalVencidas} ${r.totalVencidas === 1 ? "ação vencida" : "ações vencidas"}`,
    r.totalAprovacoes > 0 && `${r.totalAprovacoes} ${r.totalAprovacoes === 1 ? "conclusão para aprovar" : "conclusões para aprovar"}`,
  ].filter(Boolean) as string[];
  const frase = partes.join(" e ");
  const primeiro = nomeProprio(r.nome).split(" ")[0] ?? "";
  const urlDa = (id: string) => `${appUrl}/acoes?demanda=${id}`;
  const atraso = (n: number) => `venceu há ${dias(n)}`;
  const espera = (n: number) => (n <= 0 ? "enviada hoje" : `esperando há ${dias(n)}`);

  const vencidas = r.totalVencidas > 0
    ? `${tituloDeSecao(`⏰ Vencidas (${r.totalVencidas}), das mais antigas para as mais novas`)}${tabelaDoResumo(r.vencidas.map((v) => ({
        url: urlDa(v.id), numero: v.numero, titulo: v.titulo, perigo: true,
        detalhe: `Prazo ${dataBr(v.prazo)}, ${atraso(v.dias)}`,
      })))}${sobra(r.totalVencidas - r.vencidas.length, "ação vencida", "ações vencidas")}`
    : "";
  const aprovacoes = r.totalAprovacoes > 0
    ? `${tituloDeSecao(`🔔 Conclusões para você aprovar (${r.totalAprovacoes})`)}${tabelaDoResumo(r.aprovacoes.map((v) => ({
        url: urlDa(v.id), numero: v.numero, titulo: v.titulo, perigo: false,
        detalhe: `Enviada por ${nomeProprio(v.quem)} em ${dataBr(v.desde)}, ${espera(v.dias)}`,
      })))}${sobra(r.totalAprovacoes - r.aprovacoes.length, "conclusão", "conclusões")}`
    : "";

  const corpo = `<p style="margin:0 0 8px;font-size:19px;line-height:1.35;font-weight:bold">📊&nbsp; ${primeiro ? `${esc(primeiro)}, você` : "Você"} tem ${esc(frase)}</p>
<p style="margin:0;color:${COR.suave}">Este resumo chega às segundas-feiras. Conclua a ação, peça uma prorrogação ou decida as aprovações para ela sair da lista.</p>
${vencidas}${aprovacoes}
${botao(`${appUrl}/acoes`, "Ver as minhas ações")}`;

  const texto = [
    `${primeiro ? `${primeiro}, você` : "Você"} tem ${frase}`, "",
    ...(r.totalVencidas > 0 ? [`Vencidas (${r.totalVencidas}):`,
      ...r.vencidas.map((v) => `- ${v.numero} ${cortar(umaLinha(v.titulo), 140)} (prazo ${dataBr(v.prazo)}, ${atraso(v.dias)})`),
      ...(r.totalVencidas > r.vencidas.length ? [`E mais ${r.totalVencidas - r.vencidas.length}, no Manager HUB.`] : []), ""] : []),
    ...(r.totalAprovacoes > 0 ? [`Conclusões para você aprovar (${r.totalAprovacoes}):`,
      ...r.aprovacoes.map((v) => `- ${v.numero} ${cortar(umaLinha(v.titulo), 140)} (enviada por ${nomeProprio(v.quem)} em ${dataBr(v.desde)}, ${espera(v.dias)})`),
      ...(r.totalAprovacoes > r.aprovacoes.length ? [`E mais ${r.totalAprovacoes - r.aprovacoes.length}, no Manager HUB.`] : []), ""] : []),
    `Ver as minhas ações: ${appUrl}/acoes`, "",
    "E-mail automático: as respostas não são lidas.",
  ].join("\n");

  return {
    assunto: `📊 Resumo da semana: ${frase}`,
    html: moldura({
      empresa: r.empresa, resumo: `Você tem ${frase}.`, corpo,
      rodape: "Você recebeu este e-mail porque é responsável ou solicitante dessas ações.<br>E-mail automático: as respostas não são lidas.",
    }),
    texto,
  };
}

// ---------------------------------------------------------------------------
// Ações que mudaram de mãos (14/12/2026)
// ---------------------------------------------------------------------------

/** Um e-mail só para quem recebe as ações de outra pessoa, no desligamento ou pela tela. */
export function montarTransferencia(t: TransferenciaDeAcoes, appUrl: string): EmailPronto {
  const total = t.totalResponsavel + t.totalSolicitante;
  const de = nomeProprio(t.de);
  const frase = `${total} ${total === 1 ? "ação" : "ações"} de ${de}`;
  const primeiro = nomeProprio(t.nome).split(" ")[0] ?? "";
  const titulo = `${primeiro ? `${primeiro}, você` : "Você"} recebeu ${frase}`;
  const porque = t.origem === "desligamento"
    ? `Com o desligamento, as ações abertas de ${de} passaram para você.`
    : t.origem === "retorno"
      ? "O desligamento foi desfeito, e estas ações voltaram para você."
      : t.por ? `${nomeProprio(t.por)} transferiu estas ações para você.` : "Estas ações passaram para você.";
  const oQueFazer = [
    t.totalResponsavel > 0 && "Como responsável, conclua a ação ou peça prorrogação ou reatribuição.",
    t.totalSolicitante > 0 && "Como solicitante, é você quem aprova a conclusão e a prorrogação.",
  ].filter(Boolean).join(" ");
  const urlDa = (id: string) => `${appUrl}/acoes?demanda=${id}`;

  const prazo = (a: AcaoRecebida) => {
    if (!a.prazo) return "Sem prazo";
    const d = a.dias ?? 0;
    return `Prazo ${dataBr(a.prazo)}${d > 0 ? `, venceu há ${dias(d)}` : d === 0 ? ", vence hoje" : ""}`;
  };
  const detalheResp = (a: AcaoRecebida) => (a.enviada ? `${prazo(a).split(",")[0]}, conclusão já enviada, esperando a aprovação` : prazo(a));
  const detalheSol = (a: AcaoRecebida) =>
    `${prazo(a)}${a.quem ? `. Responsável: ${listar(a.quem.split(", ").map(nomeCurto))}` : ""}`;
  const linhas = (lista: AcaoRecebida[], detalhe: (a: AcaoRecebida) => string) => lista.map((a) => ({
    url: urlDa(a.id), numero: a.numero, titulo: a.titulo, detalhe: detalhe(a), perigo: !a.enviada && (a.dias ?? 0) > 0,
  }));

  const corpo = `<p style="margin:0 0 8px;font-size:19px;line-height:1.35;font-weight:bold">🔁&nbsp; ${esc(titulo)}</p>
<p style="margin:0;color:${COR.suave}">${esc(porque)} ${esc(oQueFazer)}</p>
${t.motivo ? `<p style="margin:12px 0 0;padding:10px 14px;background:${COR.citacao};border-left:3px solid ${COR.borda};font-size:14px">${esc(t.motivo)}</p>` : ""}
${t.totalResponsavel > 0 ? `${tituloDeSecao(`Como responsável (${t.totalResponsavel})`)}${tabelaDoResumo(linhas(t.responsavel, detalheResp))}${sobra(t.totalResponsavel - t.responsavel.length, "ação", "ações")}` : ""}
${t.totalSolicitante > 0 ? `${tituloDeSecao(`Como solicitante (${t.totalSolicitante})`)}${tabelaDoResumo(linhas(t.solicitante, detalheSol))}${sobra(t.totalSolicitante - t.solicitante.length, "ação", "ações")}` : ""}
${botao(`${appUrl}/acoes`, "Ver as minhas ações")}`;

  const emTexto = (tituloDaLista: string, n: number, lista: AcaoRecebida[], detalhe: (a: AcaoRecebida) => string) => (n > 0 ? [
    `${tituloDaLista} (${n}):`,
    ...lista.map((a) => `- ${a.numero} ${cortar(umaLinha(a.titulo), 140)} (${detalhe(a)})`),
    ...(n > lista.length ? [`E mais ${n - lista.length}, no Manager HUB.`] : []), "",
  ] : []);
  const texto = [
    titulo, "", `${porque} ${oQueFazer}`, "", ...(t.motivo ? [t.motivo, ""] : []),
    ...emTexto("Como responsável", t.totalResponsavel, t.responsavel, detalheResp),
    ...emTexto("Como solicitante", t.totalSolicitante, t.solicitante, detalheSol),
    `Ver as minhas ações: ${appUrl}/acoes`, "", "E-mail automático: as respostas não são lidas.",
  ].join("\n");

  return {
    assunto: `🔁 Você recebeu ${total} ${total === 1 ? "ação" : "ações"} de ${nomeCurto(t.de)}`,
    html: moldura({
      empresa: t.empresa, resumo: porque, corpo,
      rodape: "Você recebeu este e-mail porque estas ações passaram para você.<br>E-mail automático: as respostas não são lidas.",
    }),
    texto,
  };
}
