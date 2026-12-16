import { verComoAtivo } from "@/lib/auth-cache";
import { createServiceClient } from "@/lib/supabase/admin";
import { requireContext, effectiveUnitFilter } from "@/lib/tenant";
import { exigirTelaBase } from "@/lib/module-gate";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/PageHeader";
import { Section } from "@/components/ui/Section";
import { Tabs, type Tab } from "@/components/ui/Tabs";
import { AbasPorLink } from "@/components/ui/AbasPorLink";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormModal } from "@/components/ui/FormModal";
import { CompanyForm } from "@/components/CompanyForm";
import { Eye, Pencil, Power, RotateCcw, Trash2 } from "lucide-react";
import { RegistryList } from "@/components/RegistryList";
import { ImportSdpoDialog } from "@/components/ImportSdpoDialog";
import { ImportStructureDialog } from "@/components/ImportStructureDialog";
import { ImportListDialog } from "@/components/ImportListDialog";
import { ConfirmActionButton } from "@/components/ui/ConfirmActionButton";
import { TicketSlaEditor } from "@/components/TicketSlaEditor";
import { ImportTicketStructureDialog } from "@/components/ImportTicketStructureDialog";
import { ImportTicketSlaDialog } from "@/components/ImportTicketSlaDialog";
import { TicketManagersEditor } from "@/components/TicketManagersEditor";
import { RvConfigEditor } from "@/components/RvConfigEditor";
import { addFeedbackCompetencyForm, removeFeedbackCompetencyForm, toggleFeedbackCompetencyForm } from "@/lib/actions/feedbacks";
import { FeedbackCadenceEditor } from "@/components/FeedbackCadenceEditor";
import { UnitsManager } from "@/components/UnitsManager";
import { UsersManager, type EmployeeRow } from "@/components/UsersManager";
import { RegrasImportacaoManager, type GrupoSubsetor } from "@/components/RegrasImportacaoManager";
import { EquipesDoSetorManager, type PessoaDaEquipe } from "@/components/EquipesDoSetorManager";
import { EquipesDoSetorSoMarca } from "./equipes-do-setor";
import { AbsencesManager, type AbsenceRow } from "@/components/AbsencesManager";
import { AcessoTelasManager } from "@/components/acesso/AcessoTelasManager";
import { SessaoManager } from "@/components/acesso/SessaoManager";
import { lerRegrasDeAcesso, lerRegrasDeSessao, isentoDoAcesso } from "@/lib/acesso-telas-servidor";
import { opcoesDeTelas } from "@/lib/acesso-telas";
import { FeriasConfigManager } from "@/components/FeriasConfigManager";
import { SanctionsManager, type SanctionRow } from "@/components/SanctionsManager";
import { InfractionTypesManager, type InfracaoRow } from "@/components/InfractionTypesManager";
import { AbsenceTypesManager, type TipoAbsenteismoRow } from "@/components/AbsenceTypesManager";
import { AbsenteismoRecipientsManager, type DestinatarioRow, type PessoaAlcancada } from "@/components/AbsenteismoRecipientsManager";
import { EntrevistaConfig } from "@/components/absenteismo/EntrevistaConfig";
import { CidTableViewer } from "@/components/CidTableViewer";
import { SegCatalogoManager } from "@/components/SegCatalogoManager";
import { SegEquipeManager } from "@/components/SegEquipeManager";
import { SegProgramaVinculo } from "@/components/SegProgramaVinculo";
import { SegOcorrenciasManager } from "@/components/SegOcorrenciasManager";
import { SegBlitzPerguntasManager } from "@/components/SegBlitzPerguntasManager";
import { SegVeiculosManager } from "@/components/SegVeiculosManager";
import { BlitzPublicoManager } from "@/components/BlitzPublicoManager";
import { BlitzRegrasManager } from "@/components/BlitzRegrasManager";
import { ParametrosDaCnh } from "@/components/seguranca/ParametrosDaCnh";
import { regrasDaLinha } from "@/lib/blitz-regras";
import { getPlatformIntegrationFlags } from "@/lib/platform-integrations";
import { RvReducerEditor, type RegraRow } from "@/components/RvReducerEditor";
import {
  createSanctionType, deleteSanctionType, setSanctionTypeActive,
} from "@/lib/actions/rv-redutores";
import { createRoom, updateRoom, toggleRoom, deleteRoom } from "@/lib/actions/rooms";
import { createHoliday, deleteHoliday } from "@/lib/actions/holidays";
import { ImportHolidaysDialog } from "@/components/ImportHolidaysDialog";
import { ExportButton } from "@/components/ui/ExportButton";
import { PRIORITY, TICKET_SLA_UNIT } from "@/lib/constants";
import { formatDate } from "@/lib/format";
import {
  createDepartment, deleteDepartment, setDepartmentActive,
  createSubdepartment, deleteSubdepartment, setSubdepartmentActive,
  createPosition, deletePosition, setPositionActive,
  createPositionLevel, deletePositionLevel, setPositionLevelActive,
  createHierarchyLevel, deleteHierarchyLevel, setHierarchyLevelActive, moveHierarchyLevel,
} from "@/lib/actions/registry";
import {
  createProgram, deleteProgram, setProgramActive,
  createPilar, deletePilar, setPilarActive,
  createSecao, deleteSecao, setSecaoActive,
  createBloco, deleteBloco, setBlocoActive, createItem, deleteItem, setItemActive,
  createKpi, deleteKpi, setKpiActive, createTool, deleteTool, setToolActive,
  importKpis, importTools,
} from "@/lib/actions/sdpo";
import {
  createTicketSector, deleteTicketSector, setTicketSectorActive,
  createTicketCategory, deleteTicketCategory, setTicketCategoryActive,
} from "@/lib/actions/tickets";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { TamanhoPecasManager } from "@/components/TamanhoPecasManager";
import { ordenarPecas } from "@/lib/tamanhos";
import { minhaEquipe } from "@/lib/team";

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ aba?: string; sub?: string }>;
}) {
  const { aba, sub } = await searchParams;
  const { tenant, role, user, isSuperAdmin, unitScope, isHr: marcaRh, isGente: marcaGente, isAjustaEquipe: marcaAjusta, isSeguranca } = await requireContext();
  // acesso por nível: quem não tem Configurações liberada vai para a tela dele
  await exigirTelaBase("configuracoes");

  // Duas perguntas separadas, e é a separação que sustenta a tela inteira.
  //
  // O Gerencial ENTRA e lê tudo: catálogos, estrutura, colaboradores (dados
  // pessoais inclusive), remuneração variável, férias, SLA. O que ele não faz é
  // gravar. `canEdit` desce até o último botão, e a recusa de verdade está em
  // três camadas atrás dele: a RLS, o `adminActionContext` das server actions e
  // as guardas dentro das RPCs `admin_*`. A tela é só a primeira.
  //
  // O DP entra por um terceiro caminho: ele NÃO lê a tela toda, e edita a parte
  // dele. Só as abas Colaboradores e Remuneração variável aparecem, e nelas o
  // `canEditDP` faz o papel do `canEdit`. Duas coisas ficam fora da alçada dele
  // dentro da própria aba de Colaboradores, e são travadas pelo `canManageAccess`:
  // redefinir senha e mudar o perfil de acesso.
  //
  // O Gestor (desde 04/11/2026, decisão do LUIZ) entra como o Gerencial, só para
  // ler, mas onde há dado de PESSOA vê só a própria equipe (a cadeia de Minha
  // equipe): a lista de Colaboradores é recortada aqui, e ausências, punições e
  // RV individual chegam recortadas pela RLS. Regras e cadastros sem dado de
  // pessoa ele vê inteiros.
  //
  // DP é atribuição, não perfil (06/11/2026): combina com Gestor e Gerencial.
  // Com a marca, o departamento pessoal manda nesta tela: a pessoa vê a empresa
  // inteira (não só a equipe) e edita as abas do DP. Gerencial com a marca
  // continua lendo o resto; Gestor e Funcionário com a marca veem só o DP.
  //
  // A Área de Gente (LUIZ, 19/11/2026) entra por um quarto caminho: só a aba
  // Colaboradores, da empresa inteira (não só a equipe), para LER. Com as duas
  // marcas, a do Departamento Pessoal manda.
  const canEdit = role === "owner" || role === "admin";
  const isHr = marcaRh && !canEdit;
  const isGente = marcaGente && !canEdit && !isHr;
  const isGerencial = role === "manager";
  const isGestor = role === "team_lead" && !isHr && !isGente;
  const canView = canEdit || isGerencial || isHr || isGente || isGestor;
  const canEditDP = canEdit || isHr;

  // Quinto caminho (LUIZ, 26/11/2026): a marca "Ajusta equipes do setor" sem
  // nenhum dos perfis acima. A pessoa vê SÓ Colaboradores > Equipes do setor,
  // do próprio setor, e nenhuma consulta das outras abas sai para ela.
  if (!canView && marcaAjusta) {
    return <EquipesDoSetorSoMarca supabase={await createClient()} tenantId={tenant.id} userId={user.id} />;
  }

  // Sexto caminho (LUIZ, 11/12/2026): a Equipe de Segurança sem nenhum dos
  // perfis acima. Vê SÓ Segurança > CNH e Toxicológico (os parâmetros saíram da
  // tela da Segurança para cá); nenhuma consulta das outras abas sai para ela.
  if (!canView && isSeguranca) {
    return (
      <div>
        <PageHeader title="Configurações" subtitle="Segurança > CNH e Toxicológico" />
        <ParametrosDaCnh />
      </div>
    );
  }

  if (!canView) {
    return (
      <div>
        <PageHeader title="Configurações" />
        <EmptyState title="Acesso restrito" description="Apenas proprietários, administradores, DP, Área de Gente, Gerencial e Gestores acessam as configurações." />
      </div>
    );
  }

  /** Importar é escrita; exportar é leitura. Quem só lê fica com a segunda. */
  const seEdita = (node: React.ReactNode) => (canEdit ? node : null);

  // Uma aba por visita (desempenho, LUIZ 18/11/2026).
  //
  // A tela montava as 13 abas a cada visita para mostrar uma: 55 consultas e
  // 2,6 MB baixados, com qualquer aba aberta. Agora cada aba de topo é um link
  // (`?aba=...`, ver AbasPorLink) e só as consultas da aba aberta saem. As
  // subabas continuam trocando na hora, sem ir ao servidor.
  //
  // A ordem aqui é a da barra (a primeira visível é a padrão) e TEM de bater
  // com a lista `tabs` lá embaixo, que monta o conteúdo.
  //
  // O DP não é um administrador com menos botões: é um funcionário com uma
  // alçada. Mostrar a empresa, a estrutura, o Programa de Excelência e o SLA em
  // modo consulta seria dar a ele uma visão que o cargo não pede. Sobram as
  // abas que SÃO o departamento pessoal.
  const ABAS = [
    "empresa", "estrutura", "usuarios", "sdpo", "chamados", "rv", "feedbacks",
    "punicoes", "absenteismos", "ferias", "seguranca", "salas", "feriados",
  ];
  // o DP também vê Segurança, mas só a subaba CNH e Toxicológico (LUIZ, 11/12/2026)
  const DP_TABS = new Set(["usuarios", "rv", "punicoes", "absenteismos", "ferias", "seguranca"]);
  const segurancaSoCnh = isHr && !isGerencial;
  const abasDaPessoa = isHr && !isGerencial
    ? ABAS.filter((id) => DP_TABS.has(id))
    : isGente && !isGerencial ? ["usuarios"] : ABAS;
  // Acesso às telas e sessão são configuração, fora da alçada da Área de Gente
  const veAcesso = !(isGente && !isGerencial);
  const abaAtiva = aba && abasDaPessoa.includes(aba) ? aba : abasDaPessoa[0];
  /** a consulta só sai quando uma das abas que a usam está aberta */
  const em = (...ids: string[]) => ids.includes(abaAtiva) && !(abaAtiva === "seguranca" && segurancaSoCnh);
  // o que fica no lugar da consulta que não sai: `data` nulo, que as abas já
  // tratam como lista vazia (`?? []`)
  const nada = Promise.resolve({ data: null, count: null });

  const supabase = await createClient();
  // A aba de Absenteísmos precisa saber se a integração de e-mail existe, para
  // dizer que nenhum comunicado sairá em vez de deixar o silêncio parecer falha.
  // Sai junto com o resto, sem onda própria.
  const flagsP = em("absenteismos") ? getPlatformIntegrationFlags() : Promise.resolve(null);
  // acesso às telas (Colaboradores > Acesso às telas); falha não derruba a página
  const acessoP = !em("usuarios") || !veAcesso ? Promise.resolve(null) : lerRegrasDeAcesso(supabase, tenant.id).catch((e: unknown) => {
    console.error("[acesso] regras", e instanceof Error ? e.message : e);
    return null;
  });
  // quem cada regra do comunicado de absenteísmo alcança hoje (só o DP vê a lista)
  const alcanceP = canEditDP && em("absenteismos")
    ? supabase.rpc("absenteismo_alcance_das_regras", { p_tenant: tenant.id }).then((r) => {
        if (r.error) console.error("[absenteismo] alcance das regras", r.error.message);
        return r.data ?? [];
      })
    : Promise.resolve([]);
  // peças de uniforme e EPI (Colaboradores > Tamanhos de uniforme): só o DP edita e vê
  const tamanhosP = canEditDP && em("usuarios")
    ? supabase.from("tamanho_pecas").select("id, nome, opcoes, ordem, ativo").eq("tenant_id", tenant.id).then((r) => {
        if (r.error) console.error("[tamanhos] peças", r.error.message);
        return r.data ? ordenarPecas(r.data) : null;
      })
    : Promise.resolve(null);
  const sessaoP = !em("usuarios") || !veAcesso ? Promise.resolve(null) : lerRegrasDeSessao(supabase, tenant.id).catch((e: unknown) => {
    console.error("[sessao] regras", e instanceof Error ? e.message : e);
    return null;
  });
  // Tudo o que a aba aberta precisa numa rodada só. Antes eram 6 ondas em
  // sequência, e como nenhuma dependia da anterior, a espera era pura soma de
  // latência: com o banco em São Paulo, cada onda custava um ida e volta que não
  // precisava existir. Cada consulta diz em quais abas é usada.
  const [
    { data: memberships }, { data: units }, { data: departments },
    { data: subdepartments }, { data: positions }, { data: levels }, { data: hierarchies }, { data: rooms }, { data: holidays },
    { data: programas }, { data: pilares }, { data: secoes }, { data: blocos }, { data: itens }, { data: kpis }, { data: tools },
    { data: ticketSectors }, { data: ticketCategories }, { data: ticketSlas }, { data: rvConfigsData }, { data: fbCompsData }, { data: fbCadenceRules },
    { data: usoData }, { data: profilesData }, { data: pessoaisData }, { data: muData }, { data: contratosData }, { data: absencesData },
    { data: sanctionTypesData }, { data: infractionTypesData }, { data: sanctionsData }, { data: reducerRulesData }, { data: reducerBandsData },
    { data: sancoesDeLancamento }, { data: absenceTypesData }, { data: recipientsData },
    { data: absenteismosAprovados },
    { data: segTiposData }, { data: segLocaisData }, { data: segAreasData }, { data: segEquipeData },
    { data: segSettingsData }, { data: segCausasData },
    { data: segOcorrenciasData }, { data: segOcTipos }, { data: segOcLocais }, { data: segOcAreas }, { data: segLocalTipos },
    { data: blitzMeiosData }, { data: blitzPerguntasData }, { data: blitzPerguntaMeios },
    { data: blitzMotivosData }, { data: veiculosData },
    { data: feriasBloqueadosData }, { data: situacoesData }, { data: feriasConfigData },
    equipeDoGestor,
    { count: cidTotal }, { data: mgrSectors }, { data: blitzForaData }, { data: blitzExcData },
    { data: importacaoConfigData }, { data: regrasFuncaoData }, { data: regrasSubsetorData },
    { data: equipeConfigData },
    { data: sindicatosData },
  ] = await Promise.all([
    em("estrutura", "usuarios", "chamados", "rv", "punicoes", "ferias", "seguranca", "absenteismos") ? fetchAll(() => supabase.from("memberships").select("*").eq("tenant_id", tenant.id).order("id")) : nada,
    em("empresa", "usuarios", "rv", "punicoes", "ferias", "absenteismos", "seguranca", "salas") ? supabase.from("units").select("*").eq("tenant_id", tenant.id).order("name") : nada,
    em("estrutura", "usuarios", "feedbacks") ? supabase.from("departments").select("*").eq("tenant_id", tenant.id).order("name") : nada,
    em("estrutura", "usuarios") ? supabase.from("subdepartments").select("*").eq("tenant_id", tenant.id).order("name") : nada,
    em("estrutura", "usuarios", "rv", "feedbacks", "absenteismos", "seguranca") ? supabase.from("positions").select("*").eq("tenant_id", tenant.id).order("name") : nada,
    em("estrutura", "usuarios") ? supabase.from("position_levels").select("*").eq("tenant_id", tenant.id).order("name") : nada,
    // ordena por `rank`, nao por nome: hierarquia tem ordem propria, e
    // alfabetica poria "Analista" acima de "Diretoria"
    em("estrutura", "usuarios", "absenteismos", "ferias") ? supabase.from("hierarchy_levels").select("*").eq("tenant_id", tenant.id).order("rank").order("name") : nada,
    em("salas") ? supabase.from("rooms").select("*").eq("tenant_id", tenant.id).order("name") : nada,
    em("feriados") ? supabase.from("holidays").select("*").eq("tenant_id", tenant.id).order("day") : nada,
    em("sdpo", "seguranca") ? supabase.from("sdpo_programas").select("*").eq("tenant_id", tenant.id).order("name") : nada,
    em("sdpo", "seguranca") ? supabase.from("sdpo_pilares").select("*").eq("tenant_id", tenant.id).order("name") : nada,
    em("sdpo", "seguranca") ? supabase.from("sdpo_secoes").select("*").eq("tenant_id", tenant.id).order("name") : nada,
    em("sdpo", "seguranca") ? supabase.from("sdpo_blocos").select("*").eq("tenant_id", tenant.id).order("name") : nada,
    em("sdpo", "seguranca") ? supabase.from("sdpo_itens").select("*").eq("tenant_id", tenant.id).order("name") : nada,
    em("sdpo") ? supabase.from("action_kpis").select("*").eq("tenant_id", tenant.id).order("name") : nada,
    em("sdpo") ? supabase.from("action_tools").select("*").eq("tenant_id", tenant.id).order("name") : nada,
    em("chamados") ? supabase.from("ticket_sectors").select("*").eq("tenant_id", tenant.id).order("name") : nada,
    em("chamados") ? supabase.from("ticket_categories").select("*").eq("tenant_id", tenant.id).order("name") : nada,
    em("chamados") ? supabase.from("ticket_slas").select("*").eq("tenant_id", tenant.id) : nada,
    em("rv") ? supabase.from("individual_rv_config").select("id, scope, position_id, user_id, effective_from, value").eq("tenant_id", tenant.id).order("effective_from", { ascending: false }) : nada,
    em("feedbacks") ? supabase.from("feedback_competencies").select("id, name, active").eq("tenant_id", tenant.id).order("sort").order("name") : nada,
    em("feedbacks") ? supabase.from("feedback_cadence_rules").select("id, department_id, position_id, cadence_days").eq("tenant_id", tenant.id) : nada,
    em("estrutura", "sdpo", "chamados", "feedbacks") ? supabase.rpc("catalog_usage", { p_tenant: tenant.id }) : nada,
    // RLS já limita ao tenant — evita .in() com centenas de ids (estoura a URL do PostgREST)
    // absenteísmos: o seletor de pessoa das regras do comunicado (08/12/2026)
    em("usuarios", "chamados", "rv", "punicoes", "ferias", "seguranca", "absenteismos") ? fetchAll(() => supabase.from("profiles").select("id, full_name").order("id")) : nada,
    // CPF, telefone, nascimento, sexo e e-mail saíram do alcance da chave pública: a RLS
    // libera a LINHA do colega e não tem granularidade de coluna, então qualquer
    // funcionário lia a base inteira pelo PostgREST. Vêm por RPC: a da empresa
    // (owner/admin/manager/hr) ou, para o Gestor, a da própria equipe.
    !em("usuarios")
      ? nada
      : isGestor
        ? supabase.rpc("equipe_dados_pessoais", { p_tenant: tenant.id })
        : supabase.rpc("tenant_dados_pessoais", { p_tenant: tenant.id }),
    em("usuarios", "rv", "punicoes", "ferias", "seguranca") ? fetchAll(() => supabase.from("membership_units").select("membership_id, unit_id").order("membership_id").order("unit_id")) : nada,
    // contratos encerrados: as importações aceitam lançar histórico pela
    // matrícula antiga, e a PRÉVIA precisa reconhecê-la igual ao servidor
    em("usuarios", "rv", "punicoes", "ferias") ? supabase.from("employee_contracts").select("user_id, employee_code").eq("tenant_id", tenant.id) : nada,
    // férias e afastamentos: a RLS é owner/admin, e esta tela já é. fetchAll:
    // são várias por pessoa e crescem com o tempo; o id desempata a ordem
    em("usuarios", "ferias") ? fetchAll(() => supabase
      .from("employee_absences")
      .select("id, user_id, kind, start_date, end_date, discounts_rv, note, motivo")
      .eq("tenant_id", tenant.id)
      .order("start_date", { ascending: false })
      .order("id")) : nada,
    // Redutores da RV. Catálogo e regras são configuração (qualquer membro lê);
    // a punição em si é disciplinar, e a RLS é owner/admin/manager.
    em("rv", "punicoes") ? supabase.from("sanction_types").select("id, name, active").eq("tenant_id", tenant.id).order("sort").order("name") : nada,
    // catálogo de infrações: o que a pessoa fez, com a gravidade que o
    // regulamento define. Leitura é de qualquer membro (o gestor precisa dele
    // para lançar), escrita é do departamento pessoal.
    em("punicoes") ? supabase
      .from("infraction_types")
      .select("id, code, name, description, severity, active")
      .eq("tenant_id", tenant.id)
      .order("sort").order("code") : nada,
    em("punicoes") ? fetchAll(() => supabase
      .from("employee_sanctions")
      .select("id, user_id, sanction_type_id, occurred_on, note")
      .eq("tenant_id", tenant.id)
      .order("occurred_on", { ascending: false })
      .order("id")) : nada,
    em("rv", "punicoes", "absenteismos") ? supabase.from("rv_reducer_rules").select("id, name, source, absence_kind, absence_kinds, sanction_type_id, active").eq("tenant_id", tenant.id).order("sort").order("name") : nada,
    em("rv", "punicoes", "absenteismos") ? supabase.from("rv_reducer_bands").select("id, rule_id, min_qtd, max_qtd, reduction_pct").eq("tenant_id", tenant.id).order("min_qtd") : nada,
    // quais punições nasceram de um lançamento aprovado: essas não se editam nem
    // se excluem por aqui, para o processo e o fato não passarem a divergir
    em("punicoes") ? supabase.from("punicao_lancamentos").select("sanction_id").eq("tenant_id", tenant.id).not("sanction_id", "is", null) : nada,
    em("absenteismos") ? supabase
      .from("absence_types")
      .select("id, name, description, kind, requires_document, requires_medical, requires_companion, requires_kinship, discounts_rv_default, counts_as_absenteeism, active, abono, compensacao, exige_entrevista")
      .eq("tenant_id", tenant.id)
      .order("sort").order("name") : nada,
    // a lista de destinatários é do DP: a policy é `owner/admin/hr`, e para o
    // Gerencial esta consulta volta vazia em vez de erro
    em("absenteismos") ? supabase
      .from("absenteismo_email_recipients")
      .select("id, tipo, email, name, hierarchy_level_id, alcance, position_id, marca, user_id, unit_id, active, recebe_aviso, recebe_decisao, recebe_resumo")
      .eq("tenant_id", tenant.id)
      .order("created_at") : nada,
    // quais ausências nasceram de um lançamento aprovado: essas não se editam
    // nem se excluem por aqui, para o processo e o fato não divergirem
    em("usuarios", "ferias") ? supabase.from("absenteismo_lancamentos").select("absence_id").eq("tenant_id", tenant.id).not("absence_id", "is", null) : nada,
    // Segurança do trabalho: os três catálogos do relato e a equipe que tria.
    // Leitura é de qualquer membro (o formulário precisa deles), escrita é
    // owner/admin — o DP não configura segurança.
    em("seguranca") ? supabase
      .from("seg_tipos_relato")
      .select("id, name, natureza, description, image_path, active")
      .eq("tenant_id", tenant.id)
      .order("sort").order("name") : nada,
    em("seguranca") ? supabase
      .from("seg_locais")
      .select("id, name, description, image_path, active")
      .eq("tenant_id", tenant.id)
      .order("sort").order("name") : nada,
    em("seguranca") ? supabase
      .from("seg_areas")
      .select("id, name, local_id, description, image_path, active")
      .eq("tenant_id", tenant.id)
      .order("sort").order("name") : nada,
    em("seguranca") ? supabase.from("seg_equipe").select("user_id").eq("tenant_id", tenant.id) : nada,
    // a que item do Programa as ações de relato se amarram
    // e as regras da blitz (educativa e tratativa)
    em("seguranca") ? supabase.from("seg_settings")
      .select("relato_item_id, acidente_item_id, blitz_educativa_ativa, blitz_educativa_desde, blitz_tratativa_modo, blitz_recorrencia_qtd, blitz_recorrencia_dias, blitz_bloqueio_imediato")
      .eq("tenant_id", tenant.id).maybeSingle() : nada,
    em("seguranca") ? supabase.from("seg_causas").select("id, name, description, active")
      .eq("tenant_id", tenant.id).order("sort").order("name") : nada,
    em("seguranca") ? supabase.from("seg_ocorrencias").select("id, name, description, image_path, active")
      .eq("tenant_id", tenant.id).order("sort").order("name") : nada,
    em("seguranca") ? supabase.from("seg_ocorrencia_tipos").select("ocorrencia_id, tipo_id").eq("tenant_id", tenant.id) : nada,
    em("seguranca") ? supabase.from("seg_ocorrencia_locais").select("ocorrencia_id, local_id").eq("tenant_id", tenant.id) : nada,
    em("seguranca") ? supabase.from("seg_ocorrencia_areas").select("ocorrencia_id, area_id").eq("tenant_id", tenant.id) : nada,
    em("seguranca") ? supabase.from("seg_local_tipos").select("local_id, tipo_id").eq("tenant_id", tenant.id) : nada,
    // blitz de trajeto: catálogos e o cadastro de veículos
    em("seguranca") ? supabase.from("seg_blitz_meios").select("id, name, image_path, tem_veiculo, active")
      .eq("tenant_id", tenant.id).order("sort").order("name") : nada,
    em("seguranca") ? supabase.from("seg_blitz_perguntas").select("id, name, active")
      .eq("tenant_id", tenant.id).order("sort").order("name") : nada,
    em("seguranca") ? supabase.from("seg_blitz_pergunta_meios").select("pergunta_id, meio_id").eq("tenant_id", tenant.id) : nada,
    em("seguranca") ? supabase.from("seg_blitz_motivos").select("id, name, active")
      .eq("tenant_id", tenant.id).order("sort").order("name") : nada,
    em("seguranca") ? supabase.from("seg_veiculos").select("id, user_id, meio_id, placa, tipo_descricao, propriedade, cor, active")
      .eq("tenant_id", tenant.id).order("placa") : nada,
    // regime de férias de cada nível: programado pelo gestor (com ou sem 13º) ou
    // não tira férias (LUIZ, 27/11/2026)
    em("ferias")
      ? Promise.all([
          supabase.from("ferias_niveis_bloqueados").select("hierarchy_level_id, sem_decimo").eq("tenant_id", tenant.id),
          supabase.from("ferias_niveis_sem_ferias").select("hierarchy_level_id").eq("tenant_id", tenant.id),
        ]).then(([b, s]) => ({ data: { bloqueados: b.data ?? [], semFerias: s.data ?? [] }, count: null }))
      : nada,
    // situação do colaborador: o afastamento ou a licença em vigor hoje (fuso do
    // Brasil, decidido dentro da RPC)
    em("usuarios") ? supabase.rpc("colaboradores_situacoes", { p_tenant: tenant.id }) : nada,
    // parâmetros do módulo Férias (sem linha = padrões)
    em("ferias") ? supabase
      .from("ferias_config")
      .select("antecedencia_minima_dias, antecedencia_gestor_dias, antecedencia_dp_dias, abono_fora_prazo, decimo_fora_prazo, decimo_prazo")
      .eq("tenant_id", tenant.id)
      .maybeSingle() : nada,
    // a cadeia do Gestor (os outros perfis não usam o recorte)
    isGestor && em("usuarios", "rv") ? minhaEquipe(supabase, tenant.id) : Promise.resolve(null),
    // estas quatro eram rodadas próprias, uma depois da outra, no meio da montagem
    // só o número, para a aba Tabela CID dizer o tamanho sem carregar 14 mil linhas
    em("absenteismos") ? supabase.from("cid10").select("code", { count: "exact", head: true }) : nada,
    em("chamados") ? supabase.from("ticket_manager_sectors").select("user_id, sector_id").eq("tenant_id", tenant.id) : nada,
    // Público da blitz: funções de fora e exceções por pessoa
    em("seguranca") ? supabase.from("seg_blitz_publico_funcoes").select("position_id").eq("tenant_id", tenant.id) : nada,
    em("seguranca") ? supabase.from("seg_blitz_publico_pessoas").select("user_id, participa").eq("tenant_id", tenant.id) : nada,
    // importação de colaboradores: parâmetros do arquivo do Domínio e as regras
    // de sugestão (só quem importa: owner, admin e DP)
    em("usuarios") && canEditDP ? supabase.from("importacao_config").select("empresas_dominio, dominios_email_corporativo").eq("tenant_id", tenant.id).maybeSingle() : nada,
    em("usuarios") && canEditDP ? supabase.from("regra_funcao_hierarquia").select("position_id, hierarchy_level_id").eq("tenant_id", tenant.id) : nada,
    em("usuarios") && (canEditDP || marcaAjusta) ? supabase.from("regra_subsetor_gestor").select("subdepartment_id, unit_id, manager_id").eq("tenant_id", tenant.id) : nada,
    // as funções da carteira de cada setor, em Equipes do setor
    em("usuarios") && (canEditDP || marcaAjusta) ? supabase.from("equipe_setor_config").select("department_id, funcoes").eq("tenant_id", tenant.id) : nada,
    // sindicatos (LUIZ, 09/12/2026): a regra de início das férias e o campo da ficha
    em("ferias", "usuarios") ? supabase.from("sindicatos").select("id, codigo, name, ferias_inicio").eq("tenant_id", tenant.id).order("name") : nada,
  ]);
  const equipe = equipeDoGestor ? new Set(equipeDoGestor) : null;
  // Equipe de segurança inclui e desativa/reativa perguntas da blitz (LUIZ,
  // 13/11/2026); editar e excluir seguem com proprietário e administrador. A
  // trava de verdade está nas RPCs seg_blitz_pergunta_incluir/_ativar.
  const souDaEquipeSeg = (segEquipeData ?? []).some((e) => e.user_id === user.id);

  // ids já usados — excluir só é permitido quando nunca usado (senão: desativar).
  // Antes esta tela baixava a tabela de AÇÕES INTEIRA (7.522 linhas) e todos os
  // chamados só para montar estes conjuntos. Agora a conta é feita no banco e volta
  // apenas a lista de ids em uso.
  const uso = usoData?.[0];
  const conjunto = (ids: string[] | null | undefined) => new Set<string>(ids ?? []);
  const usedPilar = conjunto(uso?.pilar_ids);
  const usedSecao = conjunto(uso?.secao_ids);
  const usedBloco = conjunto(uso?.bloco_ids);
  const usedItem = conjunto(uso?.item_ids);
  const usedKpi = conjunto(uso?.kpi_ids);
  const usedTool = conjunto(uso?.tool_ids);
  const usedDept = conjunto(uso?.department_ids);
  const usedSubdept = conjunto(uso?.subdepartment_ids);
  const usedPosition = conjunto(uso?.position_ids);
  const usedLevel = conjunto(uso?.level_ids);
  const usedSector = conjunto(uso?.sector_ids);
  const usedCategory = conjunto(uso?.category_ids);
  const usedCompetency = conjunto(uso?.competency_ids);

  const mems = memberships ?? [];

  // mapas de apoio
  //
  // São DOIS mapas de propósito, e trocar um pelo outro seria regressão silenciosa:
  // `profById` é o que a RLS deixa ver (para super admin, o universo de perfis) e
  // alimenta o seletor de gestor, o nome do gestor e a lista de RV. `pessoaisById`
  // vem da RPC, que devolve só quem tem vínculo com a empresa ativa. Um gestor fora
  // desse recorte viraria "—" na tela sem nenhum erro aparecer.
  const profById = new Map((profilesData ?? []).map((p) => [p.id, p]));
  const pessoaisById = new Map((pessoaisData ?? []).map((d) => [d.id, d]));
  const situacaoById = new Map((situacoesData ?? []).map((s) => [s.user_id, s]));
  const unitById = new Map((units ?? []).map((u) => [u.id, u]));
  const deptById = new Map((departments ?? []).map((d) => [d.id, d]));
  const subById = new Map((subdepartments ?? []).map((s) => [s.id, s]));
  const posById = new Map((positions ?? []).map((p) => [p.id, p]));
  const sindicatoById = new Map((sindicatosData ?? []).map((s) => [s.id, s.name]));
  const levelById = new Map((levels ?? []).map((l) => [l.id, l]));
  const hierById = new Map((hierarchies ?? []).map((h) => [h.id, h]));
  // matrícula por usuário: a exportação leva o CÓDIGO do gestor além do nome,
  // porque é ele a chave estável na reimportação (nome pode ganhar homônimo)
  const codeByUser = new Map(mems.map((m) => [m.user_id, m.employee_code]));
  const unitsByMem = new Map<string, string[]>();
  for (const mu of muData ?? []) {
    const arr = unitsByMem.get(mu.membership_id) ?? [];
    arr.push(mu.unit_id);
    unitsByMem.set(mu.membership_id, arr);
  }

  const employeesTodos: EmployeeRow[] = mems.map((m) => {
    const p = profById.get(m.user_id);
    const d = pessoaisById.get(m.user_id);
    const sit = situacaoById.get(m.user_id);
    const uIds = unitsByMem.get(m.id) ?? [];
    return {
      userId: m.user_id,
      fullName: p?.full_name ?? null,
      // o e-mail vem da RPC, como o CPF: saiu do alcance da chave pública em
      // 09/12/2026 (ver AGENTS.md). Quem edita a ficha (owner/admin/DP) recebe.
      email: d?.email ?? null,
      cpf: d?.cpf ?? null,
      phone: d?.phone ?? null,
      birthDate: d?.birth_date ?? null,
      gender: d?.gender ?? null,
      role: m.role,
      employeeCode: m.employee_code,
      admissionDate: m.admission_date,
      departmentId: m.department_id,
      subdepartmentId: m.subdepartment_id,
      positionId: m.position_id,
      positionLevelId: m.position_level_id,
      hierarchyLevelId: m.hierarchy_level_id,
      managerId: m.manager_id,
      unitIds: uIds,
      isTrainingManager: m.is_training_manager,
      isAvaliadorBlitz: m.is_avaliador_blitz,
      isAjustaEquipe: m.is_ajusta_equipe,
      isVeAusentes: m.is_ve_ausentes,
      isEnviaComunicados: m.is_envia_comunicados,
      isRedefineSenha: m.is_redefine_senha,
      foraDaFolha: m.fora_da_folha,
      sindicatoId: m.sindicato_id,
      sindicatoName: m.sindicato_id ? sindicatoById.get(m.sindicato_id) ?? null : null,
      isHr: m.is_hr,
      isGente: m.is_gente,
      departmentName: m.department_id ? deptById.get(m.department_id)?.name ?? null : null,
      subdepartmentName: m.subdepartment_id ? subById.get(m.subdepartment_id)?.name ?? null : null,
      dismissedAt: m.dismissed_at ?? null,
      positionName: m.position_id ? posById.get(m.position_id)?.name ?? null : null,
      levelName: m.position_level_id ? levelById.get(m.position_level_id)?.name ?? null : null,
      hierarchyName: m.hierarchy_level_id ? hierById.get(m.hierarchy_level_id)?.name ?? null : null,
      managerName: m.manager_id ? profById.get(m.manager_id)?.full_name ?? null : null,
      managerCode: m.manager_id ? codeByUser.get(m.manager_id) ?? null : null,
      unitNames: uIds.map((id) => unitById.get(id)?.name).filter((x): x is string => !!x),
      active: m.is_active,
      situacao: sit ? { situacao: sit.situacao, desde: sit.desde, retorno: sit.retorno, observacao: sit.observacao } : null,
    };
  })
    // Ordenado pela MATRÍCULA, e como NÚMERO.
    //
    // A coluna é `text` no banco, então uma ordenação comum sairia
    // 1, 10, 100, 1000, 101, 11, 2..., que parece defeito. Comparar como número
    // resolve, mas só vale para quem tem matrícula puramente numérica: hoje são
    // 987 de 987, e isso é estado dos dados, não garantia do schema. Quem fugir
    // disso (ou não tiver matrícula) vai para o fim, em ordem de nome, em vez de
    // virar `NaN` e embaralhar a lista inteira.
    //
    // Vale também para a exportação, que sai desta mesma lista.
    .sort((a, b) => {
      const numerica = (v: string | null) => v != null && /^\d+$/.test(v);
      const na = numerica(a.employeeCode);
      const nb = numerica(b.employeeCode);
      if (na && nb) return Number(a.employeeCode) - Number(b.employeeCode);
      if (na !== nb) return na ? -1 : 1;
      return (a.fullName ?? "").localeCompare(b.fullName ?? "", "pt-BR");
    });

  // O seletor de unidade do topo vale AQUI TAMBÉM.
  //
  // Esta lista saía com a empresa inteira mesmo com uma unidade escolhida lá em
  // cima, e como a exportação nasce dela, o xlsx vinha com todo mundo junto.
  //
  // Quem não tem NENHUMA unidade aparece em qualquer recorte, de propósito: é a
  // mesma regra que /acoes e /checklists já aplicam a registro sem unidade. Sem
  // isso, um cadastro novo sem unidade sumiria de todas as telas menos "Todas",
  // e sumir sem erro é pior que aparecer demais.
  //
  // Só a LISTA é recortada. `mems`, `codeByUser` e `usedHierarchy` continuam com
  // a empresa inteira: o nome do gestor de outra unidade tem de continuar
  // resolvendo, e "catálogo em uso" que só olhasse a unidade ativa deixaria
  // excluir uma hierarquia ainda usada na outra.
  const unidadesDoEscopo = effectiveUnitFilter(unitScope);
  // o Gestor vê só a própria equipe (e os dados pessoais dela vêm da RPC da
  // equipe); a exportação nasce desta lista, então sai com o mesmo recorte
  const daAlcada = equipe ? employeesTodos.filter((e) => equipe.has(e.userId)) : employeesTodos;
  const employees = unidadesDoEscopo
    ? daAlcada.filter((e) => e.unitIds.length === 0 || e.unitIds.some((id) => unidadesDoEscopo.includes(id)))
    : daAlcada;

  const people = (profilesData ?? []).map((p) => ({ id: p.id, name: p.full_name ?? "—" }));
  const unitOpts = (units ?? []).map((u) => ({ id: u.id, name: u.name, kind: u.kind }));
  const deptOpts = (departments ?? []).map((d) => ({ id: d.id, name: d.name, active: d.active }));
  const subOpts = (subdepartments ?? []).map((s) => ({ id: s.id, name: s.name, department_id: s.department_id, active: s.active }));
  const posOpts = (positions ?? []).map((p) => ({ id: p.id, name: p.name, active: p.active }));
  const levelOpts = (levels ?? []).map((l) => ({ id: l.id, name: l.name, active: l.active }));
  const hierarchyOpts = (hierarchies ?? []).map((h) => ({ id: h.id, name: h.name, active: h.active }));
  // "em uso" sai dos vinculos que a pagina JA carregou, sem ida extra ao banco
  const usedHierarchy = new Set(mems.map((m) => m.hierarchy_level_id).filter((x): x is string => !!x));

  // remuneração variável (metas individuais)
  const rvConfigs = (rvConfigsData ?? []).map((c) => ({
    id: c.id,
    scope: c.scope as "position" | "user",
    positionId: c.position_id,
    userId: c.user_id,
    effectiveFrom: c.effective_from,
    value: c.value,
  }));
  const rvMembers = mems
    .filter((m) => m.is_active)
    .map((m) => ({
      userId: m.user_id,
      name: profById.get(m.user_id)?.full_name ?? "—",
      code: m.employee_code,
      units: (unitsByMem.get(m.id) ?? []).map((id) => unitById.get(id)?.name).filter((x): x is string => !!x),
      positionId: m.position_id,
      positionName: m.position_id ? posById.get(m.position_id)?.name ?? null : null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));

  // Remuneração variável > Valores, para o Gestor: só a equipe e as funções que
  // ela ocupa (a RLS entrega os valores no mesmo recorte). A lista acima continua
  // inteira porque também resolve nomes em Segurança.
  const rvMembersDaAlcada = equipe ? rvMembers.filter((m) => equipe.has(m.userId)) : rvMembers;
  const funcoesDaEquipe = equipe
    ? new Set(mems.filter((m) => equipe.has(m.user_id) && m.position_id).map((m) => m.position_id as string))
    : null;

  /**
   * Quem as IMPORTAÇÕES podem alcançar: o quadro ativo, os desligados e os
   * contratos anteriores (matrícula antiga da mesma pessoa). É mais gente do
   * que `rvMembers`, que continua sendo só o quadro ativo porque alimenta os
   * FORMULÁRIOS, onde oferecer desligado seria erro. A prévia precisa da mesma
   * lista que o servidor usa, senão ela acusa "matrícula não encontrada" para
   * uma linha que o servidor aceitaria.
   */
  const unidadesDoUser = new Map(mems.map((m) => [m.user_id,
    (unitsByMem.get(m.id) ?? []).map((id) => unitById.get(id)?.name).filter((x): x is string => !!x)]));
  const nomeDoUser = (id: string) => profById.get(id)?.full_name ?? "—";
  const importTargets: { id: string; name: string; code: string | null; units: string[]; origem: "ativo" | "desligado" | "contrato_anterior" }[] = [
    ...mems.map((m) => ({
      id: m.user_id,
      name: nomeDoUser(m.user_id),
      code: m.employee_code,
      units: unidadesDoUser.get(m.user_id) ?? [],
      origem: (m.is_active ? "ativo" : "desligado") as "ativo" | "desligado",
    })),
    ...(contratosData ?? []).map((c) => ({
      id: c.user_id,
      name: nomeDoUser(c.user_id),
      code: c.employee_code,
      units: unidadesDoUser.get(c.user_id) ?? [],
      origem: "contrato_anterior" as const,
    })),
  ];

  const sanctionTypeOpts = (sanctionTypesData ?? []).map((t) => ({ id: t.id, name: t.name, active: t.active }));
  const infractionRows: InfracaoRow[] = (infractionTypesData ?? []).map((i) => ({
    id: i.id, code: i.code, name: i.name,
    description: i.description, severity: i.severity, active: i.active,
  }));
  const integrationFlags = await flagsP;
  // o link do formulário da AMBEV (a tabela não abre para a chave pública)
  const linkDaEntrevista = em("absenteismos")
    ? ((await createServiceClient().from("absenteismo_config").select("entrevista_link").eq("tenant_id", tenant.id).maybeSingle())
        .data as { entrevista_link: string | null } | null)?.entrevista_link ?? null
    : null;
  const absenceTypeRows: TipoAbsenteismoRow[] = (absenceTypesData ?? []).map((t) => ({
    id: t.id, name: t.name, description: t.description, kind: t.kind,
    requiresDocument: t.requires_document, requiresMedical: t.requires_medical,
    requiresCompanion: t.requires_companion, requiresKinship: t.requires_kinship,
    discountsRvDefault: t.discounts_rv_default,
    countsAsAbsenteeism: t.counts_as_absenteeism, active: t.active, abono: t.abono, compensacao: t.compensacao,
    exigeEntrevista: t.exige_entrevista,
  }));
  const nomeUnidade = new Map((units ?? []).map((u) => [u.id, u.name]));
  // Quem cada regra alcança hoje, e os gestores (regra_id nulo), que recebem sempre
  const alcanceDasRegras = await alcanceP;
  const alcancePorRegra = new Map<string, PessoaAlcancada[]>();
  const gestoresAlcancados: PessoaAlcancada[] = [];
  for (const a of alcanceDasRegras) {
    const pessoa = { nome: a.nome, temEmail: a.tem_email };
    if (!a.regra_id) { gestoresAlcancados.push(pessoa); continue; }
    alcancePorRegra.set(a.regra_id, [...(alcancePorRegra.get(a.regra_id) ?? []), pessoa]);
  }
  const nomeHierarquia = new Map((hierarchies ?? []).map((h) => [h.id, h.name]));
  const nomeCargo = new Map((positions ?? []).map((p) => [p.id, p.name]));
  const recipientRows: DestinatarioRow[] = (recipientsData ?? []).map((d) => ({
    id: d.id, tipo: d.tipo, email: d.email, name: d.name,
    hierarchyLevelId: d.hierarchy_level_id,
    hierarchyName: d.hierarchy_level_id ? nomeHierarquia.get(d.hierarchy_level_id) ?? null : null,
    alcance: d.alcance,
    positionId: d.position_id,
    positionName: d.position_id ? nomeCargo.get(d.position_id) ?? null : null,
    unitId: d.unit_id,
    unitName: d.unit_id ? nomeUnidade.get(d.unit_id) ?? null : null,
    marca: d.marca,
    userId: d.user_id,
    userName: d.user_id ? profById.get(d.user_id)?.full_name ?? null : null,
    recebeAviso: d.recebe_aviso,
    recebeDecisao: d.recebe_decisao,
    recebeResumo: d.recebe_resumo,
    active: d.active,
    pessoas: alcancePorRegra.get(d.id) ?? [],
  }));
  // quem pode virar "pessoa" numa regra do comunicado: os ativos da empresa
  const pessoasDoComunicado = (memberships ?? [])
    .filter((m) => m.is_active)
    .map((m) => ({ id: m.user_id, name: profById.get(m.user_id)?.full_name ?? "Sem nome" }))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  const sanctionTypeName = new Map(sanctionTypeOpts.map((t) => [t.id, t.name]));
  const vindasDeLancamento = new Set((sancoesDeLancamento ?? []).map((l) => l.sanction_id).filter(Boolean) as string[]);
  const sanctionRows: SanctionRow[] = (sanctionsData ?? []).map((s2) => ({
    id: s2.id,
    userId: s2.user_id,
    typeId: s2.sanction_type_id,
    typeName: sanctionTypeName.get(s2.sanction_type_id) ?? "—",
    occurredOn: s2.occurred_on,
    note: s2.note,
    fromLancamento: vindasDeLancamento.has(s2.id),
  }));
  const faixasPorRegra = new Map<string, { id: string; min: number; max: number | null; pct: number }[]>();
  for (const b of reducerBandsData ?? []) {
    const arr = faixasPorRegra.get(b.rule_id) ?? [];
    arr.push({ id: b.id, min: b.min_qtd, max: b.max_qtd, pct: Number(b.reduction_pct) });
    faixasPorRegra.set(b.rule_id, arr);
  }
  const reducerRules: RegraRow[] = (reducerRulesData ?? []).map((r) => ({
    id: r.id, nome: r.name, fonte: r.source, absenceKind: r.absence_kind,
    absenceKinds: r.absence_kinds?.length ? r.absence_kinds : r.absence_kind ? [r.absence_kind] : [],
    sanctionTypeId: r.sanction_type_id, ativa: r.active,
    faixas: faixasPorRegra.get(r.id) ?? [],
  }));
  // se nenhum motivo ativo observa punição, registrar uma não muda valor nenhum
  const punicaoCortaRv = reducerRules.some((r) => r.ativa && r.fonte === "sanction" && r.faixas.length > 0);
  // comportamentos de ausência que já cortam por faixa: o catálogo de
  // absenteísmos avisa que o desconto por dia não se acumula com eles
  const kindsComRedutorAtivo = [...new Set(
    reducerRules
      .filter((r) => r.ativa && r.fonte === "absence" && r.faixas.length > 0)
      .flatMap((r) => r.absenceKinds),
  )];

  const ausenciasDeLancamento = new Set(
    (absenteismosAprovados ?? []).map((l) => l.absence_id).filter(Boolean) as string[],
  );
  const absenceRows: AbsenceRow[] = (absencesData ?? []).map((a) => ({
    id: a.id,
    userId: a.user_id,
    kind: a.kind,
    startDate: a.start_date,
    endDate: a.end_date,
    discountsRv: a.discounts_rv,
    note: a.note,
    motivo: a.motivo,
    fromLancamento: ausenciasDeLancamento.has(a.id),
  }));

  // ---------- Conteúdo das abas ----------
  const empresaTab = (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem", maxWidth: 760 }}>
      <Section title="Dados da empresa">
        <CompanyForm name={tenant.name} canEdit={role === "owner"} />
      </Section>
      <UnitsManager
        canEdit={canEdit}
        units={(units ?? []).map((u) => ({ id: u.id, name: u.name, kind: u.kind, cnpj: u.cnpj }))}
        unitLimit={tenant.units_limit}
      />
    </div>
  );

  // Acesso às telas: nível a nível, mais as exceções por pessoa. Os nomes saem da
  // empresa inteira (não do recorte da unidade): a regra vale para todo o nível.
  const [regrasDeAcesso, regrasDeSessao, pecasDeTamanho] = await Promise.all([acessoP, sessaoP, tamanhosP]);
  const ativosPorNivel = new Map<string, number>();
  for (const m of mems) {
    if (m.is_active && m.hierarchy_level_id) ativosPorNivel.set(m.hierarchy_level_id, (ativosPorNivel.get(m.hierarchy_level_id) ?? 0) + 1);
  }
  const pessoaPorId = new Map(employeesTodos.map((e) => [e.userId, e]));
  const niveisVisiveis = hierarchyOpts.filter(
    (h) => h.active !== false || ativosPorNivel.has(h.id) || !!regrasDeAcesso?.niveis.has(h.id) || !!regrasDeSessao?.niveis.has(h.id),
  );
  const sessaoTab = regrasDeSessao ? (
    <SessaoManager
      padrao={regrasDeSessao.padrao}
      niveis={niveisVisiveis.map((h) => ({ id: h.id, nome: h.name, ativos: ativosPorNivel.get(h.id) ?? 0, minutos: regrasDeSessao.niveis.get(h.id) ?? null }))}
      canEdit={canEdit}
    />
  ) : null;
  const acessoTab = regrasDeAcesso ? (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem" }}>
    <AcessoTelasManager
      niveis={hierarchyOpts
        .filter((h) => h.active !== false || ativosPorNivel.has(h.id) || regrasDeAcesso.niveis.has(h.id))
        .map((h) => ({ id: h.id, nome: h.name, ativos: ativosPorNivel.get(h.id) ?? 0, telas: regrasDeAcesso.niveis.get(h.id) ?? null }))}
      excecoes={[...regrasDeAcesso.pessoas.entries()]
        .map(([userId, x]) => {
          const p = pessoaPorId.get(userId);
          return { userId, nome: p?.fullName ?? "Colaborador", nivel: p?.hierarchyName ?? null, livre: x.livre, telas: x.telas, em: x.em };
        })
        .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))}
      pessoas={employeesTodos
        .filter((e) => e.active && !e.dismissedAt && !isentoDoAcesso(e.role, e.isHr ?? false))
        .map((e) => ({ id: e.userId, nome: e.fullName ?? "Sem nome", nivel: e.hierarchyName ?? null }))
        .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))}
      opcoes={opcoesDeTelas(regrasDeAcesso.contratadas)}
      canEdit={canEdit}
    />
    {sessaoTab}
    </div>
  ) : (
    <EmptyState title="Não foi possível carregar o acesso às telas" description="Recarregue a página. Se continuar, fale com o suporte." />
  );

  // Férias moram DENTRO de Colaboradores, e não numa aba de topo: é dado por
  // pessoa, e a barra de cima já tem nove itens. Quem procura "férias" procura no
  // cadastro de gente.
  // Regras da importação (LUIZ, 26/11/2026): o arquivo do Domínio sobe como sai
  // e a importação sugere o que ele não traz a partir destas regras
  const importacao = canEditDP ? {
    empresasDominio: Object.fromEntries(
      Object.entries((importacaoConfigData?.empresas_dominio ?? {}) as Record<string, unknown>)
        .filter((par): par is [string, string] => typeof par[1] === "string"),
    ),
    regrasFuncao: (regrasFuncaoData ?? []).map((r) => ({ positionId: r.position_id, hierarchyId: r.hierarchy_level_id })),
    regrasSubsetor: (regrasSubsetorData ?? []).map((r) => ({ subdepartmentId: r.subdepartment_id, unitId: r.unit_id, managerId: r.manager_id })),
  } : undefined;
  const regrasImportacaoTab = (() => {
    if (!importacao) return null;
    const ativosDaEmpresa = mems.filter((m) => m.is_active);
    const porFuncao = new Map<string, number>();
    const porGrupo = new Map<string, number>();
    for (const m of ativosDaEmpresa) {
      if (m.position_id) porFuncao.set(m.position_id, (porFuncao.get(m.position_id) ?? 0) + 1);
      if (!m.subdepartment_id) continue;
      for (const u of unitsByMem.get(m.id) ?? []) {
        const k = `${m.subdepartment_id}|${u}`;
        porGrupo.set(k, (porGrupo.get(k) ?? 0) + 1);
      }
    }
    // os grupos com gente hoje e os que só têm regra
    for (const r of importacao.regrasSubsetor) {
      const k = `${r.subdepartmentId}|${r.unitId}`;
      if (!porGrupo.has(k)) porGrupo.set(k, 0);
    }
    const grupos: GrupoSubsetor[] = [...porGrupo.entries()].flatMap(([k, pessoas]) => {
      const [subId, unId] = k.split("|");
      const sub = subById.get(subId);
      const un = unitById.get(unId);
      if (!sub || !un) return [];
      return [{
        subsetorId: subId, subsetorNome: sub.name, setorNome: deptById.get(sub.department_id)?.name ?? "",
        unidadeId: unId, unidadeNome: un.name, pessoas,
      }];
    }).sort((a, b) => a.setorNome.localeCompare(b.setorNome, "pt-BR") || a.subsetorNome.localeCompare(b.subsetorNome, "pt-BR") || a.unidadeNome.localeCompare(b.unidadeNome, "pt-BR"));
    return (
      <RegrasImportacaoManager
        canEdit={canEditDP}
        config={{
          empresasDominio: importacao.empresasDominio,
          dominiosEmail: importacaoConfigData?.dominios_email_corporativo ?? [],
        }}
        unidades={(units ?? []).map((u) => ({ id: u.id, name: u.name }))}
        funcoes={(positions ?? []).filter((x) => x.active).map((x) => ({ id: x.id, name: x.name, pessoas: porFuncao.get(x.id) ?? 0 }))
          .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))}
        hierarquias={(hierarchies ?? []).filter((h) => h.active).map((h) => ({ id: h.id, name: h.name }))}
        grupos={grupos}
        gestores={employeesTodos.filter((e) => e.active && !e.dismissedAt)
          .map((e) => ({ id: e.userId, name: e.fullName ?? "Sem nome" }))
          .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))}
        regrasFuncao={importacao.regrasFuncao}
        regrasSubsetor={importacao.regrasSubsetor}
      />
    );
  })();

  // Equipes do setor (LUIZ, 26/11/2026): owner/admin/DP em qualquer setor; quem
  // lê Configurações e tem a marca, só no próprio setor
  const equipesTab = (() => {
    if (!canEditDP && !marcaAjusta) return null;
    const ativosDaEmpresa = mems.filter((m) => m.is_active);
    const meuSetor = ativosDaEmpresa.find((m) => m.user_id === user.id)?.department_id ?? null;
    const soMeuSetor = !canEditDP;
    if (soMeuSetor && !meuSetor) return null;
    const pessoas: PessoaDaEquipe[] = ativosDaEmpresa
      .filter((m) => !soMeuSetor || m.department_id === meuSetor)
      .map((m) => ({
        membershipId: m.id,
        userId: m.user_id,
        nome: profById.get(m.user_id)?.full_name ?? "Sem nome",
        matricula: m.employee_code,
        funcao: m.position_id ? posById.get(m.position_id)?.name ?? null : null,
        setorId: m.department_id,
        subsetorId: m.subdepartment_id,
        subsetorNome: m.subdepartment_id ? subById.get(m.subdepartment_id)?.name ?? null : null,
        gestorId: m.manager_id,
        gestorNome: m.manager_id ? profById.get(m.manager_id)?.full_name ?? null : null,
        unidades: (unitsByMem.get(m.id) ?? []).map((id) => unitById.get(id)?.name).filter((x): x is string => !!x),
      }));
    const comGente = new Set(pessoas.map((x) => x.setorId).filter((x): x is string => !!x));
    const setores = (departments ?? [])
      .filter((d) => comGente.has(d.id))
      .map((d) => ({ id: d.id, name: d.name }))
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    return (
      <EquipesDoSetorManager
        pessoas={pessoas}
        setores={setores}
        subsetores={(subdepartments ?? []).filter((x) => x.active).map((x) => ({ id: x.id, name: x.name, setorId: x.department_id }))}
        regrasSubsetor={(regrasSubsetorData ?? []).map((r) => ({ subsetorId: r.subdepartment_id, unidade: unitById.get(r.unit_id)?.name ?? "", gestorId: r.manager_id }))}
        setorInicial={meuSetor && comGente.has(meuSetor) ? meuSetor : setores[0]?.id ?? null}
        setorFixo={soMeuSetor}
        meuUserId={user.id}
        funcoesDaCarteira={Object.fromEntries((equipeConfigData ?? []).map((c) => [c.department_id, c.funcoes]))}
        podeConfigurar={canEditDP}
      />
    );
  })();

  const usuariosTab = (
    <Tabs
      variant="sub"
      // atalho direto para uma subaba (ex.: ?aba=usuarios&sub=tamanhos, da tela Tamanhos)
      initialId={aba === "usuarios" ? sub : undefined}
      tabs={[
        {
          id: "cadastro",
          label: "Cadastro",
          content: (
            <UsersManager
              employees={employees}
              units={unitOpts}
              departments={deptOpts}
              subdepartments={subOpts}
              positions={posOpts}
              levels={levelOpts}
              hierarchies={hierarchyOpts}
              people={people}
              currentUserId={user.id}
              podeVerComo={role === "owner" && !(await verComoAtivo())}
              isSuperAdmin={isSuperAdmin}
              canEdit={canEditDP}
              canManageAccess={canEdit}
              importacao={importacao}
              sindicatos={(sindicatosData ?? []).map((s) => ({ id: s.id, name: s.name }))}
            />
          ),
        },
        // Mesma tabela (`employee_absences`) que o registro direto de férias, em
        // Configurações > Férias: a separação é de leitura, não de dado, e a
        // constraint de sobreposição continua valendo entre as duas.
        {
          id: "afastamentos",
          label: "Absenteísmos e afastamentos",
          content: (
            <AbsencesManager
              members={rvMembers.map((m) => ({ id: m.userId, name: m.name }))}
              alvos={importTargets}
              unidades={(units ?? []).map((u) => u.name)}
              absences={absenceRows.filter((a) => a.kind !== "ferias")}
              canEdit={canEditDP}
              kinds={["licenca", "afastamento", "atestado", "falta"]}
              title="Absenteísmos e afastamentos"
              description="Licenças, afastamentos, atestados e faltas. As linhas com origem em lançamento vieram do módulo de Absenteísmos, já aprovadas pelo DP, e são editadas por lá. O registro direto serve para o histórico, para quem não usa o módulo e para afastamentos longos, como aposentadoria por invalidez ou INSS, que podem ficar sem data de retorno. O afastamento ou a licença em vigor aparece como status do colaborador em Colaboradores e em Férias."
              exportFilename="absenteismos_e_afastamentos.xlsx"
            />
          ),
        },
        // quem vê quais telas (por nível, com exceção por pessoa) e quanto tempo
        // sem uso encerra a sessão; só owner/admin grava
        ...(equipesTab ? [{ id: "equipes", label: "Equipes do setor", content: equipesTab }] : []),
        ...(regrasImportacaoTab ? [{ id: "regras-importacao", label: "Regras da importação", content: regrasImportacaoTab }] : []),
        // tamanhos de uniforme e EPI (LUIZ, 04/12/2026): o DP define as peças e as opções
        ...(pecasDeTamanho ? [{ id: "tamanhos", label: "Tamanhos de uniforme", content: <TamanhoPecasManager pecas={pecasDeTamanho} podeEditar={canEditDP} /> }] : []),
        ...(veAcesso ? [{ id: "acesso", label: "Acesso e sessão", content: acessoTab }] : []),
      ]}
    />
  );

  // Férias tem aba própria: escondida como subaba de Colaboradores, o DP não a
  // achava. As regras do módulo e o registro direto do histórico ficam juntos.
  const feriasTab = (
    <Tabs
      variant="sub"
      tabs={[
        {
          id: "ferias-regras",
          label: "Regras",
          content: (
            <FeriasConfigManager
              niveis={(hierarchies ?? []).map((h) => ({ id: h.id, name: h.name, active: h.active }))}
              regimes={Object.fromEntries([
                ...(feriasBloqueadosData?.bloqueados ?? []).map((b) => [b.hierarchy_level_id, b.sem_decimo ? "gestor_sem_decimo" : "gestor"]),
                ...(feriasBloqueadosData?.semFerias ?? []).map((s) => [s.hierarchy_level_id, "sem_ferias"]),
              ])}
              antecedencia={{
                colaborador: feriasConfigData?.antecedencia_minima_dias ?? 0,
                gestor: feriasConfigData?.antecedencia_gestor_dias ?? 0,
                dp: feriasConfigData?.antecedencia_dp_dias ?? 0,
              }}
              prazos={{
                abono: feriasConfigData?.abono_fora_prazo === "bloquear" ? "bloquear" : "alerta",
                decimo: feriasConfigData?.decimo_fora_prazo === "bloquear" ? "bloquear" : "alerta",
                decimoAte: feriasConfigData?.decimo_prazo ?? "01-31",
              }}
              sindicatos={(sindicatosData ?? []).map((s) => ({
                id: s.id, nome: s.name, codigo: s.codigo, regra: s.ferias_inicio,
                ativos: (memberships ?? []).filter((m) => m.is_active && m.sindicato_id === s.id).length,
              }))}
              semSindicato={(memberships ?? []).filter((m) => m.is_active && !m.sindicato_id && !m.fora_da_folha).length}
              canEdit={canEditDP}
            />
          ),
        },
        {
          id: "ferias-registro",
          label: "Registro direto",
          content: (
            <AbsencesManager
              members={rvMembers.map((m) => ({ id: m.userId, name: m.name }))}
              alvos={importTargets}
              unidades={(units ?? []).map((u) => u.name)}
              absences={absenceRows.filter((a) => a.kind === "ferias")}
              canEdit={canEditDP}
              kinds={["ferias"]}
              title="Férias"
              description="Registro direto, só para histórico: aceita férias que começaram antes da data da última importação de períodos aquisitivos, feita no módulo Férias. Dali em diante, férias entram pelo módulo, que confere o saldo e o prazo. As linhas criadas por lá são editadas por lá, e a exclusão delas aqui é recusada."
              exportFilename="ferias.xlsx"
            />
          ),
        },
      ]}
    />
  );

  const estruturaTab = (
    <Tabs
      variant="sub"
      tabs={[
        {
          id: "setores",
          label: "Setores",
          content: <RegistryList canEdit={canEdit} title="Setores" items={deptOpts.map((d) => ({ ...d, canDelete: !usedDept.has(d.id) }))} createAction={createDepartment} deleteAction={deleteDepartment} toggleAction={setDepartmentActive} placeholder="Nome do setor" headerAction={<>{seEdita(<ImportStructureDialog />)}<ExportButton filename="setores.xlsx" sheetName="Estrutura" headers={["Setor", "Subsetor", "Função"]} rows={deptOpts.map((d) => [d.name, "", ""])} /></>} />,
        },
        {
          id: "subsetores",
          label: "Subsetores",
          content: (
            <RegistryList
              canEdit={canEdit}
              title="Subsetores"
              items={subOpts.map((s) => ({ id: s.id, name: s.name, meta: deptById.get(s.department_id)?.name ?? undefined, active: s.active, canDelete: !usedSubdept.has(s.id) }))}
              createAction={createSubdepartment}
              deleteAction={deleteSubdepartment}
              toggleAction={setSubdepartmentActive}
              placeholder="Nome do subsetor"
              metaLabel="Setor"
              emptyText="Nenhum subsetor. Cadastre setores primeiro."
              headerAction={<>{seEdita(<ImportStructureDialog />)}<ExportButton filename="subsetores.xlsx" sheetName="Estrutura" headers={["Setor", "Subsetor", "Função"]} rows={subOpts.map((s) => [deptById.get(s.department_id)?.name ?? "", s.name, ""])} /></>}
              extraFields={
                <select name="department_id" className="select" required style={{ width: "auto" }}>
                  <option value="">Setor…</option>
                  {deptOpts.filter((d) => d.active).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              }
            />
          ),
        },
        {
          id: "funcoes",
          label: "Funções",
          content: <RegistryList canEdit={canEdit} title="Funções" items={posOpts.map((p) => ({ ...p, canDelete: !usedPosition.has(p.id) }))} createAction={createPosition} deleteAction={deletePosition} toggleAction={setPositionActive} placeholder="Nome da função" headerAction={<>{seEdita(<ImportStructureDialog />)}<ExportButton filename="funcoes.xlsx" sheetName="Estrutura" headers={["Setor", "Subsetor", "Função"]} rows={posOpts.map((p) => ["", "", p.name])} /></>} />,
        },
        {
          id: "hierarquia",
          label: "Hierarquia",
          content: (
            <RegistryList
              canEdit={canEdit}
              title="Hierarquia"
              description="Nível na estrutura da empresa, do topo para a base. Não confundir com Perfis de função (Júnior, Pleno), que é a senioridade dentro do cargo."
              items={hierarchyOpts.map((h) => ({ ...h, canDelete: !usedHierarchy.has(h.id) }))}
              createAction={createHierarchyLevel}
              deleteAction={deleteHierarchyLevel}
              toggleAction={setHierarchyLevelActive}
              placeholder="Ex.: Coordenação"
              rowActions={(it) => (
                <>
                  <form action={moveHierarchyLevel} style={{ display: "inline-flex" }}>
                    <input type="hidden" name="id" value={it.id} />
                    <input type="hidden" name="dir" value="up" />
                    <button className="icon-btn" type="submit" title="Subir" aria-label="Subir">↑</button>
                  </form>
                  <form action={moveHierarchyLevel} style={{ display: "inline-flex" }}>
                    <input type="hidden" name="id" value={it.id} />
                    <input type="hidden" name="dir" value="down" />
                    <button className="icon-btn" type="submit" title="Descer" aria-label="Descer">↓</button>
                  </form>
                </>
              )}
            />
          ),
        },
        {
          id: "perfis",
          label: "Perfis de função",
          content: <RegistryList canEdit={canEdit} title="Perfis de função" description="Ex.: Júnior, Pleno, Sênior." items={levelOpts.map((l) => ({ ...l, canDelete: !usedLevel.has(l.id) }))} createAction={createPositionLevel} deleteAction={deletePositionLevel} toggleAction={setPositionLevelActive} placeholder="Ex.: Júnior, Pleno, Sênior" />,
        },
      ]}
    />
  );

  /**
   * Salas por unidade (LUIZ, 25/11/2026). A lista segue o seletor do topo; a sala
   * antiga, sem unidade, aparece em qualquer recorte até ser definida.
   */
  const unidadesDoEscopoSalas = effectiveUnitFilter(unitScope);
  const nomeDaUnidade = new Map((units ?? []).map((u) => [u.id, u.name]));
  const salasVistas = (rooms ?? []).filter((r) =>
    !unidadesDoEscopoSalas || !r.unit_id || unidadesDoEscopoSalas.includes(r.unit_id));
  const salasSemUnidade = salasVistas.filter((r) => !r.unit_id).length;
  // com uma unidade só no recorte, ela já vem marcada
  const unidadePadraoSala = unidadesDoEscopoSalas?.length === 1
    ? unidadesDoEscopoSalas[0]
    : (units ?? []).length === 1 ? (units ?? [])[0].id : "";
  const campoUnidadeSala = (valor: string | null) => (
    <div>
      <label className="label">Unidade <span style={{ color: "var(--mh-danger)" }}>*</span></label>
      <select name="unit_id" className="select" required defaultValue={valor ?? unidadePadraoSala}>
        <option value="" disabled>Selecione a unidade…</option>
        {(units ?? []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
      </select>
    </div>
  );

  const salasTab = (
    <div style={{ maxWidth: 760 }}>
    <Section
      title={`Salas de reunião · ${salasVistas.length}`}
      padded={false}
      action={seEdita(
        <FormModal triggerLabel="+ Nova sala" title="Nova sala" action={createRoom} submitLabel="Criar sala">
          <div>
            <label className="label">Nome</label>
            <input name="name" className="input" required placeholder="Sala Principal" />
          </div>
          {campoUnidadeSala(null)}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 110px", gap: "0.8rem" }}>
            <div>
              <label className="label">Localização</label>
              <input name="location" className="input" placeholder="3º andar" />
            </div>
            <div>
              <label className="label">Capacidade</label>
              <input name="capacity" type="number" min={1} required className="input" placeholder="6" />
            </div>
          </div>
          <div>
            <label className="label">Recursos (separados por vírgula)</label>
            <input name="resources" className="input" placeholder="TV, Webcam, Quadro branco" />
          </div>
          <div>
            <label className="label">Cor</label>
            <input name="color" type="color" defaultValue="var(--mh-primary-500)" className="input" style={{ height: 42, padding: 4 }} />
          </div>
        </FormModal>
      )}
    >
      {salasSemUnidade > 0 && canEdit && (
        <p className="soft" style={{ fontSize: "0.8rem", margin: 0, padding: "0.7rem 1rem", borderBottom: "1px solid var(--mh-border)" }}>
          {salasSemUnidade === 1 ? "Uma sala ainda está" : `${salasSemUnidade} salas ainda estão`} sem unidade: enquanto isso,
          aparecem para todas as unidades. Defina pelo lápis de cada uma.
        </p>
      )}
      {salasVistas.length > 0 ? (
        <table className="table">
          <thead>
            <tr><th>Sala</th><th>Unidade</th><th>Localização</th><th>Capacidade</th><th>Recursos</th><th>Status</th>{canEdit && <th style={{ textAlign: "right" }}>Ações</th>}</tr>
          </thead>
          <tbody>
            {salasVistas.map((r) => (
              <tr key={r.id}>
                <td>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem", fontWeight: 600 }}>
                    <span style={{ width: 10, height: 10, borderRadius: 3, background: r.color }} />
                    {r.name}
                  </span>
                </td>
                <td>
                  {r.unit_id
                    ? <span className="muted">{nomeDaUnidade.get(r.unit_id) ?? "—"}</span>
                    : <Badge variant="quiet" tone="amber">Sem unidade</Badge>}
                </td>
                <td className="muted">{r.location ?? "—"}</td>
                <td className="muted">{r.capacity} pessoas</td>
                <td>
                  {(r.resources ?? []).length > 0 ? (
                    <span style={{ display: "inline-flex", flexWrap: "wrap", gap: "0.3rem" }}>
                      {(r.resources ?? []).map((res: string) => <Badge key={res} tone="gray">{res}</Badge>)}
                    </span>
                  ) : <span className="soft">—</span>}
                </td>
                <td><Badge tone={r.is_active ? "green" : "gray"}>{r.is_active ? "Ativa" : "Inativa"}</Badge></td>
                {canEdit && (
                <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                  <span style={{ display: "inline-flex", gap: "0.35rem", alignItems: "center", justifyContent: "flex-end" }}>
                    <FormModal
                      triggerLabel={<Pencil size={16} />}
                      triggerClassName="icon-btn"
                      triggerTitle="Editar"
                      title={`Editar sala · ${r.name}`}
                      action={updateRoom}
                      submitLabel="Salvar"
                    >
                      <input type="hidden" name="id" value={r.id} />
                      <div>
                        <label className="label">Nome</label>
                        <input name="name" className="input" required defaultValue={r.name} placeholder="Sala Principal" />
                      </div>
                      {campoUnidadeSala(r.unit_id)}
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 110px", gap: "0.8rem" }}>
                        <div>
                          <label className="label">Localização</label>
                          <input name="location" className="input" defaultValue={r.location ?? ""} placeholder="3º andar" />
                        </div>
                        <div>
                          <label className="label">Capacidade</label>
                          <input name="capacity" type="number" min={1} required defaultValue={r.capacity} className="input" />
                        </div>
                      </div>
                      <div>
                        <label className="label">Recursos (separados por vírgula)</label>
                        <input name="resources" className="input" defaultValue={(r.resources ?? []).join(", ")} placeholder="TV, Webcam, Quadro branco" />
                      </div>
                      <div>
                        <label className="label">Cor</label>
                        <input name="color" type="color" defaultValue={r.color ?? "#2563eb"} className="input" style={{ height: 42, padding: 4 }} />
                      </div>
                    </FormModal>
                    <form action={toggleRoom} style={{ display: "inline-flex" }}>
                      <input type="hidden" name="id" value={r.id} />
                      <input type="hidden" name="is_active" value={String(r.is_active)} />
                      <button className="icon-btn" type="submit" title={r.is_active ? "Desativar" : "Ativar"} aria-label={r.is_active ? "Desativar" : "Ativar"}>
                        {r.is_active ? <Power size={16} /> : <RotateCcw size={16} />}
                      </button>
                    </form>
                    <ConfirmActionButton
                      action={deleteRoom}
                      fields={{ id: r.id }}
                      className="icon-btn icon-btn-danger"
                      buttonTitle="Excluir"
                      title="Excluir sala"
                      message={<>Excluir a sala <strong>{r.name}</strong>? Esta ação não pode ser desfeita.</>}
                    >
                      <Trash2 size={16} />
                    </ConfirmActionButton>
                  </span>
                </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <EmptyState title="Nenhuma sala cadastrada" description={canEdit ? "Crie a primeira sala para começar a agendar reuniões." : undefined} />
      )}
    </Section>
    </div>
  );

  // Feriado x dia não trabalhado (LUIZ, 27/11/2026): só o feriado entra na
  // regra de início das férias (art. 134); os dois tiram o expediente.
  // Feriado por unidade (LUIZ, 03/12/2026): municipal fica na unidade da cidade
  const nomeDaUnidadeFeriado = new Map(unitScope.todas.map((u) => [u.id, u.name]));
  const campoUnidadeFeriado = (atual: string | null) => unitScope.todas.length > 1 ? (
    <div>
      <label className="label">Unidade</label>
      <select name="unit_id" className="select" defaultValue={atual ?? ""}>
        <option value="">Todas as unidades</option>
        {unitScope.todas.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
      </select>
      <p className="soft" style={{ fontSize: "0.76rem", margin: "0.35rem 0 0" }}>
        Feriado municipal fica só na unidade da cidade: as férias, a agenda e as reuniões das outras unidades seguem normais.
      </p>
    </div>
  ) : null;

  const campoTipoFeriado = (atual: string) => (
    <div>
      <label className="label">Tipo</label>
      <select name="tipo" className="select" defaultValue={atual}>
        <option value="feriado">Feriado</option>
        <option value="nao_trabalhado">Dia não trabalhado</option>
      </select>
      <p className="soft" style={{ fontSize: "0.76rem", margin: "0.35rem 0 0" }}>
        Os dois tiram o expediente na agenda, nas salas e nas reuniões. Só o <strong>feriado</strong> impede o início de
        férias nele e nos 2 dias antes (art. 134). Sábado de folga, ponte, recesso e ponto facultativo (como o
        carnaval) são <strong>dia não trabalhado</strong>.
      </p>
    </div>
  );

  const feriadosTab = (
    <div style={{ maxWidth: 760 }}>
    <Section
      title={`Feriados · ${holidays?.length ?? 0}`}
      padded={false}
      action={
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
          {seEdita(<ImportHolidaysDialog />)}
          <ExportButton filename="feriados.xlsx" sheetName="Feriados" headers={["Data", "Nome", "Tipo", "Unidade"]} rows={(holidays ?? []).map((h) => { const [y, m, d] = h.day.split("-"); return [`${d}/${m}/${y}`, h.name, h.tipo === "nao_trabalhado" ? "Dia não trabalhado" : "Feriado", h.unit_id ? nomeDaUnidadeFeriado.get(h.unit_id) ?? "" : "Todas"]; })} />
          {seEdita(
            <FormModal triggerLabel="+ Novo dia" title="Novo feriado ou dia não trabalhado" action={createHoliday} submitLabel="Adicionar">
              <div>
                <label className="label">Data</label>
                <input name="day" type="date" className="input" required />
              </div>
              <div>
                <label className="label">Nome</label>
                <input name="name" className="input" required placeholder="Ex.: Aniversário da cidade" />
              </div>
              {campoTipoFeriado("feriado")}
              {campoUnidadeFeriado(null)}
            </FormModal>
          )}
        </div>
      }
    >
      <div className="muted" style={{ fontSize: "0.82rem", padding: "0.9rem 1.25rem 0", margin: "0 0 0.8rem", display: "flex", flexDirection: "column", gap: "0.4rem" }}>
        <p style={{ margin: 0 }}>
          Os feriados <strong>nacionais</strong> (fixos e móveis) já são reconhecidos automaticamente e sinalizados no
          calendário de salas. Cadastre aqui apenas os dias <strong>próprios</strong>, em dois tipos:
          <strong> feriado</strong> (estadual ou municipal), que também impede o início de férias nele e nos 2 dias antes
          (art. 134), e <strong>dia não trabalhado</strong> (sábado de folga, ponte, recesso, ponto facultativo como o
          carnaval), que não barra férias.
        </p>
        <p style={{ margin: 0 }}>
          <strong>Domingo</strong> é considerado dia não útil; <strong>sábado</strong> é útil (a não ser que você o
          cadastre acima como dia não trabalhado). Ao agendar manualmente num dia não útil, o sistema avisa, mas não
          impede. Já as reuniões <strong>recorrentes</strong> que caírem em domingo, feriado ou dia não trabalhado são
          <strong> deslocadas para o próximo dia útil</strong>.
        </p>
        <p style={{ margin: 0 }}>
          Um feriado de <strong>uma unidade</strong> só vale para quem é dela. A reunião de mais de uma unidade só muda de
          dia quando todas estão de folga; se só uma estiver, ela continua marcada e o dono é avisado.
        </p>
      </div>
      {holidays && holidays.length > 0 ? (
        <table className="table">
          <thead>
            <tr><th>Data</th><th>Nome</th><th>Tipo</th>{unitScope.todas.length > 1 && <th>Unidade</th>}{canEdit && <th style={{ textAlign: "right" }}>Ações</th>}</tr>
          </thead>
          <tbody>
            {holidays.map((h) => (
              <tr key={h.id}>
                <td className="muted">{formatDate(h.day)}</td>
                <td style={{ fontWeight: 600 }}>{h.name}</td>
                <td><Badge variant="quiet">{h.tipo === "nao_trabalhado" ? "Dia não trabalhado" : "Feriado"}</Badge></td>
                {unitScope.todas.length > 1 && (
                  <td className="muted">{h.unit_id ? nomeDaUnidadeFeriado.get(h.unit_id) ?? "—" : "Todas"}</td>
                )}
                {canEdit && (
                <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                  <span style={{ display: "inline-flex", gap: "0.35rem", alignItems: "center", justifyContent: "flex-end" }}>
                  {/* edita pelo id: a mesma data pode ter um feriado por unidade */}
                  <FormModal
                    triggerLabel={<Pencil size={16} />}
                    triggerClassName="icon-btn"
                    triggerTitle="Editar"
                    title={`Editar · ${formatDate(h.day)}`}
                    action={createHoliday}
                    submitLabel="Salvar"
                  >
                    <input type="hidden" name="id" value={h.id} />
                    <input type="hidden" name="day" value={h.day} />
                    <div>
                      <label className="label">Nome</label>
                      <input name="name" className="input" required defaultValue={h.name} />
                    </div>
                    {campoTipoFeriado(h.tipo)}
                    {campoUnidadeFeriado(h.unit_id)}
                  </FormModal>
                  <ConfirmActionButton
                    action={deleteHoliday}
                    fields={{ id: h.id }}
                    className="icon-btn icon-btn-danger"
                    buttonTitle="Excluir"
                    title="Excluir feriado"
                    message={<>Excluir <strong>{h.name}</strong>? Esta ação não pode ser desfeita.</>}
                  >
                    <Trash2 size={16} />
                  </ConfirmActionButton>
                  </span>
                </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <EmptyState title="Nenhum dia próprio cadastrado" description="Os feriados nacionais já são automáticos. Adicione aqui os feriados locais e os dias não trabalhados da empresa." />
      )}
    </Section>
    </div>
  );

  // ---------- SDPO / Programa de Excelência ----------
  // Hierarquia: Programa → Pilar → Seção (global) → [Bloco opcional] → Item
  const withCode = (code: string | null, name: string) => (code ? `${code} - ${name}` : name);
  const programaOpts = (programas ?? []).map((p) => ({ id: p.id, name: p.name, active: p.active }));
  const pilarOpts = (pilares ?? []).map((p) => ({ id: p.id, name: p.name, active: p.active }));
  const secaoOpts = (secoes ?? []).map((s) => ({ id: s.id, name: s.name, active: s.active }));
  const blocoOpts = (blocos ?? []).map((b) => ({ id: b.id, name: b.name, code: b.code, programa_id: b.programa_id, pilar_id: b.pilar_id, secao_id: b.secao_id, active: b.active }));
  const itemOpts = (itens ?? []).map((i) => ({ id: i.id, name: i.name, code: i.code, programa_id: i.programa_id, pilar_id: i.pilar_id, secao_id: i.secao_id, bloco_id: i.bloco_id, active: i.active }));

  // só itens ativos, com o caminho inteiro no rótulo: "1.2" sozinho se repete
  // em todo pilar, e a pessoa escolheria o errado
  const nomePorUser = new Map(rvMembers.map((m) => [m.userId, m.name]));

  // Público da blitz: funções de fora (com quantas pessoas ativas há em cada
  // uma) e exceções por pessoa. Só leitura para o Gerencial; owner/admin gravam.
  const ativosPorFuncao = new Map<string, number>();
  for (const m of mems) if (m.is_active && m.position_id) ativosPorFuncao.set(m.position_id, (ativosPorFuncao.get(m.position_id) ?? 0) + 1);
  const blitzPublicoConfig = {
    funcoes: (positions ?? []).filter((p) => p.active).map((p) => ({ id: p.id, name: p.name, pessoas: ativosPorFuncao.get(p.id) ?? 0 })),
    funcoesFora: (blitzForaData ?? []).map((f) => f.position_id),
    excecoes: (blitzExcData ?? [])
      .map((x) => ({ userId: x.user_id, nome: nomePorUser.get(x.user_id) ?? "—", participa: x.participa }))
      .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
  };

  const itensDoPrograma = itemOpts
    .filter((i) => i.active)
    .map((i) => {
      const bloco = blocoOpts.find((b) => b.id === i.bloco_id);
      const pilar = (pilares ?? []).find((p) => p.id === (bloco?.pilar_id ?? i.pilar_id));
      const secao = (secoes ?? []).find((s) => s.id === (bloco?.secao_id ?? i.secao_id));
      return {
        id: i.id,
        rotulo: `${pilar?.name ?? "Sem pilar"} · ${i.code ? `${i.code} ` : ""}${i.name}`,
        pilar: pilar?.name ?? null,
        secao: secao?.name ?? null,
        bloco: bloco?.name ?? "",
      };
    })
    .sort((a, b) => a.rotulo.localeCompare(b.rotulo, "pt-BR"));
  const programaById = new Map(programaOpts.map((p) => [p.id, p.name]));
  const pilarById = new Map(pilarOpts.map((p) => [p.id, p.name]));
  const secaoById = new Map(secaoOpts.map((s) => [s.id, s.name]));
  const blocoById = new Map(blocoOpts.map((b) => [b.id, withCode(b.code, b.name)]));
  // programa é o topo (SPO/DPO); pilar e seção são globais
  const progPilarSecao = (programaId: string | null, pilarId: string, secaoId: string) =>
    `${(programaId ? programaById.get(programaId) : null) ?? "—"} › ${pilarById.get(pilarId) ?? "—"} › ${secaoById.get(secaoId) ?? "—"}`;

  // ordenação natural do código do item ("1", "1.0", "2", "12" → 1, 1.0, 2, 12); sem código vai por último
  const cmpCode = (a: string | null, b: string | null) => {
    const pa = (a ?? "").match(/\d+/g)?.map(Number) ?? [];
    const pb = (b ?? "").match(/\d+/g)?.map(Number) ?? [];
    if (pa.length === 0 && pb.length > 0) return 1;
    if (pb.length === 0 && pa.length > 0) return -1;
    const n = Math.max(pa.length, pb.length);
    for (let i = 0; i < n; i++) { const x = pa[i] ?? -1, y = pb[i] ?? -1; if (x !== y) return x - y; }
    return 0;
  };
  // itens ordenados por pilar e, dentro do pilar, pelo número do item
  itemOpts.sort((a, b) => {
    const pa = pilarById.get(a.pilar_id) ?? "", pb = pilarById.get(b.pilar_id) ?? "";
    if (pa !== pb) return pa.localeCompare(pb, "pt-BR");
    const c = cmpCode(a.code, b.code);
    return c !== 0 ? c : a.name.localeCompare(b.name, "pt-BR");
  });
  // blocos ordenados por pilar e, dentro do pilar, pelo número do bloco
  blocoOpts.sort((a, b) => {
    const pa = pilarById.get(a.pilar_id) ?? "", pb = pilarById.get(b.pilar_id) ?? "";
    if (pa !== pb) return pa.localeCompare(pb, "pt-BR");
    const c = cmpCode(a.code, b.code);
    return c !== 0 ? c : a.name.localeCompare(b.name, "pt-BR");
  });

  // exportação da estrutura do Programa de Excelência (mesmas colunas do modelo de importação)
  const SDPO_EXPORT_HEADERS = ["Programa", "Pilar", "Seção", "Código Bloco", "Bloco", "Código Item", "Item"];
  const blocoCodeById = new Map(blocoOpts.map((b) => [b.id, b.code]));
  const blocoNameById = new Map(blocoOpts.map((b) => [b.id, b.name]));
  const progNameById = (id: string | null) => (id ? programaById.get(id) ?? "" : "");
  const blocosComItens = new Set(itemOpts.map((i) => i.bloco_id).filter((x): x is string => !!x));
  const sdpoExportRows: (string | number | null)[][] = [
    ...itemOpts.map((i) => [progNameById(i.programa_id), pilarById.get(i.pilar_id) ?? "", secaoById.get(i.secao_id) ?? "", i.bloco_id ? (blocoCodeById.get(i.bloco_id) ?? "") : "", i.bloco_id ? (blocoNameById.get(i.bloco_id) ?? "") : "", i.code ?? "", i.name]),
    ...blocoOpts.filter((b) => !blocosComItens.has(b.id)).map((b) => [progNameById(b.programa_id), pilarById.get(b.pilar_id) ?? "", secaoById.get(b.secao_id) ?? "", b.code ?? "", b.name, "", ""]),
  ];

  // um programa só pode ser excluído se não tiver blocos/itens vinculados (senão: desativar)
  const programaUsed = new Set<string>();
  for (const b of blocoOpts) if (b.programa_id) programaUsed.add(b.programa_id);
  for (const i of itemOpts) if (i.programa_id) programaUsed.add(i.programa_id);
  const canDeletePrograma = (id: string) => !programaUsed.has(id);

  // pode excluir só se nada da subárvore já foi usado em ações (senão: desativar)
  const itensByBloco = new Map<string, string[]>();
  const itensBySecao = new Map<string, string[]>();
  const itensByPilar = new Map<string, string[]>();
  for (const i of itemOpts) {
    if (i.bloco_id) { const a = itensByBloco.get(i.bloco_id) ?? []; a.push(i.id); itensByBloco.set(i.bloco_id, a); }
    const s = itensBySecao.get(i.secao_id) ?? []; s.push(i.id); itensBySecao.set(i.secao_id, s);
    const p = itensByPilar.get(i.pilar_id) ?? []; p.push(i.id); itensByPilar.set(i.pilar_id, p);
  }
  const blocosBySecao = new Map<string, string[]>();
  const blocosByPilar = new Map<string, string[]>();
  for (const b of blocoOpts) {
    const a = blocosBySecao.get(b.secao_id) ?? []; a.push(b.id); blocosBySecao.set(b.secao_id, a);
    const p = blocosByPilar.get(b.pilar_id) ?? []; p.push(b.id); blocosByPilar.set(b.pilar_id, p);
  }
  const blocoUsedDeep = (bId: string) => usedBloco.has(bId) || (itensByBloco.get(bId) ?? []).some((id) => usedItem.has(id));
  const secaoUsedDeep = (sId: string) => usedSecao.has(sId) || (blocosBySecao.get(sId) ?? []).some(blocoUsedDeep) || (itensBySecao.get(sId) ?? []).some((id) => usedItem.has(id));
  const canDeletePilar = (pId: string) =>
    !usedPilar.has(pId) &&
    !(blocosByPilar.get(pId) ?? []).some(blocoUsedDeep) &&
    !(itensByPilar.get(pId) ?? []).some((id) => usedItem.has(id));

  // selects (forms server-rendered, sem cascata JS)
  const programaOptions = programaOpts.filter((pr) => pr.active).map((pr) => <option key={pr.id} value={pr.id}>{pr.name}</option>);
  const pilarOptions = pilarOpts.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.name}</option>);
  const secaoOptions = secaoOpts.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>);
  // blocos para o form de itens: agrupados por pilar, rotulando a seção
  const blocoOptGroups = pilarOpts.filter((p) => p.active).map((pi) => (
    <optgroup key={pi.id} label={pi.name}>
      {blocoOpts.filter((b) => b.active && b.pilar_id === pi.id).map((b) => <option key={b.id} value={b.id}>{(secaoById.get(b.secao_id) ?? "—") + " · " + withCode(b.code, b.name)}</option>)}
    </optgroup>
  ));

  const sdpoTab = (
    <Tabs
      variant="sub"
      tabs={[
        {
          id: "programas",
          label: "Programas",
          content: (
            <RegistryList
              canEdit={canEdit}
              title="Programas"
              items={programaOpts.map((p) => ({ id: p.id, name: p.name, active: p.active, canDelete: canDeletePrograma(p.id) }))}
              createAction={createProgram}
              deleteAction={deleteProgram}
              toggleAction={setProgramActive}
              placeholder="Ex.: SPO, DPO"
            />
          ),
        },
        {
          id: "pilares",
          label: "Pilares",
          content: (
            <RegistryList
              canEdit={canEdit}
              title="Pilares"
              items={pilarOpts.map((p) => ({ id: p.id, name: p.name, active: p.active, canDelete: canDeletePilar(p.id) }))}
              createAction={createPilar}
              deleteAction={deletePilar}
              toggleAction={setPilarActive}
              placeholder="Nome do pilar"
              emptyText="Nenhum pilar cadastrado."
              headerAction={<>{seEdita(<ImportSdpoDialog />)}<ExportButton filename="programa_excelencia.xlsx" sheetName="Estrutura" headers={SDPO_EXPORT_HEADERS} rows={sdpoExportRows} /></>}
            />
          ),
        },
        {
          id: "secoes",
          label: "Seções",
          content: (
            <RegistryList
              canEdit={canEdit}
              title="Seções"
              items={secaoOpts.map((s) => ({ id: s.id, name: s.name, active: s.active, canDelete: !secaoUsedDeep(s.id) }))}
              createAction={createSecao}
              deleteAction={deleteSecao}
              toggleAction={setSecaoActive}
              placeholder="Ex.: Gestão de Processos"
              emptyText="Nenhuma seção cadastrada."
              headerAction={<>{seEdita(<ImportSdpoDialog />)}<ExportButton filename="programa_excelencia.xlsx" sheetName="Estrutura" headers={SDPO_EXPORT_HEADERS} rows={sdpoExportRows} /></>}
            />
          ),
        },
        {
          id: "blocos",
          label: "Blocos",
          content: (
            <RegistryList
              canEdit={canEdit}
              title="Blocos"
              items={blocoOpts.map((b) => ({ id: b.id, name: withCode(b.code, b.name), meta: progPilarSecao(b.programa_id, b.pilar_id, b.secao_id), active: b.active, canDelete: !blocoUsedDeep(b.id) }))}
              createAction={createBloco}
              deleteAction={deleteBloco}
              toggleAction={setBlocoActive}
              placeholder="Nome do bloco"
              metaLabel="Programa / Pilar / Seção"
              emptyText="Nenhum bloco. Cadastre programas, pilares e seções primeiro."
              headerAction={<>{seEdita(<ImportSdpoDialog />)}<ExportButton filename="programa_excelencia.xlsx" sheetName="Estrutura" headers={SDPO_EXPORT_HEADERS} rows={sdpoExportRows} /></>}
              extraFields={
                <>
                  <input name="code" className="input" placeholder="Código (ex.: 1.0)" style={{ width: 130 }} />
                  <select name="programa_id" className="select" required style={{ width: "auto" }}>
                    <option value="">Programa…</option>
                    {programaOptions}
                  </select>
                  <select name="pilar_id" className="select" required style={{ width: "auto" }}>
                    <option value="">Pilar…</option>
                    {pilarOptions}
                  </select>
                  <select name="secao_id" className="select" required style={{ width: "auto" }}>
                    <option value="">Seção…</option>
                    {secaoOptions}
                  </select>
                </>
              }
            />
          ),
        },
        {
          id: "itens",
          label: "Itens",
          content: (
            <RegistryList
              canEdit={canEdit}
              title="Itens"
              items={itemOpts.map((i) => ({ id: i.id, name: withCode(i.code, i.name), meta: progPilarSecao(i.programa_id, i.pilar_id, i.secao_id) + (i.bloco_id ? ` › ${blocoById.get(i.bloco_id) ?? ""}` : ""), active: i.active, canDelete: !usedItem.has(i.id) }))}
              createAction={createItem}
              deleteAction={deleteItem}
              toggleAction={setItemActive}
              placeholder="Nome do item"
              metaLabel="Programa / Pilar / Seção"
              emptyText="Nenhum item. Cadastre programas, pilares e seções primeiro."
              headerAction={<>{seEdita(<ImportSdpoDialog />)}<ExportButton filename="programa_excelencia.xlsx" sheetName="Estrutura" headers={SDPO_EXPORT_HEADERS} rows={sdpoExportRows} /></>}
              extraFields={
                <>
                  <input name="code" className="input" placeholder="Código (ex.: 1.1)" style={{ width: 130 }} />
                  <select name="programa_id" className="select" required style={{ width: "auto" }}>
                    <option value="">Programa…</option>
                    {programaOptions}
                  </select>
                  <select name="pilar_id" className="select" required style={{ width: "auto" }}>
                    <option value="">Pilar…</option>
                    {pilarOptions}
                  </select>
                  <select name="secao_id" className="select" required style={{ width: "auto" }}>
                    <option value="">Seção…</option>
                    {secaoOptions}
                  </select>
                  <select name="bloco_id" className="select" style={{ width: "auto" }}>
                    <option value="">Bloco (opcional)…</option>
                    {blocoOptGroups}
                  </select>
                </>
              }
            />
          ),
        },
        {
          id: "kpis",
          label: "KPIs",
          content: <RegistryList canEdit={canEdit} title="KPIs" items={(kpis ?? []).map((k) => ({ id: k.id, name: k.name, active: k.active, canDelete: !usedKpi.has(k.id) }))} createAction={createKpi} deleteAction={deleteKpi} toggleAction={setKpiActive} placeholder="Nome do KPI" headerAction={<>{seEdita(<ImportListDialog title="Importar KPIs (.xlsx)" column="KPI" noun="KPI(s)" findKeys={["kpi", "indicador"]} examples={["OTIF", "% Lojas Ideais", "Cobertura da carteira"]} templateFile="modelo_kpis.xlsx" action={importKpis} />)}<ExportButton filename="kpis.xlsx" sheetName="KPIs" headers={["KPI"]} rows={(kpis ?? []).map((k) => [k.name])} /></>} />,
        },
        {
          id: "ferramentas",
          label: "Ferramentas de gestão",
          content: <RegistryList canEdit={canEdit} title="Ferramentas de gestão" items={(tools ?? []).map((t) => ({ id: t.id, name: t.name, active: t.active, canDelete: !usedTool.has(t.id) }))} createAction={createTool} deleteAction={deleteTool} toggleAction={setToolActive} placeholder="Ex.: 5W2H, PDCA, Ishikawa" headerAction={<>{seEdita(<ImportListDialog title="Importar Ferramentas de gestão (.xlsx)" column="Ferramenta" noun="ferramenta(s)" findKeys={["ferramenta"]} examples={["PDCA", "5W2H", "Ishikawa"]} templateFile="modelo_ferramentas.xlsx" action={importTools} />)}<ExportButton filename="ferramentas_gestao.xlsx" sheetName="Ferramentas" headers={["Ferramenta"]} rows={(tools ?? []).map((t) => [t.name])} /></>} />,
        },
      ]}
    />
  );

  // ---------- Chamados (Setores, Categorias, SLA) ----------
  const ticketSectorOpts = (ticketSectors ?? []).map((s) => ({ id: s.id, name: s.name, active: s.active }));
  const ticketSectorById = new Map(ticketSectorOpts.map((s) => [s.id, s.name]));
  const ticketCategoryOpts = (ticketCategories ?? []).map((c) => ({ id: c.id, name: c.name, sector_id: c.sector_id, active: c.active }));
  // um setor só pode ser excluído se ele e nenhuma de suas categorias foram usados em chamados
  const catsBySector = new Map<string, string[]>();
  for (const c of ticketCategoryOpts) { const a = catsBySector.get(c.sector_id) ?? []; a.push(c.id); catsBySector.set(c.sector_id, a); }
  const canDeleteSector = (id: string) => !usedSector.has(id) && !(catsBySector.get(id) ?? []).some((cid) => usedCategory.has(cid));
  // exportação de Setores+Categorias e de SLA (mesmas colunas dos modelos de importação)
  const ticketStructRows: (string | number | null)[][] = [
    ...ticketCategoryOpts.map((c) => [ticketSectorById.get(c.sector_id) ?? "", c.name]),
    ...ticketSectorOpts.filter((s) => !(catsBySector.get(s.id) ?? []).length).map((s) => [s.name, ""]),
  ];
  const ticketCatById = new Map(ticketCategoryOpts.map((c) => [c.id, c]));
  const ticketSlaRows: (string | number | null)[][] = (ticketSlas ?? []).map((s) => {
    const cat = ticketCatById.get(s.category_id);
    return [
      cat ? (ticketSectorById.get(cat.sector_id) ?? "") : "",
      cat?.name ?? "",
      s.priority ? (PRIORITY[s.priority] ?? "") : "",
      s.sla_value,
      TICKET_SLA_UNIT[s.sla_unit] ?? "",
    ];
  });
  const sectorsByManager = new Map<string, string[]>();
  for (const r of mgrSectors ?? []) { const a = sectorsByManager.get(r.user_id) ?? []; a.push(r.sector_id); sectorsByManager.set(r.user_id, a); }
  const ticketManagers = mems
    .filter((m) => m.is_active)
    .map((m) => ({
      userId: m.user_id,
      name: profById.get(m.user_id)?.full_name ?? "—",
      sectorIds: sectorsByManager.get(m.user_id) ?? [],
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));

  const chamadosTab = (
    <Tabs
      variant="sub"
      tabs={[
        {
          id: "ticket-setores",
          label: "Setores",
          content: (
            <RegistryList
              canEdit={canEdit}
              title="Setores de chamado"
              description="Áreas que atendem chamados (ex.: TI, Serviços Gerais)."
              items={ticketSectorOpts.map((s) => ({ ...s, canDelete: canDeleteSector(s.id) }))}
              createAction={createTicketSector}
              deleteAction={deleteTicketSector}
              toggleAction={setTicketSectorActive}
              placeholder="Nome do setor"
              headerAction={<>{seEdita(<ImportTicketStructureDialog />)}<ExportButton filename="chamados_setores_categorias.xlsx" sheetName="Estrutura" headers={["Setor", "Categoria"]} rows={ticketStructRows} /></>}
            />
          ),
        },
        {
          id: "ticket-categorias",
          label: "Categorias",
          content: (
            <RegistryList
              canEdit={canEdit}
              title="Categorias de chamado"
              description="Cada categoria pertence a um setor (ex.: TI → Acesso, Backup, Computador)."
              items={ticketCategoryOpts.map((c) => ({ id: c.id, name: c.name, meta: ticketSectorById.get(c.sector_id) ?? undefined, active: c.active, canDelete: !usedCategory.has(c.id) }))}
              createAction={createTicketCategory}
              deleteAction={deleteTicketCategory}
              toggleAction={setTicketCategoryActive}
              placeholder="Nome da categoria"
              metaLabel="Setor"
              emptyText="Nenhuma categoria. Cadastre setores primeiro."
              headerAction={<>{seEdita(<ImportTicketStructureDialog />)}<ExportButton filename="chamados_setores_categorias.xlsx" sheetName="Estrutura" headers={["Setor", "Categoria"]} rows={ticketStructRows} /></>}
              extraFields={
                <select name="sector_id" className="select" required style={{ width: "auto" }}>
                  <option value="">Setor…</option>
                  {ticketSectorOpts.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              }
            />
          ),
        },
        {
          id: "ticket-sla",
          label: "SLA",
          content: (
            <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem", maxWidth: 760 }}>
                {seEdita(<ImportTicketSlaDialog />)}
                <ExportButton filename="chamados_sla.xlsx" sheetName="SLA" headers={["Setor", "Categoria", "Prioridade", "Valor", "Unidade"]} rows={ticketSlaRows} />
              </div>
              <TicketSlaEditor
                mode={tenant.ticket_sla_mode === "category" ? "category" : "priority"}
                categories={ticketCategoryOpts.map((c) => ({ id: c.id, name: c.name, sectorName: ticketSectorById.get(c.sector_id) ?? "—" }))}
                slas={(ticketSlas ?? []).map((s) => ({ category_id: s.category_id, priority: s.priority, sla_value: s.sla_value, sla_unit: s.sla_unit }))}
                canEdit={canEdit}
              />
            </div>
          ),
        },
        {
          id: "ticket-gestores",
          label: "Gestores",
          content: <TicketManagersEditor members={ticketManagers} sectors={ticketSectorOpts.map((s) => ({ id: s.id, name: s.name }))} canEdit={canEdit} />,
        },
      ]}
    />
  );

  const tabs: Tab[] = [
    { id: "empresa", label: "Empresa", content: empresaTab },
    { id: "estrutura", label: "Estrutura", content: estruturaTab },
    { id: "usuarios", label: "Colaboradores", content: usuariosTab },
    { id: "sdpo", label: "Programa de Excelência", content: sdpoTab },
    { id: "chamados", label: "Chamados", content: chamadosTab },
    {
      id: "rv",
      label: "Remuneração variável",
      content: (
        <Tabs
          variant="sub"
          tabs={[
            { id: "rv-valores", label: "Valores", content: <RvConfigEditor positions={funcoesDaEquipe ? posOpts.filter((p) => funcoesDaEquipe.has(p.id)) : posOpts} members={rvMembersDaAlcada} configs={rvConfigs} alvos={importTargets} unidades={(units ?? []).map((u) => u.name)} canEdit={canEditDP} /> },
            { id: "rv-redutores", label: "Redutores", content: <RvReducerEditor regras={reducerRules} tiposPunicao={sanctionTypeOpts.filter((t) => t.active)} canEdit={canEditDP} /> },
          ]}
        />
      ),
    },
    {
      id: "feedbacks",
      label: "Feedbacks",
      content: (
        <div>
          <FeedbackCadenceEditor
            departments={deptOpts}
            positions={posOpts}
            rules={(fbCadenceRules ?? []).map((r) => ({ id: r.id, departmentId: r.department_id, positionId: r.position_id, cadenceDays: r.cadence_days }))}
            canEdit={canEdit}
          />
          <RegistryList
              canEdit={canEdit}
            title="Competências / valores"
            description="Competências marcáveis nos feedbacks. Desative as que saíram de uso. O histórico será mantido."
            items={(fbCompsData ?? []).map((c) => ({ id: c.id, name: c.name, active: c.active, canDelete: !usedCompetency.has(c.id) }))}
            createAction={addFeedbackCompetencyForm}
            deleteAction={removeFeedbackCompetencyForm}
            toggleAction={toggleFeedbackCompetencyForm}
            placeholder="Ex.: Comunicação, Foco no cliente, Colaboração"
          />
        </div>
      ),
    },
    {
      id: "punicoes",
      label: "Punições",
      content: (
        <Tabs
          variant="sub"
          tabs={[
            {
              id: "pun-infracoes",
              label: "Tipos de infração",
              content: <InfractionTypesManager rows={infractionRows} canEdit={canEditDP} />,
            },
            {
              id: "pun-tipos",
              label: "Tipos de punição",
              content: (
                <RegistryList
                  canEdit={canEditDP}
                  title="Tipos de punição"
                  description="As sanções previstas nas regras da empresa. O quanto cada uma reduz da RV fica em Remuneração variável › Redutores."
                  items={sanctionTypeOpts.map((t) => ({ id: t.id, name: t.name, active: t.active, canDelete: !sanctionRows.some((s2) => s2.typeId === t.id) }))}
                  createAction={createSanctionType}
                  deleteAction={deleteSanctionType}
                  toggleAction={setSanctionTypeActive}
                  placeholder="Ex.: Advertência escrita"
                />
              ),
            },
            {
              id: "pun-registro",
              label: "Registro direto",
              content: (
                <SanctionsManager
                  members={rvMembers.map((m) => ({ id: m.userId, name: m.name }))}
                  alvos={importTargets}
                  unidades={(units ?? []).map((u) => u.name)}
                  types={sanctionTypeOpts}
                  sanctions={sanctionRows}
                  cortaRv={punicaoCortaRv}
                  canEdit={canEditDP}
                />
              ),
            },
          ]}
        />
      ),
    },
    {
      id: "absenteismos",
      label: "Absenteísmos",
      content: (
        <Tabs
          variant="sub"
          tabs={[
            {
              id: "abs-tipos",
              label: "Tipos de absenteísmo",
              content: (
                <AbsenceTypesManager
                  rows={absenceTypeRows}
                  canEdit={canEditDP}
                  kindsComRedutor={kindsComRedutorAtivo}
                />
              ),
            },
            {
              id: "abs-comunicado",
              label: "Comunicado por e-mail",
              content: (
                <AbsenteismoRecipientsManager
                  rows={recipientRows}
                  gestores={gestoresAlcancados}
                  hierarquias={(hierarchies ?? []).filter((h) => h.active).map((h) => ({ id: h.id, name: h.name }))}
                  cargos={(positions ?? []).filter((p) => p.active).map((p) => ({ id: p.id, name: p.name }))}
                  unidades={(units ?? []).map((u) => ({ id: u.id, name: u.name }))}
                  pessoas={pessoasDoComunicado}
                  canEdit={canEditDP}
                  temChaveDeEmail={integrationFlags?.hasResend ?? false}
                />
              ),
            },
            {
              id: "abs-entrevista",
              label: "Entrevista",
              content: <EntrevistaConfig link={linkDaEntrevista} canEdit={canEditDP} />,
            },
            {
              id: "abs-cid",
              label: "Tabela CID",
              content: <CidTableViewer total={cidTotal ?? 0} />,
            },
          ]}
        />
      ),
    },
    { id: "ferias", label: "Férias", content: feriasTab },
    {
      id: "seguranca",
      label: "Segurança",
      content: segurancaSoCnh ? (
        <Tabs variant="sub" tabs={[{ id: "seg-cnh", label: "CNH e Toxicológico", content: <ParametrosDaCnh /> }]} />
      ) : (
        <Tabs
          variant="sub"
          initialId={aba === "seguranca" ? sub : undefined}
          tabs={[
            {
              id: "seg-tipos",
              label: "Tipos de relato",
              content: (
                <SegCatalogoManager
                  kind="tipo"
                  rows={(segTiposData ?? []).map((r) => ({
                    id: r.id, name: r.name, natureza: r.natureza,
                    description: r.description, image_path: r.image_path, active: r.active,
                  }))}
                  canEdit={canEdit}
                />
              ),
            },
            {
              id: "seg-locais",
              label: "Locais",
              content: (
                <SegCatalogoManager
                  kind="local"
                  rows={(segLocaisData ?? []).map((r) => ({
                    id: r.id, name: r.name, description: r.description,
                    image_path: r.image_path, active: r.active,
                    tipoIds: (segLocalTipos ?? []).filter((v) => v.local_id === r.id).map((v) => v.tipo_id),
                  }))}
                  tipos={(segTiposData ?? []).map((t) => ({ id: t.id, name: t.name, active: t.active }))}
                  canEdit={canEdit}
                />
              ),
            },
            {
              id: "seg-areas",
              label: "Áreas",
              content: (
                <SegCatalogoManager
                  kind="area"
                  rows={(segAreasData ?? []).map((r) => ({
                    id: r.id, name: r.name, local_id: r.local_id, description: r.description,
                    image_path: r.image_path, active: r.active,
                  }))}
                  locais={(segLocaisData ?? []).filter((l) => l.active).map((l) => ({ id: l.id, name: l.name }))}
                  canEdit={canEdit}
                />
              ),
            },
            {
              id: "seg-ocorrencias",
              label: "Ocorrências",
              content: (
                <SegOcorrenciasManager
                  canEdit={canEdit}
                  rows={(segOcorrenciasData ?? []).map((o) => ({
                    id: o.id, name: o.name, description: o.description,
                    image_path: o.image_path, active: o.active,
                    tipoIds: (segOcTipos ?? []).filter((v) => v.ocorrencia_id === o.id).map((v) => v.tipo_id),
                    localIds: (segOcLocais ?? []).filter((v) => v.ocorrencia_id === o.id).map((v) => v.local_id),
                    areaIds: (segOcAreas ?? []).filter((v) => v.ocorrencia_id === o.id).map((v) => v.area_id),
                  }))}
                  tipos={(segTiposData ?? []).filter((t) => t.active).map((t) => ({ id: t.id, name: t.name }))}
                  locais={(segLocaisData ?? []).filter((l) => l.active).map((l) => ({ id: l.id, name: l.name }))}
                  areas={(segAreasData ?? []).filter((a) => a.active).map((a) => ({ id: a.id, name: a.name }))}
                />
              ),
            },
            {
              id: "seg-causas",
              label: "Causas-raiz",
              content: (
                <SegCatalogoManager
                  kind="causa"
                  rows={(segCausasData ?? []).map((r) => ({
                    id: r.id, name: r.name, description: r.description,
                    image_path: null, active: r.active,
                  }))}
                  canEdit={canEdit}
                />
              ),
            },
            {
              id: "seg-blitz-meios",
              label: "Meios de transporte",
              content: (
                <SegCatalogoManager
                  kind="meio"
                  rows={(blitzMeiosData ?? []).map((r) => ({
                    id: r.id, name: r.name, description: null,
                    image_path: r.image_path, active: r.active, tem_veiculo: r.tem_veiculo,
                  }))}
                  canEdit={canEdit}
                />
              ),
            },
            {
              id: "seg-blitz-perguntas",
              label: "Perguntas da blitz",
              content: (
                <SegBlitzPerguntasManager
                  canEdit={canEdit}
                  canGerir={canEdit || souDaEquipeSeg}
                  rows={(blitzPerguntasData ?? []).map((q) => ({
                    id: q.id, name: q.name, active: q.active,
                    meioIds: (blitzPerguntaMeios ?? []).filter((v) => v.pergunta_id === q.id).map((v) => v.meio_id),
                  }))}
                  meios={(blitzMeiosData ?? []).filter((m) => m.active).map((m) => ({ id: m.id, name: m.name }))}
                />
              ),
            },
            {
              id: "seg-blitz-motivos",
              label: "Motivos de bloqueio",
              content: (
                <SegCatalogoManager
                  kind="blitz_motivo"
                  rows={(blitzMotivosData ?? []).map((r) => ({
                    id: r.id, name: r.name, description: null, image_path: null, active: r.active,
                  }))}
                  canEdit={canEdit}
                />
              ),
            },
            {
              id: "seg-blitz-publico",
              label: "Público da blitz",
              content: (
                <BlitzPublicoManager
                  canEdit={canEdit}
                  config={blitzPublicoConfig}
                  pessoas={rvMembers.map((m) => ({ id: m.userId, name: m.name, code: m.code }))}
                />
              ),
            },
            {
              // a primeira blitz educativa e como a tratativa abre (LUIZ, 18/11/2026)
              id: "seg-blitz-regras",
              label: "Regras da blitz",
              content: <BlitzRegrasManager canEdit={canEdit} regras={regrasDaLinha(segSettingsData)} />,
            },
            {
              // CNH e Toxicológico (LUIZ, 11/12/2026): funções, avisos e quem recebe o resumo
              id: "seg-cnh",
              label: "CNH e Toxicológico",
              content: <ParametrosDaCnh />,
            },
            {
              id: "seg-veiculos",
              label: "Veículos",
              content: (
                <SegVeiculosManager
                  canEdit={canEdit}
                  rows={(veiculosData ?? []).map((v) => ({
                    id: v.id, userId: v.user_id,
                    pessoa: nomePorUser.get(v.user_id) ?? null,
                    meioId: v.meio_id, placa: v.placa,
                    tipoDescricao: v.tipo_descricao, propriedade: v.propriedade, cor: v.cor, active: v.active,
                  }))}
                  meios={(blitzMeiosData ?? []).filter((m) => m.active && m.tem_veiculo).map((m) => ({ id: m.id, name: m.name }))}
                  pessoas={rvMembers.map((m) => ({ id: m.userId, name: m.name }))}
                />
              ),
            },
            {
              id: "seg-programa",
              label: "Programa de Excelência",
              content: (
                // dois vínculos, um por origem da ação: relato e acidente caem
                // em itens vizinhos do mesmo bloco, e trocar um pelo outro
                // sujaria a pontuação dos dois
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))", gap: "1rem" }}>
                  <SegProgramaVinculo
                    canEdit={canEdit}
                    alvo="relato"
                    atual={segSettingsData?.relato_item_id ?? null}
                    itens={itensDoPrograma}
                  />
                  <SegProgramaVinculo
                    canEdit={canEdit}
                    alvo="acidente"
                    atual={segSettingsData?.acidente_item_id ?? null}
                    itens={itensDoPrograma}
                  />
                </div>
              ),
            },
            {
              id: "seg-equipe",
              label: "Equipe de segurança",
              content: (
                <SegEquipeManager
                  people={rvMembers.map((m) => ({ id: m.userId, name: m.name }))}
                  selectedIds={(segEquipeData ?? []).map((e) => e.user_id)}
                  canEdit={canEdit}
                />
              ),
            },
          ]}
        />
      ),
    },
    { id: "salas", label: "Salas", content: salasTab },
    { id: "feriados", label: "Calendário e Feriados", content: feriadosTab },
  ];

  // a barra mostra as abas da pessoa (ver ABAS lá em cima); o conteúdo, só a aberta
  const tabsVisiveis = tabs.filter((t) => abasDaPessoa.includes(t.id));
  const conteudoDaAba = tabs.find((t) => t.id === abaAtiva)?.content ?? null;

  return (
    <div>
      <PageHeader title="Configurações" subtitle="Empresa, usuários, unidades e estrutura organizacional." />
      {/* Sem este aviso, a tela em consulta parece a tela normal com defeito:
          a pessoa procura o botão de adicionar, não acha, e conclui que quebrou. */}
      {!canEdit && (!isHr || isGerencial) && (
        <div
          className="card"
          style={{
            display: "flex", alignItems: "center", gap: "0.55rem",
            padding: "0.7rem 0.95rem", marginBottom: "1.1rem",
            fontSize: "0.85rem", borderLeft: "3px solid var(--mh-primary-500)",
          }}
        >
          <Eye size={16} style={{ color: "var(--mh-primary-500)", flexShrink: 0 }} />
          <span>
            <strong>{isHr ? "Consulta fora do departamento pessoal." : "Somente leitura."}</strong>{" "}
            <span className="muted">
              {isGente && !isGerencial
                ? "Você enxerga os colaboradores da empresa inteira, com dados pessoais, afastamentos e histórico. Alterações são feitas pelo departamento pessoal, pelo proprietário ou por um administrador."
                : isGestor
                ? "Você enxerga as regras e os cadastros da empresa e, onde há dados de pessoas (colaboradores, ausências, punições e remuneração variável), só a sua equipe. Alterações são feitas pelo proprietário, por um administrador ou pelo DP."
                : isHr
                  ? "Você altera as abas do departamento pessoal. O resto da configuração da empresa fica em consulta: alterações ali são feitas pelo proprietário ou por um administrador."
                  : "Você enxerga toda a configuração da empresa, mas alterações são feitas pelo proprietário ou por um administrador."}
            </span>
          </span>
        </div>
      )}
      {/* `?aba=ferias` abre direto numa aba (o atalho do módulo Férias usa) */}
      <AbasPorLink abas={tabsVisiveis.map(({ id, label }) => ({ id, label }))} ativa={abaAtiva}>
        {conteudoDaAba}
      </AbasPorLink>
    </div>
  );
}
