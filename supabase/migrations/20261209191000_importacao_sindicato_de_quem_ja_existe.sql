-- Importação: o sindicato também de quem já está cadastrado (LUIZ, 09/12/2026).
--
-- O caminho comum de quem já existe termina num `continue` antes do bloco das
-- unidades, onde a migração anterior gravava o sindicato: só a admissão nova e a
-- recontratação passavam por lá. Aqui o sindicato entra também nesse caminho, e
-- a troca aparece na prévia ("Sindicato: A -> B") em vez de "nada a mudar".

do $do$
declare
  v_def text;
  v_novo text;
begin
  v_def := pg_get_functiondef('public.admin_import_employees(jsonb,text,boolean)'::regprocedure);

  v_novo := replace(v_def, $a$  v_sind uuid; v_sindicatos int := 0;$a$,
                           $a$  v_sind uuid; v_sindicatos int := 0; v_sind_mudou boolean; v_sind_de text;$a$);
  if v_novo = v_def then raise exception 'âncora das variáveis do sindicato'; end if;
  v_def := v_novo;

  v_novo := replace(v_def, $a$          -- quais campos a linha muda, para a prévia dizer (antes do update)$a$,
$a$          -- sindicato (LUIZ, 09/12/2026): só o arquivo do Domínio traz; vazio não mexe
          v_sind_mudou := false;
          if nullif(trim(r->>'union_name'), '') is not null then
            v_sind := public.sindicato_garantir(v_tenant, r->>'union_code', r->>'union_name');
            select s.name into v_sind_de from public.memberships m left join public.sindicatos s on s.id = m.sindicato_id
             where m.id = v_existing_mid;
            update public.memberships set sindicato_id = v_sind
             where id = v_existing_mid and sindicato_id is distinct from v_sind;
            if found then
              v_sind_mudou := true;
              v_sindicatos := v_sindicatos + 1;
              v_updated := v_updated + 1;
              v_updated_list := v_updated_list || jsonb_build_object(
                'nome', trim(r->>'full_name'), 'cpf', v_cpf,
                'motivo', 'Sindicato: ' || coalesce(v_sind_de, '(vazio)') || ' -> ' || (select name from public.sindicatos where id = v_sind),
                'tipo', 'sindicato');
            end if;
          end if;

          -- quais campos a linha muda, para a prévia dizer (antes do update)$a$);
  if v_novo = v_def then raise exception 'âncora da prévia de quem já existe'; end if;
  v_def := v_novo;

  v_novo := replace(v_def, $a$          elsif not v_muda and not v_adm_fix$a$,
                           $a$          elsif not v_muda and not v_adm_fix and not v_sind_mudou$a$);
  if v_novo = v_def then raise exception 'âncora do "nada a mudar"'; end if;
  execute v_novo;
end;
$do$;
revoke execute on function public.admin_import_employees(jsonb, text, boolean) from public, anon;

notify pgrst, 'reload schema';
