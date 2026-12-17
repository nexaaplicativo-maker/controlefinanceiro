-- =============================================================================
-- Nexa — DAS: gravação única, "Desfazer" que religa, feriados bancários
-- (RF-016, RF-013) · 2026-12-18
--
-- Idempotente: rodar de novo não duplica nem apaga nada. Roda numa transação só
-- (begin/commit): ou entra tudo, ou nada. Reversão: bloco em supabase/ROLLBACK.sql.
--
-- O que faz:
--   1. RPC registrar_das: lançamento + marcação da competência numa chamada só
--      (atômica). Substitui o "insert + insert + delete se falhar" do painel
--      (components/DasCard.tsx) e do bot (lib/whatsapp-bot.ts, pagarDas).
--   2. das_pagamentos.transaction_id_removido + 2 triggers em transactions:
--      apagar o lançamento guarda o id; reinserir a MESMA linha (Desfazer do
--      painel, mesmo id) religa o pagamento a ela.
--   3. config_oficial: feriados bancários nacionais 2026–2028 (vencimento do DAS).
--   4. config_oficial: teto MEI 2028 passa a [PREVISÃO] (condicionado à LOA).
--
-- AVISOS
--   * ALTER TABLE em das_pagamentos: lock exclusivo por instantes (coluna nula,
--     sem default: não reescreve a tabela; tabela pequena).
--   * Os triggers novos em transactions só agem em saídas fora de transferência
--     (WHEN): não tocam nas pernas nem nos triggers de transferência
--     (apaga_par / bloqueia_update / confere_par).
--   * Seção 4 altera uma linha existente (teto_mei 2028): só previsao e fonte;
--     o valor (140000) não muda.
-- =============================================================================

begin;

-- 1) RPC registrar_das (RF-016) -----------------------------------------------
-- SECURITY INVOKER: os inserts passam pela RLS de quem chama.
--   * authenticated (painel): só para si mesmo (auth.uid() = p_user);
--     p_external_id e p_source são reservados ao servidor.
--   * service_role (bot) e SQL Editor (auth.uid() nulo): confiáveis.
-- p_lancar = true : insere a saída em transactions e marca a competência com ela.
-- p_lancar = false: só marca a competência ("Já lancei, só marcar"); valor opcional.
-- Competência já marcada -> 'das_ja_pago' e nada fica gravado.
-- external_id repetido (reentrega da Meta) -> o erro 23505 original sobe intacto
-- (o bot trata como reentrega).
-- Devolve o id do lançamento criado, ou null quando p_lancar = false.
create or replace function public.registrar_das(
  p_user        uuid,
  p_perfil      uuid,
  p_competencia date,
  p_valor       numeric,
  p_lancar      boolean,
  p_data        date,
  p_external_id text default null,
  p_source      text default null
) returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_uid        uuid := auth.uid();
  v_ext        text := nullif(btrim(p_external_id), '');
  v_valor      numeric(12,2);
  v_data       date := coalesce(p_data, (now() at time zone 'America/Sao_Paulo')::date);
  v_meses      text[] := array['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
  v_titulo     text;
  v_tipo       text;
  v_tx         uuid;
  v_constraint text;
begin
  if p_user is null or p_perfil is null or p_competencia is null or p_lancar is null then
    raise exception 'parametros_invalidos';
  end if;
  if v_uid is not null and v_uid <> p_user then
    raise exception 'nao_autorizado';
  end if;
  if v_uid is not null and (v_ext is not null or p_source is not null) then
    raise exception 'parametro_reservado_ao_servidor';
  end if;
  if p_source is not null and p_source not in ('whatsapp') then
    raise exception 'source_invalido';
  end if;

  if extract(day from p_competencia) <> 1 then
    raise exception 'competencia_invalida';
  end if;

  if p_lancar then
    if p_valor is null or p_valor <= 0 or p_valor > 999999999.99 then
      raise exception 'valor_invalido';
    end if;
  elsif p_valor is not null and (p_valor <= 0 or p_valor > 999999999.99) then
    raise exception 'valor_invalido';
  end if;
  v_valor := round(p_valor, 2);

  -- Perfil do próprio usuário e MEI (checagem explícita; não depende da RLS).
  -- Mesma mensagem para "não existe" e "não é seu".
  select tipo into v_tipo from public.perfis where id = p_perfil and user_id = p_user;
  if not found then
    raise exception 'perfil_nao_encontrado';
  end if;
  if v_tipo <> 'mei' then
    raise exception 'perfil_nao_e_mei';
  end if;

  v_titulo := 'DAS ' || v_meses[extract(month from p_competencia)::int]
                     || '/' || to_char(p_competencia, 'YY');

  begin
    if p_lancar then
      insert into public.transactions
        (user_id, perfil_id, title, amount, type, category, date, is_paid, source, external_id)
      values
        (p_user, p_perfil, v_titulo, v_valor, 'expense', 'Impostos e DAS', v_data, true,
         p_source, v_ext)
      returning id into v_tx;
    end if;

    insert into public.das_pagamentos (user_id, perfil_id, competencia, transaction_id, valor)
    values (p_user, p_perfil, p_competencia, v_tx, v_valor);
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'das_pagamentos_perfil_competencia_key' then
      raise exception 'das_ja_pago';
    end if;
    raise;  -- ex.: external_id repetido: sobe o 23505 original
  end;

  return v_tx;
end $$;

comment on function public.registrar_das(uuid, uuid, date, numeric, boolean, date, text, text) is
  'RF-016: lança o DAS (opcional) e marca a competência como paga, atomicamente. Erros: nao_autorizado, parametro_reservado_ao_servidor, source_invalido, competencia_invalida, valor_invalido, perfil_nao_encontrado, perfil_nao_e_mei, das_ja_pago; 23505 = external_id repetido.';

revoke all on function public.registrar_das(uuid, uuid, date, numeric, boolean, date, text, text)
  from public, anon, authenticated;
grant execute on function public.registrar_das(uuid, uuid, date, numeric, boolean, date, text, text)
  to authenticated, service_role;


-- 2) "Desfazer" religa o pagamento (RF-016) -----------------------------------
alter table public.das_pagamentos add column if not exists transaction_id_removido uuid;
comment on column public.das_pagamentos.transaction_id_removido is
  'RF-016: id do lançamento ligado que foi apagado. Se a mesma linha for reinserida (Desfazer do painel), o pagamento volta a apontar para ela.';

create index if not exists das_pagamentos_transaction_id_removido_idx
  on public.das_pagamentos (transaction_id_removido) where transaction_id_removido is not null;

-- 2a) BEFORE DELETE: guarda o id antes do ON DELETE SET NULL (que roda depois,
--     no trigger de FK). SECURITY DEFINER: a RLS de quem apaga pode não alcançar
--     a linha de das_pagamentos; só toca a linha que apontava para este lançamento.
create or replace function public.transactions_das_guarda_removido()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.das_pagamentos
     set transaction_id_removido = old.id
   where transaction_id = old.id;
  return old;
end $$;
revoke all on function public.transactions_das_guarda_removido() from public, anon, authenticated;

drop trigger if exists trg_transactions_das_guarda_removido on public.transactions;
create trigger trg_transactions_das_guarda_removido
  before delete on public.transactions
  for each row when (old.type = 'expense' and old.transferencia_id is null)
  execute function public.transactions_das_guarda_removido();

-- 2b) AFTER INSERT: a mesma linha voltou (mesmo id) -> religa. Só se o pagamento
--     estiver sem lançamento e for do mesmo usuário e perfil (as condições que
--     das_pagamentos_valida exige; assim o religar nunca faz o insert falhar).
create or replace function public.transactions_das_religa()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.das_pagamentos
     set transaction_id = new.id,
         transaction_id_removido = null
   where transaction_id_removido = new.id
     and transaction_id is null
     and user_id = new.user_id
     and perfil_id = new.perfil_id;
  return null;
end $$;
revoke all on function public.transactions_das_religa() from public, anon, authenticated;

drop trigger if exists trg_transactions_das_religa on public.transactions;
create trigger trg_transactions_das_religa
  after insert on public.transactions
  for each row when (new.type = 'expense' and new.transferencia_id is null)
  execute function public.transactions_das_religa();


-- 3) Feriados bancários nacionais (RF-013 / RF-016: vencimento do DAS) --------
-- Uma linha por data (valor 1). Só nacionais: sem municipais/estaduais.
-- on conflict do nothing: nunca sobrescreve linha corrigida à mão.
insert into public.config_oficial (chave, valor, vigencia_inicio, vigencia_fim, fonte, previsao)
select 'feriado_bancario', 1, d, d,
       'Calendário de feriados nacionais (Lei 662/1949, Lei 6.802/1980, Lei 14.759/2023) e Carnaval/Sexta-feira Santa/Corpus Christi sem expediente bancário (FEBRABAN)',
       false
from unnest(array[
  -- 2026
  date '2026-01-01', date '2026-02-16', date '2026-02-17', date '2026-04-03', date '2026-04-21',
  date '2026-05-01', date '2026-06-04', date '2026-09-07', date '2026-10-12', date '2026-11-02',
  date '2026-11-15', date '2026-11-20', date '2026-12-25',
  -- 2027
  date '2027-01-01', date '2027-02-08', date '2027-02-09', date '2027-03-26', date '2027-04-21',
  date '2027-05-01', date '2027-05-27', date '2027-09-07', date '2027-10-12', date '2027-11-02',
  date '2027-11-15', date '2027-11-20', date '2027-12-25',
  -- 2028
  date '2028-01-01', date '2028-02-28', date '2028-02-29', date '2028-04-14', date '2028-04-21',
  date '2028-05-01', date '2028-06-15', date '2028-09-07', date '2028-10-12', date '2028-11-02',
  date '2028-11-15', date '2028-11-20', date '2028-12-25'
]) as d
on conflict (chave, vigencia_inicio) do nothing;


-- 4) Teto MEI 2028 vira previsão (RF-013) -------------------------------------
-- Idempotente pelo "previsao = false": na 2ª execução não acha linha.
update public.config_oficial
   set previsao = true,
       fonte = fonte || ' Condicionado à lei orçamentária (LC 238/2026, art. 3º). [PREVISÃO]'
 where chave = 'teto_mei'
   and vigencia_inicio = date '2028-01-01'
   and previsao = false;

commit;


-- =============================================================================
-- CONFERÊNCIA — rode DEPOIS do arquivo (só leitura)
-- =============================================================================
-- a) Feriados (esperado: 2026|13, 2027|13, 2028|13)
--    select extract(year from vigencia_inicio) ano, count(*) from public.config_oficial
--    where chave='feriado_bancario' group by 1 order by 1;
--
-- b) Teto 2028 (esperado: previsao = t, fonte termina em [PREVISÃO])
--    select valor, previsao, fonte from public.config_oficial
--    where chave='teto_mei' and vigencia_inicio='2028-01-01';
--
-- c) Quem executa registrar_das (esperado: authenticated e service_role; sem anon/PUBLIC)
--    select grantee from information_schema.routine_privileges
--    where routine_schema='public' and routine_name='registrar_das' order by 1;
--
-- d) Triggers novos (esperado: 2 linhas, BEFORE DELETE e AFTER INSERT)
--    select trigger_name, action_timing, event_manipulation from information_schema.triggers
--    where trigger_schema='public' and trigger_name in
--      ('trg_transactions_das_guarda_removido','trg_transactions_das_religa');
--
-- e) Funções: definer/invoker e search_path (esperado: triggers t, registrar_das f; proconfig preenchido)
--    select proname, prosecdef, proconfig from pg_proc
--    where pronamespace='public'::regnamespace
--      and proname in ('transactions_das_guarda_removido','transactions_das_religa','registrar_das');
-- =============================================================================


-- =============================================================================
-- TESTE — begin/ROLLBACK: nada fica gravado. Rode o bloco inteiro de uma vez.
-- Usa o primeiro perfil MEI e a competência jan/2000 (não colide com dado real).
-- Esperado: NOTICE "registrar_das OK" e, no fim, ROLLBACK.
-- =============================================================================
-- begin;
-- do $$
-- declare
--   v_user uuid;
--   v_perfil uuid;
--   v_comp date := date '2000-01-01';
--   v_tx uuid;
--   r public.transactions%rowtype;
--   p public.das_pagamentos%rowtype;
-- begin
--   select user_id, id into v_user, v_perfil from public.perfis where tipo = 'mei' order by id limit 1;
--   assert v_perfil is not null, 'nenhum perfil MEI';
--
--   -- 1) registrar com lançamento
--   v_tx := public.registrar_das(v_user, v_perfil, v_comp, 12.34, true, current_date, null, null);
--   assert v_tx is not null, 'sem id do lançamento';
--   select * into p from public.das_pagamentos where perfil_id = v_perfil and competencia = v_comp;
--   assert p.transaction_id = v_tx and p.valor = 12.34, 'pagamento não ligado';
--   select * into r from public.transactions where id = v_tx;
--   assert r.title = 'DAS jan/00' and r.category = 'Impostos e DAS' and r.type = 'expense', 'lançamento errado';
--
--   -- 2) repetir: espera das_ja_pago e nenhum lançamento a mais
--   begin
--     perform public.registrar_das(v_user, v_perfil, v_comp, 12.34, true, current_date, null, null);
--     raise exception 'deveria ter dado das_ja_pago';
--   exception when others then
--     if sqlerrm <> 'das_ja_pago' then raise; end if;
--   end;
--   assert (select count(*) from public.transactions
--           where user_id = v_user and perfil_id = v_perfil and title = 'DAS jan/00') = 1,
--          'lançamento duplicado';
--
--   -- 3) apagar o lançamento: pagamento fica sem lançamento, com o id guardado
--   delete from public.transactions where id = v_tx;
--   select * into p from public.das_pagamentos where perfil_id = v_perfil and competencia = v_comp;
--   assert p.transaction_id is null and p.transaction_id_removido = v_tx, 'não guardou o removido';
--
--   -- 4) reinserir a mesma linha (Desfazer): espera religar
--   insert into public.transactions (id, user_id, perfil_id, title, amount, type, category, date, is_paid)
--   values (r.id, r.user_id, r.perfil_id, r.title, r.amount, r.type, r.category, r.date, r.is_paid);
--   select * into p from public.das_pagamentos where perfil_id = v_perfil and competencia = v_comp;
--   assert p.transaction_id = v_tx and p.transaction_id_removido is null, 'não religou';
--
--   raise notice 'registrar_das OK';
-- end $$;
-- rollback;
-- =============================================================================
