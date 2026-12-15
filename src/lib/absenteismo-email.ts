import { createServiceClient } from "@/lib/supabase/admin";
import { appUrl as origemDoApp } from "@/lib/app-url";
import { getPlatformResend } from "@/lib/platform-integrations";
import { sendMailBatch } from "@/lib/mailer";
import { COR, FONTE, botao, escHtml, moldura, tituloDeSecao } from "@/lib/email-moldura";
import { faixaDaAusencia } from "@/lib/absenteismo-horas";
import { rotuloDoTipo } from "@/lib/ausentes";
import { isValidCpf } from "@/lib/cpf";

/**
 * O comunicado de absenteísmo.
 *
 * ESTE ARQUIVO NÃO TEM "use server", e isso é deliberado, pelo mesmo motivo que
 * `src/lib/invites.ts` documenta: exportar estas funções de um arquivo
 * `"use server"` as publicaria como endpoint chamável por qualquer usuário
 * logado, e esta abre service client, aceita um id qualquer e manda e-mail para
 * terceiros. Aqui ela é função interna de servidor, alcançável só por quem já
 * passou pelas actions de `src/lib/actions/absenteismos.ts`.
 *
 * O QUE O E-MAIL NUNCA LEVA: CID, descrição do CID, nome ou registro do
 * profissional, hospital, data de emissão, o anexo, CPF, salário. E-mail sai da
 * empresa (portaria, contabilidade, terceirizada), fica em caixa postal alheia e
 * é encaminhado sem controle: é o pior lugar possível para dado de saúde.
 *
 * Para que isso seja impossível e não apenas evitado, a montagem do HTML lê
 * SOMENTE de `absenteismo_lancamentos` e nunca recebe o registro de
 * `absenteismo_atestados` como parâmetro. O alerta de INSS chega como um número
 * (a soma de dias): a RPC olha a categoria do CID por dentro e não a devolve
 * para cá.
 */

/**
 * `direto`: lançado já com o motivo e enviado ao DP de uma vez, sem o aviso de
 * abertura antes (LUIZ, 11/11/2026). Quem decide é o próprio envio: um
 * "confirmado" sem aviso de abertura registrado vira `direto`.
 *
 * `cancelado`: o lançamento em aberto foi cancelado (a pessoa chegou depois
 * das primeiras horas) e o DP precisa desconsiderar o comunicado anterior
 * (LUIZ, 12/11/2026). Só sai quando um comunicado já tinha saído.
 *
 * `cancelado_aprovado`: o administrador ou o proprietário cancelou um
 * lançamento que o DP já tinha aprovado (LUIZ, 03/12/2026). Vai a quem recebeu
 * o comunicado, pede para desconsiderar e leva o motivo do cancelamento.
 *
 * `continua`: o lançamento em aberto ganhou mais um dia sem comparecer ("Continua
 * ausente", LUIZ, 17/11/2026). Os dias se acumulam no mesmo lançamento.
 *
 * `encerrada`: a falta (LUIZ, 17/11/2026) ou o afastamento (LUIZ, 14/12/2026)
 * lançados sem data de término ganharam o último dia, pela ficha ou pelo
 * desligamento do colaborador. No afastamento a data pode ser futura.
 */
export type EventoComunicado = "aberto" | "confirmado" | "aprovado" | "reprovado" | "reenvio" | "direto" | "cancelado" | "cancelado_aprovado" | "continua" | "encerrada";

/** o término do que segue sem data (o mesmo SEM_RETORNO de constants.ts) */
const SEM_TERMINO = "9999-12-31";

export type ResultadoComunicado = {
  status: "sent" | "failed" | "skipped";
  destinatarios: number;
  error?: string;
};

/** dd/mm/aaaa a partir de "aaaa-mm-dd", sem passar por Date (fuso não interessa aqui). */
function dataBr(iso: string | null): string {
  if (!iso) return "";
  const [a, m, d] = iso.slice(0, 10).split("-");
  return d && m && a ? `${d}/${m}/${a}` : iso;
}

type Linha = {
  id: string;
  tenant_id: string;
  status: string;
  occurred_on: string;
  hours_start: string | null;
  hours_end: string | null;
  /** trabalhou parte do dia, com ou sem horário ainda */
  partial_day: boolean | null;
  /** primeiro dia do atestado: integral, trabalhou (o dia todo) ou parcial (horas) */
  primeiro_dia: string | null;
  /** primeiro dia inteiro de ausência, calculado no banco */
  ausencia_inicio: string | null;
  /** "O que se sabe até agora", escrito ao lançar sem o motivo */
  reason_note: string | null;
  /** "Observação", escrita ao informar o motivo (Efetivar ou lançar já com ele) */
  note: string | null;
  snap_type_name: string | null;
  start_date: string | null;
  end_date: string | null;
  snap_full_name: string | null;
  snap_employee_code: string | null;
  snap_department_name: string | null;
  snap_subdepartment_name: string | null;
  snap_position_name: string | null;
  snap_manager_name: string | null;
  snap_unit_id: string | null;
  snap_unit_name: string | null;
  created_by: string;
  decision_note: string | null;
  cancel_note: string | null;
  user_id: string;
  /** comportamento do motivo (atestado, falta...); nulo antes do Efetivar */
  snap_kind: string | null;
  /** médico | odontológico (atestado) ou médico | perícia INSS (afastamento): o tipo do documento, nada do conteúdo */
  certificate_kind: string | null;
  work_accident: boolean | null;
  /** abonada ou compensada: registrada, sem peso na remuneração variável */
  waived?: boolean | null;
  /** abono ou compensação no banco de horas (LUIZ, 27/11/2026) */
  tratamento?: string | null;
  /** último dia sem comparecer registrado pelo "Continua ausente"; nulo = só occurred_on */
  ausente_ate: string | null;
  /** falta ou afastamento sem data de término (end_date SEM_TERMINO enquanto segue) */
  falta_continua?: boolean | null;
  /** afastamento sem término: o dia de conferir de novo no INSS */
  rever_em?: string | null;
  /** o término veio do desligamento do colaborador */
  falta_encerrada_no_desligamento?: boolean | null;
};

/** Os dias sem comparecer do lançamento em aberto, quando passam de um. */
function diasSemComparecer(l: Linha): { texto: string; dias: number } | null {
  if (!l.ausente_ate || l.ausente_ate <= l.occurred_on) return null;
  const dias = diasEntre(l.occurred_on, l.ausente_ate);
  return { texto: `${dataBr(l.occurred_on)} a ${dataBr(l.ausente_ate)} (${dias} dias)`, dias };
}

/** O dia seguinte a uma data ISO, em dd/mm/aaaa (o retorno previsto). */
function diaSeguinte(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return dataBr(d.toISOString());
}

/** "09:00 às 11:00" (ou "... do dia seguinte"), vazio quando o lançamento não é de horas. */
function faixaDeHoras(l: Linha): string {
  if (!l.hours_start || !l.partial_day) return "";
  return faixaDaAusencia(l.hours_start, l.hours_end);
}

/** Dias corridos entre duas datas ISO, contando as duas pontas. */
function diasEntre(inicio: string, fim: string): number {
  return Math.round((Date.parse(fim) - Date.parse(inicio)) / 86400000) + 1;
}

function assunto(evento: EventoComunicado, l: Linha): string {
  const quem = l.snap_full_name ?? "Colaborador";
  const dia = dataBr(l.occurred_on);
  if (evento === "cancelado") return `Desconsiderar o comunicado: ${quem} em ${dia}`;
  if (evento === "cancelado_aprovado") return `Absenteísmo cancelado, desconsiderar: ${quem} em ${dia}`;
  if (evento === "aprovado") return `Absenteísmo aprovado: ${quem} em ${dia}`;
  if (evento === "reprovado") return `Absenteísmo reprovado: ${quem} em ${dia}`;
  if (evento === "confirmado") return `Motivo confirmado: ${quem} em ${dia}`;
  if (evento === "encerrada") {
    return l.snap_kind === "afastamento"
      ? `Término do afastamento: ${quem}, último dia ${dataBr(l.end_date)}`
      : `Faltas encerradas: ${quem}, último dia ${dataBr(l.end_date)}`;
  }
  if (evento === "continua") {
    const s = diasSemComparecer(l);
    return `Continua ausente: ${quem} em ${dataBr(l.ausente_ate ?? l.occurred_on)}${s ? ` (${s.dias}º dia)` : ""}`;
  }
  // Quem saiu duas horas não "não compareceu". O assunto é o que o DP lê na
  // caixa de entrada antes de abrir, então a diferença precisa estar ali.
  const horas = faixaDeHoras(l);
  const parcial = Boolean(l.partial_day);
  if (evento === "direto") {
    const motivo = l.snap_type_name ? ` (${l.snap_type_name})` : "";
    return parcial
      ? `Ausência parcial lançada: ${quem} em ${dia}${horas ? `, ${horas}` : ""}${motivo}`
      : `Ausência lançada: ${quem} em ${dia}${motivo}`;
  }
  // parcial: o horário entra no assunto só quando já foi informado (LUIZ, 12/11/2026)
  if (parcial) return `Ausência parcial: ${quem} em ${dia}${horas ? `, ${horas}` : ""}`;
  return `Não comparecimento: ${quem} em ${dia}`;
}

/** Um ícone por situação, no assunto e no título (o mesmo critério das ações: só emoji que já nasce colorido). */
function icone(evento: EventoComunicado, l: Linha): string {
  switch (evento) {
    case "aberto": return l.partial_day ? "🕐" : "❗";
    case "continua": return "📅";
    case "confirmado": case "direto": return "📝";
    case "aprovado": return "✅";
    case "reprovado": return "❌";
    case "cancelado": case "cancelado_aprovado": return "🔕";
    case "encerrada": return "🔚";
    default: return "📋";
  }
}

function titulo(evento: EventoComunicado, l: Linha): string {
  const parcial = Boolean(l.partial_day);
  switch (evento) {
    case "aberto": return parcial ? "Ausência parcial" : "Não comparecimento";
    case "continua": return "Continua ausente";
    case "confirmado": return "Motivo confirmado";
    case "direto": return parcial ? "Ausência parcial lançada" : "Ausência lançada";
    case "aprovado": return "Absenteísmo aprovado";
    case "reprovado": return "Absenteísmo reprovado";
    case "cancelado": return "Desconsiderar o comunicado";
    case "cancelado_aprovado": return "Absenteísmo cancelado";
    case "encerrada": return l.snap_kind === "afastamento" ? "Término do afastamento" : "Faltas encerradas";
    default: return "Absenteísmo";
  }
}

/** A etiqueta de em que pé o lançamento está: a única cor do e-mail além da marca. */
function etiqueta(evento: EventoComunicado, l: Linha): { texto: string; fundo: string; cor: string } {
  if (evento === "aberto" || evento === "continua") return { texto: "Aguardando o gestor", fundo: "#fff1cc", cor: "#7a5200" };
  if (evento === "confirmado" || evento === "direto") return { texto: "Aguardando o DP", fundo: "#e6f1fb", cor: "#0c447c" };
  if (evento === "aprovado") return { texto: "Aprovado", fundo: "#e3f4e8", cor: "#1d6b35" };
  if (evento === "reprovado") return { texto: "Reprovado", fundo: "#fcebeb", cor: "#a32d2d" };
  if (evento === "encerrada") return { texto: l.snap_kind === "afastamento" ? "Término informado" : "Encerrada", fundo: "#f1f0f5", cor: COR.suave };
  return { texto: "Cancelado", fundo: "#f1f0f5", cor: COR.suave };
}

/** O "Quando" do destaque: o período, quando já existe; senão o dia (e as horas, ou os dias sem comparecer). */
function quando(evento: EventoComunicado, l: Linha, comMotivo: boolean): { principal: string; detalhe: string } {
  const parcial = Boolean(l.partial_day);
  if (comMotivo && !parcial && l.start_date && l.end_date) {
    if (l.end_date === SEM_TERMINO) return { principal: `Desde ${dataBr(l.start_date)}`, detalhe: "sem data de término" };
    // primeiro dia trabalhado: o período é o do documento, e a ausência que vale vai nos detalhes
    if (l.primeiro_dia === "trabalhou" || l.primeiro_dia === "parcial") {
      return { principal: `${dataBr(l.start_date)} a ${dataBr(l.end_date)}`, detalhe: "período do atestado" };
    }
    const dias = diasEntre(l.ausencia_inicio ?? l.start_date, l.end_date);
    return {
      principal: l.start_date === l.end_date ? dataBr(l.start_date) : `${dataBr(l.start_date)} a ${dataBr(l.end_date)}`,
      detalhe: `${dias} dia${dias === 1 ? "" : "s"}`,
    };
  }
  const sem = evento === "aberto" || evento === "continua" ? diasSemComparecer(l) : null;
  if (sem) return { principal: `${dataBr(l.occurred_on)} a ${dataBr(l.ausente_ate)}`, detalhe: `${sem.dias} dias sem comparecer` };
  const horas = faixaDeHoras(l);
  return { principal: dataBr(l.occurred_on), detalhe: horas ? `das ${horas}` : parcial ? "horário a confirmar" : "" };
}

/**
 * O CPF nunca sai por e-mail, nem quando vem colado de uma declaração. Sem a
 * pontuação, só conta como CPF se os dígitos verificadores baterem: celular com
 * DDD também tem 11 dígitos.
 */
const semCpf = (texto: string) => texto.replace(/(?<!\d)\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)/g, (n) =>
  /\D/.test(n) || isValidCpf(n) ? "[CPF omitido]" : n);

/**
 * O que o gestor escreveu, inteiro, em todo e-mail da etapa de aviso. São dois
 * campos: "O que se sabe até agora", do lançamento sem motivo (LUIZ,
 * 09/12/2026), e a "Observação" de quem informa o motivo, no Efetivar ou no
 * lançamento já com ele (LUIZ, 13/12/2026). Com os dois preenchidos, saem em
 * separado, com o mesmo rótulo da ficha para o do lançamento. A observação de
 * um rascunho não sai: só depois do envio ao DP.
 *
 * Sem texto nenhum, o bloco aparece dizendo isso (LUIZ, 14/12/2026): quando ele
 * sumia, quem recebia não sabia se faltou escrever ou se o e-mail falhou.
 */
function observacoesDoGestor(evento: EventoComunicado, l: Linha): { rotulo: string; texto: string; vazia?: boolean }[] {
  const comMotivo = evento === "confirmado" || evento === "direto";
  if (!comMotivo && evento !== "aberto" && evento !== "continua") return [];
  const doLancamento = semCpf(l.reason_note?.trim() ?? "");
  const doMotivo = comMotivo ? semCpf(l.note?.trim() ?? "") : "";
  if (!doMotivo || doMotivo === doLancamento) {
    return [doLancamento
      ? { rotulo: "Observação do gestor", texto: doLancamento }
      : { rotulo: "Observação do gestor", texto: "O gestor não incluiu uma observação.", vazia: true }];
  }
  return [
    { rotulo: "Observação do gestor", texto: doMotivo },
    ...(doLancamento ? [{ rotulo: "O que se sabia no lançamento", texto: doLancamento }] : []),
  ];
}

/**
 * Monta o comunicado (LUIZ, 08/12/2026): a moldura dos e-mails de ações e
 * chamados, o destaque com quem, quando e motivo, a observação do gestor
 * inteira, os dados do cadastro embaixo e o próximo passo em letra pequena.
 * Cada destinatário recebe o seu (envio em lote, um e-mail por pessoa).
 *
 * `inssDias`: a soma de dias de atestado quando passou de 15; nulo quando não passou.
 */
function montar(
  evento: EventoComunicado, l: Linha, empresa: string, autor: string, appUrl: string,
  o: { quemCancelou?: string; inssDias?: number | null; respostaVaiParaQuemLancou: boolean },
): { html: string; texto: string } {
  const parcial = Boolean(l.partial_day);
  // em aberto, continua ou cancelado em aberto: nunca houve motivo nem período informado
  const comMotivo = evento !== "aberto" && evento !== "cancelado" && evento !== "continua";

  // ---- destaque
  const q = quando(evento, l, comMotivo);
  const motivo = comMotivo
    ? { principal: l.snap_type_name ?? "-", detalhe: "" }
    : evento === "cancelado"
      ? { principal: "Não informado", detalhe: "" }
      : { principal: "A confirmar", detalhe: "pelo gestor" };
  const destaque: { rotulo: string; principal: string; detalhe: string }[] = [
    { rotulo: "Quem", principal: l.snap_full_name ?? "-", detalhe: l.snap_employee_code ? `Matrícula ${l.snap_employee_code}` : "" },
    { rotulo: "Quando", ...q },
    { rotulo: "Motivo", ...motivo },
  ];

  // ---- detalhes do lançamento (o que o DP precisa para agir)
  const detalhes: [string, string][] = [];
  if (comMotivo) {
    // abono de parte dos dias (LUIZ, 26/11/2026): sem isso a falta abonada
    // chegaria como "Falta sem justificativa" pura
    if (l.waived) {
      detalhes.push(l.tratamento === "compensacao"
        ? ["Compensação", "Sim, no banco de horas: não desconta na folha e as horas viram débito"]
        : ["Falta abonada", "Sim, abonada pela empresa"]);
    }
    if (l.start_date && l.end_date) {
      const primeiro = l.primeiro_dia === "trabalhou" || l.primeiro_dia === "parcial" ? l.primeiro_dia : null;
      if (evento === "encerrada" && l.end_date !== SEM_TERMINO) {
        const dias = diasEntre(l.ausencia_inicio ?? l.start_date, l.end_date);
        detalhes.push([l.snap_kind === "afastamento" ? "Dias de afastamento" : "Dias de falta", `${dias} dia${dias === 1 ? "" : "s"}`]);
      }
      // Primeiro dia trabalhado (LUIZ, 12/11/2026): o período é o do documento,
      // e a ausência que vale vem aqui, para o DP não descontar a mais.
      if (primeiro && l.ausencia_inicio) {
        const dias = diasEntre(l.ausencia_inicio, l.end_date);
        const inteiros = `${dataBr(l.ausencia_inicio)} a ${dataBr(l.end_date)} (${dias} dia${dias === 1 ? "" : "s"})`;
        const faixa = l.hours_start ? `das ${faixaDaAusencia(l.hours_start, l.hours_end)}` : "horário a confirmar";
        if (primeiro === "trabalhou") {
          detalhes.push(["Primeiro dia", `Trabalhou normalmente em ${dataBr(l.start_date)} (consulta depois do expediente)`]);
          detalhes.push(["Ausência considerada", inteiros]);
        } else {
          detalhes.push(["Primeiro dia", `Trabalhou parte de ${dataBr(l.start_date)}, ausente ${faixa}`]);
          detalhes.push(["Ausência considerada", `${dataBr(l.start_date)} ${faixa} e ${inteiros}`]);
        }
      }
    }
    // O e-mail de motivo informado leva o que o DP precisa para agir (LUIZ,
    // 17/11/2026): retorno, tipo do documento, acidente de trabalho e o alerta
    // de INSS. O CID ficou de fora por decisão dele: vai para dezenas de pessoas.
    if (evento === "confirmado" || evento === "direto") {
      const doAtestado = l.snap_kind === "atestado";
      if (doAtestado && l.start_date && l.end_date && l.end_date !== SEM_TERMINO && !parcial) {
        detalhes.push(["Retorno previsto", diaSeguinte(l.end_date)]);
      }
      if (doAtestado && (l.certificate_kind === "medico" || l.certificate_kind === "odontologico")) {
        detalhes.push(["Tipo de atestado", l.certificate_kind === "medico" ? "Médico" : "Odontológico"]);
      }
      // afastamento: documento médico ou da perícia do INSS (LUIZ, 17/11/2026)
      if (l.snap_kind === "afastamento" && (l.certificate_kind === "medico" || l.certificate_kind === "pericia_inss")) {
        detalhes.push(["Tipo de documento", l.certificate_kind === "medico" ? "Médico" : "Perícia INSS"]);
      }
      // sem data de término (LUIZ, 14/12/2026): quando o DP confere de novo
      if (l.snap_kind === "afastamento" && l.end_date === SEM_TERMINO && l.rever_em) {
        detalhes.push(["Conferir no INSS em", dataBr(l.rever_em)]);
      }
      if (l.work_accident) detalhes.push(["Acidente de trabalho", "Sim"]);
    }
  }
  if (evento === "cancelado" || evento === "cancelado_aprovado") {
    detalhes.push(["Cancelado por", o.quemCancelou ?? autor]);
    if (l.cancel_note) detalhes.push(["Motivo do cancelamento", l.cancel_note]);
  }
  const alertaInss = (evento === "confirmado" || evento === "direto") && o.inssDias != null
    ? `Soma ${o.inssDias} dias de atestado. Do 16º dia em diante o pagamento é do INSS: encaminhe a perícia.`
    : "";

  // ---- cadastro carimbado no lançamento
  const cadastro: [string, string][] = [
    ["Setor", [l.snap_department_name, l.snap_subdepartment_name].filter(Boolean).join(" / ") || "-"],
    ["Função", l.snap_position_name ?? "-"],
    ["Gestor imediato", l.snap_manager_name ?? "-"],
    ["Unidade", l.snap_unit_name ?? "-"],
    ["Lançado por", autor],
  ];

  const situacao =
    evento === "cancelado"
      ? "Desconsidere o comunicado anterior sobre esta ausência: o lançamento foi cancelado, porque a ausência não se confirmou."
      : evento === "cancelado_aprovado"
      ? "Desconsidere os comunicados anteriores sobre esta ausência: o lançamento, que o DP já tinha aprovado, foi cancelado e deixa de valer como ausência registrada."
      : evento === "aberto"
      ? parcial
        ? "O colaborador trabalhou no restante do dia. Situação ainda não confirmada: o motivo será informado quando o gestor confirmar o lançamento."
        : "Situação ainda não confirmada: o motivo será informado quando o gestor confirmar o lançamento."
      : evento === "continua"
        ? "O colaborador continua sem comparecer e sem informar o motivo. Situação ainda não confirmada: o motivo será informado quando o gestor confirmar o lançamento."
      : evento === "encerrada" && l.snap_kind === "afastamento"
        ? l.falta_encerrada_no_desligamento
          ? `O afastamento, lançado sem data de término, foi encerrado no desligamento do colaborador. O último dia é ${dataBr(l.end_date)}.`
          : `O afastamento, lançado sem data de término, agora tem data: o último dia é ${dataBr(l.end_date)}.`
      : evento === "encerrada"
        ? l.falta_encerrada_no_desligamento
          ? `A falta, lançada sem data de término, foi encerrada no desligamento do colaborador. O último dia de falta é ${dataBr(l.end_date)}.`
          : `A falta, lançada sem data de término, foi encerrada pelo DP. O último dia de falta é ${dataBr(l.end_date)}.`
      : evento === "confirmado"
        ? "O gestor confirmou o motivo e enviou o lançamento para aprovação do DP."
      : evento === "direto"
        ? parcial
          ? "Ausência parcial lançada pelo gestor já com o motivo e enviada para aprovação do DP."
          : "O gestor lançou a ausência já com o motivo e enviou para aprovação do DP."
        : evento === "aprovado"
          ? "O DP aprovou o lançamento, que passa a valer como ausência registrada."
          : "O DP reprovou o lançamento, que não vale como ausência.";

  const proximoPasso =
    evento === "aberto" || evento === "continua"
      ? "o gestor confirma o motivo e o lançamento segue para o DP."
      : evento === "confirmado" || evento === "direto"
        ? "o DP confere o lançamento e aprova ou reprova."
        : "";

  const observacoes = observacoesDoGestor(evento, l);
  const notaReprovacao = evento === "reprovado" && l.decision_note?.trim() ? l.decision_note.trim() : "";

  const url = `${appUrl}/absenteismos?lancamento=${encodeURIComponent(l.id)}`;
  const ic = icone(evento, l);
  const et = etiqueta(evento, l);
  const tit = titulo(evento, l);

  // ---- HTML
  const citacao = (rotulo: string, texto: string, cor: string = COR.texto) =>
    `${tituloDeSecao(rotulo)}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${COR.citacao}" style="background:${COR.citacao};border-left:3px solid ${COR.borda};padding:10px 14px;${FONTE};font-size:14px;line-height:1.5;color:${cor}">${escHtml(texto).replace(/\r?\n/g, "<br>")}</td></tr></table>`;
  const tabela = (linhas: [string, string][]) =>
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0">${linhas.map(([r, v]) =>
      `<tr><td valign="top" style="padding:3px 16px 3px 0;${FONTE};font-size:13px;color:${COR.suave};white-space:nowrap">${escHtml(r)}</td><td style="padding:3px 0;${FONTE};font-size:13px;color:${COR.texto}"><strong>${escHtml(v)}</strong></td></tr>`).join("")}</table>`;

  const corpoHtml = `<p style="margin:0 0 6px;font-size:19px;line-height:1.35;font-weight:bold;color:${COR.texto}">${ic}&nbsp; ${escHtml(tit)} &nbsp;<span style="display:inline-block;vertical-align:middle;padding:3px 10px;border-radius:999px;background:${et.fundo};color:${et.cor};font-size:12px;font-weight:bold;line-height:1.4">${escHtml(et.texto)}</span></p>
<p style="margin:0 0 16px;font-size:14px;color:${COR.suave}">${escHtml(situacao)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate"><tr>${destaque.map((d) =>
    `<td valign="top" width="33%" bgcolor="${COR.citacao}" style="background:${COR.citacao};border-top:1px solid ${COR.borda};border-bottom:1px solid ${COR.borda};padding:12px 14px;${FONTE}"><div style="font-size:12px;color:${COR.suave}">${escHtml(d.rotulo)}</div><div style="font-size:15px;font-weight:bold;color:${COR.texto};line-height:1.35">${escHtml(d.principal)}</div>${d.detalhe ? `<div style="font-size:12px;color:${COR.suave}">${escHtml(d.detalhe)}</div>` : ""}</td>`).join("")}</tr></table>
${alertaInss ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0 0"><tr><td bgcolor="${COR.alerta}" style="background:${COR.alerta};border-left:4px solid ${COR.alertaBorda};padding:10px 14px;${FONTE};font-size:14px;color:${COR.texto}"><strong>Alerta INSS.</strong> ${escHtml(alertaInss)}</td></tr></table>` : ""}
${observacoes.map((o) => citacao(o.rotulo, o.texto, o.vazia ? COR.suave : COR.texto)).join("\n")}
${notaReprovacao ? citacao("Motivo da reprovação", notaReprovacao) : ""}
${detalhes.length ? `${tituloDeSecao("Detalhes")}${tabela(detalhes)}` : ""}
${tituloDeSecao("Cadastro no lançamento")}${tabela(cadastro)}
${proximoPasso ? `<p style="margin:20px 0 0;font-size:12px;color:${COR.suave}">Próximo passo: ${escHtml(proximoPasso)}</p>` : ""}
${botao(url, "Abrir o lançamento")}`;

  const responder = o.respostaVaiParaQuemLancou
    ? "responda a este e-mail (a resposta vai para quem lançou) ou abra o lançamento no Manager HUB"
    : "abra o lançamento no Manager HUB";
  const rodape = `Você recebeu este e-mail porque está entre os destinatários dos comunicados de absenteísmo. E-mail automático: para falar sobre o lançamento, ${responder}.<br>Dados de atestado, quando houver, ficam apenas no sistema.`;

  const html = moldura({
    empresa,
    resumo: `${l.snap_full_name ?? "Colaborador"}: ${q.principal}${q.detalhe ? `, ${q.detalhe}` : ""}. ${et.texto}.`,
    corpo: corpoHtml,
    rodape,
  });

  // ---- texto simples (ajuda a entrega e quem lê sem HTML)
  const texto = [
    `${ic} ${tit} (${et.texto})`,
    situacao, "",
    ...destaque.map((d) => `${d.rotulo}: ${d.principal}${d.detalhe ? `, ${d.detalhe}` : ""}`),
    ...(alertaInss ? ["", `Alerta INSS. ${alertaInss}`] : []),
    ...observacoes.flatMap((o) => ["", `${o.rotulo}: ${o.texto}`]),
    ...(notaReprovacao ? ["", `Motivo da reprovação: ${notaReprovacao}`] : []),
    ...(detalhes.length ? ["", "Detalhes:", ...detalhes.map(([r, v]) => `${r}: ${v}`)] : []),
    "", "Cadastro no lançamento:", ...cadastro.map(([r, v]) => `${r}: ${v}`),
    ...(proximoPasso ? ["", `Próximo passo: ${proximoPasso}`] : []),
    "", `Abrir o lançamento: ${url}`,
    "", `Você recebeu este e-mail porque está entre os destinatários dos comunicados de absenteísmo. E-mail automático: para falar sobre o lançamento, ${responder}.`,
    "Dados de atestado, quando houver, ficam apenas no sistema.",
  ].join("\n");

  return { html, texto };
}

export type LinhaDoComunicado = Linha;

/** De que etapa é o comunicado: decide quem o recebe (cada regra marca as suas). */
function etapaDoComunicado(evento: EventoComunicado): "aviso" | "decisao" | "ambas" {
  if (evento === "aprovado" || evento === "reprovado" || evento === "encerrada") return "decisao";
  if (evento === "cancelado_aprovado") return "ambas";
  return "aviso";
}

/** Assunto, HTML e texto do comunicado: o que o envio usa e o que a prévia mostra. */
export function montarComunicado(
  evento: EventoComunicado, l: Linha, empresa: string, autor: string, appUrl: string,
  o: { quemCancelou?: string; inssDias?: number | null; respostaVaiParaQuemLancou: boolean },
): { assunto: string; html: string; texto: string } {
  return { assunto: `${icone(evento, l)} ${assunto(evento, l)}`, ...montar(evento, l, empresa, autor, appUrl, o) };
}

/**
 * Dispara o comunicado e registra a tentativa.
 *
 * Nunca lança: o lançamento já foi gravado, e o e-mail é acessório. O retorno
 * serve para a action decidir se põe um `warning` na tela.
 */
export async function dispatchComunicadoAbsenteismo(
  lancamentoId: string,
  eventoPedido: EventoComunicado,
  atorId?: string,
): Promise<ResultadoComunicado> {
  const admin = createServiceClient();
  // "confirmado" sem aviso de abertura antes = lançado direto com o motivo: o DP
  // não sabe da ausência, então o texto não pode falar em "motivo confirmado"
  const evento: EventoComunicado = eventoPedido === "confirmado" && !(await avisouAbertura(lancamentoId))
    ? "direto"
    : eventoPedido;

  const registrar = async (
    tenantId: string,
    status: "sent" | "failed" | "skipped",
    destinatarios: string[],
    error?: string,
  ) => {
    await admin.from("absenteismo_emails").insert({
      tenant_id: tenantId,
      lancamento_id: lancamentoId,
      event: evento,
      to_emails: destinatarios,
      status,
      error: error ?? null,
      sent_by: atorId ?? null,
    });
    // o lançamento cancelado é imutável (guarda do banco): o envio fica só no log
    if (evento !== "cancelado" && evento !== "cancelado_aprovado") {
      await admin
        .from("absenteismo_lancamentos")
        .update({ email_status: status, email_at: new Date().toISOString() })
        .eq("id", lancamentoId);
    }
  };

  try {
    const { data: l } = await admin
      .from("absenteismo_lancamentos")
      .select("*")
      .eq("id", lancamentoId)
      .maybeSingle();
    if (!l) return { status: "skipped", destinatarios: 0, error: "lançamento não encontrado" };

    const linha = l as unknown as Linha;
    // Reenvio (LUIZ, 17/11/2026): repete o comunicado da situação de AGORA. Antes
    // ele não tinha texto próprio e caía no de reprovação, com o assunto de
    // abertura, fosse qual fosse a situação. O log continua registrando "reenvio".
    const modelo = evento === "reenvio" ? await modeloDoReenvio(lancamentoId, linha) : evento;

    const comAlertaInss = (modelo === "confirmado" || modelo === "direto") && linha.snap_kind === "atestado" && linha.end_date;
    const [{ data: destinos, error: erroDestinos }, { data: empresa }, { data: autor }, { apiKey }, { data: ator }, { data: inss }] = await Promise.all([
      // Quem recebe (LUIZ, 16/11/2026): o gestor do cadastro, o carimbado no
      // lançamento e quem lançou, sempre; mais as regras de Configurações
      // (e-mail avulso, hierarquia, cargo), resolvidas pelo cadastro de agora.
      // Cada etapa tem o seu público (LUIZ, 08/12/2026): o aviso da ausência, a
      // decisão do DP, e o cancelamento do já aprovado vai a quem recebeu qualquer um.
      admin.rpc("absenteismo_destinatarios", { p_lancamento: lancamentoId, p_etapa: etapaDoComunicado(modelo) }),
      admin.from("tenants").select("name").eq("id", linha.tenant_id).maybeSingle(),
      admin.from("profiles").select("full_name, email").eq("id", linha.created_by).maybeSingle(),
      getPlatformResend(),
      // quem cancelou pode não ser quem lançou (o DP, o gestor da pessoa)
      (modelo === "cancelado" || modelo === "cancelado_aprovado") && atorId
        ? admin.from("profiles").select("full_name").eq("id", atorId).maybeSingle()
        : Promise.resolve({ data: null as { full_name: string | null } | null }),
      // só a contagem de dias sai daqui; a categoria do CID fica dentro da RPC
      comAlertaInss
        ? admin.rpc("absenteismo_inss", { p_tenant: linha.tenant_id, p_user: linha.user_id, p_ate: linha.end_date })
        : Promise.resolve({ data: null }),
    ]);
    const alerta = inss as { atinge?: boolean; dias?: number } | null;
    const inssDias = alerta?.atinge && typeof alerta.dias === "number" ? alerta.dias : null;

    if (erroDestinos) throw new Error(`destinatários: ${erroDestinos.message}`);
    // a unidade da regra já foi conferida contra a CARIMBADA no lançamento
    const emails = [...new Set((destinos ?? []).map((d) => d.email.trim().toLowerCase()))];

    if (!apiKey) {
      await registrar(linha.tenant_id, "skipped", emails, "integração de e-mail não configurada");
      return { status: "skipped", destinatarios: emails.length, error: "integração de e-mail não configurada" };
    }
    if (emails.length === 0) {
      await registrar(linha.tenant_id, "skipped", [], "nenhum destinatário cadastrado");
      return { status: "skipped", destinatarios: 0, error: "nenhum destinatário cadastrado" };
    }

    const appUrl = origemDoApp();
    const replyTo = autor?.email?.trim() || undefined;
    const { assunto: oAssunto, html, texto } = montarComunicado(modelo, linha, empresa?.name ?? "Manager HUB", autor?.full_name ?? "gestor", appUrl, {
      quemCancelou: ator?.full_name ?? undefined, inssDias, respostaVaiParaQuemLancou: Boolean(replyTo),
    });
    // Um e-mail por pessoa (LUIZ, 08/12/2026): antes saía um só com todos no
    // "Para", e cada um via a lista inteira e o "Responder a todos" virava
    // corrente. A resposta continua indo para quem lançou.
    const r = await sendMailBatch({
      apiKey,
      to: emails,
      subject: oAssunto,
      html,
      text: texto,
      replyTo,
      idempotencyKey: `absenteismo-${lancamentoId}-${crypto.randomUUID()}`,
    });
    const ok = r.enviados.length > 0;
    const erro = [r.error, r.invalidos.length ? `endereço inválido: ${r.invalidos.join(", ")}` : ""].filter(Boolean).join("; ") || undefined;

    await registrar(linha.tenant_id, ok ? "sent" : "failed", ok ? r.enviados : emails, erro);
    return { status: ok ? "sent" : "failed", destinatarios: r.enviados.length, error: erro };
  } catch (e) {
    console.error("[absenteismo-email] falhou:", (e as Error).message);
    return { status: "failed", destinatarios: 0, error: (e as Error).message };
  }
}

/** Algum comunicado deste lançamento chegou a sair? (o cancelamento só avisa quem foi avisado) */
export async function jaComunicou(lancamentoId: string): Promise<boolean> {
  const { count } = await createServiceClient()
    .from("absenteismo_emails")
    .select("id", { count: "exact", head: true })
    .eq("lancamento_id", lancamentoId)
    .eq("status", "sent");
  return (count ?? 0) > 0;
}

/** O modelo que o reenvio repete: o da situação em que o lançamento está agora. */
async function modeloDoReenvio(lancamentoId: string, l: Pick<Linha, "status" | "occurred_on" | "ausente_ate">): Promise<EventoComunicado> {
  if (l.status === "aprovado") return "aprovado";
  if (l.status === "reprovado") return "reprovado";
  if (l.status === "cancelado") return "cancelado";
  // no DP: "motivo confirmado" se o aviso de abertura saiu antes; senão, "lançada"
  if (l.status === "pendente") return (await avisouAbertura(lancamentoId)) ? "confirmado" : "direto";
  // em aberto com dias acumulados: a versão mais recente é a do "Continua ausente"
  return l.ausente_ate && l.ausente_ate > l.occurred_on ? "continua" : "aberto";
}

/** Já saiu (ou se tentou mandar) o aviso de abertura deste lançamento? */
async function avisouAbertura(lancamentoId: string): Promise<boolean> {
  const { count } = await createServiceClient()
    .from("absenteismo_emails")
    .select("id", { count: "exact", head: true })
    .eq("lancamento_id", lancamentoId)
    .eq("event", "aberto");
  return (count ?? 0) > 0;
}

/**
 * O aviso de abertura que ficou para trás: o gestor começou a lançar com o
 * motivo (sem aviso) e fechou sem enviar ao DP. O lançamento fica em aberto, e
 * o DP precisa saber da ausência como em qualquer outro. Não repete: só manda
 * se nenhum comunicado saiu ainda.
 */
export async function comunicarAberturaSeFaltar(lancamentoId: string, atorId?: string): Promise<ResultadoComunicado | null> {
  const { count } = await createServiceClient()
    .from("absenteismo_emails")
    .select("id", { count: "exact", head: true })
    .eq("lancamento_id", lancamentoId);
  if ((count ?? 0) > 0) return null;
  return dispatchComunicadoAbsenteismo(lancamentoId, "aberto", atorId);
}

/**
 * O desligamento encerra a falta e o afastamento sem término (gatilho no banco);
 * aqui sai o comunicado de cada um. Chamado pela ficha do colaborador só quando a data de
 * desligamento mudou, para salvar a ficha de novo não repetir o e-mail.
 */
export async function comunicarFaltasEncerradasNoDesligamento(
  tenantId: string, userId: string, atorId?: string,
): Promise<void> {
  // a marca só fica nas que o desligamento ATUAL encerrou: trocar a data reabre
  // as anteriores e encerra de novo na nova
  const { data: faltas } = await createServiceClient()
    .from("absenteismo_lancamentos")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("user_id", userId)
    .eq("falta_continua", true)
    .eq("falta_encerrada_no_desligamento", true)
    .eq("status", "aprovado");
  for (const f of faltas ?? []) {
    await dispatchComunicadoAbsenteismo(f.id, "encerrada", atorId);
  }
}

// ---------------------------------------------------------------------------
// O resumo do dia (LUIZ, 08/12/2026): de segunda a sábado, às 12:00 e às 18:00
// (domingo saiu em 13/12/2026; o de segunda traz o de domingo), para quem tem a
// etapa "resumo" na regra. Mostra os absenteísmos SINALIZADOS no dia, cada um
// na situação de agora, e a relação com o total dos colaboradores AUSENTES no
// dia (a mesma conta de "Ausentes agora"). Um e-mail por pessoa.
// ---------------------------------------------------------------------------

/** Um absenteísmo sinalizado no dia, como `absenteismo_resumo_pegar` devolve. */
export type ItemDoResumo = {
  id: string;
  nome: string | null;
  matricula: string | null;
  setor: string | null;
  unidade: string | null;
  situacao: "aberto" | "pendente" | "aprovado" | "reprovado" | "cancelado";
  ocorreu: string;
  inicio: string | null;
  fim: string | null;
  ausenteAte: string | null;
  parcial: boolean;
  horaInicio: string | null;
  horaFim: string | null;
  motivo: string | null;
  /** quando foi lançado (instante) */
  sinalizadoEm: string;
};

/** Um colaborador ausente no dia. `tipo`: ferias, atestado, falta, licenca, afastamento ou a_definir. */
export type AusenteDoResumo = {
  id: string;
  nome: string | null;
  matricula: string | null;
  setor: string | null;
  unidade: string | null;
  tipo: string;
  /** último dia fora (AAAA-MM-DD); nulo = sem data de retorno */
  ate: string | null;
};

/** Uma entrevista de absenteísmo já atrasada (09/12/2026). */
export type EntrevistaDoResumo = {
  id: string;
  nome: string | null;
  matricula: string | null;
  setor: string | null;
  unidade: string | null;
  gestor: string | null;
  motivo: string | null;
  /** AAAA-MM-DD */
  retorno: string;
  prazo: string;
};

export type ResumoDoDia = {
  empresa: string;
  /** o dia do resumo (AAAA-MM-DD) e o horário do envio (instante) */
  dia: string;
  ate: string;
  /** "por estar no nível Gerência", "por ser do Departamento Pessoal"... */
  motivo: string;
  sinalizados: ItemDoResumo[];
  ausentes: AusenteDoResumo[];
  /** entrevistas de absenteísmo atrasadas no alcance de quem recebe */
  entrevistas?: EntrevistaDoResumo[];
};

const FUSO = "America/Sao_Paulo";
const hora = (iso: string) =>
  new Date(iso).toLocaleTimeString("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" });
/** o dia (aaaa-mm-dd) de um instante, no fuso do Brasil */
const diaDe = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: FUSO });
/** "07/12" de uma data pura (aaaa-mm-dd) */
const ddmm = (iso: string | null) => (iso ? dataBr(iso).slice(0, 5) : "");

const SITUACAO: Record<ItemDoResumo["situacao"], { rotulo: string; fundo: string; cor: string }> = {
  aberto: { rotulo: "Aguardando o gestor", fundo: "#fff1cc", cor: "#7a5200" },
  pendente: { rotulo: "Aguardando o DP", fundo: "#e6f1fb", cor: "#0c447c" },
  aprovado: { rotulo: "Aprovado", fundo: "#e3f4e8", cor: "#1d6b35" },
  reprovado: { rotulo: "Reprovado", fundo: "#fcebeb", cor: "#a32d2d" },
  cancelado: { rotulo: "Cancelado", fundo: "#f1f0f5", cor: COR.suave },
};

/** "08/12, das 12:00 às 16:30", "08/12 a 12/12 (5 dias)", "desde 01/12, sem data de término" */
function quandoDoItem(i: ItemDoResumo): string {
  if (i.parcial) {
    const faixa = i.horaInicio ? `, das ${faixaDaAusencia(i.horaInicio, i.horaFim)}` : ", horário a confirmar";
    return `${ddmm(i.ocorreu)}${faixa}`;
  }
  if (i.situacao !== "aberto" && i.inicio && i.fim) {
    if (i.fim === SEM_TERMINO) return `desde ${ddmm(i.inicio)}, sem data de término`;
    if (i.inicio === i.fim) return ddmm(i.inicio);
    return `${ddmm(i.inicio)} a ${ddmm(i.fim)} (${diasEntre(i.inicio, i.fim)} dias)`;
  }
  if (i.ausenteAte && i.ausenteAte > i.ocorreu) {
    return `${ddmm(i.ocorreu)} a ${ddmm(i.ausenteAte)} (${diasEntre(i.ocorreu, i.ausenteAte)} dias sem comparecer)`;
  }
  return ddmm(i.ocorreu);
}

function motivoDoItem(i: ItemDoResumo): string {
  return i.motivo ?? (i.parcial ? "Ausência parcial, motivo a confirmar" : "Não compareceu, motivo a confirmar");
}

/** "na unidade MATRIZ" / "nas unidades FILIAL e MATRIZ" */
function nasUnidades(unidades: (string | null)[]): string {
  const us = [...new Set(unidades.filter((u): u is string => !!u))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  if (us.length === 0) return "";
  if (us.length === 1) return ` na unidade ${us[0]}`;
  return ` nas unidades ${us.slice(0, -1).join(", ")} e ${us[us.length - 1]}`;
}

function ateQuando(a: AusenteDoResumo, dia: string): string {
  if (!a.ate) return "sem data de retorno";
  if (a.ate === dia) return "só hoje";
  return `até ${ddmm(a.ate)}`;
}

export function montarResumoAbsenteismo(r: ResumoDoDia, appUrl: string): { assunto: string; html: string; texto: string } {
  const diaCurto = ddmm(r.dia);
  const horaDoEnvio = hora(r.ate);
  const ns = r.sinalizados.length;
  const na = r.ausentes.length;
  const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
  const entrevistas = [...(r.entrevistas ?? [])].sort((a, b) => a.prazo.localeCompare(b.prazo) || (a.nome ?? "").localeCompare(b.nome ?? "", "pt-BR"));
  const ne = entrevistas.length;
  const assunto = `📊 Absenteísmo de ${diaCurto}, ${horaDoEnvio}: ${plural(ns, "sinalizado", "sinalizados")}, ${plural(na, "ausente", "ausentes")}${ne ? `, ${plural(ne, "entrevista atrasada", "entrevistas atrasadas")}` : ""}`;
  const frase = `Situação de ${dataBr(r.dia)} até as ${horaDoEnvio}${nasUnidades([...r.sinalizados.map((i) => i.unidade), ...r.ausentes.map((a) => a.unidade)])}.`;

  const porNome = <T extends { nome: string | null }>(a: T, b: T) => (a.nome ?? "").localeCompare(b.nome ?? "", "pt-BR");
  const sinalizados = [...r.sinalizados].sort((a, b) => a.sinalizadoEm.localeCompare(b.sinalizadoEm));
  const porTipo = new Map<string, AusenteDoResumo[]>();
  for (const a of r.ausentes) porTipo.set(a.tipo, [...(porTipo.get(a.tipo) ?? []), a]);
  const tipos = [...porTipo.entries()]
    .map(([tipo, lista]) => ({ tipo, rotulo: rotuloDoTipo(tipo), lista: lista.sort(porNome) }))
    .sort((a, b) => b.lista.length - a.lista.length || a.rotulo.localeCompare(b.rotulo, "pt-BR"));
  const totalizador = tipos.map((t) => `${t.rotulo} ${t.lista.length}`).join(" · ");

  const link = (i: ItemDoResumo) => `${appUrl}/absenteismos?lancamento=${encodeURIComponent(i.id)}`;
  const linhaSinal = (i: ItemDoResumo) => [i.setor, quandoDoItem(i), motivoDoItem(i),
    diaDe(i.sinalizadoEm) === r.dia ? `sinalizado às ${hora(i.sinalizadoEm)}` : `sinalizado em ${ddmm(diaDe(i.sinalizadoEm))} às ${hora(i.sinalizadoEm)}`,
  ].filter(Boolean).join(" · ");
  // na segunda entram também os de domingo, que não tem resumo
  const rotuloSinal = r.sinalizados.some((i) => diaDe(i.sinalizadoEm) !== r.dia) ? "Sinalizados desde domingo" : "Sinalizados hoje";
  const linhaAusente = (a: AusenteDoResumo) => [a.setor, ateQuando(a, r.dia)].filter(Boolean).join(" · ");
  const conta = (s: ItemDoResumo["situacao"]) => r.sinalizados.filter((i) => i.situacao === s).length;

  const cartoes: [string, number][] = [
    [rotuloSinal, ns], ["Aguardando gestor", conta("aberto")], ["Aguardando DP", conta("pendente")], ["Ausentes hoje", na],
  ];
  const contadores = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px"><tr>${cartoes.map(([rot, n], k) =>
    `<td valign="top" width="25%" style="padding:0 ${k < cartoes.length - 1 ? "8px" : "0"} 0 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${COR.citacao}" style="background:${COR.citacao};border:1px solid ${COR.borda};border-radius:8px;padding:10px 12px;${FONTE}"><div style="font-size:12px;color:${COR.suave};line-height:1.3">${escHtml(rot)}</div><div style="font-size:20px;font-weight:bold;color:${COR.texto}">${n}</div></td></tr></table></td>`).join("")}</tr></table>`;

  const secaoSinal = `${tituloDeSecao(`${rotuloSinal} (${ns})`)}${ns === 0
    ? `<p style="margin:0;font-size:13px;color:${COR.suave}">Nenhum absenteísmo sinalizado hoje até as ${escHtml(horaDoEnvio)}.</p>`
    : `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${sinalizados.map((i) => {
        const s = SITUACAO[i.situacao] ?? SITUACAO.aberto;
        return `<tr><td style="padding:8px 8px 8px 0;border-top:1px solid ${COR.borda};${FONTE};font-size:14px;line-height:1.4;color:${COR.texto}"><a href="${escHtml(link(i))}" style="color:${COR.marca};font-weight:bold;text-decoration:none">${escHtml(i.nome ?? "Colaborador")}</a>${i.matricula ? ` <span style="font-size:12px;color:${COR.suave}">· ${escHtml(i.matricula)}</span>` : ""}<div style="font-size:12px;color:${COR.suave}">${escHtml(linhaSinal(i))}</div></td><td align="right" valign="middle" style="padding:8px 0;border-top:1px solid ${COR.borda};${FONTE};white-space:nowrap"><span style="display:inline-block;padding:2px 10px;border-radius:999px;background:${s.fundo};color:${s.cor};font-size:12px;font-weight:bold">${escHtml(s.rotulo)}</span></td></tr>`;
      }).join("")}</table>`}`;

  const secaoAusentes = `${tituloDeSecao(`Ausentes hoje (${na})`)}${na === 0
    ? `<p style="margin:0;font-size:13px;color:${COR.suave}">Ninguém ausente hoje.</p>`
    : `<p style="margin:0 0 8px;font-size:13px;color:${COR.texto}">${escHtml(totalizador)}</p>${tipos.map((t) =>
        `<p style="margin:12px 0 4px;font-size:13px;font-weight:bold;color:${COR.texto}">${escHtml(t.rotulo)} (${t.lista.length})</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${t.lista.map((a) =>
          `<tr><td style="padding:6px 0;border-top:1px solid ${COR.borda};${FONTE};font-size:14px;line-height:1.4;color:${COR.texto}">${escHtml(a.nome ?? "Colaborador")}${a.matricula ? ` <span style="font-size:12px;color:${COR.suave}">· ${escHtml(a.matricula)}</span>` : ""}<div style="font-size:12px;color:${COR.suave}">${escHtml(linhaAusente(a))}</div></td></tr>`).join("")}</table>`).join("\n")}`}`;

  // as entrevistas de absenteísmo vencidas (09/12/2026): só aparece quando há
  const linhaEntrevista = (e: EntrevistaDoResumo) => [e.setor, `gestor ${e.gestor ?? "não definido"}`, `voltou ${ddmm(e.retorno)}`, `prazo ${ddmm(e.prazo)} (${plural(diasEntre(e.prazo, r.dia) - 1, "dia", "dias")} de atraso)`].filter(Boolean).join(" · ");
  const secaoEntrevistas = ne === 0 ? "" : `${tituloDeSecao(`Entrevistas de absenteísmo atrasadas (${ne})`)}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${entrevistas.map((e) =>
    `<tr><td style="padding:6px 0;border-top:1px solid ${COR.borda};${FONTE};font-size:14px;line-height:1.4;color:${COR.texto}">${escHtml(e.nome ?? "Colaborador")}${e.matricula ? ` <span style="font-size:12px;color:${COR.suave}">· ${escHtml(e.matricula)}</span>` : ""}<div style="font-size:12px;color:${COR.suave}">${escHtml(linhaEntrevista(e))}</div></td></tr>`).join("")}</table>`;

  const corpo = `<p style="margin:0 0 6px;font-size:19px;line-height:1.35;font-weight:bold;color:${COR.texto}">📊&nbsp; Absenteísmo do dia</p>
<p style="margin:0 0 16px;font-size:14px;color:${COR.suave}">${escHtml(frase)}</p>
${contadores}
${secaoSinal}
${secaoAusentes}
${secaoEntrevistas}
${botao(`${appUrl}/absenteismos`, "Abrir Absenteísmos")}`;

  const rodape = `Você recebe este resumo de segunda a sábado, às 12:00 e às 18:00, ${escHtml(r.motivo)}. Férias não entram neste resumo. Quando não há sinalização nem ausência no dia, o resumo não é enviado. Dados de atestado ficam apenas no sistema.`;

  const texto = [
    "📊 Absenteísmo do dia", frase, "",
    cartoes.map(([rot, n]) => `${rot}: ${n}`).join(" | "),
    "", `${rotuloSinal} (${ns}):`,
    ...(ns === 0 ? ["Nenhum."] : sinalizados.map((i) => `- ${i.nome ?? "Colaborador"}${i.matricula ? ` (${i.matricula})` : ""}: ${linhaSinal(i)} [${(SITUACAO[i.situacao] ?? SITUACAO.aberto).rotulo}] ${link(i)}`)),
    "", `Ausentes hoje (${na})${totalizador ? `: ${totalizador}` : ""}`,
    ...tipos.flatMap((t) => [`${t.rotulo} (${t.lista.length}):`, ...t.lista.map((a) => `- ${a.nome ?? "Colaborador"}${a.matricula ? ` (${a.matricula})` : ""}: ${linhaAusente(a)}`)]),
    ...(ne ? ["", `Entrevistas de absenteísmo atrasadas (${ne}):`, ...entrevistas.map((e) => `- ${e.nome ?? "Colaborador"}${e.matricula ? ` (${e.matricula})` : ""}: ${linhaEntrevista(e)}`)] : []),
    "", `Abrir Absenteísmos: ${appUrl}/absenteismos`,
    "", `Você recebe este resumo de segunda a sábado, às 12:00 e às 18:00, ${r.motivo}. Férias não entram neste resumo. Quando não há sinalização nem ausência no dia, o resumo não é enviado.`,
  ].join("\n");

  return { assunto, html: moldura({ empresa: r.empresa, resumo: frase, corpo, rodape }), texto };
}
