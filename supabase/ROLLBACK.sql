-- =============================================================================
-- Nexa (controlefinanceiro) — ROLLBACK das migrações
-- 2026-10-03
--
-- ⚠️  NÃO RODE ESTE ARQUIVO INTEIRO.
--
-- Ele é um CATÁLOGO: cada bloco desfaz UMA migração. Copie apenas o bloco que
-- você precisa reverter, leia o aviso dele e rode só aquilo.
--
-- POR QUE ISTO EXISTE
--   Até aqui as migrações só avançavam. Se alguma quebrasse em produção, a
--   única saída seria improvisar SQL com o app no ar — que é exatamente a hora
--   em que ninguém pensa direito.
--
-- A REGRA QUE IMPORTA
--   Reverter uma migração que CRIOU coluna ou tabela APAGA os dados que
--   estiverem nela. Não há como desfazer um DROP. Antes de qualquer bloco
--   marcado com [DESTRUTIVO], exporte:
--
--     -- no SQL Editor, com o resultado em CSV pelo botão "Download"
--     select * from public.<tabela>;
--
--   O app também tem exportação completa em Ajustes → Seus dados.
-- =============================================================================


-- =============================================================================
-- [DESTRUTIVO] Reverter 2026-12-19-teto-proporcional-120.sql
--   Perde: as datas de abertura informadas e os alertas de 120% já gravados.
--   ANTES: volte o código do TetoMeiCard e do bot para a versão sem
--   teto_mei_detalhe / definir_data_abertura_mei; exporte
--     select id, data_abertura_mei from public.perfis where data_abertura_mei is not null;
--   ORDEM: 1) rode de novo a seção 2 (faturamento_mei) de
--   2026-12-18-entrega3-teto-mei.sql e o _registrar_alertas_teto de
--   2026-12-18-teto-mei-exibido.sql (voltam ao teto cheio, sem _teto_mei);
--   2) depois rode o bloco abaixo.
-- =============================================================================
/*
begin;
delete from public.alertas_teto where nivel = 120;
alter table public.alertas_teto drop constraint if exists alertas_teto_nivel_check;
alter table public.alertas_teto add constraint alertas_teto_nivel_check check (nivel in (80, 100));
alter table public.alertas_teto drop column if exists teto_proporcional, drop column if exists data_abertura;
drop function if exists public.teto_mei_detalhe(uuid, int);
drop function if exists public._teto_mei(date, int);
drop function if exists public.definir_data_abertura_mei(uuid, date);
alter table public.perfis drop constraint if exists perfis_data_abertura_mei_check;
alter table public.perfis drop column if exists data_abertura_mei;
delete from public.config_oficial where chave in ('teto_mei_mensal_inicio', 'teto_mei_tolerancia_excesso');
update public.config_oficial
   set previsao = false,
       fonte = replace(fonte, ' Condicionado à lei orçamentária (LC 238/2026, art. 3º). [PREVISÃO]', '')
 where chave = 'teto_mei' and vigencia_inicio = date '2027-01-01';
commit;
*/


-- =============================================================================
-- Reverter 2026-12-18-das-gravacao-unica.sql
--   ANTES: volte o código do painel (DasCard) e do bot (pagarDas) para o
--   insert direto; senão o registro do DAS quebra (a RPC some).
--   Perde: o vínculo guardado dos lançamentos de DAS apagados (o Desfazer
--   deixa de religar) e os feriados bancários (o vencimento do DAS volta a
--   ignorar feriados). Lançamentos e competências pagas não mudam.
-- =============================================================================
-- begin;
-- drop trigger if exists trg_transactions_das_religa on public.transactions;
-- drop trigger if exists trg_transactions_das_guarda_removido on public.transactions;
-- drop function if exists public.transactions_das_religa();
-- drop function if exists public.transactions_das_guarda_removido();
-- drop function if exists public.registrar_das(uuid, uuid, date, numeric, boolean, date, text, text);
-- drop index if exists public.das_pagamentos_transaction_id_removido_idx;
-- alter table public.das_pagamentos drop column if exists transaction_id_removido;
-- delete from public.config_oficial where chave = 'feriado_bancario';
-- update public.config_oficial
--    set previsao = false,
--        fonte = replace(fonte, ' Condicionado à lei orçamentária (LC 238/2026, art. 3º). [PREVISÃO]', '')
--  where chave = 'teto_mei' and vigencia_inicio = date '2028-01-01' and previsao = true;
-- commit;


-- =============================================================================
-- Reverter 2026-12-18-teto-mei-exibido.sql
--   Perde: quais alertas de teto o usuário já viu (exibido_em). Para voltar ao
--   comportamento anterior, rode de novo a seção 3a de
--   2026-12-18-entrega3-teto-mei.sql depois deste bloco.
-- =============================================================================
-- begin;
-- drop function if exists public.marcar_alerta_teto_exibido_servidor(uuid, int, int);
-- drop function if exists public.marcar_alerta_teto_exibido(int, int);
-- drop function if exists public._marcar_alerta_teto_exibido(uuid, int, int);
-- alter table public.alertas_teto drop column if exists exibido_em;
-- commit;


-- =============================================================================
-- [DESTRUTIVO] Reverter 2026-12-18-entrega3-teto-mei.sql
--   Perde: o registro dos alertas de teto (80%/100%) já disparados. Se a
--   migração for reaplicada depois, quem já estava acima de 80%/100% recebe o
--   alerta DE NOVO no próximo lançamento. Lançamentos e perfis não mudam.
--   Efeito no app: termômetro do teto (painel e comando `teto`) e alertas param
--   de funcionar (as RPCs somem).
--
--   ANTES: select * from public.alertas_teto;   -> salve o CSV
-- =============================================================================
/*
begin;
drop function if exists public.registrar_alertas_teto_servidor(uuid, uuid, int);
drop function if exists public.registrar_alertas_teto(uuid, int);
drop function if exists public._registrar_alertas_teto(uuid, uuid, int, text);
drop function if exists public.faturamento_mei(uuid, int);
drop table if exists public.alertas_teto;   -- leva policy e índices
commit;
*/


-- =============================================================================
-- Reverter 2026-12-17-valores-oficiais-2026.sql
--   Só dados de referência, nenhum dado de cliente. Sem o salário mínimo de
--   2026, o DAS de nov e dez/26 volta a ficar sem sugestão de valor.
-- =============================================================================
-- begin;
-- delete from public.config_oficial
--  where (chave, vigencia_inicio) in (('salario_minimo', date '2026-01-01'),
--                                     ('teto_mei',       date '2026-01-01'));
-- update public.config_oficial
--    set valor = 1741,
--        fonte = 'Previsão informada pelo dono (PRD v1.4, RF-013). [PREVISÃO] até o decreto do salário mínimo de 2027'
--  where chave = 'salario_minimo' and vigencia_inicio = date '2027-01-01';
-- update public.config_oficial
--    set fonte = 'Informado pelo dono (PRD v1.4, RF-013). [CONFIRMAR norma oficial antes do lançamento]'
--  where chave = 'teto_mei' and vigencia_inicio in (date '2027-01-01', date '2028-01-01');
-- commit;


-- =============================================================================
-- [DESTRUTIVO] Reverter 2026-12-17-entrega2-transferencia-das.sql
--   Perde: competências do DAS marcadas como pagas, a atividade dos MEIs, a
--   tabela config_oficial e a LIGAÇÃO entre as pernas das transferências.
--   Mantém: as pernas continuam em transactions como lançamentos comuns
--   (categoria "Transferência"), e passam a contar como entrada E saída nos
--   somatórios. Para apagá-las também, ANTES do bloco abaixo (com confirmação):
--     delete from public.transactions where transferencia_id is not null;
--   Volta criar_perfil para 3 argumentos (bot e painel continuam funcionando).
--
--   ANTES: select * from public.das_pagamentos; select * from public.config_oficial;
--          select id, atividade_mei from public.perfis where atividade_mei is not null;
--          select id, transferencia_id from public.transactions where transferencia_id is not null;
--          -> salve os CSVs
-- =============================================================================
/*
begin;
drop table if exists public.das_pagamentos;   -- leva policies, índices e o trigger
drop function if exists public.das_pagamentos_valida();

drop trigger if exists trg_transactions_transferencia_confere_par on public.transactions;
drop trigger if exists trg_transactions_transferencia_bloqueia_update on public.transactions;
drop trigger if exists trg_transactions_transferencia_apaga_par on public.transactions;
drop function if exists public.transactions_transferencia_confere_par();
drop function if exists public.transactions_transferencia_bloqueia_update();
drop function if exists public.transactions_transferencia_apaga_par();
drop function if exists public.criar_transferencia(uuid, uuid, uuid, numeric, date, text, text, text);
drop index if exists public.transactions_transferencia_id_idx;
alter table public.transactions drop column if exists transferencia_id;

drop function if exists public.definir_atividade_mei(uuid, text);
drop function if exists public.criar_perfil(uuid, text, text, text);
-- recrie a criar_perfil(uuid, text, text) da seção 3 de 2026-12-16-painel-perfis.sql
-- (create function + revoke/grant só para service_role) ANTES do commit.
alter table public.perfis drop constraint if exists perfis_atividade_mei_check;
alter table public.perfis drop column if exists atividade_mei;

drop table if exists public.config_oficial;   -- leva policy e trigger
drop function if exists public.config_oficial_touch();
commit;
*/


-- =============================================================================
-- [DESTRUTIVO] Reverter 2026-12-16-painel-perfis.sql
--   Perde: nomes dados aos perfis e a última escolha de perfil de cada conta.
--   Volta criar_perfil para 2 argumentos (o bot continua funcionando).
-- =============================================================================
/*
drop function if exists public.criar_perfil(uuid, text, text);
-- recrie a criar_perfil(uuid, text) do bloco 5 de 2026-12-16-entrega1-multiusuario.sql
alter table public.profiles drop constraint if exists profiles_perfil_ativo_formato;
alter table public.profiles drop column if exists perfil_ativo;
alter table public.perfis drop constraint if exists perfis_nome_tamanho;
alter table public.perfis drop column if exists nome;
*/


-- =============================================================================
-- [DESTRUTIVO] Reverter 2026-12-16-entrega1-multiusuario.sql
--   Perde: perfis (PF/MEI/PJ) e a ligação lançamento->perfil, assinaturas/trial,
--   estado de cadastro pelo WhatsApp e a fila de idempotência de mensagens.
--   Efeito no app: o bot do WhatsApp multiusuário para de funcionar; lançamentos
--   e telas do painel continuam (perfil_id some, nada mais usa).
--
--   NÃO reverte handle_new_user (a versão nova, com e-mail, é a correta; a antiga
--   quebra cadastro). Não mexe em profiles.whatsapp_phone/aceite já gravados.
--
--   ANTES: select * from public.perfis; select * from public.subscriptions;
--          select * from public.whatsapp_signups;   -> salve os CSVs
-- =============================================================================
/*
drop function if exists public.criar_perfil(uuid, text);
drop function if exists public.link_whatsapp_existing(uuid, text, uuid, text);
drop function if exists public.complete_whatsapp_signup(uuid, text, uuid, text);
drop function if exists public._whatsapp_ativar_conta(uuid, text, uuid, text);

drop trigger if exists trg_profiles_apaga_dados_whatsapp on public.profiles;
drop function if exists public.profiles_apaga_dados_whatsapp();
drop table if exists public.whatsapp_signups;
drop table if exists public.whatsapp_inbound;
drop table if exists public.subscriptions;

drop trigger if exists trg_transactions_perfil_padrao on public.transactions;
drop function if exists public.transactions_preenche_perfil();
alter table public.transactions drop constraint if exists transactions_perfil_user_fkey;
drop index if exists public.transactions_perfil_id_idx;
alter table public.transactions drop column if exists perfil_id;

drop trigger if exists trg_profiles_perfil_padrao on public.profiles;
drop function if exists public.profiles_cria_perfil_padrao();
drop table if exists public.perfis;   -- leva junto os triggers da tabela
drop function if exists public.perfis_protege_padrao();
drop function if exists public._garantir_perfil_pf(uuid);
*/


-- =============================================================================
-- [DESTRUTIVO] Reverter 2026-12-14-open-finance-whatsapp.sql
--   Perde: o vínculo dos bancos conectados, o número de WhatsApp e a marca de
--   quais lançamentos vieram do banco (external_id/source).
--   Mantém: os LANÇAMENTOS importados continuam na tabela, como se fossem
--   manuais. Para apagá-los também, ANTES do bloco abaixo:
--     delete from public.transactions where source = 'openfinance';
--   Efeito no app: desligue antes NEXT_PUBLIC_OPEN_FINANCE_ENABLED, senão o
--   webhook da Pluggy passa a falhar ao gravar.
-- =============================================================================
/*
drop trigger if exists trg_block_client_openfinance_fields on public.transactions;
drop function if exists public.block_client_openfinance_fields();
drop trigger if exists trg_block_client_whatsapp_phone on public.profiles;
drop function if exists public.block_client_whatsapp_phone();
drop table if exists public.bank_connections;
drop index if exists public.profiles_whatsapp_phone_key;
alter table public.profiles
  drop column if exists whatsapp_phone,
  drop column if exists whatsapp_alerts;
drop index if exists public.transactions_external_id_key;
alter table public.transactions
  drop column if exists external_id,
  drop column if exists source;
*/


-- =============================================================================
-- [DESTRUTIVO] Reverter 2026-10-02-beta-fechado.sql
--   Perde: todos os convites, feedbacks e registros de erro.
--   Mantém: contas, lançamentos, dívidas — nada disso está nessas tabelas.
--   Efeito no app: o BetaGate falha aberto (por desenho) e libera o acesso.
-- =============================================================================
/*
drop function if exists public.redeem_beta_invite(text);
drop function if exists public.has_beta_access();
drop table if exists public.beta_invites;
drop table if exists public.feedback;
drop table if exists public.error_log;
alter table public.profiles
  drop column if exists accepted_terms_at,
  drop column if exists accepted_terms_version;
*/


-- =============================================================================
-- [DESTRUTIVO] Reverter 2026-10-01-admin-stats.sql
--   Perde: nada. São só funções de leitura.
--   Efeito no app: /admin volta a avisar que falta rodar o SQL.
-- =============================================================================
/*
drop function if exists public.admin_user_stats();
drop function if exists public.admin_platform_totals();
*/


-- =============================================================================
-- [DESTRUTIVO] Reverter 2026-10-01-fase-4-budgets-mensal.sql
--   Perde: a competência de cada orçamento. Como a coluna volta a ser
--   integer, os valores 'YYYY-MM' NÃO cabem e são zerados.
--   Efeito no app: BudgetModal filtra por month e não acha nada.
--
--   ANTES: select category, amount, month from public.budgets;  -> salve o CSV
-- =============================================================================
/*
drop index if exists budgets_user_category_month_idx;
drop index if exists budgets_user_month_idx;
alter table public.budgets drop constraint if exists budgets_month_format_check;
alter table public.budgets alter column month type integer using null;
*/


-- =============================================================================
-- [DESTRUTIVO] Reverter 2026-10-01-fase-1.sql
--   Perde: TODAS as dívidas, pagamentos, histórico de conselhos da IA,
--   correções de categoria aprendidas e contadores de uso.
--   Efeito no app: a tela de Dívidas abre vazia; o estágio volta a usar
--   profiles.has_debt.
--
--   ANTES: select * from public.debts;          -> salve o CSV
--          select * from public.debt_payments;  -> salve o CSV
-- =============================================================================
/*
drop table if exists public.debt_payments;   -- antes de debts: tem FK
drop table if exists public.debts;
drop table if exists public.advice_history;
drop table if exists public.category_corrections;
drop table if exists public.ai_rate_limits;
*/


-- =============================================================================
-- [DESTRUTIVO] Reverter 2026-09-30-investimentos.sql
--   Perde: todas as posições de patrimônio.
--   Efeito no app: a tela de Patrimônio abre vazia e o estágio 4 volta a usar
--   a soma dos aportes lançados.
--
--   ANTES: select * from public.investments;  -> salve o CSV
-- =============================================================================
/*
drop trigger if exists trg_investments_touch on public.investments;
drop table if exists public.investments;
*/


-- =============================================================================
-- [DESTRUTIVO] Reverter 2026-09-29-perfil-financeiro.sql
--   Perde: renda declarada, estratégia, tipo de renda, objetivo e o registro
--   de quem já fez o onboarding — todo mundo refaz as 4 perguntas.
--   Efeito no app: os limites voltam aos padrões conservadores.
--
--   NÃO remove o trigger de criação de profiles: sem ele, cadastro novo fica
--   sem linha em profiles e o usuário entra quebrado. Deixe-o.
-- =============================================================================
/*
alter table public.profiles
  drop column if exists monthly_income,
  drop column if exists income_type,
  drop column if exists strategy,
  drop column if exists has_debt,
  drop column if exists main_goal,
  drop column if exists onboarded_at;
*/


-- =============================================================================
-- ⛔ 2026-08-16-critical-security-fixes.sql — NÃO REVERTA
--
-- Esse arquivo habilita a RLS e a trava anti-escalada de admin. Desfazê-lo
-- deixaria QUALQUER usuário logado ler os dados financeiros de todos os
-- outros pela REST API, e se promover a administrador.
--
-- Se algo nele estiver atrapalhando, ajuste a policy específica — nunca
-- desligue a RLS da tabela.
-- =============================================================================
