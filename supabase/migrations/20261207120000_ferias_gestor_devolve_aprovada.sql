-- Férias: o gestor devolve uma previsão que aguarda o DP (LUIZ, 07/12/2026).
--
-- Depois de aprovada pelo gestor, a previsão vai para a fila de efetivação do
-- DP, e só o DP conseguia devolvê-la. Às vezes ela precisa ser corrigida antes
-- de o DP efetivar, e o gestor dependia do DP para isso. Agora o gestor da
-- cadeia (`manages_user`, o mesmo que aprova) também devolve, com motivo, ENQUANTO
-- ela não foi efetivada. Efetivada, nada muda: o gestor não mexe mais.
--
-- A devolução é a mesma de sempre: a previsão vira "devolvida" (reprovada),
-- quem a abriu corrige e reenvia (`ferias_reenviar`) e ela passa de novo pela
-- aprovação do gestor. Quando é o gestor quem devolve, o DP recebe um aviso de
-- que ela saiu da fila de efetivação.

do $patch$
declare
  v_def text := pg_get_functiondef('public.ferias_decidir(uuid,boolean,text)'::regprocedure);
  a1 text := $a$  elsif v_l.status = 'aprovada' and not p_aprovar then
    if not v_dp then
      raise exception 'Apenas o departamento pessoal devolve uma previsão aprovada.';
    end if;$a$;
  n1 text := $a$  elsif v_l.status = 'aprovada' and not p_aprovar then
    -- o gestor da cadeia também devolve enquanto o DP não efetivou (LUIZ, 07/12/2026)
    if not (v_dp or v_gestor) then
      raise exception 'Apenas o gestor do colaborador ou o departamento pessoal devolvem uma previsão aprovada, enquanto ela não for efetivada.';
    end if;$a$;
  a2 text := $a$          'Previsão de férias devolvida',
          v_nome || ': ' || v_nota);
      end if;
    end if;
  end if;
end;$a$;
  n2 text := $a$          'Previsão de férias devolvida',
          v_nome || ': ' || v_nota);
      end if;
    end if;

    -- saiu da fila de efetivação pela mão do gestor: o DP fica sabendo
    if v_l.status = 'aprovada' and not v_dp then
      v_dp_arr := array_remove(public.ferias_destinatarios_dp(v_l.tenant_id), (select auth.uid()));
      if v_dp_arr is not null and array_length(v_dp_arr, 1) > 0 then
        perform public.notify_users_sistema(
          v_l.tenant_id, v_dp_arr, 'ferias_devolvida_gestor',
          'Férias devolvidas pelo gestor',
          v_nome || ': ' || v_novo || ' saiu da fila de efetivação para correção. Motivo: '
          || rtrim(v_nota, '. ') || '.');
      end if;
    end if;
  end if;
end;$a$;
begin
  if position(a1 in v_def) = 0 then raise exception 'ferias_decidir mudou: trecho 1 não encontrado'; end if;
  if position(a2 in v_def) = 0 then raise exception 'ferias_decidir mudou: trecho 2 não encontrado'; end if;
  v_def := replace(v_def, a1, n1);
  v_def := replace(v_def, a2, n2);
  execute v_def;
end;
$patch$;

-- A guarda da tabela também só deixava o DP passar de aprovada para devolvida.
-- Ela passa a aceitar o gestor da cadeia, como já aceitava no cancelamento.
do $patch$
declare
  v_def text := pg_get_functiondef('public.guard_ferias_solicitacao()'::regprocedure);
  a1 text := $a$or (old.status = 'aprovada'   and new.status = 'reprovada'  and v_dp)$a$;
  n1 text := $a$or (old.status = 'aprovada'   and new.status = 'reprovada'  and (v_gestor or v_dp))$a$;
begin
  if position(a1 in v_def) = 0 then raise exception 'guard_ferias_solicitacao mudou: trecho não encontrado'; end if;
  execute replace(v_def, a1, n1);
end;
$patch$;

revoke execute on function public.ferias_decidir(uuid, boolean, text) from public, anon;
grant execute on function public.ferias_decidir(uuid, boolean, text) to authenticated;
revoke execute on function public.guard_ferias_solicitacao() from public, anon, authenticated;
