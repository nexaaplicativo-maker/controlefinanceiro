-- =============================================================================
-- Nexa — teto proporcional do MEI e alerta de 120% (RF-014, RF-015, RF-032
-- parcial) · PRD v1.7 · 2026-12-19
--
-- Idempotente; uma transação só. Reversão: bloco em supabase/ROLLBACK.sql.
--
-- O que faz:
--   1. perfis.data_abertura_mei (date, opcional, só MEI) + RPC
--      definir_data_abertura_mei (perfis não tem policy de escrita).
--   2. config_oficial: teto_mei_mensal_inicio (6.750 em 2026; 9.166,67 em 2027,
--      previsão), teto_mei_tolerancia_excesso (0,20) e o teto_mei de 2027 passa
--      a previsão (LC 238/2026 art. 3º: depende da LOA 2027).
--   3. _teto_mei(abertura, ano): teto do ano — proporcional só no ano da
--      abertura (valor mensal × meses, mês de abertura inteiro); abertura em
--      ano posterior ao consultado = teto null (não calcula).
--      teto_mei_detalhe(perfil, ano): o mesmo, para o cartão e o bot.
--   4. faturamento_mei: mesma assinatura; a coluna teto passa a ser o efetivo.
--   5. alertas_teto aceita o nível 120 e guarda se o teto era proporcional;
--      _registrar_alertas_teto ganha o 120 (> teto × 1,20, estrito).
--
-- REGRAS (PRD v1.7):
--   * 120% dispara só ACIMA de teto × (1 + tolerância); exatamente 120% não.
--   * Pulo direto para > 120%: grava 100 e 80 já vistos, mostra só o 120.
--   * 100% continua em ≥ teto (decisão do dono).
--   * Sem linha de valor mensal para o ano de abertura: teto null (o código
--     nunca inventa o número). 2028 ainda não tem valor mensal [PENDENTE].
--
-- AVISOS
--   * Altera 1 linha existente da config_oficial (teto_mei 2027: previsao e
--     fonte), igual ao que já foi feito com 2028.
--   * Troca o CHECK de alertas_teto.nivel (tabela com 0 linhas em 17/12/2026).
--   * ALTER em perfis: add column nullable, sem reescrita.
-- =============================================================================

begin;

-- 1) Data de abertura do MEI (RF-032, antecipada só a data) -------------------
alter table public.perfis add column if not exists data_abertura_mei date;
comment on column public.perfis.data_abertura_mei is
  'RF-032/RF-014: data de abertura (inscrição) do CNPJ do MEI. Opcional; só MEI. Alimenta o teto proporcional.';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'perfis_data_abertura_mei_check') then
    alter table public.perfis
      add constraint perfis_data_abertura_mei_check
      check (data_abertura_mei is null or (tipo = 'mei' and data_abertura_mei >= date '1900-01-01'));
  end if;
end $$;

-- Logado: só no próprio perfil. service_role: confiável (bot, futuro).
-- p_data null = apagar a data ("não sei").
create or replace function public.definir_data_abertura_mei(p_perfil_id uuid, p_data date)
returns date
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text := coalesce(auth.jwt() ->> 'role', '');
  v_uid  uuid := auth.uid();
  v_dono uuid;
  v_tipo text;
begin
  -- Data futura não existe para um CNPJ já aberto (hoje em São Paulo).
  if p_data is not null
     and (p_data < date '1900-01-01' or p_data > (now() at time zone 'America/Sao_Paulo')::date) then
    raise exception 'data_invalida';
  end if;

  select user_id, tipo into v_dono, v_tipo
  from public.perfis where id = p_perfil_id
  for update;

  -- Mesma mensagem para "não existe" e "não é seu": não revela perfis alheios.
  if v_dono is null or (v_role <> 'service_role' and (v_uid is null or v_uid <> v_dono)) then
    raise exception 'perfil_nao_encontrado';
  end if;
  if v_tipo <> 'mei' then
    raise exception 'perfil_nao_e_mei';
  end if;

  update public.perfis set data_abertura_mei = p_data where id = p_perfil_id;
  return p_data;
end $$;

comment on function public.definir_data_abertura_mei(uuid, date) is
  'RF-032/RF-014: grava (ou apaga, com null) a data de abertura do MEI do próprio usuário.';
revoke all on function public.definir_data_abertura_mei(uuid, date) from public, anon, authenticated;
grant execute on function public.definir_data_abertura_mei(uuid, date) to authenticated, service_role;


-- 2) Valores oficiais (RF-013) -------------------------------------------------
insert into public.config_oficial (chave, valor, vigencia_inicio, vigencia_fim, fonte, previsao) values
  ('teto_mei_mensal_inicio', 6750, date '2026-01-01', date '2026-12-31',
   'LC 123/2006, art. 18-A, § 2º (limite proporcional no ano de início de atividade: R$ 6.750 por mês). https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm',
   false),
  ('teto_mei_mensal_inicio', 9166.67, date '2027-01-01', date '2027-12-31',
   'LC 238/2026, art. 2º, parágrafo único (R$ 9.166,67 por mês); Res. CGSN 198/2026. Condicionado à lei orçamentária (LC 238/2026, art. 3º). [PREVISÃO]',
   true),
  ('teto_mei_tolerancia_excesso', 0.20, date '2026-01-01', null,
   'LC 123/2006, art. 18-A, § 7º, III e IV (excesso de até 20%: efeitos no ano seguinte; acima de 20%: retroativo).',
   false)
on conflict (chave, vigencia_inicio) do nothing;

-- Teto 2027 vira previsão (mesmo padrão do 2028). Idempotente pelo "previsao = false".
update public.config_oficial
   set previsao = true,
       fonte = fonte || ' Condicionado à lei orçamentária (LC 238/2026, art. 3º). [PREVISÃO]'
 where chave = 'teto_mei'
   and vigencia_inicio = date '2027-01-01'
   and previsao = false;


-- 3) Teto efetivo do ano (RF-014) ---------------------------------------------
-- Puro: só lê config_oficial (leitura pública). Vigência pelo 1º/jan do ano.
create or replace function public._teto_mei(p_abertura date, p_ano int)
returns table (teto numeric, teto_anual numeric, proporcional boolean, meses int,
               previsao boolean, tolerancia numeric)
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_ref   date := make_date(p_ano, 1, 1);
  v_anual numeric; v_prev_anual boolean;
  v_mens  numeric; v_prev_mens  boolean;
  v_tol   numeric;
  v_meses int;
begin
  select c.valor, c.previsao into v_anual, v_prev_anual
    from public.config_oficial c
   where c.chave = 'teto_mei' and c.vigencia_inicio <= v_ref
     and (c.vigencia_fim is null or c.vigencia_fim >= v_ref)
   order by c.vigencia_inicio desc limit 1;

  select c.valor into v_tol
    from public.config_oficial c
   where c.chave = 'teto_mei_tolerancia_excesso' and c.vigencia_inicio <= v_ref
     and (c.vigencia_fim is null or c.vigencia_fim >= v_ref)
   order by c.vigencia_inicio desc limit 1;

  teto_anual := v_anual; tolerancia := v_tol;

  if p_abertura is not null and extract(year from p_abertura)::int > p_ano then
    -- Abertura depois do ano consultado: não calcula (pede para conferir a data).
    teto := null; proporcional := false; meses := null; previsao := coalesce(v_prev_anual, false);
  elsif p_abertura is not null and extract(year from p_abertura)::int = p_ano then
    select c.valor, c.previsao into v_mens, v_prev_mens
      from public.config_oficial c
     where c.chave = 'teto_mei_mensal_inicio' and c.vigencia_inicio <= v_ref
       and (c.vigencia_fim is null or c.vigencia_fim >= v_ref)
     order by c.vigencia_inicio desc limit 1;
    v_meses := 12 - extract(month from p_abertura)::int + 1;
    teto := case when v_mens is null then null else round(v_mens * v_meses, 2) end;
    proporcional := true; meses := v_meses; previsao := coalesce(v_prev_mens, false);
  else
    teto := v_anual; proporcional := false; meses := 12; previsao := coalesce(v_prev_anual, false);
  end if;
  return next;
end $$;

comment on function public._teto_mei(date, int) is
  'RF-014: teto do MEI no ano. Proporcional (valor mensal × meses) só no ano da abertura; abertura em ano posterior = teto null. Valores da config_oficial.';
revoke all on function public._teto_mei(date, int) from public, anon;
grant execute on function public._teto_mei(date, int) to authenticated, service_role;

-- Detalhe para o cartão e o bot. SECURITY INVOKER: a RLS de perfis filtra
-- (service_role: o bot só passa perfil já conferido como do usuário).
create or replace function public.teto_mei_detalhe(p_perfil uuid, p_ano int)
returns table (teto numeric, teto_anual numeric, proporcional boolean, meses int,
               previsao boolean, tolerancia numeric, data_abertura date)
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select t.teto, t.teto_anual, t.proporcional, t.meses, t.previsao, t.tolerancia, p.data_abertura_mei
    from public.perfis p
    cross join lateral public._teto_mei(p.data_abertura_mei, p_ano) t
   where p.id = p_perfil and p.tipo = 'mei';
$$;

comment on function public.teto_mei_detalhe(uuid, int) is
  'RF-014: teto efetivo do perfil MEI no ano (proporcional ou cheio), se é previsão, tolerância do excesso e a data de abertura usada.';
revoke all on function public.teto_mei_detalhe(uuid, int) from public, anon, authenticated;
grant execute on function public.teto_mei_detalhe(uuid, int) to authenticated, service_role;


-- 4) faturamento_mei: mesma assinatura; teto = efetivo ------------------------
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
    (select x.teto
       from public.perfis p
       cross join lateral public._teto_mei(p.data_abertura_mei, p_ano) x
      where p.id = p_perfil and p.tipo = 'mei')                       as teto
  from public.transactions t
  where t.perfil_id = p_perfil
    and t.type = 'income'
    and t.transferencia_id is null
    and t.date between make_date(p_ano, 1, 1) and make_date(p_ano, 12, 31);
$$;

comment on function public.faturamento_mei(uuid, int) is
  'RF-014: faturamento do perfil MEI no ano civil (entradas sem transferência): recebido, a receber e teto efetivo (proporcional no ano da abertura). Null em teto = sem valor cadastrado ou abertura posterior ao ano.';


-- 5) Alertas: nível 120 (RF-015) ----------------------------------------------
alter table public.alertas_teto add column if not exists teto_proporcional boolean not null default false;
alter table public.alertas_teto add column if not exists data_abertura date;
comment on column public.alertas_teto.teto_proporcional is
  'RF-014: o teto_vigente do disparo era o proporcional (ano da abertura).';
comment on column public.alertas_teto.data_abertura is
  'RF-014: data de abertura usada no cálculo do teto do disparo (null = sem data).';

alter table public.alertas_teto drop constraint if exists alertas_teto_nivel_check;
alter table public.alertas_teto add constraint alertas_teto_nivel_check check (nivel in (80, 100, 120));
comment on table public.alertas_teto is
  'RF-015: alertas de teto MEI (80%, 100% e 120%) já disparados; um por usuário, ano civil e nível. Escrita só via registrar_alertas_teto*.';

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
  v_total    numeric;
  v_teto     numeric;
  v_tol      numeric;
  v_prop     boolean;
  v_abertura date;
  v_lim120   numeric;
  v_nivel    smallint;
begin
  if p_user is null or p_perfil is null or p_ano is null
     or p_ano not between 2000 and 2999
     or p_origem is null or p_origem not in ('painel', 'bot') then
    raise exception 'parametros_invalidos';
  end if;

  select p.data_abertura_mei into v_abertura
    from public.perfis p
   where p.id = p_perfil and p.user_id = p_user and p.tipo = 'mei';
  if not found then
    return;
  end if;

  select x.teto, x.tolerancia, x.proporcional into v_teto, v_tol, v_prop
    from public._teto_mei(v_abertura, p_ano) x;
  if v_teto is null or v_teto <= 0 then
    return;
  end if;
  -- Sem tolerância cadastrada: não há nível 120 (o código não inventa o número).
  v_lim120 := case when v_tol is null then null else v_teto * (1 + v_tol) end;

  select coalesce(sum(t.amount), 0) into v_total
    from public.transactions t
   where t.user_id = p_user
     and t.perfil_id = p_perfil
     and t.type = 'income'
     and t.transferencia_id is null
     and t.date between make_date(p_ano, 1, 1) and make_date(p_ano, 12, 31);

  if v_lim120 is not null and v_total > v_lim120 then
    insert into public.alertas_teto as a
      (user_id, perfil_id, ano, nivel, faturamento_no_disparo, teto_vigente, origem, teto_proporcional, data_abertura)
    values (p_user, p_perfil, p_ano, 120, v_total, v_teto, p_origem, v_prop, v_abertura)
    on conflict on constraint alertas_teto_user_ano_nivel_key do nothing;
    -- Pulo direto: 100 e 80 nascem vistos (só o 120 é mostrado).
    insert into public.alertas_teto as a
      (user_id, perfil_id, ano, nivel, faturamento_no_disparo, teto_vigente, origem, teto_proporcional, data_abertura, exibido_em)
    values (p_user, p_perfil, p_ano, 100, v_total, v_teto, p_origem, v_prop, v_abertura, now()),
           (p_user, p_perfil, p_ano, 80,  v_total, v_teto, p_origem, v_prop, v_abertura, now())
    on conflict on constraint alertas_teto_user_ano_nivel_key do nothing;
  elsif v_total >= v_teto then
    insert into public.alertas_teto as a
      (user_id, perfil_id, ano, nivel, faturamento_no_disparo, teto_vigente, origem, teto_proporcional, data_abertura)
    values (p_user, p_perfil, p_ano, 100, v_total, v_teto, p_origem, v_prop, v_abertura)
    on conflict on constraint alertas_teto_user_ano_nivel_key do nothing;
    insert into public.alertas_teto as a
      (user_id, perfil_id, ano, nivel, faturamento_no_disparo, teto_vigente, origem, teto_proporcional, data_abertura, exibido_em)
    values (p_user, p_perfil, p_ano, 80, v_total, v_teto, p_origem, v_prop, v_abertura, now())
    on conflict on constraint alertas_teto_user_ano_nivel_key do nothing;
  elsif v_total >= 0.8 * v_teto then
    insert into public.alertas_teto as a
      (user_id, perfil_id, ano, nivel, faturamento_no_disparo, teto_vigente, origem, teto_proporcional, data_abertura)
    values (p_user, p_perfil, p_ano, 80, v_total, v_teto, p_origem, v_prop, v_abertura)
    on conflict on constraint alertas_teto_user_ano_nivel_key do nothing;
  end if;

  -- Pendente de maior nível que o faturamento ainda sustenta (120 é estrito).
  select a.nivel into v_nivel
    from public.alertas_teto a
   where a.user_id = p_user and a.ano = p_ano and a.exibido_em is null
     and case when a.nivel = 120 then v_lim120 is not null and v_total > v_lim120
              else v_total >= (a.nivel / 100.0) * v_teto end
   order by a.nivel desc
   limit 1;

  if v_nivel is not null then
    nivel := v_nivel; faturamento := v_total; teto := v_teto;
    return next;
  end if;
  return;
end $$;

comment on function public._registrar_alertas_teto(uuid, uuid, int, text) is
  'RF-015 (interno): registra os alertas de teto (80/100/120) que o faturamento cruzou, sobre o teto efetivo (proporcional no ano da abertura), e devolve o pendente de maior nível.';
revoke all on function public._registrar_alertas_teto(uuid, uuid, int, text) from public, anon, authenticated, service_role;

commit;


-- =============================================================================
-- CONFERÊNCIA — rode DEPOIS do arquivo (só leitura)
-- =============================================================================
-- a) Coluna e RPC:
--    select column_name from information_schema.columns
--     where table_name='perfis' and column_name='data_abertura_mei';
-- b) Config (esperado: mensal 2026=6750 f, 2027=9166.67 t; tolerância 0.20; teto 2027 previsao t):
--    select chave, valor, vigencia_inicio, previsao from public.config_oficial
--     where chave like 'teto_mei%' order by chave, vigencia_inicio;
-- c) Regra (esperado: 33750.00|t|5 · 110000|f|12 · 6750.00|t|1 · 91666.70|t|10 · null (futura) · 81000|f|12):
--    select (public._teto_mei('2026-08-15', 2026)).*; select (public._teto_mei('2026-08-15', 2027)).*;
--    select (public._teto_mei('2026-12-31', 2026)).*; select (public._teto_mei('2027-03-02', 2027)).*;
--    select (public._teto_mei('2027-03-02', 2026)).*; select (public._teto_mei(null, 2026)).*;
-- d) CHECK: select pg_get_constraintdef(oid) from pg_constraint where conname='alertas_teto_nivel_check';
