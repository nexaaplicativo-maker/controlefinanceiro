-- =============================================================================
-- Nexa — Entrega 1B: perfis no painel (RF-020 a RF-026)
-- 2026-12-16 · Rodado pelo Claude via Management API (ver CLAUDE.md).
-- Idempotente. Reversão: bloco correspondente em supabase/ROLLBACK.sql.
--
-- O que faz (só acrescenta; nada é apagado):
--   1. perfis.nome: nome de exibição do perfil (PJ é criado só com o nome).
--   2. profiles.perfil_ativo: última escolha no painel, salva na conta (RF-021,
--      Premissa 8). Guarda o id de um perfil ou 'todos'. Quem confere se o id
--      é mesmo do usuário é o app (a RLS de perfis só mostra os dele); um id
--      inválido só faz o app mostrar a tela de escolha.
--   3. criar_perfil(p_user_id, p_tipo, p_nome default null): aceita o nome.
-- =============================================================================

-- 1) perfis.nome --------------------------------------------------------------
alter table public.perfis add column if not exists nome text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'perfis_nome_tamanho') then
    alter table public.perfis
      add constraint perfis_nome_tamanho
      check (nome is null or char_length(btrim(nome)) between 1 and 60);
  end if;
end $$;

-- 2) profiles.perfil_ativo ----------------------------------------------------
alter table public.profiles add column if not exists perfil_ativo text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_perfil_ativo_formato') then
    alter table public.profiles
      add constraint profiles_perfil_ativo_formato
      check (
        perfil_ativo is null
        or perfil_ativo = 'todos'
        or perfil_ativo ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      );
  end if;
end $$;

-- 3) criar_perfil com nome ----------------------------------------------------
-- A versão de 2 argumentos sai; a nova tem p_nome com default, então quem
-- chama com (p_user_id, p_tipo) — o bot do WhatsApp — continua funcionando.
drop function if exists public.criar_perfil(uuid, text);

create or replace function public.criar_perfil(p_user_id uuid, p_tipo text, p_nome text default null)
returns uuid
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
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'usuario_nao_encontrado';
  end if;

  -- Garante o PF padrão antes: um MEI/PJ nunca vira o primeiro/padrão por acidente.
  perform public._garantir_perfil_pf(p_user_id);

  insert into public.perfis (user_id, tipo, is_padrao, nome)
  values (p_user_id, p_tipo, false, v_nome)
  on conflict (user_id, tipo) do nothing;

  select id into v_id from public.perfis where user_id = p_user_id and tipo = p_tipo;
  return v_id;
end $$;

revoke all on function public.criar_perfil(uuid, text, text) from public, anon, authenticated;
grant execute on function public.criar_perfil(uuid, text, text) to service_role;
