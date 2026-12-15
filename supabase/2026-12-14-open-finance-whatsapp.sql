-- =============================================================================
-- Nexa — Open Finance (Pluggy, somente leitura) + avisos no WhatsApp
-- 2026-12-14 · Aplicado pelo dono em 14/12/2026, numa versão em que a trava
--   4b também valia para INSERT. Rodar este arquivo de novo corrige isso.
--
-- Idempotente: rodar de novo não duplica nem apaga nada.
-- Reversão: bloco correspondente em supabase/ROLLBACK.sql.
--
-- O que faz
--   1. transactions: external_id (único) e source, para a importação do banco
--      não duplicar lançamento quando a Pluggy reenvia o webhook.
--   2. profiles: whatsapp_phone e whatsapp_alerts.
--   3. bank_connections: qual item da Pluggy é de qual usuário. Leitura só do
--      dono; escrita só pelo servidor (service role) — sem policy de escrita.
--   4. Travas: o cliente (anon key + JWT) não define whatsapp_phone nem grava
--      external_id/source. Sem a primeira, qualquer conta cadastraria o número
--      de outra pessoa e passaria a receber os avisos financeiros dela; a
--      segunda impede que uma edição transforme lançamento manual em
--      importado (ou o contrário).
--      O SQL Editor e a service role passam, porque não têm JWT de usuário.
--
-- Depois de rodar, cadastre o número do dono (só dígitos, com 55 e DDD):
--   update public.profiles set whatsapp_phone = '55DDDNUMERO', whatsapp_alerts = true
--   where id = (select id from auth.users where email = 'EMAIL-DO-DONO');
-- =============================================================================

-- 1) Transações vindas do banco
alter table public.transactions add column if not exists external_id text;
alter table public.transactions add column if not exists source text default 'manual';
create unique index if not exists transactions_external_id_key on public.transactions (external_id);

-- 2) WhatsApp do usuário
alter table public.profiles add column if not exists whatsapp_phone text;
alter table public.profiles add column if not exists whatsapp_alerts boolean default true;
create unique index if not exists profiles_whatsapp_phone_key
  on public.profiles (whatsapp_phone) where whatsapp_phone is not null;

-- 3) Bancos conectados
create table if not exists public.bank_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  pluggy_item_id text not null unique,
  connector_name text,
  status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.bank_connections enable row level security;
drop policy if exists "bank_connections_select_own" on public.bank_connections;
create policy "bank_connections_select_own" on public.bank_connections
  for select using (auth.uid() = user_id);

-- 4a) whatsapp_phone só pelo servidor ou pelo painel
create or replace function public.block_client_whatsapp_phone()
returns trigger language plpgsql as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') in ('authenticated', 'anon') then
    if tg_op = 'INSERT' and new.whatsapp_phone is not null then
      raise exception 'whatsapp_phone só pode ser definido pelo servidor';
    elsif tg_op = 'UPDATE' and new.whatsapp_phone is distinct from old.whatsapp_phone then
      raise exception 'whatsapp_phone só pode ser definido pelo servidor';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_block_client_whatsapp_phone on public.profiles;
create trigger trg_block_client_whatsapp_phone
  before insert or update on public.profiles
  for each row execute function public.block_client_whatsapp_phone();

-- 4b) external_id/source não mudam numa EDIÇÃO feita pelo cliente.
--     Só UPDATE, de propósito: o "Desfazer" da exclusão (app/page.tsx)
--     reinsere a linha inteira, com external_id e source; travar o INSERT
--     quebraria o desfazer de todo lançamento importado. O risco que sobra —
--     uma conta inserir um external_id para "ocupar" o de outra — exige
--     adivinhar o UUID da transação na Pluggy, o que não é prático.
create or replace function public.block_client_openfinance_fields()
returns trigger language plpgsql as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') in ('authenticated', 'anon') then
    if new.external_id is distinct from old.external_id
       or new.source is distinct from old.source then
      raise exception 'external_id/source são definidos apenas pelo servidor';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_block_client_openfinance_fields on public.transactions;
create trigger trg_block_client_openfinance_fields
  before update on public.transactions
  for each row execute function public.block_client_openfinance_fields();
