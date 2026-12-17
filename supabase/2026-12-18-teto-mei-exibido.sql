-- =============================================================================
-- Nexa — teto MEI: o alerta só some depois de VISTO (RF-015) · 2026-12-18
-- Complementa 2026-12-18-entrega3-teto-mei.sql (achado crítico da revisão).
--
-- Idempotente; uma transação só. Reversão: bloco em supabase/ROLLBACK.sql.
--
-- O PROBLEMA: o alerta era devolvido só na chamada que o INSERIA. Se o painel
-- recarregasse no meio (resposta descartada) ou o WhatsApp falhasse no envio,
-- o alerta ficava gravado como "já disparado" e nunca era mostrado no ano.
--
-- A CORREÇÃO: coluna `exibido_em`. O registro continua uma vez por ano e nível
-- (UNIQUE), mas as funções devolvem o alerta PENDENTE (exibido_em null) de
-- maior nível enquanto o faturamento seguir acima dele. Quem mostra marca como
-- visto: o painel quando o usuário fecha o aviso, o bot depois de enviar.
-- Marcar um nível marca também os menores (100 visto ⇒ 80 não aparece depois).
-- No pulo direto para 100%, o 80 já nasce visto (decisão do dono: só o 100).
-- =============================================================================

begin;

alter table public.alertas_teto add column if not exists exibido_em timestamptz;
comment on column public.alertas_teto.exibido_em is
  'RF-015: quando o usuário viu o alerta (fechou no painel / mensagem do bot enviada). Null = pendente.';

-- Núcleo: registra o que cruzou e devolve o pendente de maior nível.
create or replace function public._registrar_alertas_teto(
  p_user   uuid,
  p_perfil uuid,
  p_ano    int,
  p_origem text
) returns table (nivel smallint, faturamento numeric, teto numeric)
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_total numeric;
  v_teto  numeric;
  v_nivel smallint;
begin
  if p_user is null or p_perfil is null or p_ano is null
     or p_ano not between 2000 and 2999
     or p_origem is null or p_origem not in ('painel', 'bot') then
    raise exception 'parametros_invalidos';
  end if;

  if not exists (select 1 from public.perfis p
                 where p.id = p_perfil and p.user_id = p_user and p.tipo = 'mei') then
    return;
  end if;

  select c.valor into v_teto
    from public.config_oficial c
   where c.chave = 'teto_mei'
     and c.vigencia_inicio <= make_date(p_ano, 1, 1)
     and (c.vigencia_fim is null or c.vigencia_fim >= make_date(p_ano, 1, 1))
   order by c.vigencia_inicio desc
   limit 1;
  if v_teto is null or v_teto <= 0 then
    return;
  end if;

  select coalesce(sum(t.amount), 0) into v_total
    from public.transactions t
   where t.user_id = p_user
     and t.perfil_id = p_perfil
     and t.type = 'income'
     and t.transferencia_id is null
     and t.date between make_date(p_ano, 1, 1) and make_date(p_ano, 12, 31);

  if v_total >= v_teto then
    insert into public.alertas_teto as a
      (user_id, perfil_id, ano, nivel, faturamento_no_disparo, teto_vigente, origem)
    values (p_user, p_perfil, p_ano, 100, v_total, v_teto, p_origem)
    on conflict on constraint alertas_teto_user_ano_nivel_key do nothing;
    -- Pulo direto: o 80 nasce visto (só o 100 é mostrado).
    insert into public.alertas_teto as a
      (user_id, perfil_id, ano, nivel, faturamento_no_disparo, teto_vigente, origem, exibido_em)
    values (p_user, p_perfil, p_ano, 80, v_total, v_teto, p_origem, now())
    on conflict on constraint alertas_teto_user_ano_nivel_key do nothing;
  elsif v_total >= 0.8 * v_teto then
    insert into public.alertas_teto as a
      (user_id, perfil_id, ano, nivel, faturamento_no_disparo, teto_vigente, origem)
    values (p_user, p_perfil, p_ano, 80, v_total, v_teto, p_origem)
    on conflict on constraint alertas_teto_user_ano_nivel_key do nothing;
  end if;

  -- Pendente de maior nível que o faturamento ainda sustenta.
  select a.nivel into v_nivel
    from public.alertas_teto a
   where a.user_id = p_user and a.ano = p_ano and a.exibido_em is null
     and v_total >= (a.nivel / 100.0) * v_teto
   order by a.nivel desc
   limit 1;

  if v_nivel is not null then
    nivel := v_nivel; faturamento := v_total; teto := v_teto;
    return next;
  end if;
  return;
end $$;

revoke all on function public._registrar_alertas_teto(uuid, uuid, int, text) from public, anon, authenticated, service_role;

-- Marcar como visto: núcleo + painel (auth.uid()) + bot (service_role).
create or replace function public._marcar_alerta_teto_exibido(p_user uuid, p_ano int, p_nivel int)
returns void
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  update public.alertas_teto
     set exibido_em = now()
   where user_id = p_user and ano = p_ano and nivel <= p_nivel and exibido_em is null;
$$;
revoke all on function public._marcar_alerta_teto_exibido(uuid, int, int) from public, anon, authenticated, service_role;

create or replace function public.marcar_alerta_teto_exibido(p_ano int, p_nivel int)
returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'nao_autorizado';
  end if;
  perform public._marcar_alerta_teto_exibido(auth.uid(), p_ano, p_nivel);
end $$;
comment on function public.marcar_alerta_teto_exibido(int, int) is
  'RF-015 (painel): o usuário logado fechou o alerta de teto; marca o nível e os menores como vistos.';
revoke all on function public.marcar_alerta_teto_exibido(int, int) from public, anon, authenticated;
grant execute on function public.marcar_alerta_teto_exibido(int, int) to authenticated;

create or replace function public.marcar_alerta_teto_exibido_servidor(p_user uuid, p_ano int, p_nivel int)
returns void
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  select public._marcar_alerta_teto_exibido(p_user, p_ano, p_nivel);
$$;
comment on function public.marcar_alerta_teto_exibido_servidor(uuid, int, int) is
  'RF-015 (bot): mensagem com o alerta enviada; marca como visto. Só service_role.';
revoke all on function public.marcar_alerta_teto_exibido_servidor(uuid, int, int) from public, anon, authenticated;
grant execute on function public.marcar_alerta_teto_exibido_servidor(uuid, int, int) to service_role;

commit;
