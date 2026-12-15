-- =============================================================================
-- Nexa — Entrega 1: multiusuário pelo WhatsApp (RF-001 a RF-007)
-- 2026-12-16 · Plano: docs/plano-entrega-1.md, seção 2.
--
-- Idempotente: rodar de novo não duplica nem apaga nada.
-- Reversão: bloco correspondente em supabase/ROLLBACK.sql.
-- Rode no SQL Editor, de uma vez só (o arquivo todo), com o app no ar.
--
-- O que faz
--   0. Corrige handle_new_user(): ele não preenchia profiles.email (NOT NULL,
--      sem default), o que quebra todo cadastro novo.
--   1. perfis (PF/MEI/PJ). NÃO é o `profiles` (conta do usuário) nem o perfil
--      financeiro de 5 estágios. Todo usuário ganha um PF padrão.
--   2. transactions.perfil_id (nula -> trigger -> backfill -> not null) e FK
--      composta (perfil_id, user_id) -> perfis(id, user_id): um lançamento
--      nunca aponta para perfil de outra pessoa.
--   3. subscriptions (trial de 7 dias, preço de lançamento 2490 centavos).
--   4. whatsapp_inbound e whatsapp_signups: só o servidor (service role) acessa.
--   5. RPCs, só service_role: complete_whatsapp_signup, link_whatsapp_existing,
--      criar_perfil.
--
-- AVISOS
--   * O backfill faz UPDATE em todas as linhas de transactions (hoje ~306):
--     instantâneo. Em tabela grande, quebre em lotes.
--   * O "set not null" de transactions.perfil_id só roda se não houver nulo.
--   * Nada é apagado. Nenhuma policy existente é alterada.
--   * Usuários atuais do beta NÃO ganham linha em subscriptions aqui: ela nasce
--     quando vincularem o WhatsApp (link_whatsapp_existing).
-- =============================================================================


-- =============================================================================
-- CONFERÊNCIA — rode DEPOIS do arquivo, um select por vez
-- =============================================================================
-- a) Todo usuário tem PF padrão? (esperado: 0 linhas)
--    select p.id from public.profiles p
--    where not exists (select 1 from public.perfis f where f.user_id = p.id and f.is_padrao);
--
-- b) Lançamentos sem perfil? (esperado: 0)
--    select count(*) from public.transactions where perfil_id is null;
--
-- c) perfil_id de outro usuário? (esperado: 0)
--    select count(*) from public.transactions t join public.perfis f on f.id = t.perfil_id
--    where f.user_id is distinct from t.user_id;
--
-- d) perfil_id está NOT NULL? (esperado: is_nullable = NO)
--    select is_nullable from information_schema.columns
--    where table_schema='public' and table_name='transactions' and column_name='perfil_id';
--
-- e) RLS ligada nas 4 tabelas novas; policies (esperado: perfis e subscriptions
--    com 1 policy de select cada; whatsapp_* sem nenhuma)
--    select c.relname, c.relrowsecurity,
--           (select count(*) from pg_policies p where p.schemaname='public' and p.tablename=c.relname) as policies
--    from pg_class c where c.relnamespace='public'::regnamespace
--      and c.relname in ('perfis','subscriptions','whatsapp_inbound','whatsapp_signups');
--
-- f) RPCs só para service_role (esperado: nenhuma linha com anon/authenticated/PUBLIC)
--    select routine_name, grantee from information_schema.routine_privileges
--    where routine_schema='public'
--      and routine_name in ('complete_whatsapp_signup','link_whatsapp_existing','criar_perfil','_whatsapp_ativar_conta')
--      and grantee in ('anon','authenticated','PUBLIC');
--
-- g) handle_new_user agora grava e-mail? (esperado: true)
--    select pg_get_functiondef('public.handle_new_user()'::regprocedure) like '%email%';
--
-- h) Triggers novos (esperado: 3 linhas em transactions/profiles/perfis)
--    select event_object_table, trigger_name from information_schema.triggers
--    where trigger_schema='public'
--      and trigger_name in ('trg_transactions_perfil_padrao','trg_profiles_perfil_padrao','trg_perfis_protege_padrao','trg_perfis_protege_padrao_del');
--
-- i) Assinaturas (esperado: 0 agora; cresce conforme o pessoal vincula o WhatsApp)
--    select count(*) from public.subscriptions;
-- =============================================================================


-- 0) handle_new_user: agora preenche o e-mail ---------------------------------
--    Mesmo corpo de antes + email. O perfil PF padrão sai do trigger AFTER INSERT
--    em profiles (seção 1), que cobre cadastro web e WhatsApp.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, email, role)
  values (new.id, coalesce(new.email, ''), 'client')
  on conflict (id) do nothing;
  return new;
end;
$$;


-- 1) perfis -------------------------------------------------------------------
create table if not exists public.perfis (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  tipo       text not null check (tipo in ('pf', 'mei', 'pj')),
  is_padrao  boolean not null default false,
  created_at timestamptz not null default now(),
  constraint perfis_user_tipo_key unique (user_id, tipo),
  constraint perfis_id_user_key   unique (id, user_id)   -- alvo da FK composta
);
create unique index if not exists perfis_um_padrao_por_usuario
  on public.perfis (user_id) where is_padrao;

comment on table public.perfis is
  'Perfis de lançamento do usuário (PF/MEI/PJ). NÃO é profiles (conta) nem o perfil financeiro de 5 estágios. Todo usuário tem um PF padrão.';

alter table public.perfis enable row level security;
drop policy if exists "perfis_select_own" on public.perfis;
create policy "perfis_select_own" on public.perfis
  for select using (auth.uid() = user_id);
-- Escrita só pelo servidor (service role / RPCs): sem policy de escrita.
revoke all on public.perfis from anon, authenticated;
grant select on public.perfis to authenticated;

-- Não apaga nem desmarca o padrão, nem troca dono/tipo.
-- Exceção: a exclusão de conta (o auth.users já sumiu quando o cascade chega aqui).
create or replace function public.perfis_protege_padrao()
returns trigger language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    if old.is_padrao and exists (select 1 from auth.users where id = old.user_id) then
      raise exception 'O perfil padrão não pode ser apagado';
    end if;
    return old;
  end if;
  -- UPDATE
  if new.user_id is distinct from old.user_id then
    raise exception 'O dono de um perfil não pode mudar';
  end if;
  if old.is_padrao and (new.is_padrao is not true or new.tipo is distinct from old.tipo) then
    raise exception 'O perfil padrão não pode ser desmarcado nem mudar de tipo';
  end if;
  return new;
end $$;

drop trigger if exists trg_perfis_protege_padrao on public.perfis;
create trigger trg_perfis_protege_padrao
  before update on public.perfis
  for each row execute function public.perfis_protege_padrao();

drop trigger if exists trg_perfis_protege_padrao_del on public.perfis;
create trigger trg_perfis_protege_padrao_del
  before delete on public.perfis
  for each row execute function public.perfis_protege_padrao();

-- Garante o PF padrão de um usuário; devolve o id do padrão.
create or replace function public._garantir_perfil_pf(p_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  insert into public.perfis (user_id, tipo, is_padrao)
  values (p_user_id, 'pf', true)
  on conflict do nothing;

  select id into v_id from public.perfis where user_id = p_user_id and is_padrao;
  return v_id;
end $$;

revoke all on function public._garantir_perfil_pf(uuid) from public, anon, authenticated;
grant execute on function public._garantir_perfil_pf(uuid) to service_role;

-- AFTER INSERT em profiles: todo usuário novo (web ou WhatsApp) ganha o PF.
create or replace function public.profiles_cria_perfil_padrao()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public._garantir_perfil_pf(new.id);
  return new;
end $$;

drop trigger if exists trg_profiles_perfil_padrao on public.profiles;
create trigger trg_profiles_perfil_padrao
  after insert on public.profiles
  for each row execute function public.profiles_cria_perfil_padrao();

-- Backfill: PF padrão para todos os profiles existentes.
insert into public.perfis (user_id, tipo, is_padrao)
select p.id, 'pf', true from public.profiles p
on conflict do nothing;


-- 2) transactions.perfil_id ---------------------------------------------------
alter table public.transactions add column if not exists perfil_id uuid;

-- Painel, "Desfazer" e sync Pluggy não mandam perfil_id: usa o PADRÃO do usuário.
create or replace function public.transactions_preenche_perfil()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.perfil_id is null and new.user_id is not null then
    select id into new.perfil_id
    from public.perfis
    where user_id = new.user_id and is_padrao;
  end if;
  return new;
end $$;

drop trigger if exists trg_transactions_perfil_padrao on public.transactions;
create trigger trg_transactions_perfil_padrao
  before insert on public.transactions
  for each row execute function public.transactions_preenche_perfil();

-- Backfill (as linhas sem perfil ficam no padrão do dono).
update public.transactions t
set perfil_id = f.id
from public.perfis f
where t.perfil_id is null and f.user_id = t.user_id and f.is_padrao;

-- FK composta: criada NOT VALID (sem varrer a tabela com lock forte) e validada.
-- NO ACTION deferrable: bloqueia apagar perfil com lançamento, mas deixa a
-- exclusão de conta (delete_user / cascade de auth.users) apagar tudo na mesma
-- transação. (RESTRICT puro não pode ser adiado e quebraria o cascade.)
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'transactions_perfil_user_fkey') then
    alter table public.transactions
      add constraint transactions_perfil_user_fkey
      foreign key (perfil_id, user_id) references public.perfis (id, user_id)
      on delete no action deferrable initially deferred
      not valid;
  end if;
end $$;
alter table public.transactions validate constraint transactions_perfil_user_fkey;

create index if not exists transactions_perfil_id_idx on public.transactions (perfil_id);

-- not null só se o backfill cobriu tudo.
do $$
begin
  if exists (select 1 from public.transactions where perfil_id is null) then
    raise warning 'transactions.perfil_id ainda tem % linha(s) nula(s) (user_id nulo?): NOT NULL não aplicado.',
      (select count(*) from public.transactions where perfil_id is null);
  else
    alter table public.transactions alter column perfil_id set not null;
  end if;
end $$;


-- 3) subscriptions ------------------------------------------------------------
create table if not exists public.subscriptions (
  user_id            uuid primary key references auth.users (id) on delete cascade,
  -- Para novos status (ativo, vencido...): drop constraint subscriptions_status_check
  -- e recrie com a lista nova.
  status             text not null default 'trial'
                     constraint subscriptions_status_check check (status in ('trial')),
  trial_start        date not null default ((now() at time zone 'America/Sao_Paulo')::date),
  trial_end          date not null default ((now() at time zone 'America/Sao_Paulo')::date + 7),
  entered_at         timestamptz not null default now(),
  launch_price_cents integer not null default 2490 check (launch_price_cents >= 0),
  founder_position   smallint check (founder_position between 1 and 100)
);
create unique index if not exists subscriptions_founder_position_key
  on public.subscriptions (founder_position) where founder_position is not null;

alter table public.subscriptions enable row level security;
drop policy if exists "subscriptions_select_own" on public.subscriptions;
create policy "subscriptions_select_own" on public.subscriptions
  for select using (auth.uid() = user_id);
revoke all on public.subscriptions from anon, authenticated;
grant select on public.subscriptions to authenticated;


-- 4) Tabelas internas do bot (só service role) --------------------------------
create table if not exists public.whatsapp_inbound (
  message_id  text primary key,
  received_at timestamptz not null default now()
);
create index if not exists whatsapp_inbound_received_at_idx on public.whatsapp_inbound (received_at);

create table if not exists public.whatsapp_signups (
  phone            text primary key,
  step             text not null,
  invite_id        uuid references public.beta_invites (id) on delete set null,
  name             text,
  terms_accepted_at timestamptz,
  terms_version    text,
  code_attempts    integer not null default 0,
  link_token_hash  text,
  link_expires_at  timestamptz,
  updated_at       timestamptz not null default now()
);
-- pending: lançamento aguardando "sim" (criar perfil MEI/PJ, step 'confirmar_perfil').
-- invite_email: e-mail do convite, para não reler beta_invites.
alter table public.whatsapp_signups add column if not exists pending jsonb;
alter table public.whatsapp_signups add column if not exists invite_email text;
-- Para novos passos: drop constraint whatsapp_signups_step_check e recrie.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'whatsapp_signups_step_check') then
    alter table public.whatsapp_signups
      add constraint whatsapp_signups_step_check
      check (step in ('termos', 'codigo', 'nome', 'aguardando_link', 'confirmar_perfil'));
  end if;
end $$;
create index if not exists whatsapp_signups_invite_idx on public.whatsapp_signups (invite_id);
-- Retenção (LGPD), feita pelo bot a cada mensagem: cadastros parados há mais
-- de 48h e ids de mensagem com mais de 7 dias são apagados. Os índices deixam
-- esses deletes baratos.
create index if not exists whatsapp_signups_updated_at_idx on public.whatsapp_signups (updated_at);

-- Excluir a conta apaga também o que o bot guardou sobre aquele número
-- (cadastro em andamento, pedido de criar perfil com o texto do lançamento).
create or replace function public.profiles_apaga_dados_whatsapp()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.whatsapp_phone is not null then
    delete from public.whatsapp_signups where phone = old.whatsapp_phone;
  end if;
  return old;
end $$;

drop trigger if exists trg_profiles_apaga_dados_whatsapp on public.profiles;
create trigger trg_profiles_apaga_dados_whatsapp
  before delete on public.profiles
  for each row execute function public.profiles_apaga_dados_whatsapp();

-- RLS ligada e NENHUMA policy: anon/authenticated não leem nem escrevem.
alter table public.whatsapp_inbound enable row level security;
alter table public.whatsapp_signups enable row level security;
revoke all on public.whatsapp_inbound from anon, authenticated;
revoke all on public.whatsapp_signups from anon, authenticated;


-- 5) RPCs ---------------------------------------------------------------------
-- Núcleo comum. Numa transação: valida o convite, marca-o, grava telefone +
-- aceite, upsert PF padrão e subscriptions. Devolve {perfil_id, trial_end}.
create or replace function public._whatsapp_ativar_conta(
  p_user_id       uuid,
  p_phone         text,
  p_invite_id     uuid,
  p_terms_version text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email    text;
  v_convite  public.beta_invites%rowtype;
  v_phone_at text;
  v_perfil   uuid;
  v_trial_end date;
begin
  if p_user_id is null or p_invite_id is null then
    raise exception 'parametros_invalidos';
  end if;
  if p_phone is null or p_phone !~ '^[0-9]{10,15}$' then
    raise exception 'telefone_invalido';
  end if;
  if p_terms_version is null or length(trim(p_terms_version)) = 0 then
    raise exception 'termos_obrigatorios';
  end if;

  select email into v_email from auth.users where id = p_user_id;
  if v_email is null then
    raise exception 'usuario_nao_encontrado';
  end if;

  -- profiles normalmente já existe (handle_new_user); garante para contas antigas.
  insert into public.profiles (id, email, role)
  values (p_user_id, v_email, 'client')
  on conflict (id) do nothing;

  -- Trava o convite e o perfil contra corrida (dois "sim" simultâneos).
  select * into v_convite from public.beta_invites where id = p_invite_id for update;
  if v_convite.id is null then
    raise exception 'convite_nao_encontrado';
  end if;
  if lower(v_convite.email) is distinct from lower(v_email) then
    raise exception 'convite_de_outro_email';
  end if;
  if v_convite.used_by is not null and v_convite.used_by is distinct from p_user_id then
    raise exception 'convite_ja_usado';
  end if;
  if v_convite.used_by is null
     and v_convite.expires_at is not null and v_convite.expires_at < now() then
    raise exception 'convite_expirado';
  end if;

  select whatsapp_phone into v_phone_at
  from public.profiles where id = p_user_id for update;
  if v_phone_at is not null and v_phone_at is distinct from p_phone then
    raise exception 'usuario_ja_vinculado';
  end if;

  -- Convite livre: marca. Já usado por este mesmo usuário: mantém.
  if v_convite.used_by is null then
    update public.beta_invites
    set used_by = p_user_id, used_at = now()
    where id = v_convite.id;
  end if;

  -- Unique de whatsapp_phone: número de outra conta levanta unique_violation.
  update public.profiles
  set whatsapp_phone         = p_phone,
      accepted_terms_at      = coalesce(accepted_terms_at, now()),
      accepted_terms_version = p_terms_version
  where id = p_user_id;

  v_perfil := public._garantir_perfil_pf(p_user_id);

  insert into public.subscriptions (user_id)
  values (p_user_id)
  on conflict (user_id) do nothing;

  select trial_end into v_trial_end from public.subscriptions where user_id = p_user_id;

  return jsonb_build_object('perfil_id', v_perfil, 'trial_end', v_trial_end);
end $$;

-- Cadastro novo (usuário recém-criado pelo servidor com admin.createUser).
create or replace function public.complete_whatsapp_signup(
  p_user_id       uuid,
  p_phone         text,
  p_invite_id     uuid,
  p_terms_version text
) returns jsonb
language sql
security definer
set search_path = public, pg_temp
as $$
  select public._whatsapp_ativar_conta(p_user_id, p_phone, p_invite_id, p_terms_version);
$$;

-- Usuário atual do beta (convite já usado por ele, sem telefone ligado).
-- Falha com 'usuario_ja_vinculado' se já houver OUTRO telefone na conta.
create or replace function public.link_whatsapp_existing(
  p_user_id       uuid,
  p_phone         text,
  p_invite_id     uuid,
  p_terms_version text
) returns jsonb
language sql
security definer
set search_path = public, pg_temp
as $$
  select public._whatsapp_ativar_conta(p_user_id, p_phone, p_invite_id, p_terms_version);
$$;

-- Cria perfil MEI/PJ (resposta "sim" no WhatsApp). Devolve o id (existente ou novo).
create or replace function public.criar_perfil(p_user_id uuid, p_tipo text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  if p_tipo not in ('pf', 'mei', 'pj') then
    raise exception 'tipo_invalido';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'usuario_nao_encontrado';
  end if;

  -- Garante o PF padrão antes: um MEI/PJ nunca vira o primeiro/padrão por acidente.
  perform public._garantir_perfil_pf(p_user_id);

  insert into public.perfis (user_id, tipo, is_padrao)
  values (p_user_id, p_tipo, false)
  on conflict (user_id, tipo) do nothing;

  select id into v_id from public.perfis where user_id = p_user_id and tipo = p_tipo;
  return v_id;
end $$;

-- Só service_role executa.
revoke all on function public._whatsapp_ativar_conta(uuid, text, uuid, text) from public, anon, authenticated;
revoke all on function public.complete_whatsapp_signup(uuid, text, uuid, text) from public, anon, authenticated;
revoke all on function public.link_whatsapp_existing(uuid, text, uuid, text)   from public, anon, authenticated;
revoke all on function public.criar_perfil(uuid, text)                          from public, anon, authenticated;
grant execute on function public._whatsapp_ativar_conta(uuid, text, uuid, text) to service_role;
grant execute on function public.complete_whatsapp_signup(uuid, text, uuid, text) to service_role;
grant execute on function public.link_whatsapp_existing(uuid, text, uuid, text)   to service_role;
grant execute on function public.criar_perfil(uuid, text)                          to service_role;
