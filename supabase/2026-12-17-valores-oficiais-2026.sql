-- Nexa — valores oficiais de 2026 e fontes do teto (RF-013) · 2026-12-17
--
-- JÁ APLICADO em produção em 17/12/2026 (com o OK do dono). Este arquivo
-- registra o que foi feito, para o banco poder ser recriado igual.
--
-- Idempotente: o insert não sobrescreve valor corrigido à mão (on conflict do
-- nothing) e os updates gravam sempre o mesmo resultado. Uma transação só.
--
-- O que faz:
--   1. Salário mínimo 2026 = R$ 1.621 (Decreto 12.797/2025). Sem ele o DAS de
--      nov e dez/26 não tinha sugestão — e o de dez/26 vence em 20/01/2027.
--   2. Teto do MEI 2026 = R$ 81.000 (LC 123/2006, art. 18-A, § 1º).
--   3. Salário mínimo 2027: 1.741 (PLOA) → 1.743 (anunciado em 11/12/2026),
--      AINDA previsao = true. Trocar para false quando o decreto sair.
--   4. Fonte do teto 2027/2028: "informado pelo dono" → LC 238/2026.
--
-- Os valores de 2026 ficam de propósito (decisão do dono, 17/12/2026): o app
-- escolhe o valor pela data, então eles não aparecem em 2027.
--
-- Reversão: bloco em supabase/ROLLBACK.sql.

begin;

insert into public.config_oficial (chave, valor, vigencia_inicio, vigencia_fim, fonte, previsao) values
  ('salario_minimo', 1621, date '2026-01-01', date '2026-12-31',
   'Decreto nº 12.797, de 23/12/2025 (salário mínimo R$ 1.621,00 a partir de 01/01/2026).', false),
  ('teto_mei', 81000, date '2026-01-01', date '2026-12-31',
   'LC 123/2006, art. 18-A, § 1º (limite anual do MEI R$ 81.000,00).', false)
on conflict (chave, vigencia_inicio) do nothing;

update public.config_oficial
   set valor = 1743,
       fonte = 'Valor anunciado pelo governo em 11/12/2026 (INPC 4,89% + ganho real 2,5%). [PREVISÃO] até a publicação do decreto do salário mínimo de 2027.'
 where chave = 'salario_minimo' and vigencia_inicio = date '2027-01-01';

update public.config_oficial
   set fonte = 'LC 238/2026 (sancionada em 21/10/2026): limite anual do MEI R$ 110.000,00 em 2027.'
 where chave = 'teto_mei' and vigencia_inicio = date '2027-01-01';

update public.config_oficial
   set fonte = 'LC 238/2026 (sancionada em 21/10/2026): limite anual do MEI R$ 140.000,00 a partir de 2028.'
 where chave = 'teto_mei' and vigencia_inicio = date '2028-01-01';

commit;

-- Conferência (rodada em 17/12/2026: 8 linhas, valores acima):
-- select chave, valor, vigencia_inicio, vigencia_fim, previsao, fonte
--   from public.config_oficial order by chave, vigencia_inicio;
