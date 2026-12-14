/**
 * Parâmetros que abrem o item na tela (LUIZ, 25/11/2026): o aviso leva àquele
 * chamado ou àquela ação, e não só à lista. A tela lê o parâmetro, abre o
 * painel e o tira da URL ao fechar.
 */
export const ABRIR_CHAMADO = "chamado";
export const ABRIR_DEMANDA = "demanda";
/** `?avaliar=<id>` abre a avaliação daquele chamado; `?avaliar=todos`, a fila inteira */
export const ABRIR_AVALIACAO = "avaliar";
export const AVALIAR_TODOS = "todos";
/** `&nota=9`: a nota que a pessoa tocou no e-mail, já marcada (ela confirma na tela) */
export const NOTA_DO_EMAIL = "nota";

/** `?transferir=1` abre a janela de transferir ações (administrador e proprietário) */
export const ABRIR_TRANSFERENCIA = "transferir";

/**
 * Para onde uma notificação leva. O sino e o aviso no celular usam o mesmo
 * mapa: tocar no aviso do celular abre a mesma tela que clicar no sino.
 *
 * Sem destino (`null`), o sino só marca como lida e o celular abre o início.
 */
export function destinoDaNotificacao(n: {
  type: string;
  demandaId?: string | null;
  plannerBoardId?: string | null;
  ticketId?: string | null;
  comunicadoId?: string | null;
  feedPostId?: string | null;
}): string | null {
  // comunicado: a lista abre a janela dele (no sino, ele abre no lugar)
  if (n.comunicadoId) return `/comunicados?abrir=${n.comunicadoId}`;
  // publicação do Início (reconhecimento, curtida, comentário, denúncia): abre no topo do feed
  if (n.feedPostId) return `/dashboard?publicacao=${n.feedPostId}`;
  // pedido de avaliação: abre a avaliação direto, sem passar pela ficha do chamado
  if (n.type === "ticket_avaliar") return `/chamados?${ABRIR_AVALIACAO}=${n.ticketId ?? AVALIAR_TODOS}`;
  // a notificação sabe para onde aponta: quadro do Planner, chamado ou ação
  if (n.plannerBoardId) return `/planner?quadro=${n.plannerBoardId}`;
  if (n.ticketId) return `/chamados?${ABRIR_CHAMADO}=${n.ticketId}`;
  if (n.demandaId) return `/acoes?${ABRIR_DEMANDA}=${n.demandaId}`;
  // quem saiu deixou ações e não havia gestor para assumir: a janela de transferir
  if (n.type === "acoes_sem_dono") return `/acoes?${ABRIR_TRANSFERENCIA}=1`;
  // ações que mudaram de mãos em lote: a lista da pessoa
  if (n.type.startsWith("acoes_")) return "/acoes";
  // aviso de chamado sem o id (o chamado foi excluído): ao menos a lista
  if (n.type === "ticket") return "/chamados";
  // treinamento não tem destino próprio na tabela: o tipo já diz para onde ir,
  // e uma coluna a mais em `notifications` custaria uma migração por módulo
  if (n.type.startsWith("training_")) return "/treinamentos";
  if (n.type.startsWith("punicao_")) return "/punicoes";
  // abono ou compensação para lançar (ou retirar) no ponto: a aba da Área de Gente
  if (n.type === "absenteismo_ponto") return "/absenteismos?aba=abonos";
  if (n.type.startsWith("absenteismo_entrevista")) return "/absenteismos?aba=entrevistas";
  if (n.type.startsWith("absenteismo_")) return "/absenteismos";
  // ações dos feedbacks (check de ações, 08/12/2026)
  if (n.type.startsWith("pdi_")) return "/feedbacks?aba=acoes";
  if (n.type.startsWith("ferias_")) return "/ferias";
  // quem não tem e-mail cadastrado é o RH que resolve, na ficha do colaborador
  if (n.type === "senha_sem_email") return "/configuracoes?aba=usuarios";
  if (n.type.startsWith("seg_relato_")) return "/seguranca/relatos";
  if (n.type.startsWith("seg_acidente_")) return "/seguranca/acidentes";
  if (n.type.startsWith("seg_blitz_")) return "/seguranca/blitz";
  // CNH e toxicológico: o aviso da própria pessoa abre Minha CNH; o resto, a tela da Segurança
  if (n.type === "seg_doc_meu" || n.type === "seg_doc_envio_recusado") return "/minha-cnh";
  if (n.type === "seg_doc_envio") return "/seguranca/cnh?aba=envios";
  if (n.type.startsWith("seg_doc_")) return "/seguranca/cnh";
  if (n.type.startsWith("sugestao_")) return "/sugestoes";
  if (n.type.startsWith("calendario_")) return "/calendario";
  if (n.type.startsWith("formulario_")) return "/formularios";
  // mudança de gestor ou subsetor feita em Equipes do setor: o gestor confere a equipe
  if (n.type.startsWith("equipe_")) return "/minha-equipe";
  // data sem sala se resolve na reserva; os outros avisos são do registro
  if (n.type === "reuniao_sem_sala") return "/salas";
  if (n.type.startsWith("reuniao_")) return "/reunioes";
  return null;
}
