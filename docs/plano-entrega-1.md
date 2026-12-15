# Plano técnico — Entrega 1 (RF-001 a RF-007)
Autor: arquiteto-saas · 15/12/2026 · Status: aprovado pelo dono em 15/12/2026

## 1. Branch
Merge do PR #10 na main (após revisão) → nova branch `feat/entrega-1-multiusuario` a partir da main.
Se o PR #10 não entrar já, sair dele e rebasear depois.

## 2. Modelo de dados — `supabase/2026-12-16-entrega1-multiusuario.sql` + bloco no ROLLBACK.sql
- **`perfis`** (não confundir com `profiles` nem com o perfil de 5 estágios — comentar na tabela):
  id, user_id → auth.users on delete cascade, `tipo` check ('pf','mei','pj'), `is_padrao` bool not null, created_at.
  `unique(user_id, tipo)`; índice único parcial `(user_id) where is_padrao`; `unique(id, user_id)` (alvo de FK composta).
  Trigger impede apagar/desmarcar o padrão. RLS: só `select` do dono; escrita só servidor.
- **Trigger AFTER INSERT em `profiles`** cria PF padrão (on conflict do nothing) — cobre web e WhatsApp.
- **`transactions.perfil_id`**: coluna nula → trigger BEFORE INSERT preenche PF do user_id se nulo
  (painel, "Desfazer" e sync Pluggy não mandam perfil_id) → backfill → `set not null`.
  FK composta `(perfil_id, user_id) references perfis(id, user_id) on delete restrict` (RF-002).
- **`subscriptions`**: user_id PK, status check (por ora só 'trial'), trial_start/trial_end (date, SP),
  entered_at, launch_price_cents, founder_position (1–100, único, nulo). RLS: só leitura do dono.
- **`whatsapp_inbound`**: message_id PK, received_at — idempotência via `on conflict do nothing`;
  segunda barreira: `external_id = 'wa:<message.id>'` no índice único existente.
- **`whatsapp_signups`** (estado do cadastro): phone PK, step, invite_id, name, terms_accepted_at,
  terms_version, code_attempts, link_token_hash, link_expires_at, updated_at.
  RLS ligada sem policy (só service role) — idem `whatsapp_inbound`.
- **RPCs SECURITY DEFINER** (execute só service_role): `complete_whatsapp_signup`, `link_whatsapp_existing`
  — numa transação: marca convite, grava telefone + aceite em profiles, upsert PF + assinatura.

## 3. Fluxo do cadastro
1. Número desconhecido → boas-vindas (já avisa que o beta é fechado) + link dos termos; só "sim"/"aceito" avança.
2. Código de convite — até 5 tentativas/24h; mostra e-mail do convite mascarado.
3. Convite livre → nome → `admin.createUser({email, email_confirm:true, user_metadata:{full_name}})` → RPC;
   se a RPC falhar, `deleteUser` (nada pela metade).
4. Convite já usado pela conta do mesmo e-mail sem telefone (usuário atual do beta) → token aleatório
   (guarda hash, 1h) → `signInWithOtp({email, shouldCreateUser:false, emailRedirectTo: APP_URL/vincular-whatsapp?t=TOKEN})`
   → página `/vincular-whatsapp` faz POST `/api/whatsapp/vincular` com Bearer JWT + token → servidor valida
   `getUser`, e-mail do convite e hash → RPC → confirma no WhatsApp.
5. Estado parado > 24h recomeça do início.

## 4. Arquivos, em ordem
1. SQL + ROLLBACK.sql.
2. `lib/whatsapp-lancamento.ts` + teste: `parseValorBR` (centavos; ponto + 3 dígitos = milhar), `parseLancamento`,
   `capitalizar`, `categoriaProvisoria`, `dataSP`, `formatConfirmacao`.
3. `lib/whatsapp-cadastro.ts` + teste: `proximoPasso(estado, texto, agora)` → {estado, resposta, efeito}, `isAceite`, `maskEmail`, `estadoExpirado`.
4. `lib/perfis.ts` + teste: `resolvePerfil(prefixo, perfis)`.
5. `lib/planos.ts` + teste: `TRIAL_DIAS`, `fimDoTrial`.
6. `lib/whatsapp-bot.ts` (server-only): dedup, roteamento, gravação.
7. `app/api/whatsapp/webhook/route.ts`: delega no `after()`; "saldo"/"Nexa ativo" do dono continuam.
8. `app/vincular-whatsapp/page.tsx` + `app/api/whatsapp/vincular/route.ts`.
9. `app/login/page.tsx`: login por link mágico (não existe hoje).
10. `.env.example` (APP_URL) e `CONTEXTO-IA.md`.

## 5. Riscos e decisões
- E-mail padrão do Supabase tem limite baixo/hora → SMTP próprio + URL de redirect em Auth > URL Configuration.
- Antes do SQL, conferir no painel: colunas NOT NULL sem default / trigger `handle_new_user` em `profiles`;
  check em `transactions.source` que barre 'whatsapp'.
- DECIDIDO: código já usado é aceito quando `used_by` tem o mesmo e-mail e nenhum telefone ligado.
- DECIDIDO: boas-vindas já avisa que o beta é fechado e pede o código.
- DECIDIDO: "Criar perfil PJ/MEI?" → "sim" cria o perfil já na Entrega 1.
- DECIDIDO: `launch_price_cents = 2490`. Fim do trial: [PENDENTE — pergunta 5]; por ora nada é bloqueado.
- Categoria: premissa provisória do PRD (pergunta 6 segue [PENDENTE]).
- DECIDIDO: nome em `user_metadata.full_name`.
- Revisões: banco-dados antes do SQL; seguranca-saas depois (login e RLS).
