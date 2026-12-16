# Plano: Entrega 2 sem Meta (RF-013, RF-012, RF-016 no painel)

Feito em 16/12/2026 pelo arquiteto-saas, com as decisões do dono no fim. Branch:
`feature/rf-012-013-016-transferencia-das`. Fonte de escopo: `docs/PRD.md` (RF-012, RF-013, RF-016).
Fica FORA: lembrete do DAS por WhatsApp (precisa da Meta), RF-014/015 (teto), Entrega 2B.

## Decisões do dono (16/12/2026)
1. Atividade do MEI perguntada ao criar o perfil: serviço, comércio, ambos ou "não sei".
2. Aviso do DAS no painel a partir do dia 15 (vencimento dia 20).
3. Transferência no WhatsApp: as duas sintaxes ("transferi 1000 pj pf" e "tirei 1000 do pj" → Pessoal).
4. Categorias de empresa atuais mantidas; DAS em **"Impostos e DAS"** (nome real em `lib/categorias-empresa.ts`).
5. **DAS pago sem lançamento:** permitido ("Já lancei, só marcar como pago") → usar a **tabela
   `das_pagamentos`**, não a coluna `transactions.das_competencia` do rascunho do arquiteto.
6. **Pró-labore:** a perna de entrada no Pessoal conta como renda **só nos cálculos do Pessoal**
   (quanto sobra, 5 estágios, orçamento automático). Nunca no faturamento do MEI, nunca em "Tudo junto",
   e as pernas não aparecem em entradas/saídas do resumo consolidado (linha própria "Transferências").
7. Atividade "não sei": sugere o valor de "ambos" com aviso "confira no app MEI e escolha sua atividade".

## (a) SQL — `supabase/2026-12-17-entrega2-transferencia-das.sql` + bloco no `ROLLBACK.sql`
Conferir as tabelas reais antes (`information_schema`). O coordenador roda; subagente só escreve.
- **`config_oficial`** (RF-013): `chave`, `valor numeric`, `vigencia_inicio`, `vigencia_fim` (null),
  `fonte text not null`, `previsao bool`, `atualizado_em`; PK `(chave, vigencia_inicio)`. RLS: select
  `to authenticated using (true)`; revoke insert/update/delete de anon/authenticated. Seed com
  `on conflict do nothing`: `teto_mei` 110000 (2027) e 140000 (desde 2028); `salario_minimo` 1741
  (2027, previsão); `das_inss_pct` 0.05; `das_icms` 1; `das_iss` 5. Valores de 2026: [CONFIRMAR], só com fonte.
- **`perfis.atividade_mei`** check `('servico','comercio','ambos','nao_sei')` e `null or tipo='mei'`.
  Recriar `criar_perfil(..., p_atividade default null)`; RPC `definir_atividade_mei` (security definer,
  confere `auth.uid()`), porque `perfis` não tem policy de escrita.
- **`transactions.transferencia_id uuid`** + índice parcial.
- **RPC `criar_transferencia(p_user_id, p_origem, p_destino, p_valor, p_data, p_descricao, p_source,
  p_external_id)`**, SECURITY INVOKER: recusa `auth.uid()` ≠ p_user_id, origem = destino, valor ≤ 0;
  insere as duas pernas com o mesmo uuid, categoria "Transferência"; external_id `wa:<id>` e `wa:<id>:t`.
- **Triggers:** AFTER DELETE apaga a outra perna; BEFORE UPDATE bloqueia mudar amount/type/perfil_id/
  date/transferencia_id de uma perna.
- **`das_pagamentos`** (decisão 5): `user_id`, `perfil_id` (FK composta perfil+user, perfil MEI),
  `competencia date` (sempre dia 1), `transaction_id` (null quando só marcado; `on delete set null`
  ou cascade — decidir com o banco-dados), `valor`, `created_at`; unique `(perfil_id, competencia)`;
  RLS por `user_id` com policies explícitas.

## (b) Arquivos
1. `lib/config-oficial.ts` — `valorVigente`, `valorDasSugerido`.
2. `lib/transferencia.ts` — `parseTransferencia` e mensagens.
3. `lib/das.ts` — `competenciaPadrao`, `avisoDas`, `statusJanelaPerdao`, `parseComandoDas`.
4. `lib/perfil-ativo.ts` — `resumir`/`resumoPorPerfil` com `transferencias`, sem somar as pernas.
5. `lib/open-finance.ts` (`buildMonthSummary`) — mesma regra.
6. `lib/whatsapp-bot.ts` — transferência e "paguei das" antes de `parseLancamento`; passo `confirmar_das`.
7. `app/api/perfis/route.ts` + formulário de criar MEI — atividade.
8. `components/TransferenciaModal.tsx` (novo) — origem = perfil ativo, destino em select; fora de "Tudo junto".
9. `components/DasCard.tsx` (novo) — aviso, "Paguei o DAS", "Já lancei, só marcar", meses nov/26–abr/27,
   pedido da atividade quando vazia.
10. `app/page.tsx` — linha "Transferências"; apagar/"Desfazer" em par.
11. `EditTransactionModal`, `TransactionRow`, `DetalheLancamento` — ícone de transferência, sem edição.
12. Somatórios que tratam as pernas (decisão 6: no Pessoal, a entrada conta como renda):
    `ReportsModal`, `ActivityModal`, `PillarDetailModal`, `FinancialCalendarModal`, `CategoryManagerModal`,
    `lib/forecast.ts`, `sobra-do-mes.ts`, `insights-gastos.ts`, `essenciais.ts`, `auto-budget.ts`,
    `profile.ts`, `advisor-context.ts`, `onboarding.ts`; `export-csv.ts` mantém as linhas com rótulo;
    SQL `2026-09-29-perfil-financeiro`, `2026-11-11-impacto-*`, `2026-10-01-admin-stats`; `mcp/`.
13. `CONTEXTO-IA.md` — schema.

## (c) Funções puras e testes
- `valorVigente`: 31/12/2027 → 110000; 01/01/2028 → 140000; chave inexistente ou data anterior → null.
- `valorDasSugerido`: comércio 5% SM + 1; serviço + 5; ambos + 6; não sei = ambos (+ flag de aviso); sem SM → null.
- `parseTransferencia`: "transferi 1000 pj pf"; "transferi 1.000,50 do pj para o mei"; "tirei 500 do mei"
  → pf; "tirei 500 do pf" erro; "pj pj" erro; sem valor → null.
- `parseComandoDas`: "paguei das", "mei paguei o das", "paguei das 86,05"; "paguei 50 das compras" = lançamento comum.
- `competenciaPadrao(hoje)` = mês anterior. `avisoDas`: dia 14 não; dia 15 sem pagamento sim; pago não.
- `resumir`: transferência PJ→PF não muda o consolidado; aparece em `transferencias`.

## (d) Ordem
1. SQL (banco-dados escreve; coordenador roda e confere) → `CONTEXTO-IA.md`.
2. `config-oficial.ts` + testes. 3. `resumir`/`buildMonthSummary` + testes. 4. Demais somatórios.
5. `TransferenciaModal` + apagar/desfazer em par. 6. `parseTransferencia` + bot.
7. Atividade do MEI. 8. `das.ts` + `DasCard`. 9. "paguei das" no bot.
10. escritor-testes → revisor-codigo → seguranca-saas (RLS das RPCs e de `das_pagamentos`).

## (e) Riscos
- Somatório esquecido infla entradas e saídas por igual (saldo certo). Não criar `type='transfer'`.
- "Desfazer" que reinsere só uma perna deixa perna órfã.
- "paguei das" x "paguei 50 das compras": ordem do parser.
- MEIs antigos sem atividade: painel pergunta; bot usa "não sei".
- Open Finance pode importar o mesmo DAS do extrato (risco de dobro).
- Sem salário mínimo de 2026, o DAS de dez/2026 fica sem sugestão.
