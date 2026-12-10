import { requireContext, getMembers } from "@/lib/tenant";
import { getModuleAccess } from "@/lib/module-access";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/admin";
import { paginaDoFeed, publicacaoDoFeed } from "@/lib/actions/feed";
import { saudacao, tempoRelativo, ABRIR_PUBLICACAO, type PaginaDoFeed } from "@/lib/feed";
import { hojeEmSaoPaulo, rotuloDoDia, type BannerDoInicio, type ComunicadoRecente, type DataProxima, type ParaVoce, type ReuniaoProxima } from "@/lib/inicio";
import { PageHeader } from "@/components/ui/PageHeader";
import { BannerComunicados } from "@/components/inicio/BannerComunicados";
import { InicioFeed } from "@/components/inicio/InicioFeed";
import { InicioLateral } from "@/components/inicio/InicioLateral";
import { daUnidade, itensDoPeriodo, somarDias, type DadosDoPeriodo } from "@/lib/calendario";
import type { SituacaoDasRegras } from "@/components/inicio/RegrasDeUso";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** No banner do Feed, até 5 comunicados ao mesmo tempo (os mais recentes). */
const MAX_BANNERS = 5;
const MAX_COMUNICADOS = 4;
const MAX_REUNIOES = 4;

/**
 * Feed (LUIZ, 07/12/2026; chamado "Início" até 08/12): a rede social da
 * empresa no lugar do Dashboard vazio. Todos entram aqui, o Operacional inclusive (a tela saiu do acesso
 * por nível, FORA_DA_REGRA). Banner dos comunicados, saudação, feed e a
 * lateral com o que é da pessoa. `?publicacao=<id>` abre uma publicação no
 * topo (aviso do sino e do celular).
 */
export default async function InicioPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [ctx, { state }, params] = await Promise.all([requireContext(), getModuleAccess(), searchParams]);
  const { tenant, user } = ctx;
  const supabase = await createClient();
  const hoje = hojeEmSaoPaulo();
  const carregadoEm = new Date().toISOString();
  const abrir = params[ABRIR_PUBLICACAO];
  const verAcoes = state.acoes !== "hidden";
  const verReunioes = state.reunioes !== "hidden";

  type RecebidoDb = { comunicado_id: string; visto_em: string | null; comunicados: { titulo: string; enviado_em: string | null; banner_path: string | null; banner_ate: string | null; banner_some_visto: boolean } };
  const [pagina, aberta, membros, { data: perfil }, { data: regrasDb }, { data: paraVoceDb }, reunioes, { data: recebidosDb }, { data: datasDb }, { data: calendarioDb }] = await Promise.all([
    paginaDoFeed(null),
    abrir ? publicacaoDoFeed(abrir) : Promise.resolve(null),
    getMembers(tenant.id),
    supabase.from("profiles").select("full_name, avatar_url").eq("id", user.id).maybeSingle(),
    supabase.rpc("feed_minhas_regras", { p_tenant: tenant.id }),
    supabase.rpc("inicio_para_voce", { p_tenant: tenant.id }),
    verReunioes ? proximasReunioes(supabase, tenant.id, user.id, hoje) : Promise.resolve(null),
    supabase.from("comunicado_destinatarios")
      .select("comunicado_id, visto_em, comunicados!inner(titulo, enviado_em, banner_path, banner_ate, banner_some_visto, status)")
      .eq("user_id", user.id).eq("tenant_id", tenant.id).eq("comunicados.status", "enviado"),
    supabase.rpc("inicio_datas_proximas", { p_tenant: tenant.id, p_dias: 7 }),
    // Calendário da empresa (LUIZ, 10/12/2026): os próximos 30 dias
    supabase.rpc("calendario_periodo", { p_tenant: tenant.id, p_de: hoje, p_ate: somarDias(hoje, 30) }),
  ]);
  // os da unidade da pessoa (o Feed não usa o seletor do topo); owner e admin veem todos
  const minhasUnidades = ctx.unitScope.unrestricted ? null : ctx.unitScope.allowedUnitIds;
  const proximosEventos = calendarioDb
    ? itensDoPeriodo(calendarioDb as unknown as DadosDoPeriodo)
        .filter((i) => daUnidade(i, minhasUnidades) && i.fim >= hoje)
        .slice(0, 5)
        .map((i) => ({ chave: i.chave, titulo: i.titulo, cor: i.cor, categoria: i.rotuloCategoria, quando: rotuloDoDia(i.inicio < hoje ? hoje : i.inicio, hoje), hora: i.hora }))
    : [];

  const nome = perfil?.full_name?.trim() || user.email?.split("@")[0] || "Usuário";
  const eu = { id: user.id, nome, avatar: perfil?.avatar_url ?? null };

  // quem dá para reconhecer: os ativos da empresa (uma linha por pessoa)
  const porId = new Map<string, string>();
  for (const m of membros) if (m.profile?.id && m.profile.full_name) porId.set(m.profile.id, m.profile.full_name);
  const pessoas = [...porId].map(([id, n]) => ({ id, nome: n })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));

  const pv = (paraVoceDb ?? null) as ParaVoce | null;
  const paraVoce: ParaVoce | null = pv
    ? {
        acoesAtrasadas: verAcoes ? Number(pv.acoesAtrasadas ?? 0) : 0, acoesNoPrazo: verAcoes ? Number(pv.acoesNoPrazo ?? 0) : 0,
        comunicadosNaoVistos: Number(pv.comunicadosNaoVistos ?? 0),
        entrevistas: { pendentes: Number(pv.entrevistas?.pendentes ?? 0), atrasadas: Number(pv.entrevistas?.atrasadas ?? 0) },
      }
    : null;

  const recebidos = ((recebidosDb ?? []) as unknown as RecebidoDb[])
    .filter((r) => r.comunicados.enviado_em)
    .sort((a, b) => (b.comunicados.enviado_em ?? "").localeCompare(a.comunicados.enviado_em ?? ""));
  const comunicados: ComunicadoRecente[] = recebidos.slice(0, MAX_COMUNICADOS).map((r) => ({
    id: r.comunicado_id, titulo: r.comunicados.titulo, quando: tempoRelativo(r.comunicados.enviado_em!), visto: !!r.visto_em,
  }));
  // banner no Feed (LUIZ, 08/12/2026): só com imagem e data, até o dia escolhido
  // (inclusive), e fora para quem já abriu se o comunicado pede isso
  const comBanner = recebidos
    .filter((r) => r.comunicados.banner_path && r.comunicados.banner_ate && r.comunicados.banner_ate >= hoje)
    .filter((r) => !(r.comunicados.banner_some_visto && r.visto_em))
    .slice(0, MAX_BANNERS);
  const banners = await assinarBanners(comBanner.map((r) => ({
    id: r.comunicado_id, titulo: r.comunicados.titulo, path: r.comunicados.banner_path!, someAoAbrir: r.comunicados.banner_some_visto,
  })));

  const datas: DataProxima[] = (datasDb ?? []).map((d) => ({
    userId: d.user_id,
    nome: d.nome ?? "",
    avatar: d.avatar,
    quando: rotuloDoDia(d.dia, hoje),
    hoje: d.dia === hoje,
    tipo: d.tipo === "aniversario" ? "aniversario" : "empresa",
    motivo: d.tipo === "aniversario" ? "Aniversário" : `${d.anos} ${d.anos === 1 ? "ano" : "anos"} de casa`,
  }));

  const inicial: PaginaDoFeed = "error" in pagina ? { fixadas: [], itens: [], cursor: null, haMais: false } : pagina;
  const primeiroNome = nome.split(/\s+/)[0];
  const dataDeHoje = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Sao_Paulo" }).format(new Date());

  return (
    <div>
      <PageHeader title={`${saudacao()}, ${primeiroNome}`} subtitle={`${dataDeHoje.charAt(0).toUpperCase()}${dataDeHoje.slice(1)} · ${tenant.name}`} />
      <div className="inicio-grade">
        <div className="inicio-feed" style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
          <BannerComunicados banners={banners} />
          {"error" in pagina && (
            <div className="card" style={{ padding: "0.8rem 1rem", fontSize: "0.85rem", color: "var(--mh-danger)" }}>
              Não foi possível carregar as publicações: {pagina.error}
            </div>
          )}
          {/* key: o sino, com o Feed já aberto, só troca o ?publicacao=; o feed remonta para abrir a nova */}
          <InicioFeed
            key={aberta?.id ?? "feed"}
            inicial={inicial}
            carregadoEm={carregadoEm}
            eu={eu}
            pessoas={pessoas}
            empresa={tenant.name}
            regras={(regrasDb as SituacaoDasRegras | null) ?? { versao: 1, aceitoEm: null }}
            destaque={aberta}
          />
        </div>
        <InicioLateral paraVoce={paraVoce} reunioes={reunioes} comunicados={comunicados} datas={datas} eventos={proximosEventos} />
      </div>
    </div>
  );
}

/**
 * As próximas reuniões de que a pessoa participa (ou de que é dona), da data
 * de hoje em diante. Quem foi tirado de uma reunião (meeting_series_fora) não
 * a vê aqui.
 */
async function proximasReunioes(supabase: Supabase, tenantId: string, userId: string, hoje: string): Promise<ReuniaoProxima[]> {
  const [{ data: parts }, { data: fora }] = await Promise.all([
    supabase.from("meeting_series_participants").select("series_id").eq("user_id", userId),
    supabase.from("meeting_series_fora").select("series_id").eq("user_id", userId),
  ]);
  const tirada = new Set((fora ?? []).map((f) => f.series_id));
  const ids = [...new Set((parts ?? []).map((p) => p.series_id))].filter((id) => !tirada.has(id));
  let q = supabase.from("meeting_series")
    .select("id, name, next_date, next_time, start_time, is_online")
    .eq("tenant_id", tenantId).is("deleted_at", null).eq("is_active", true)
    .gte("next_date", hoje)
    .order("next_date").order("id")
    .limit(MAX_REUNIOES * 3);
  q = ids.length > 0 ? q.or(`owner_user_id.eq.${userId},id.in.(${ids.join(",")})`) : q.eq("owner_user_id", userId);
  const { data } = await q;
  return (data ?? [])
    .filter((s) => !tirada.has(s.id) && s.next_date)
    .map((s) => ({ s, hora: (s.next_time ?? s.start_time)?.slice(0, 5) ?? null }))
    .sort((a, b) => a.s.next_date!.localeCompare(b.s.next_date!) || (a.hora ?? "99").localeCompare(b.hora ?? "99"))
    .slice(0, MAX_REUNIOES)
    .map(({ s, hora }) => ({
      id: s.id,
      nome: s.name,
      quando: `${rotuloDoDia(s.next_date!, hoje)}${hora ? ` às ${hora}` : ""}`,
      online: s.is_online,
    }));
}

/** Links (1 h) dos banners, todos de uma vez; o que não assinar fica de fora. */
async function assinarBanners(lista: { id: string; titulo: string; path: string; someAoAbrir: boolean }[]): Promise<BannerDoInicio[]> {
  if (lista.length === 0) return [];
  const { data } = await createServiceClient().storage.from("comunicados").createSignedUrls(lista.map((b) => b.path), 60 * 60);
  const url = new Map((data ?? []).filter((s) => s.path && s.signedUrl).map((s) => [s.path!, s.signedUrl]));
  return lista.flatMap((b) => (url.has(b.path) ? [{ id: b.id, titulo: b.titulo, url: url.get(b.path)!, someAoAbrir: b.someAoAbrir }] : []));
}
