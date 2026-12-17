-- =============================================================================
-- Nexa — Entrega 3: termômetro do teto MEI e alertas de 80% / 100%
-- (RF-014, RF-015) · 2026-12-18
--
-- Idempotente: rodar de novo não duplica nem apaga nada. Roda numa transação só
-- (begin/commit): ou entra tudo, ou nada. Reversão: bloco em supabase/ROLLBACK.sql.
--
-- O que faz (só acrescenta; nenhum dado existente é alterado ou apagado):
--   1. alertas_teto (RF-015): um alerta por usuário, ano civil e nível (80/100).
--      Leitura só do próprio usuário; escrita só pelas funções abaixo/service_role.
--   2. faturamento_mei(p_perfil, p_ano) (RF-014): recebido, a receber e teto
--      vigente (config_oficial 'teto_mei', RF-013). SECURITY INVOKER: a RLS filtra.
--   3. _registrar_alertas_teto (núcleo, SECURITY DEFINER, sem grant) +
--      registrar_alertas_teto (painel, authenticated, origem 'painel') +
--      registrar_alertas_teto_servidor (bot, service_role, origem 'bot').
--
-- REGRA (decisão do dono): faturamento = todas as ENTRADAS do perfil MEI no ano
-- civil, recebidas ou não, sem pernas de transferência. Cruzou 100%: grava 100
-- e 80 (o 80 não é mais enviado depois) e devolve só o 100. Cruzou 80%: grava e
-- devolve o 80. Cada nível sai uma vez por ano por usuário (UNIQUE + on conflict
-- do nothing returning: duas chamadas simultâneas não disparam em dobro).
--
-- AVISOS
--   * Só cria objetos novos. A FK nova pega SHARE ROW EXCLUSIVE em perfis por
--     instantes (tabela pequena); transactions não é alterada.
--   * Teto proporcional (MEI aberto no meio do ano, RF-014 Should / RF-032) NÃO
--     entra aqui: regra [CONFIRMAR com o contador].
-- =============================================================================

begin;

-- 1) alertas_teto (RF-015) ----------------------------------------------------
create table if not exists public.alertas_teto (
  id                     uuid primary key default gen_random_uuid(),
  user_id                uuid not null references auth.users (id) on delete cascade,
  perfil_id              uuid not null,
  ano                    int  not null,
  nivel                  smallint not null,
  faturamento_no_disparo numeric not null,
  teto_vigente           numeric not null,
  origem                 text not null,
  template_enviado_em    timestamptz,            -- gancho: template pago da Meta (alerta vindo do painel)
  created_at             timestamptz not null default now(),
  constraint alertas_teto_perfil_user_fkey
    foreign key (perfil_id, user_id) references public.perfis (id, user_id) on delete cascade,
  constraint alertas_teto_user_ano_nivel_key unique (user_id, ano, nivel),
  constraint alertas_teto_nivel_check  check (nivel in (80, 100)),
  constraint alertas_teto_origem_check check (origem in ('painel', 'bot'))
);

comment on table public.alertas_teto is
  'RF-015: alertas de teto MEI (80% e 100%) já disparados; um por usuário, ano civil e nível. Escrita só via registrar_alertas_teto*.';
comment on column public.alertas_teto.template_enviado_em is
  'RF-015: quando o template pago da Meta foi enviado (alerta originado no painel). Null = ainda não enviado / veio do bot (vai na própria resposta).';

-- user_id já é coberto pelo UNIQUE (user_id, ano, nivel); este cobre o ON DELETE CASCADE do perfil.
create index if not exists alertas_teto_perfil_user_idx
  on public.alertas_teto (perfil_id, user_id);

alter table public.alertas_teto enable row level security;

drop policy if exists "alertas_teto_select_own" on public.alertas_teto;
create policy "alertas_teto_select_own" on public.alertas_teto
  for select to authenticated using (auth.uid() = user_id);
-- Sem policy de escrita: só as funções SECURITY DEFINER e o service_role escrevem.
revoke all on public.alertas_teto from public, anon, authenticated;
grant select on public.alertas_teto to authenticated;
grant all on public.alertas_teto to service_role;


-- 2) faturamento_mei (RF-014) -------------------------------------------------
-- SECURITY INVOKER: quem chama só soma o que a RLS de transactions deixa ver.
-- Teto: linha de 'teto_mei' com vigência mais recente que cobre 1º/jan do ano.
create or replace function public.faturamento_mei(p_perfil uuid, p_ano int)
returns table (recebido numeric, a_receber numeric, teto numeric)
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select
    coalesce(sum(t.amount) filter (where t.is_paid is true), 0)      as recebido,
    coalesce(sum(t.amount) filter (where t.is_paid is not true), 0)  as a_receber,
    (select c.valor
       from public.config_oficial c
      where c.chave = 'teto_mei'
        and c.vigencia_inicio <= make_date(p_ano, 1, 1)
        and (c.vigencia_fim is null or c.vigencia_fim >= make_date(p_ano, 1, 1))
      order by c.vigencia_inicio desc
      limit 1)                                                        as teto
  from public.transactions t
  where t.perfil_id = p_perfil
    and t.type = 'income'
    and t.transferencia_id is null
    and t.date between make_date(p_ano, 1, 1) and make_date(p_ano, 12, 31);
$$;

comment on function public.faturamento_mei(uuid, int) is
  'RF-014: faturamento do perfil MEI no ano civil (entradas sem transferência): recebido, a receber e teto vigente (config_oficial). Null em teto = sem valor cadastrado.';

revoke all on function public.faturamento_mei(uuid, int) from public, anon, authenticated;
-- service_role (bot, cliente admin) ignora a RLS: o filtro por perfil_id é o que
-- limita a soma; o bot só passa perfil já conferido como do usuário.
grant execute on function public.faturamento_mei(uuid, int) to authenticated, service_role;


-- 3) Registro dos alertas (RF-015) --------------------------------------------
-- 3a) Núcleo. SECURITY DEFINER (grava em alertas_teto sem policy de escrita);
--     sem grant: só os wrappers chamam. Filtra tudo por p_user.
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
  v_n100  smallint;
  v_n80   smallint;
begin
  if p_user is null or p_perfil is null or p_ano is null
     or p_ano not between 2000 and 2999
     or p_origem is null or p_origem not in ('painel', 'bot') then
    raise exception 'parametros_invalidos';
  end if;

  -- Perfil do próprio usuário e MEI; senão, nada a fazer.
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

  -- Todas as entradas (recebidas ou não), sem pernas de transferência.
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
    on conflict on constraint alertas_teto_user_ano_nivel_key do nothing
    returning a.nivel into v_n100;

    -- 80 também fica gravado (não dispara depois), mas não é devolvido.
    insert into public.alertas_teto as a
      (user_id, perfil_id, ano, nivel, faturamento_no_disparo, teto_vigente, origem)
    values (p_user, p_perfil, p_ano, 80, v_total, v_teto, p_origem)
    on conflict on constraint alertas_teto_user_ano_nivel_key do nothing;

    if v_n100 is not null then
      nivel := 100; faturamento := v_total; teto := v_teto;
      return next;
    end if;

  elsif v_total >= 0.8 * v_teto then
    insert into public.alertas_teto as a
      (user_id, perfil_id, ano, nivel, faturamento_no_disparo, teto_vigente, origem)
    values (p_user, p_perfil, p_ano, 80, v_total, v_teto, p_origem)
    on conflict on constraint alertas_teto_user_ano_nivel_key do nothing
    returning a.nivel into v_n80;

    if v_n80 is not null then
      nivel := 80; faturamento := v_total; teto := v_teto;
      return next;
    end if;
  end if;

  return;
end $$;

comment on function public._registrar_alertas_teto(uuid, uuid, int, text) is
  'RF-015 (interno): grava os alertas de teto que o faturamento cruzou e devolve só o que disparou agora. Chamar pelos wrappers.';

revoke all on function public._registrar_alertas_teto(uuid, uuid, int, text) from public, anon, authenticated;

-- 3b) Painel: o usuário logado, para si mesmo.
create or replace function public.registrar_alertas_teto(p_perfil uuid, p_ano int)
returns table (nivel smallint, faturamento numeric, teto numeric)
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'nao_autorizado';
  end if;
  return query select r.nivel, r.faturamento, r.teto
               from public._registrar_alertas_teto(v_uid, p_perfil, p_ano, 'painel') r;
end $$;

comment on function public.registrar_alertas_teto(uuid, int) is
  'RF-015 (painel): registra/devolve o alerta de teto que disparou agora para o usuário logado (origem painel).';

revoke all on function public.registrar_alertas_teto(uuid, int) from public, anon, authenticated;
grant execute on function public.registrar_alertas_teto(uuid, int) to authenticated;

-- 3c) Bot do WhatsApp (service_role): qualquer usuário.
create or replace function public.registrar_alertas_teto_servidor(p_user uuid, p_perfil uuid, p_ano int)
returns table (nivel smallint, faturamento numeric, teto numeric)
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
begin
  return query select r.nivel, r.faturamento, r.teto
               from public._registrar_alertas_teto(p_user, p_perfil, p_ano, 'bot') r;
end $$;

comment on function public.registrar_alertas_teto_servidor(uuid, uuid, int) is
  'RF-015 (bot): registra/devolve o alerta de teto que disparou agora (origem bot). Só service_role.';

revoke all on function public.registrar_alertas_teto_servidor(uuid, uuid, int) from public, anon, authenticated;
grant execute on function public.registrar_alertas_teto_servidor(uuid, uuid, int) to service_role;

commit;
