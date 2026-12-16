-- =============================================================================
-- Nexa — Entrega 2: transferência entre perfis e DAS no painel
-- (RF-012, RF-013, RF-016) · 2026-12-17 · Plano: docs/plano-entrega-2.md, seção (a).
--
-- Idempotente: rodar de novo não duplica nem apaga nada. Roda numa transação só
-- (begin/commit): ou entra tudo, ou nada. Reversão: bloco em supabase/ROLLBACK.sql.
--
-- O que faz (só acrescenta; nenhum dado existente é alterado ou apagado):
--   1. config_oficial (RF-013): valores oficiais com vigência e fonte + seed.
--      Leitura para authenticated; escrita só service_role / SQL Editor.
--   2. perfis.atividade_mei (RF-016) + criar_perfil(p_user_id, p_tipo, p_nome,
--      p_atividade) + definir_atividade_mei(p_perfil_id, p_atividade).
--   3. transactions.transferencia_id (RF-012) + índice parcial.
--   4. RPC criar_transferencia: as duas pernas numa chamada só.
--   5. Triggers das pernas: apagar uma apaga a outra; amount/type/perfil_id/
--      date/transferencia_id/user_id/couple_id não mudam; par conferido no commit.
--   6. das_pagamentos (RF-016, decisão 5): competência paga, com ou sem lançamento.
--
-- AVISOS
--   * ALTER TABLE em transactions/perfis pega lock exclusivo por instantes
--     (coluna nula, sem default: não reescreve a tabela). O índice novo é criado
--     sem CONCURRENTLY (dentro de transação não dá); com ~300 linhas é instantâneo.
--   * Policy "Acesso as transacoes do casal" (ALL por couple_id): as pernas
--     nascem com couple_id NULL, que nunca casa com ela; e o couple_id de uma
--     perna não pode ser mudado depois (trigger 5b). Nenhuma policy existente é
--     alterada.
--   * O "Desfazer" do painel precisa reinserir AS DUAS pernas no MESMO insert
--     (um array): a checagem do par (5c) roda no commit e recusa perna órfã.
-- =============================================================================

begin;

-- 1) config_oficial (RF-013) --------------------------------------------------
create table if not exists public.config_oficial (
  chave           text        not null,
  valor           numeric     not null,
  vigencia_inicio date        not null,
  vigencia_fim    date,                         -- null = vigente até nova linha
  fonte           text        not null check (char_length(btrim(fonte)) > 0),
  previsao        boolean     not null default false,
  atualizado_em   timestamptz not null default now(),
  constraint config_oficial_pkey primary key (chave, vigencia_inicio),
  constraint config_oficial_vigencia_ordem check (vigencia_fim is null or vigencia_fim >= vigencia_inicio)
);

comment on table public.config_oficial is
  'RF-013: valores oficiais (teto MEI, salário mínimo, componentes do DAS) com vigência e fonte. O código nunca tem esses números fixos.';

create or replace function public.config_oficial_touch()
returns trigger language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.atualizado_em := now();
  return new;
end $$;
revoke all on function public.config_oficial_touch() from public, anon, authenticated;

drop trigger if exists trg_config_oficial_touch on public.config_oficial;
create trigger trg_config_oficial_touch
  before update on public.config_oficial
  for each row execute function public.config_oficial_touch();

alter table public.config_oficial enable row level security;
drop policy if exists "config_oficial_select_authenticated" on public.config_oficial;
create policy "config_oficial_select_authenticated" on public.config_oficial
  for select to authenticated using (true);
-- Sem policy de escrita: só service_role (ignora RLS) e o SQL Editor escrevem.
revoke all on public.config_oficial from anon, authenticated;
grant select on public.config_oficial to authenticated;
grant all on public.config_oficial to service_role;

-- Seed. on conflict do nothing: nunca sobrescreve um valor corrigido à mão.
-- Valores de 2026 (teto e salário mínimo): [CONFIRMAR] — só entram com fonte.
insert into public.config_oficial (chave, valor, vigencia_inicio, vigencia_fim, fonte, previsao) values
  ('teto_mei',       110000, date '2027-01-01', date '2027-12-31',
   'Informado pelo dono (PRD v1.4, RF-013). [CONFIRMAR norma oficial antes do lançamento]', false),
  ('teto_mei',       140000, date '2028-01-01', null,
   'Informado pelo dono (PRD v1.4, RF-013). [CONFIRMAR norma oficial antes do lançamento]', false),
  ('salario_minimo', 1741,   date '2027-01-01', date '2027-12-31',
   'Previsão informada pelo dono (PRD v1.4, RF-013). [PREVISÃO] até o decreto do salário mínimo de 2027', true),
  ('das_inss_pct',   0.05,   date '2026-01-01', null,
   'LC 123/2006, art. 18-A, § 3º, V, "a" (INSS 5% do salário mínimo). [CONFIRMAR]', false),
  ('das_icms',       1,      date '2026-01-01', null,
   'LC 123/2006, art. 18-A, § 3º, V, "b" (ICMS R$ 1,00 — comércio/indústria). [CONFIRMAR]', false),
  ('das_iss',        5,      date '2026-01-01', null,
   'LC 123/2006, art. 18-A, § 3º, V, "c" (ISS R$ 5,00 — serviços). [CONFIRMAR]', false)
on conflict (chave, vigencia_inicio) do nothing;


-- 2) perfis.atividade_mei (RF-016, decisões 1 e 7) ----------------------------
alter table public.perfis add column if not exists atividade_mei text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'perfis_atividade_mei_check') then
    alter table public.perfis
      add constraint perfis_atividade_mei_check
      check (
        atividade_mei is null
        or (tipo = 'mei' and atividade_mei in ('servico', 'comercio', 'ambos', 'nao_sei'))
      );
  end if;
end $$;

-- criar_perfil: mesmo corpo da versão de 2026-12-16-painel-perfis.sql + p_atividade.
-- A versão de 3 argumentos sai; a nova tem defaults, então quem chama com
-- (p_user_id, p_tipo) — o bot — ou (p_user_id, p_tipo, p_nome) — o painel —
-- continua funcionando. Drop + create na mesma transação: sem janela sem função.
drop function if exists public.criar_perfil(uuid, text, text);

create or replace function public.criar_perfil(
  p_user_id   uuid,
  p_tipo      text,
  p_nome      text default null,
  p_atividade text default null
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id   uuid;
  v_nome text := nullif(btrim(p_nome), '');
begin
  if p_tipo not in ('pf', 'mei', 'pj') then
    raise exception 'tipo_invalido';
  end if;
  if v_nome is not null and char_length(v_nome) > 60 then
    raise exception 'nome_invalido';
  end if;
  if p_atividade is not null
     and (p_tipo <> 'mei' or p_atividade not in ('servico', 'comercio', 'ambos', 'nao_sei')) then
    raise exception 'atividade_invalida';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'usuario_nao_encontrado';
  end if;

  -- Garante o PF padrão antes: um MEI/PJ nunca vira o primeiro/padrão por acidente.
  perform public._garantir_perfil_pf(p_user_id);

  insert into public.perfis (user_id, tipo, is_padrao, nome, atividade_mei)
  values (p_user_id, p_tipo, false, v_nome, p_atividade)
  on conflict (user_id, tipo) do nothing;

  -- MEI que já existia sem atividade: preenche (nunca sobrescreve a escolhida).
  if p_atividade is not null then
    update public.perfis
    set atividade_mei = p_atividade
    where user_id = p_user_id and tipo = 'mei' and atividade_mei is null;
  end if;

  select id into v_id from public.perfis where user_id = p_user_id and tipo = p_tipo;
  return v_id;
end $$;

revoke all on function public.criar_perfil(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.criar_perfil(uuid, text, text, text) to service_role;

-- definir_atividade_mei: perfis não tem policy de escrita, então a troca passa
-- por aqui. Logado (authenticated): só no próprio perfil. service_role: confiável.
create or replace function public.definir_atividade_mei(p_perfil_id uuid, p_atividade text)
returns text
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
  if p_atividade is null or p_atividade not in ('servico', 'comercio', 'ambos', 'nao_sei') then
    raise exception 'atividade_invalida';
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

  update public.perfis set atividade_mei = p_atividade where id = p_perfil_id;
  return p_atividade;
end $$;

revoke all on function public.definir_atividade_mei(uuid, text) from public, anon, authenticated;
grant execute on function public.definir_atividade_mei(uuid, text) to authenticated, service_role;


-- 3) transactions.transferencia_id (RF-012) -----------------------------------
alter table public.transactions add column if not exists transferencia_id uuid;
comment on column public.transactions.transferencia_id is
  'RF-012: liga as duas pernas de uma transferência entre perfis (saída na origem, entrada no destino). Null = lançamento comum.';

create index if not exists transactions_transferencia_id_idx
  on public.transactions (transferencia_id) where transferencia_id is not null;


-- 4) RPC criar_transferencia (RF-012) -----------------------------------------
-- SECURITY INVOKER: os inserts passam pela RLS de quem chama.
--   * authenticated (painel): só para si mesmo (auth.uid() = p_user_id);
--     p_source e p_external_id são reservados ao servidor.
--   * service_role (bot do WhatsApp): qualquer usuário; idempotente por
--     external_id (índice único transactions_external_id_key): a saída grava
--     p_external_id ('wa:<id>') e a entrada p_external_id || ':t'.
-- As pernas nascem com couple_id NULL (nunca visíveis pela policy do casal).
-- Devolve {transferencia_id, saida_id, entrada_id, ja_existia}.
create or replace function public.criar_transferencia(
  p_user_id     uuid,
  p_origem      uuid,
  p_destino     uuid,
  p_valor       numeric,
  p_data        date default null,
  p_descricao   text default null,
  p_source      text default null,
  p_external_id text default null
) returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_role    text := coalesce(auth.jwt() ->> 'role', '');
  v_uid     uuid := auth.uid();
  v_tid     uuid := gen_random_uuid();
  v_data    date := coalesce(p_data, (now() at time zone 'America/Sao_Paulo')::date);
  v_titulo  text := left(coalesce(nullif(btrim(p_descricao), ''), 'Transferência'), 200);
  v_ext     text := nullif(btrim(p_external_id), '');
  v_saida   uuid;
  v_entrada uuid;
  v_existe  record;
begin
  if p_user_id is null then
    raise exception 'parametros_invalidos';
  end if;
  -- Nega por padrão: só o service_role (bot) escolhe o dono. Qualquer outro
  -- papel, inclusive chamada sem JWT, precisa ser o próprio usuário logado.
  if v_role <> 'service_role' then
    if v_uid is null or v_uid <> p_user_id then
      raise exception 'nao_autorizado';
    end if;
    if p_source is not null or v_ext is not null then
      raise exception 'parametro_reservado_ao_servidor';
    end if;
  end if;

  if p_origem is null or p_destino is null or p_origem = p_destino then
    raise exception 'origem_igual_destino';
  end if;
  if p_valor is null or p_valor <= 0 or p_valor > 999999999.99 then
    raise exception 'valor_invalido';
  end if;
  if p_source is not null and p_source not in ('whatsapp') then
    raise exception 'source_invalido';
  end if;

  -- Os dois perfis são do mesmo usuário (checagem explícita; não depende da RLS).
  if (select count(*) from public.perfis
      where user_id = p_user_id and id in (p_origem, p_destino)) <> 2 then
    raise exception 'perfil_nao_encontrado';
  end if;

  -- Idempotência (bot): mesma mensagem = mesma transferência.
  if v_ext is not null then
    select user_id, transferencia_id into v_existe
    from public.transactions where external_id = v_ext;
    if found then
      if v_existe.user_id is distinct from p_user_id or v_existe.transferencia_id is null then
        raise exception 'external_id_em_uso';
      end if;
      return jsonb_build_object('transferencia_id', v_existe.transferencia_id, 'ja_existia', true);
    end if;
  end if;

  begin
    insert into public.transactions
      (user_id, perfil_id, title, amount, type, category, date, is_paid,
       couple_id, transferencia_id, source, external_id)
    values
      (p_user_id, p_origem, v_titulo, round(p_valor, 2), 'expense', 'Transferência', v_data, true,
       null, v_tid, p_source, v_ext)
    returning id into v_saida;

    insert into public.transactions
      (user_id, perfil_id, title, amount, type, category, date, is_paid,
       couple_id, transferencia_id, source, external_id)
    values
      (p_user_id, p_destino, v_titulo, round(p_valor, 2), 'income', 'Transferência', v_data, true,
       null, v_tid, p_source, v_ext || ':t')
    returning id into v_entrada;
  exception when unique_violation then
    -- Corrida entre duas entregas da mesma mensagem: a outra venceu.
    select user_id, transferencia_id into v_existe
    from public.transactions where external_id = v_ext;
    if v_ext is null or not found
       or v_existe.user_id is distinct from p_user_id or v_existe.transferencia_id is null then
      raise;
    end if;
    return jsonb_build_object('transferencia_id', v_existe.transferencia_id, 'ja_existia', true);
  end;

  return jsonb_build_object(
    'transferencia_id', v_tid,
    'saida_id',         v_saida,
    'entrada_id',       v_entrada,
    'ja_existia',       false
  );
end $$;

revoke all on function public.criar_transferencia(uuid, uuid, uuid, numeric, date, text, text, text)
  from public, anon, authenticated;
grant execute on function public.criar_transferencia(uuid, uuid, uuid, numeric, date, text, text, text)
  to authenticated, service_role;


-- 5) Triggers das pernas ------------------------------------------------------
-- 5a) AFTER DELETE: apagar uma perna apaga a outra (painel, "apagar último",
--     exclusão de conta). SECURITY DEFINER para não deixar perna órfã se a RLS
--     esconder a outra; restrito ao MESMO user_id, então não alcança dado alheio.
--     Sem recursão infinita: o delete aninhado não acha mais a primeira perna.
create or replace function public.transactions_transferencia_apaga_par()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  delete from public.transactions
  where transferencia_id = old.transferencia_id
    and user_id is not distinct from old.user_id
    and id <> old.id;
  return null;
end $$;
revoke all on function public.transactions_transferencia_apaga_par() from public, anon, authenticated;

drop trigger if exists trg_transactions_transferencia_apaga_par on public.transactions;
create trigger trg_transactions_transferencia_apaga_par
  after delete on public.transactions
  for each row when (old.transferencia_id is not null)
  execute function public.transactions_transferencia_apaga_par();

-- 5b) BEFORE UPDATE: perna não muda valor/tipo/perfil/data/dono/casal, e nenhum
--     lançamento vira (ou deixa de ser) perna. Vale para todos os papéis.
--     Não interfere com ON DELETE SET NULL de goal_id/wallet_id (outros campos).
create or replace function public.transactions_transferencia_bloqueia_update()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.transferencia_id is distinct from old.transferencia_id then
    raise exception 'transferencia_imutavel';
  end if;
  if old.transferencia_id is not null and (
       new.amount    is distinct from old.amount
    or new.type      is distinct from old.type
    or new.perfil_id is distinct from old.perfil_id
    or new.date      is distinct from old.date
    or new.user_id   is distinct from old.user_id
    or new.couple_id is distinct from old.couple_id
  ) then
    raise exception 'transferencia_imutavel';
  end if;
  return new;
end $$;
revoke all on function public.transactions_transferencia_bloqueia_update() from public, anon, authenticated;

drop trigger if exists trg_transactions_transferencia_bloqueia_update on public.transactions;
create trigger trg_transactions_transferencia_bloqueia_update
  before update on public.transactions
  for each row execute function public.transactions_transferencia_bloqueia_update();

-- 5c) Par conferido no COMMIT (constraint trigger adiado): todo transferencia_id
--     tem exatamente 2 linhas, do mesmo dono, sem casal, uma saída e uma entrada,
--     mesmo valor e data, perfis diferentes. Barra perna órfã (Desfazer de uma
--     perna só) e o reuso de um transferencia_id alheio. SECURITY DEFINER para
--     contar também linhas que a RLS esconderia; só lê.
create or replace function public.transactions_transferencia_confere_par()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v record;
begin
  -- Linha apagada na mesma transação (ex.: apagou o par logo depois): nada a conferir.
  if not exists (select 1 from public.transactions where id = new.id) then
    return null;
  end if;

  select count(*)                                   as n,
         count(distinct user_id)                    as donos,
         count(*) filter (where couple_id is not null) as com_casal,
         count(*) filter (where type = 'expense')   as saidas,
         count(*) filter (where type = 'income')    as entradas,
         count(distinct amount)                     as valores,
         min(amount)                                as valor,
         count(distinct date)                       as datas,
         count(distinct perfil_id)                  as perfis,
         bool_and(user_id is not null)              as com_dono
    into v
  from public.transactions
  where transferencia_id = new.transferencia_id;

  if v.n <> 2 or v.donos <> 1 or not v.com_dono or v.com_casal <> 0
     or v.saidas <> 1 or v.entradas <> 1 or v.valores <> 1 or v.valor <= 0
     or v.datas <> 1 or v.perfis <> 2 then
    raise exception 'transferencia_invalida'
      using detail = 'Uma transferência precisa de 2 pernas do mesmo usuário (saída e entrada, mesmo valor e data, perfis diferentes).';
  end if;
  return null;
end $$;
revoke all on function public.transactions_transferencia_confere_par() from public, anon, authenticated;

drop trigger if exists trg_transactions_transferencia_confere_par on public.transactions;
create constraint trigger trg_transactions_transferencia_confere_par
  after insert on public.transactions
  deferrable initially deferred
  for each row when (new.transferencia_id is not null)
  execute function public.transactions_transferencia_confere_par();


-- 6) das_pagamentos (RF-016, decisão 5) ---------------------------------------
-- Uma linha = competência paga. transaction_id null = "Já lancei, só marcar".
-- transaction_id ON DELETE SET NULL: apagar o lançamento do DAS não "despaga" a
-- competência (o pagamento aconteceu); o usuário desmarca pelo painel se quiser.
create table if not exists public.das_pagamentos (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  perfil_id      uuid not null,
  competencia    date not null,
  transaction_id uuid references public.transactions (id) on delete set null,
  valor          numeric(12,2),
  created_at     timestamptz not null default now(),
  constraint das_pagamentos_perfil_user_fkey
    foreign key (perfil_id, user_id) references public.perfis (id, user_id) on delete cascade,
  constraint das_pagamentos_perfil_competencia_key unique (perfil_id, competencia),
  constraint das_pagamentos_competencia_dia_1 check (extract(day from competencia) = 1),
  constraint das_pagamentos_valor_positivo check (valor is null or valor > 0)
);

comment on table public.das_pagamentos is
  'RF-016: competências do DAS marcadas como pagas por perfil MEI. transaction_id null = marcado sem lançamento (decisão 5 de 16/12/2026).';

create index if not exists das_pagamentos_user_competencia_idx
  on public.das_pagamentos (user_id, competencia);
-- Um lançamento paga no máximo uma competência; também serve ao ON DELETE SET NULL.
create unique index if not exists das_pagamentos_transaction_id_key
  on public.das_pagamentos (transaction_id) where transaction_id is not null;

-- Perfil precisa ser MEI; lançamento ligado precisa ser saída do mesmo usuário e
-- perfil, e não pode ser perna de transferência. Só confere o que mudou: o
-- ON DELETE SET NULL (e a exclusão de conta) não esbarra aqui.
create or replace function public.das_pagamentos_valida()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT'
     or new.perfil_id is distinct from old.perfil_id
     or new.user_id   is distinct from old.user_id then
    if not exists (select 1 from public.perfis
                   where id = new.perfil_id and user_id = new.user_id and tipo = 'mei') then
      raise exception 'perfil_nao_e_mei';
    end if;
  end if;

  if new.transaction_id is not null and (
       tg_op = 'INSERT'
       or new.transaction_id is distinct from old.transaction_id
       or new.perfil_id      is distinct from old.perfil_id
       or new.user_id        is distinct from old.user_id) then
    if not exists (select 1 from public.transactions
                   where id = new.transaction_id
                     and user_id = new.user_id
                     and perfil_id = new.perfil_id
                     and type = 'expense'
                     and transferencia_id is null) then
      raise exception 'lancamento_invalido';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.das_pagamentos_valida() from public, anon, authenticated;

drop trigger if exists trg_das_pagamentos_valida on public.das_pagamentos;
create trigger trg_das_pagamentos_valida
  before insert or update on public.das_pagamentos
  for each row execute function public.das_pagamentos_valida();

alter table public.das_pagamentos enable row level security;

drop policy if exists "das_pagamentos_select_own" on public.das_pagamentos;
create policy "das_pagamentos_select_own" on public.das_pagamentos
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "das_pagamentos_insert_own" on public.das_pagamentos;
create policy "das_pagamentos_insert_own" on public.das_pagamentos
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "das_pagamentos_update_own" on public.das_pagamentos;
create policy "das_pagamentos_update_own" on public.das_pagamentos
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "das_pagamentos_delete_own" on public.das_pagamentos;
create policy "das_pagamentos_delete_own" on public.das_pagamentos
  for delete to authenticated using (auth.uid() = user_id);

revoke all on public.das_pagamentos from anon, authenticated;
grant select, insert, update, delete on public.das_pagamentos to authenticated;
grant all on public.das_pagamentos to service_role;

commit;


-- =============================================================================
-- CONFERÊNCIA — rode DEPOIS do arquivo, um select por vez (só leitura)
-- =============================================================================
-- a) Seed da config_oficial (esperado: 6 linhas)
--    select chave, valor, vigencia_inicio, vigencia_fim, previsao from public.config_oficial
--    order by chave, vigencia_inicio;
--
-- b) Colunas novas (esperado: 2 linhas, is_nullable = YES)
--    select table_name, column_name, data_type, is_nullable from information_schema.columns
--    where table_schema='public'
--      and (table_name, column_name) in (('perfis','atividade_mei'),('transactions','transferencia_id'));
--
-- c) RLS e policies (esperado: config_oficial t/1; das_pagamentos t/4)
--    select c.relname, c.relrowsecurity,
--           (select count(*) from pg_policies p where p.schemaname='public' and p.tablename=c.relname) as policies
--    from pg_class c where c.relnamespace='public'::regnamespace
--      and c.relname in ('config_oficial','das_pagamentos');
--
-- d) Privilégios de tabela (esperado: anon sem nada; authenticated só SELECT em
--    config_oficial e SELECT/INSERT/UPDATE/DELETE em das_pagamentos)
--    select table_name, grantee, string_agg(privilege_type, ',' order by privilege_type)
--    from information_schema.role_table_grants
--    where table_schema='public' and table_name in ('config_oficial','das_pagamentos')
--      and grantee in ('anon','authenticated')
--    group by 1, 2 order by 1, 2;
--
-- e) Funções: quem executa (esperado: criar_perfil só service_role;
--    definir_atividade_mei e criar_transferencia authenticated + service_role;
--    nenhuma linha com anon ou PUBLIC)
--    select routine_name, grantee from information_schema.routine_privileges
--    where routine_schema='public'
--      and routine_name in ('criar_perfil','definir_atividade_mei','criar_transferencia')
--      and grantee in ('anon','authenticated','service_role','PUBLIC')
--    order by 1, 2;
--
-- f) Só existe UMA criar_perfil, com 4 argumentos (esperado: 1 linha)
--    select oid::regprocedure from pg_proc
--    where proname='criar_perfil' and pronamespace='public'::regnamespace;
--
-- g) security definer com search_path fixo (esperado: todas com proconfig preenchido)
--    select proname, prosecdef, proconfig from pg_proc
--    where pronamespace='public'::regnamespace
--      and proname in ('criar_perfil','definir_atividade_mei','criar_transferencia',
--                      'transactions_transferencia_apaga_par','transactions_transferencia_bloqueia_update',
--                      'transactions_transferencia_confere_par','das_pagamentos_valida','config_oficial_touch');
--
-- h) Triggers novos (esperado: 3 em transactions, 1 em das_pagamentos, 1 em config_oficial)
--    select event_object_table, trigger_name, action_timing, event_manipulation
--    from information_schema.triggers
--    where trigger_schema='public'
--      and trigger_name in ('trg_transactions_transferencia_apaga_par','trg_transactions_transferencia_bloqueia_update',
--                           'trg_transactions_transferencia_confere_par','trg_das_pagamentos_valida',
--                           'trg_config_oficial_touch');
--
-- i) Índices novos (esperado: 3 linhas)
--    select indexname, indexdef from pg_indexes where schemaname='public'
--      and indexname in ('transactions_transferencia_id_idx','das_pagamentos_user_competencia_idx',
--                        'das_pagamentos_transaction_id_key');
--
-- j) Nenhum lançamento existente virou perna (esperado: 0)
--    select count(*) from public.transactions where transferencia_id is not null;
-- =============================================================================
