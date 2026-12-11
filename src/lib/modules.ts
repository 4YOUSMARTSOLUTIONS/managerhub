/**
 * Catálogo de módulos do sistema (fonte única da estrutura do menu).
 *
 * AO CRIAR UMA PÁGINA NOVA:
 *  1. adicione a key em `ModuleKey` e a entrada em `MODULES` (`group: null` = item de topo;
 *     a ordem do menu é derivada e alfabética, ninguém edita `NAV_ORDER` à mão);
 *  2. chame `moduleGate("<key>")` na primeira linha da page, antes de qualquer query.
 * Sem isso o módulo fica sem venda e sem bloqueio. A key é o identificador no banco
 * (`unit_modules.module_key`): NUNCA renomeie uma key existente sem migrar os dados.
 *
 * Só dados aqui (sem JSX): este arquivo é importado no servidor e no cliente.
 */

export type ModuleKey =
  // base: sempre liberados, fora da venda
  | "dashboard" | "auditoria" | "configuracoes" | "admin" | "minha_equipe" | "conhecimento" | "sugestoes" | "comunicados" | "pessoas" | "calendario"
  // vendáveis
  | "reunioes" | "acoes" | "salas"
  | "agenda_diario" | "agendas" | "agenda_equipe" | "agenda_historico" | "tempos_movimentos" | "planner"
  | "chamados" | "venda_interna" | "chat"
  | "metas" | "metas_area" | "resultados_equipe" | "tamanhos" | "feedbacks" | "punicoes" | "absenteismos" | "ferias" | "treinamentos"
  | "gapa" | "gop" | "dto" | "relatos_anomalia" | "checklists" | "formularios" | "swot" | "pdca"
  | "pnr" | "sustentabilidade" | "central_sdpo" | "sonho"
  | "cinco_s" | "padroes"
  | "portaria" | "multas_avarias"
  | "seg_piramide" | "seg_acidentes" | "seg_relatos" | "seg_epis"
  | "seg_blitz" | "seg_gabaritos" | "seg_cnh";

export type GroupKey = "g_reunioes" | "g_rotina" | "g_pessoas" | "g_ferramentas" | "g_sdpo" | "g_seguranca";

/** Espelha o enum `unit_module_state` no banco. */
export type ModuleState = "on" | "locked" | "hidden";

export type ModuleDef = {
  key: ModuleKey;
  label: string;
  href: string;
  group: GroupKey | null; // null = item de topo
  core?: true; // sempre "on", não aparece na lista de venda
  // Restrição por papel (independente da venda). `team_lead_hr` é "quem lidera
  // equipe, MAIS o RH": nasceu com Punições, onde o gestor lança e o RH aprova.
  // Nenhum dos tokens antigos servia: `team_lead` esconderia o módulo de quem
  // aprova, e `manager` esconderia de quem lança.
  // `tamanhos` (LUIZ, 04/12/2026): gestor ou acima, DP e Equipe de Segurança.
  // `seg_docs` (LUIZ, 11/12/2026): CNH e toxicológico, o mesmo público de Tamanhos.
  minRole?: "team_lead" | "team_lead_hr" | "tamanhos" | "seg_docs" | "manager" | "admin" | "owner" | "super";
};

export const MODULE_GROUPS: { key: GroupKey; label: string }[] = [
  { key: "g_reunioes", label: "Gestão de reuniões" },
  { key: "g_rotina", label: "Gestão da rotina" },
  { key: "g_pessoas", label: "Gestão de pessoas" },
  { key: "g_ferramentas", label: "Ferramentas de Gestão" },
  { key: "g_sdpo", label: "SDPO" },
  { key: "g_seguranca", label: "Segurança" },
];

export const MODULES: ModuleDef[] = [
  // Feed (LUIZ, 07/12/2026; "Início" até 08/12): a rede social da empresa; todos veem, fora do acesso por nível
  { key: "dashboard", label: "Feed", href: "/dashboard", group: null, core: true },
  // Pessoas (LUIZ, 09/12/2026): o diretório de quem é quem e o perfil de cada
  // colaborador (/pessoas/<id>), abertos pelo nome no Feed. Todos veem, a
  // empresa toda, fora do acesso por nível (FORA_DA_REGRA), como o Feed.
  // rótulo "Colaboradores" desde 11/12/2026 (LUIZ); a key e o endereço seguem "pessoas"
  { key: "pessoas", label: "Colaboradores", href: "/pessoas", group: null, core: true },
  // Calendário (LUIZ, 10/12/2026): eventos e datas importantes da empresa, no
  // lugar da planilha anual. Todos veem (FORA_DA_REGRA); cadastra a hierarquia
  // de Supervisão para cima, conferido no banco (calendario_pode_cadastrar).
  { key: "calendario", label: "Calendário", href: "/calendario", group: null, core: true },

  { key: "reunioes", label: "Reuniões", href: "/reunioes", group: "g_reunioes" },
  // Item de topo, e não mais filho de "Gestão de reuniões": ação nasce de
  // reunião, de relato de segurança, de acidente, de checklist... prender o
  // módulo ao grupo de reuniões escondia isso de quem procura.
  { key: "acoes", label: "Ações", href: "/acoes", group: null },
  { key: "salas", label: "Salas de reunião", href: "/salas", group: "g_reunioes" },

  { key: "agenda_diario", label: "Diário de bordo", href: "/agenda", group: "g_rotina" },
  { key: "agendas", label: "Agendas", href: "/agendas", group: "g_rotina" },
  { key: "agenda_equipe", label: "Equipe", href: "/agenda-equipe", group: "g_rotina" },
  { key: "agenda_historico", label: "Histórico", href: "/agenda-historico", group: "g_rotina" },
  { key: "tempos_movimentos", label: "Tempos e movimentos", href: "/tempos-movimentos", group: "g_rotina" },
  // kanban de atividades (quadros livres) + visão kanban das Ações
  { key: "planner", label: "Planner", href: "/planner", group: "g_rotina" },

  { key: "chamados", label: "Chamados", href: "/chamados", group: null },

  { key: "chat", label: "Chat interno", href: "/chat", group: null },

  { key: "venda_interna", label: "Venda Interna", href: "/venda-interna", group: null },

  // Não é módulo vendável: é a tela que dá sentido ao perfil Gestor, então nasce
  // `core` (sempre ligada) e some do menu de quem não lidera equipe, por minRole.
  { key: "minha_equipe", label: "Minha equipe", href: "/minha-equipe", group: "g_pessoas", core: true, minRole: "team_lead" },
  // Duas telas, duas keys. Elas dividiam uma página com abas, mas não dividem
  // público: metas individuais são a RV de cada pessoa (gestor e RH), metas da
  // área são o painel de indicadores do setor. Separadas, cada uma carrega só o
  // que usa e a empresa pode contratar uma sem a outra.
  //
  // A key `metas` NÃO muda de nome, só de rótulo: ela é o identificador no banco
  // (`unit_modules.module_key`) do que já foi vendido.
  { key: "metas", label: "Metas individuais", href: "/metas", group: "g_pessoas" },
  { key: "metas_area", label: "Metas da área", href: "/metas-area", group: "g_pessoas" },
  // Resultados da equipe (LUIZ, 03/12/2026): o atingimento das metas individuais
  // e a RV somados por equipe. Gestor, Gerencial, DP, proprietário e
  // administrador; a venda e o acesso por nível começaram iguais aos de Metas
  // individuais (migração 20261203220000).
  { key: "resultados_equipe", label: "Resultados da equipe", href: "/resultados-equipe", group: "g_pessoas", minRole: "team_lead_hr" },
  // Tamanhos de uniforme e EPI (LUIZ, 04/12/2026): a relação de todos, para a
  // compra e a entrega. Tela base (sem venda). Cada colaborador informa os
  // próprios em Meu perfil > Meus tamanhos, que não depende desta tela.
  { key: "tamanhos", label: "Tamanhos", href: "/tamanhos", group: "g_pessoas", core: true, minRole: "tamanhos" },
  // SEM minRole de propósito: o colaborador comum solicita as próprias férias,
  // então precisa do item de menu. A autorização fina (quem aprova, quem
  // efetiva, quem nem solicita) é decidida dentro da page e das RPCs.
  { key: "ferias", label: "Férias", href: "/ferias", group: "g_pessoas" },
  { key: "feedbacks", label: "Feedbacks", href: "/feedbacks", group: "g_pessoas" },
  // Quem lança é o gestor da pessoa; quem aprova é o RH. Daí o minRole próprio:
  // a tela não faz sentido para quem não faz nem uma coisa nem outra.
  { key: "punicoes", label: "Punições", href: "/punicoes", group: "g_pessoas", minRole: "team_lead_hr" },
  // Mesmo arranjo de Punições: o gestor lança o não comparecimento e o RH
  // aprova, então nenhum dos dois pode ficar sem o item de menu.
  { key: "absenteismos", label: "Absenteísmos", href: "/absenteismos", group: "g_pessoas", minRole: "team_lead_hr" },

  // Módulo próprio, e não mais um item de Gestão de pessoas: ele vai crescer
  // com estrutura de trilhas, turmas e presença, que não cabe dentro de um
  // grupo com metas e feedbacks. A key não muda, então o que já foi vendido
  // por unidade (`unit_modules.module_key`) continua valendo.
  { key: "treinamentos", label: "Treinamentos", href: "/treinamentos", group: null },

  { key: "gapa", label: "GAPA", href: "/ferramentas-gestao/gapa", group: "g_ferramentas" },
  { key: "gop", label: "GOP", href: "/ferramentas-gestao/gop", group: "g_ferramentas" },
  { key: "dto", label: "DTO", href: "/ferramentas-gestao/dto", group: "g_ferramentas" },
  { key: "relatos_anomalia", label: "Relatos de anomalia", href: "/ferramentas-gestao/relatos-anomalia", group: "g_ferramentas" },
  { key: "checklists", label: "Checklists", href: "/checklists", group: "g_ferramentas" },
  { key: "formularios", label: "Formulários", href: "/formularios", group: "g_ferramentas" },
  { key: "swot", label: "SWOT", href: "/ferramentas-gestao/swot", group: "g_ferramentas" },
  { key: "pdca", label: "PDCA", href: "/ferramentas-gestao/pdca", group: "g_ferramentas" },

  { key: "pnr", label: "PNR", href: "/pnr", group: "g_sdpo" },
  { key: "sustentabilidade", label: "KPIs de Sustentabilidade", href: "/sustentabilidade", group: "g_sdpo" },
  { key: "central_sdpo", label: "Central SDPO", href: "/central-sdpo", group: "g_sdpo" },
  { key: "sonho", label: "Sonho", href: "/sonho", group: "g_sdpo" },

  { key: "portaria", label: "Portaria", href: "/portaria", group: null },
  { key: "multas_avarias", label: "Multas e Avarias", href: "/multas-avarias", group: null },
  { key: "cinco_s", label: "5S", href: "/cinco-s", group: null },
  { key: "padroes", label: "Padrões", href: "/padroes", group: null },
  // Banco de conhecimento (LUIZ, 18/11/2026): o manual de cada módulo. Tela
  // base, sem venda: cada artigo aparece para quem tem acesso ao módulo dele,
  // então ninguém vê manual de tela que não usa. Segue o acesso por nível
  // como qualquer tela (o Operacional só a vê se a empresa liberar).
  { key: "conhecimento", label: "Banco de conhecimento", href: "/conhecimento", group: null, core: true },
  // Sugestões (LUIZ, 18/11/2026): todos sugerem melhorias para o portal, curtem
  // e comentam; o Proprietário faz a triagem. Tela base e fora do acesso por
  // nível (FORA_DA_REGRA): o Operacional também participa.
  { key: "sugestoes", label: "Sugestões", href: "/sugestoes", group: null, core: true },
  // Comunicados (LUIZ, 04/12/2026): todos recebem e releem; proprietário e
  // administrador escrevem e acompanham (a página decide). Tela base, no menu
  // do usuário e fora do acesso por nível (FORA_DA_REGRA), como Sugestões.
  { key: "comunicados", label: "Comunicados", href: "/comunicados", group: null, core: true },

  { key: "seg_piramide", label: "Pirâmide", href: "/seguranca/piramide", group: "g_seguranca" },
  { key: "seg_acidentes", label: "Acidentes", href: "/seguranca/acidentes", group: "g_seguranca" },
  { key: "seg_relatos", label: "Relatos", href: "/seguranca/relatos", group: "g_seguranca" },
  { key: "seg_epis", label: "Gestão de EPIs", href: "/seguranca/epis", group: "g_seguranca" },
  { key: "seg_blitz", label: "Blitz de trajeto", href: "/seguranca/blitz", group: "g_seguranca" },
  // CNH e toxicológico (LUIZ, 11/12/2026): Segurança, DP e owner/admin veem a
  // empresa e registram; o gestor vê a situação da cadeia (o recorte é do banco,
  // seg_docs_painel). O colaborador vê a própria em /minha-cnh, fora do menu.
  { key: "seg_cnh", label: "CNH e Toxicológico", href: "/seguranca/cnh", group: "g_seguranca", minRole: "seg_docs" },
  { key: "seg_gabaritos", label: "Gabaritos de segurança", href: "/seguranca/gabaritos", group: "g_seguranca" },

  // Proprietário e Administrador: o log mostra o de→para de toda alteração da
  // empresa, inclusive salário, CPF e remuneração variável de quem o leitor não
  // gerencia, então para de subir daí. Gestor e Gerencial continuam fora enquanto
  // a tela não tiver recorte próprio (cada um vendo só a cadeia dele).
  //
  // NÃO é `core`: quem contrata decide se a empresa tem a tela, unidade por
  // unidade, pelo Painel ADM. O papel é o piso, o entitlement é o teto.
  { key: "auditoria", label: "Logs do sistema", href: "/auditoria", group: null, minRole: "admin" },
  // Gerencial e Gestor entram, mas só para LER: a tela inteira sai em modo
  // consulta para eles (ver `canEdit` em src/app/(app)/configuracoes/page.tsx), e
  // o Gestor vê só a própria equipe onde há dado de pessoa. O RH entra para as
  // abas do DP. O menu não distingue ver de mexer, então o corte de escrita não
  // mora aqui.
  { key: "configuracoes", label: "Configurações", href: "/configuracoes", group: null, core: true, minRole: "team_lead_hr" },
  { key: "admin", label: "Painel ADM", href: "/admin", group: null, core: true, minRole: "super" },
];

const comecaComNumero = (s: string) => /^\d/.test(s);

/**
 * Compara rótulos como um leitor brasileiro leria: acento e caixa não separam.
 * O que começa com número (5S) vai para o fim da lista (LUIZ, 23/11/2026).
 */
export const porNome = (a: string, b: string) =>
  Number(comecaComNumero(a)) - Number(comecaComNumero(b))
  || a.localeCompare(b, "pt-BR", { sensitivity: "base" });

/** Telas que existem mas não ficam no menu lateral: moram no menu do usuário (LUIZ, 23/11/2026). */
export const FORA_DO_MENU: ModuleKey[] = ["conhecimento", "sugestoes", "comunicados"];

/** Fora da classificação (LUIZ, 23/11/2026): Dashboard sempre abre o menu e Configurações sempre fecha. */
const posicaoFixa = (key: string) => (key === "dashboard" ? -1 : key === "configuracoes" ? 1 : 0);

/**
 * Ordem exata do menu, derivada dos rótulos: Dashboard, depois tudo em ordem
 * alfabética (grupos e itens soltos se misturam) e Configurações por último.
 */
export const NAV_ORDER: ({ type: "module"; key: ModuleKey } | { type: "group"; key: GroupKey })[] = [
  ...MODULE_GROUPS.map((g) => ({ type: "group" as const, key: g.key, label: g.label })),
  ...MODULES
    .filter((m) => m.group === null && !FORA_DO_MENU.includes(m.key))
    .map((m) => ({ type: "module" as const, key: m.key, label: m.label })),
]
  .sort((a, b) => posicaoFixa(a.key) - posicaoFixa(b.key) || porNome(a.label, b.label))
  .map(({ type, key }) => (type === "group"
    ? { type: "group" as const, key: key as GroupKey }
    : { type: "module" as const, key: key as ModuleKey }));

/**
 * O papel permite ver a tela? É o primeiro filtro do menu; a venda da unidade
 * e o acesso por nível (getModuleAccess) vêm depois e só tiram mais telas.
 * O menu (Sidebar) e a escolha da tela inicial usam a mesma regra.
 */
export function permitidoPeloPapel(m: ModuleDef, p: { role: string; isHr: boolean; isGente?: boolean; isAjustaEquipe?: boolean; isSeguranca?: boolean; veAusentes?: boolean; isSuperAdmin: boolean }): boolean {
  // `team_lead` (Gestor) fica FORA de "canManage" de propósito. Gestor tem alçada
  // da própria equipe, não da empresa: nada de Logs do sistema nem de triagem de
  // chamados. O RH (marca `isHr`, não perfil) entra porque Configurações é a única
  // porta do departamento pessoal; o recorte das abas é feito na própria página.
  const canManage = p.role === "owner" || p.role === "admin" || p.role === "manager" || p.isHr;
  const canAdmin = p.role === "owner" || p.role === "admin";
  // "Gestor ou acima": quem tem alçada sobre uma equipe. A marca de RH não entra:
  // a alçada dela é sobre o cadastro de todo mundo, não sobre uma equipe.
  const canLeadTeam = canAdmin || p.role === "manager" || p.role === "team_lead";
  switch (m.minRole) {
    case "team_lead": return canLeadTeam;
    // Punições e Absenteísmos: o gestor lança e o RH aprova, nenhum dos dois fica de fora.
    // A Área de Gente (LUIZ, 19/11/2026) lê Absenteísmos e a aba Colaboradores de
    // Configurações; Punições não é da alçada dela
    // A marca "Ajusta equipes do setor" (LUIZ, 26/11/2026) entra só em
    // Configurações, onde a página mostra a ela apenas Equipes do setor
    // Resultados da equipe não entra na Área de Gente: o público aprovado foi
    // gestor, Gerencial, DP, proprietário e administrador (LUIZ, 03/12/2026)
    case "team_lead_hr": return canLeadTeam || p.isHr || (p.isGente === true && m.key !== "punicoes" && m.key !== "resultados_equipe")
      || (p.isAjustaEquipe === true && m.key === "configuracoes")
      // Equipe de Segurança (LUIZ, 11/12/2026): só Configurações > Segurança > CNH e Toxicológico
      || (p.isSeguranca === true && m.key === "configuracoes")
      // "Vê os ausentes do momento" (LUIZ, 07/12/2026): só a aba Ausentes agora
      || (p.veAusentes === true && m.key === "absenteismos");
    // Tamanhos: a empresa para DP, Equipe de Segurança e Gerencial; a cadeia para
    // o gestor (o recorte é da página). A Área de Gente não entrou no público
    case "tamanhos": return canLeadTeam || p.isHr || p.isSeguranca === true;
    case "seg_docs": return canLeadTeam || p.isHr || p.isSeguranca === true;
    case "manager": return canManage;
    case "admin": return canAdmin;
    // super admin de plataforma entra na empresa já como "owner" (requireContext)
    case "owner": return p.role === "owner";
    case "super": return p.isSuperAdmin;
    default: return true;
  }
}

export const MODULE_BY_KEY = Object.fromEntries(MODULES.map((m) => [m.key, m])) as Record<ModuleKey, ModuleDef>;
export const modulesInGroup = (g: GroupKey) =>
  MODULES.filter((m) => m.group === g).sort((a, b) => porNome(a.label, b.label));
export const SELLABLE_MODULES = MODULES.filter((m) => !m.core);
export const SELLABLE_KEYS = SELLABLE_MODULES.map((m) => m.key);
