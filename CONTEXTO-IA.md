# Contexto do Projeto — Nexa (Controle Financeiro)

> Cole este documento no início da conversa com qualquer IA antes de pedir
> alterações no código. Ele descreve o projeto como ele é hoje.
>
> **Mantenha este arquivo atualizado.** Documento desatualizado aqui é pior que
> documento nenhum: a IA lê "não existe X", conclui que precisa criar X, e
> desfaz trabalho já feito.

---

## 1. O que é o produto

**Nexa** é um app de controle financeiro pessoal em português do Brasil,
mobile-first, PWA instalável. Público: classe média brasileira, com cartão
parcelado e pouca educação financeira.

O diferencial não é lançar despesa — é o **perfil financeiro adaptativo**: o
app classifica o usuário em 5 estágios (Emergência → Estabilidade → Reserva →
Acumulação → Independência) e calibra limites, metas e conselhos ao caso dele,
em vez de aplicar constantes universais.

Funcionalidades: lançamentos com parcelamento e recorrência · múltiplas
carteiras · categorias e subcategorias · contas a vencer · cartões (fatura do
mês separada de parcelas futuras) · dívidas com juros · investimentos e
patrimônio · orçamentos mensais · metas · previsão · raio-x de gastos ·
calendário · assinaturas · módulo casais · relatórios com gráficos e PDF ·
leitura de recibo/PIX/fatura por foto (IA) · conselheiro financeiro (IA) ·
painel `/admin`.

**Não há cobrança, plano nem assinatura paga.** O acesso é um **beta fechado
por convite nominal** (tabela `beta_invites`). Não existe Stripe, checkout,
trial ou nível premium — "Nexa Premium" é só o nome do PWA. O
`SubscriptionTrackerModal` rastreia as assinaturas *do usuário* (Netflix,
academia), não a dele conosco.

---

## 2. Stack

| Camada | Tecnologia |
|---|---|
| Framework | Next.js 15 (App Router) + React 19 |
| Linguagem | TypeScript (`strict: true`) — `tsc --noEmit` passa limpo |
| Estilo | Tailwind CSS v4, tokens em `@theme`, **sem `tailwind.config`** |
| Backend | Supabase — Auth, Postgres e Storage |
| IA | Google Gemini (`gemini-flash-latest`) via REST direto, sem SDK |
| Gráficos | `recharts` · PDF: `jspdf` · Ícones: `lucide-react` · Animação: `motion` |
| Testes | **Vitest** (unitários) + **Playwright** (E2E) |
| Hospedagem | Vercel · Gerenciador: **npm** |

**É um repositório Git**, branch principal `main`.

**Há CI** em `.github/workflows/ci.yml`: roda `tsc --noEmit`, `npm test`,
`npm run build` e `npm audit --omit=dev --audit-level=high` em todo push e PR.
Ele **não** roda `npm run lint`, e não bloqueia merge (falta marcar "Require
status checks" no GitHub).

**Não há:** `middleware.ts`, state manager global, ORM, Docker, worker, fila,
cron, webhook, gateway de pagamento.

---

## 3. Estrutura de arquivos

```
app/
  page.tsx              Dashboard — ~1.850 linhas, o coração do app
  layout.tsx            Layout raiz: fonte, PWA, Toast, ConfirmDialog, ErrorBoundary
  globals.css           Tokens de design (@theme) + utilitários próprios
  login/ casais/ admin/ recuperar-senha/ privacidade/ termos/
  api/
    extract/route.ts      POST — imagem/PDF -> lista de lançamentos
    advisor/route.ts      POST — contexto do mês -> conselho em Markdown
    auto-budget/route.ts  POST — renda -> orçamento em JSON
    health/route.ts       GET  — estado da configuração e commit servido
    pluggy/connect-token  GET/POST — Open Finance: liberação e token do widget
    pluggy/items          POST — vincula o banco conectado à conta
    pluggy/webhook        POST — eventos da Pluggy (header x-nexa-secret)
    whatsapp/webhook      GET/POST — verificação e mensagens da Meta (HMAC)

components/   29 modais + moldura do app + `TransactionRow` + `ResumoOndeFoi` + os 6 blocos da Visão Geral (ver abaixo) + 4 primitivas em ui/
lib/          35 arquivos de regra de negócio + 27 de teste
hooks/        use-mobile, use-modal-a11y
supabase/     17 scripts SQL idempotentes, rodados À MÃO no painel
e2e/          smoke.spec.ts
public/       Ícones, manifest.json, sw.js
scripts/      carga-banco.mjs (teste de carga, uso manual)
```

**Não existe `app/manifest.ts`** — o manifest é só `public/manifest.json`.

---

## 4. Como a aplicação funciona

### Tudo é client-side
Praticamente todo componente começa com `"use client"`. Não há Server
Components buscando dados nem `middleware.ts`. Os componentes falam **direto**
com o Supabase pelo navegador.

**As rotas em `app/api/` existem por um motivo só: manter a `GEMINI_API_KEY`
fora do navegador.** Não são camada de negócio.

### A Visão Geral (`/`), de cima para baixo

Redesenhada na rodada 4. Cada bloco novo vive em `components/` e recebe números
por props — **nenhum fala com o Supabase nem calcula regra de negócio**; a regra
está em `lib/`, com teste.

| Bloco | Arquivo | O que é |
|---|---|---|
| Cabeçalho (< md) | `app/page.tsx` | `h1` "Visão geral", saudação como apoio (com o primeiro nome de `user_metadata.full_name`, ver `lib/nome-conta.ts`; sem nome, só "Bom dia"), olho + sino + feedback, **todos 44×44** |
| Mês + "⋯" | `app/page.tsx` | Trilho `h-11` com setas 44×44 abaixo de `md`; de `md` em diante a pílula antiga |
| Jornada | `JornadaCard` + `EscadaEstagios` | Estágio, escada de 5 degraus e "Próximo passo". Único herói (`card-hero`) da tela |
| Quanto sobra | `CardQuantoSobra` + `DivisaoRenda` | `sobra` (de `calcularSobraDoMes`), a renda (botão que abre `IncomeListModal`), barra única e 4 itens (5 com gasto fora de fixas e cartões) que abrem o `PillarDetailModal` |
| Alerta | `AlertaGargalo` | Só com tier ≠ saudável, gargalo > 0 e renda > 0. "Ver onde cortar" rola e move o foco |
| Onde foi o dinheiro | `ResumoOndeFoi` | Ver abaixo |
| Lançamentos | `app/page.tsx` + `TransactionRow` | `ul/li` agrupados por dia (`agruparPorDia`, `rotuloDoDia`) |

- **`PillarCard` e `ReserveWidget` deixaram de existir.** Quem os procurar no
  `app/page.tsx` não os acha de propósito. A reserva sai da tela: o "Próximo
  passo" do card Jornada a substitui, e o ideal segue no `StageRoadmapModal` e em
  Metas. Os cards "Renda Líquida", "Custos Fixos" e "Cartões & Variáveis" viraram
  itens do "Quanto sobra"; a Renda Líquida é o botão "de R$ X que entraram no mês".
- **O "Próximo passo" é SEMPRE o alvo do degrau atual de `getStageLadder()`**
  (`getProximoPasso`, em `lib/profile.ts`), sem exceção por estágio. No estágio 2
  o alvo é **um mês de custo**, não a reserva mínima — o mockup do design mostrava a
  mínima e estava errado (correção do dono). Estágios 1 e 5 não têm alvo financeiro:
  só a frase, sem barra. Sem custo de vida apurado também não há barra
  (`aria-valuemax="0"` seria inválido).
- **Três CTAs no card Jornada**: `needsOnboarding` → "Responder as 4 perguntas";
  sem meta de reserva → "Criar minha reserva"; com meta → "Guardar agora" nos
  estágios 2 e 3, **"Guardar na reserva" nos estágios 1, 4 e 5** (`alvoEhReserva`
  em `getProximoPasso`). Nos estágios em que o alvo do degrau não é a própria
  reserva, "Guardar agora" sugeriria que o dinheiro vai para aquele alvo — e o
  aporte sempre vai para a meta "Reserva de Emergência". O botão de aporte
  **nunca** aparece sem a meta: `handleAddToReserve` sai calado quando ela não
  existe e o botão seria morto. Com `needsOnboarding` o `OnboardingChecklist`
  some (o card já é o convite).
- **O número grande é `sobra`** (`lib/sobra-do-mes.ts`): `renda − fixos − gargalo −
  outros`, onde `outros` é toda saída fora de Contas Fixas, cartões/variáveis e
  aportes em Investimentos. Desconta TODA saída **menos o aporte**, porque o
  guardado continua sendo do usuário. Vale por álgebra e por teste:
  `sobra = guardado + livre` e `fixos + gargalo + outros + guardado + livre =
  renda`. A conta roda em centavos inteiros. O item **"Outros gastos"** (âmbar) só
  aparece quando `outros > 0`. Esta `sobra` também alimenta a "Dica do Nexa" e o
  `monthlyBudgetHint` do modal de Dívidas; não existe mais `capacidadePoupanca`.
- **`dividirRenda`** (`lib/divisao-renda.ts`): se as saídas passam da renda ou o
  saldo é negativo, o segmento "livre" **não existe** e os percentuais são
  normalizados pelo total das saídas — nunca se desenha sobra que não há. A base
  do percentual tem **três** casos: a renda; o total das saídas, no estouro; e a
  soma das fatias, quando ela passa da renda (acontece com resgate de
  investimento lançado como receita, que infla o `balance`). A barra desenha
  `valor ÷ base` e deixa a trilha vazia no resto, então desenho e texto usam
  sempre a mesma base e a soma nunca passa de 100. Com `showValues` desligado a
  barra é um bloco cinza único, sem percentual em texto nem em `aria-*`.
- **Mês sem renda**: o "Quanto sobra" vira convite ("Lançar renda" / "Ler uma
  fatura", este só com `AI_ENABLED`). Os 4 itens que abrem o detalhe **continuam
  abaixo do convite quando há saídas lançadas** (sem a barra): fixos e cartões
  existem nesse mês e ficariam sem nenhuma porta para o `PillarDetailModal`.
- O `PillarDetailModal` aceita `total?: number`: "Já guardado" e "Livre na conta"
  passam o valor exato da página (líquido de resgates / entradas menos saídas) e o
  modal suprime o "% do total" por item.

### Perfis no painel (Entrega 1B, RF-020 a RF-026)
Depois do login, quem tem 2+ perfis vê `components/EscolherPerfil.tsx` (tela
cheia) se não houver escolha salva; com 1 perfil, nada muda. A faixa
`components/SeletorPerfil.tsx` troca de perfil a qualquer momento, e existe
"Tudo junto" (`'todos'`). **O filtro é em memória**: `app/page.tsx` carrega
`todasTransacoes` como antes e deriva `allTransactions` com `filtrarPorPerfil`
— todo o resto da página continua lendo `allTransactions`, então qualquer
cálculo novo já nasce filtrado. Lançamento sem `perfil_id` (legado) conta como
PF. O modo (`'pessoal'`\|`'empresa'`\|`'todos'`) decide o que aparece por
`recursosDoModo` e quais modais abrem por `modalPermitido`, tudo em
`lib/perfil-ativo.ts` (testado): na empresa somem jornada, "Quanto sobra",
cartões, casal e poupar, e entra `components/ResumoPerfil.tsx` (entradas,
saídas, resultado); em "Tudo junto" não se lança (não haveria perfil de
destino) e o resumo é por perfil. **"Tudo junto" é só consulta (RF-022), e a
trava mora nos próprios `handleEditTransaction`, `handleDeleteTransaction` e
`handleTogglePaid` de `app/page.tsx`** — não em cada botão — para cobrir toda
porta (lista, receitas, pilares): editar abre `components/DetalheLancamento.tsx`
com "Abrir no perfil X". A troca de perfil grava em fila (`filaTroca`), para o
último clique ser o que fica salvo. `TransactionModal` e `AiUploadModal`
recebem `perfilId` e gravam nele. A exportação traz `perfis`, `subscriptions`
e uma coluna "Perfil" no CSV (`lib/export-csv.ts`).

### A navegação NÃO usa rotas
As ~14 "telas" do menu (Poupar, Cartões, Relatórios, Orçamentos, Metas,
Calendário, Assinaturas, Conselheiro IA, Casal, Previsão, Raio-x, Dívidas,
Patrimônio, Perfil financeiro) **são modais dentro de `/`**, carregados sob
demanda com `next/dynamic` + `ssr: false`.

A barra inferior dispara um evento, não navega:

```ts
// components/BottomNav.tsx
window.dispatchEvent(new CustomEvent('openModal', { detail: name }));
// app/page.tsx escuta e abre o modal
```

Consequência: nenhuma tem URL própria, não dá para compartilhar link, e o
"voltar" do Android sai do app em vez de fechar o modal.

O **`+` central da barra só aparece em `/`** (`usePathname`): quem escuta
`openModal` é apenas `app/page.tsx`, então em `/casais` e `/admin` ele abria um
menu que não levava a nada. Com a IA ligada, o `+` abre uma folha ("Adicionar")
com "Novo lançamento" e "Ler fatura"; com a IA desligada sobraria uma opção só,
então ele lança direto, sem menu. Essa folha é o `components/ui/Sheet.tsx`.

Os **outros quatro botões fora de `/`** (desde 16/12/2026) navegam em vez de
disparar o evento: Início vai para `/`, e Cartões, Gráficos e Ajustes vão para
`/?abrir=<tela>` (`lib/barra-navegacao.ts`). A página lê o pedido uma vez,
limpa a URL com `replaceState`, espera `isLoading` e a escolha de perfil, e só
então dispara o `openModal`. Fora do Pessoal, "cartoes" não abre e mostra aviso.

Existe um **segundo evento no `window`**, `nexa:modo-selecao`
(`EVENTO_MODO_SELECAO`, exportado de `components/BottomNav.tsx`), no sentido
**página -> barra**: `app/page.tsx` o emite com `detail: { ativo }` quando a
lista de lançamentos entra ou sai do modo de seleção, e a barra esconde o `+`
(some, não desabilita) e fecha a folha se estiver aberta. Ao desmontar, a página
emite `ativo: false`, senão sair da Visão Geral com a seleção ligada deixaria o
`+` escondido nas outras rotas. **Não virou context de propósito:** `modoSelecao`
é estado local da página, e movê-lo para um provider criaria o primeiro estado
global do app, que este documento declara não existir. A primeira emissão se
perde (o `{children}` monta antes do `ChromeDoApp`), o que é inofensivo porque o
valor inicial dos dois lados é `false`.

O **terceiro evento**, `nexa:perfil-ativo` (`EVENTO_PERFIL_ATIVO`, também
exportado do `BottomNav` — página do Next não pode exportar nada além do
padrão), leva o modo do perfil (`'pessoal'`\|`'empresa'`\|`'todos'`) para a
barra: "Cartões" só aparece no Pessoal e o `+` some em "Tudo junto". Ao
desmontar, a página volta a emitir `'pessoal'`.

O card **"Onde foi o dinheiro"** (`components/ResumoOndeFoi.tsx`) tem três
decisões que parecem bug e não são. (1) Mostra só os **5 maiores grupos
nomeados**, com um "Ver todas (N)" em que **N é o total de grupos nomeados**, não
o de ocultos — e o "Não classificado" não entra nessa conta porque vive no
destaque, sempre visível. (2) Se o filtro ativo for um grupo fora dos 5, ele é
promovido a **6ª linha visível**, derivado no render: filtro ligado não pode ficar
invisível. (3) **A expansão PERSISTE ao trocar de mês**, de propósito — quem abriu
a lista inteira está comparando meses, e recolher a cada navegação briga com ele.
Não "conserte" isso com `useEffect` que zera o estado: `set-state-in-effect` é
erro de lint aqui, e resetar por `key` remontaria o card e repetiria a animação
de entrada a cada mês. A **largura de cada barra é o percentual do mês** — o mesmo número do texto "N% do mês" (até a rodada 3 era relativa ao maior grupo, e uma barra cheia rotulada 15% lia como "isto é tudo"). Piso de 2%, barras `aria-hidden`; a escala é o preço aceito pelo dono. O destaque sem categoria tem a pílula "Classificar" no mesmo botão, que **filtra** (não classifica) e não muda de texto entre estados. O "Não classificado" fica **depois** das barras, não
antes: o card responde "onde foi o dinheiro", e a ausência de resposta não pode
empurrar o ranking para baixo da dobra em 320px.

A entrada do **feedback** não é mais um flutuante em toda largura, e a regra
vale para **toda rota autenticada**: o botão `fixed` só aparece a partir de
`--breakpoint-gutter` (1368px), onde existe margem externa para ele; abaixo
disso é um ícone no cabeçalho. O limiar cobre a **maior** coluna do app
(`max-w-7xl` = 1280px em `/casais` e `/admin`, não os 1120px da `/`), senão o
flutuante volta a cobrir conteúdo em 1280 e 1366px. São quatro gatilhos, em
três telas:

| Tela | Onde | Larguras |
|---|---|---|
| `/` | cabeçalho do celular, ao lado do olho e do sino | < 768px |
| `/` | faixa do título, ao lado do olho | 768–1367px |
| `/casais` | `<nav>`, depois de "Configurar Cofre" | < 1368px |
| `/admin` | `<nav>`, depois de "Atualizar" | < 1368px |

Todos disparam o mesmo evento e abrem o **mesmo** painel — existe um
formulário de feedback só. `abrirFeedback()` e `ROTULO_FEEDBACK` saem de
`components/FeedbackWidget.tsx`; o acabamento visual é de cada cabeçalho.
Em `/admin` o ícone é `MessageSquarePlus` porque ali `MessageSquare` já é a
caixa de entrada do feedback recebido (`FeedbackInboxModal`).

### Proteção de rota
Feita no navegador (`window.location.href = '/login'`) — ou seja, **cosmética**.
**A proteção real dos dados é a RLS no Postgres.** A REST API do Supabase é
acessível diretamente com a anon key, que é pública por desenho.

### Estado
Só `useState` local. O dashboard tem ~30 flags booleanas de modal.

### Regra de negócio
Vive em `lib/`, em **funções puras sem I/O** — é por isso que é testável.
`lib/profile.ts` (917 linhas) é o centro: estágios, limites e diagnóstico.
Constantes em `lib/constantes-financeiras.ts`, cada uma com a fonte declarada
(ou marcada como HEURÍSTICA, explicitamente).

Regra não óbvia em `sumCategory` (`app/page.tsx`): para `Investimentos` o valor
**sempre soma**; nas demais, despesa soma e receita subtrai.

### Parcelamento
`TransactionModal` gera N linhas em `transactions` num `insert` com array,
todas com o mesmo `installment_group`. Só a primeira nasce com o `is_paid`
escolhido; as demais nascem `false`.

A data de cada parcela sai de `somarMeses(date, i)` (`lib/data.ts`), que opera
na string `YYYY-MM-DD` e prende o dia ao último dia do mês de destino: 31/01
mais um mês dá 28/02, não 03/03.

**Não converta essa data para `Date` nem reintroduza correção manual de fuso.**
Até 20/11/2026 esta seção mandava manter um
`startDate.setMinutes(startDate.getMinutes() + startDate.getTimezoneOffset())`
que **não existe mais no código**: ele saiu de propósito no commit `f46c795`,
porque a conversão para `Date` era exatamente a chance de errar o dia. O
comentário em `components/TransactionModal.tsx` registra a troca.

---

## 5. Schema do banco (Supabase / Postgres)

> ⚠️ **O schema NÃO vive neste repositório.** Ele foi montado à mão pelo painel
> do Supabase. Os SQL em `supabase/` são o que se lembrou de escrever, não o
> estado atual — tabelas centrais como `transactions`, `profiles`, `wallets`,
> `categories`, `budgets` e `goals` **não têm `CREATE TABLE` em arquivo
> nenhum**. O que segue foi reconstruído do que o código lê e grava.
> **Antes de qualquer `ALTER TABLE`, confira a tabela real no painel.**
> Não invente coluna: se precisar de uma nova, diga explicitamente qual
> `ALTER TABLE` é necessário. Desde 15/12/2026 o Claude roda os SQL pela
> Management API (regras no `CLAUDE.md`); subagentes só entregam o script.

Todas as tabelas têm `id` (uuid) e `user_id` (uuid, dono da linha), e
**todas são protegidas por RLS por dono**.

### `transactions` — tabela central
| Coluna | Tipo | Observação |
|---|---|---|
| `title` | text | nome do lançamento |
| `amount` | numeric | **sempre positivo**; o sinal vem do `type` |
| `type` | text | `'income'` \| `'expense'` |
| `category` | text | ver categorias abaixo |
| `subcategoria` | text | vocabulário fechado em `lib/subcategorias.ts` |
| `date` | date | `YYYY-MM-DD` |
| `is_paid` | boolean | `false` = pendente |
| `installment_group` | uuid \| null | agrupa parcelas da mesma compra |
| `installment_info` | text \| null | ex.: `"3/12"` |
| `import_group` | uuid \| null | agrupa linhas da mesma fatura importada |
| `goal_id` | uuid \| null | → `goals(id)` `on delete set null` |
| `is_split` | boolean | despesa dividida com o parceiro(a) |
| `wallet_id` | uuid \| null | → `wallets(id)` |
| `receipt_url` | text \| null | **caminho** no Storage, não URL pública |
| `perfil_id` | uuid, NOT NULL | → `perfis(id)` por FK composta `(perfil_id, user_id)`; um trigger preenche com o perfil padrão (PF) quando o insert não manda |
| `transferencia_id` | uuid, null | Liga as 2 pernas de uma transferência entre perfis (RF-012): saída na origem + entrada no destino, categoria "Transferência". Só nasce pela RPC `criar_transferencia`; triggers apagam o par junto, bloqueiam editar valor/tipo/perfil/data de uma perna e exigem (no commit) exatamente 2 pernas válidas — o "Desfazer" reinsere as duas num insert só. Fora do Pessoal, as pernas não somam em entradas/saídas (`resumir`, `lancamentosParaSomar`); no Pessoal, a entrada é renda (pró-labore) |

### Demais tabelas
| Tabela | Colunas principais |
|---|---|
| `profiles` | `id` (= id no Auth), `role` (`'client'`\|`'admin'`), `monthly_income`, `income_type` (`'fixa'`\|`'variavel'`), `has_debt`, `main_goal`, `strategy`, `onboarded_at`, `accepted_terms_at`, `accepted_terms_version` |
| `wallets` | `name`, `type`, `balance` — ⚠️ `balance` **não é atualizado**; saldos são somados das transações |
| `categories` | `name`, `type` — personalizadas do usuário |
| `budgets` | `category`, `amount`, `month` (text `YYYY-MM`), único por categoria+mês |
| `goals` | `title`, `target_amount`, `current_amount` |
| `debts` | `name`, `creditor`, `kind`, `current_balance`, `monthly_rate`, `minimum_payment`, `status` |
| `debt_payments` | `debt_id` → `debts(id)` cascade, `amount`, `paid_at`, `note` |
| `investments` | `name`, `kind`, `invested_amount`, `current_value` |
| `advice_history` | `period`, `advice`, `snapshot` (jsonb) — permite a IA cobrar no mês seguinte o que foi combinado |
| `category_corrections` | `title_pattern`, `to_category`, `hits` — as 15 maiores vão no prompt do `/api/extract` |
| `ai_rate_limits` | `route`, `window_start`, `call_count` |
| `beta_invites` | `email`, `code`, `used_by`, `expires_at` — só admin lê |
| `couple_settings` | `joint_wealth`, `emergency_fund`, `house_expenses` |
| `couple_goals` | `title`, `target_amount`, `current_amount`, `color` |
| `feedback`, `error_log` | feedback do beta e erros do cliente |
| `perfis` | `tipo` (`'pf'`\|`'mei'`\|`'pj'`), `is_padrao`, `nome` (1–60, nulo no PF) — **não é `profiles`** (a conta) nem o perfil financeiro de 5 estágios. Todo usuário tem um PF padrão. Só leitura pelo dono; criar é pela RPC `criar_perfil` (service role) via `POST /api/perfis` |
| `subscriptions` | `status`, `trial_start`, `trial_end`, `launch_price_cents`, `founder_position` — sem `id` (uma por usuário); só leitura pelo dono |
| `whatsapp_signups`, `whatsapp_inbound` | estado do cadastro pelo bot e dedup de mensagens; só service role; apagadas em 48h e 7 dias |
| `bank_connections` | `pluggy_item_id` (único), `connector_name`, `status` — Open Finance; RLS só de leitura pelo dono, escrita só pela service role |

**Entrega 2 sem Meta (2026-12-17, `supabase/2026-12-17-entrega2-transferencia-das.sql`):**
`config_oficial` (RF-013: `chave`, `valor`, `vigencia_inicio`/`vigencia_fim`, `fonte`, `previsao`; leitura authenticated, escrita só service role; regras em `lib/config-oficial.ts`, nunca números fixos no código);
`perfis.atividade_mei` (`servico`\|`comercio`\|`ambos`\|`nao_sei`, só MEI; `criar_perfil` ganhou `p_atividade`; troca pela RPC `definir_atividade_mei`);
`perfis.data_abertura_mei` (date, opcional, só MEI — CHECK; PRD v1.7, parte do RF-032 antecipada; grava/apaga pela RPC `definir_data_abertura_mei(p_perfil_id, p_data)`, SECURITY DEFINER, só o dono ou service_role, recusa data futura);
`alertas_teto` (RF-015: alerta de teto já disparado, unique `(user_id, ano, nivel)` com nível 80/100/120 (120 = ACIMA de teto × (1 + `teto_mei_tolerancia_excesso`), estrito; pulo direto para > 120% grava 100 e 80 já vistos; colunas `teto_proporcional` e `data_abertura` do disparo); só SELECT do próprio usuário, escrita só pelas RPCs `registrar_alertas_teto` (painel, `auth.uid()`) e `registrar_alertas_teto_servidor` (bot, service_role), que devolvem o alerta PENDENTE (`exibido_em` null) de maior nível enquanto o faturamento o sustenta — pulo direto para 100% grava o 80 já visto; ele só some quando é marcado por `marcar_alerta_teto_exibido` (painel, ao fechar o aviso) ou `marcar_alerta_teto_exibido_servidor` (bot, só se `sendWhatsApp` devolveu `true`), que marcam também os níveis menores; `template_enviado_em` é o gancho para o template da Meta). Admin lê o faturamento de qualquer perfil, como já lia `transactions` (RLS `is_admin`). RPC `faturamento_mei(p_perfil, p_ano)` (RF-014, SECURITY INVOKER): recebido, a receber e teto EFETIVO (desde 2026-12-19: proporcional no ano da abertura, via `_teto_mei(abertura, ano)` = `teto_mei_mensal_inicio` × meses da abertura a dezembro; abertura em ano posterior = teto null); `teto_mei_detalhe(p_perfil, p_ano)` devolve teto, teto anual, proporcional, meses, `previsao` (mostra "sujeito à lei orçamentária"), tolerância e data de abertura; conta TODA entrada do ano sem transferência. Regras e textos em `lib/teto-mei.ts`, cartão `components/TetoMeiCard.tsx` (confere alertas a cada recarga dos lançamentos), comando `teto` no bot. Ver `supabase/2026-12-18-entrega3-teto-mei.sql`, `2026-12-18-teto-mei-exibido.sql` e `2026-12-19-teto-proporcional-120.sql`.
`registrar_das` (RF-016, SECURITY INVOKER): lança o DAS e marca a competência numa gravação só; painel e bot usam só ela (erro `das_ja_pago`; `p_external_id`/`p_source` só pelo servidor). `das_pagamentos.transaction_id_removido` + triggers em `transactions` (`trg_transactions_das_guarda_removido`, `trg_transactions_das_religa`): o "Desfazer" do painel reinsere o mesmo id e o pagamento volta a apontar para ele. Vencimento do DAS = dia 20 ou próximo dia útil (`vencimentoDas` com feriados de `config_oficial` chave `feriado_bancario`, só nacionais). Janela do perdão = competências jan–jun/2027 (Portaria RFB/PGFN 740/2026). Ver `supabase/2026-12-18-das-gravacao-unica.sql`. Limitações conhecidas: feriados cadastrados só até 2028 (acrescentar os de 2029 até dez/2028; sem eles o cálculo ignora feriado sem avisar); a policy `das_pagamentos_insert_own` ainda permite insert direto (o app só usa a RPC); lançamento editado de saída para entrada antes de ser apagado não religa no Desfazer; `transactions.external_id` é único no banco inteiro — insert direto pode "ocupar" um wamid de outro usuário (trocar por único em `(user_id, external_id)` antes de ligar a Meta).
`das_pagamentos` (RF-016: competência paga por perfil MEI, unique `(perfil_id, competencia)`, `transaction_id` null = "Já lancei, só marcar"; RLS por `user_id`; regras em `lib/das.ts`, cartão `components/DasCard.tsx`).

**Entrega 1 e 1B (2026-12-16):** `profiles` ganhou `perfil_ativo` (null, `'todos'` ou uuid de um perfil) — a escolha do painel fica salva na conta. Ver `supabase/2026-12-16-entrega1-multiusuario.sql` e `supabase/2026-12-16-painel-perfis.sql`.

**Open Finance (2026-12-14):** `transactions` ganhou `external_id` (único, `pluggy:<id>`) e `source` (`'manual'`\|`'openfinance'`); `profiles` ganhou `whatsapp_phone` (só dígitos, único) e `whatsapp_alerts`. Triggers impedem o cliente de definir `whatsapp_phone` e de **editar** `external_id`/`source` (INSERT fica livre por causa do "Desfazer"). Ver `supabase/2026-12-14-open-finance-whatsapp.sql`.

**Storage:** bucket `receipts`, arquivos em `{user_id}/{timestamp}.{ext}`. O
`{ext}` vem do **MIME validado** (`lib/comprovante.ts`), não do nome do arquivo
escolhido pelo usuário, e o upload força o `contentType` correspondente.

Configuração esperada do bucket (aplicada à mão no painel, como o resto):

| Campo | Valor |
|---|---|
| `public` | `false` — leitura só por URL assinada de 5 min (`lib/receipts.ts`) |
| `file_size_limit` | 10 MiB (10485760), igual ao `MAX_BYTES_COMPROVANTE` |
| `allowed_mime_types` | **pendente** — `image/jpeg`, `image/png`, `image/webp`, `image/heic`, `image/heif`, `application/pdf` |

O `allowed_mime_types` só pode ser preenchido **depois** de o código que força
o `contentType` estar em produção: antes disso, foto de iPhone (que chega sem
MIME declarado) passaria a ser recusada pelo bucket.

**RPCs:** `has_beta_access`, `redeem_beta_invite`, `delete_user`,
`admin_user_stats`, `admin_platform_totals`, `admin_feedback_list`,
`is_admin(uid)`. As de admin são `SECURITY DEFINER` e verificam elas mesmas
quem está chamando. As da Entrega 1 (`criar_perfil(p_user_id, p_tipo, p_nome)`,
`complete_whatsapp_signup`, `link_whatsapp_existing`, `_whatsapp_ativar_conta`)
são `SECURITY DEFINER` com execução **só para `service_role`**: o app as chama
pelas rotas de servidor, depois de `requireUser`.

### Categorias (string, não enum)
- **Despesa:** `Contas Fixas` · `Variáveis` · `Cartões` · `Investimentos`
- **Receita:** `Salário` · `Renda Extra`

`Cartões de Crédito` ainda é aceito como sinônimo legado de `Cartões`.
Usuários podem criar categorias próprias, que convivem com essas.

**Perfis MEI/PJ (RF-026, lista provisória):** `lib/categorias-empresa.ts`.
Entradas: Vendas · Serviços prestados · Outras entradas. Saídas: Impostos e DAS ·
Fornecedores e mercadorias · Aluguel e contas do negócio · Ferramentas e
software · Marketing · Transporte · Tarifas bancárias · Outras despesas. No
formulário de lançar, a empresa vê só essas (sem as customizadas, que são do
Pessoal); o de editar usa a lista do perfil do lançamento e sempre mantém a
categoria já gravada. Como a categoria é texto, trocar a lista não altera o
passado.

---

## 6. Segurança — JÁ RESOLVIDO, não reportar como novidade

- ✅ **Nenhuma credencial no código.** Não há URL nem chave como fallback.
  `lib/supabase.ts` cria o cliente de forma preguiçosa (via `Proxy`) e falha
  com mensagem nominal se faltar variável.
- ✅ **`GEMINI_API_KEY` só no servidor.** Nunca em código de cliente.
- ✅ **As 3 rotas de IA exigem JWT** — `lib/api-auth.ts` (`requireUser`),
  centralizado, devolve 401 sem token válido.
- ✅ **Rate limit por usuário, no banco** (`lib/rate-limit.ts`, tabela
  `ai_rate_limits`): advisor 10/h, auto-budget 10/h, extract 40/h. No banco e
  não em memória porque em serverless um `Map` de módulo não limita nada.
- ✅ **Recibos por URL assinada de 5 minutos** (`lib/receipts.ts`). O banco
  guarda o caminho; registros antigos têm o caminho extraído da URL antiga.
- ✅ **RLS por `user_id`** em todas as tabelas, com `is_admin(uid)` como
  `SECURITY DEFINER` e trigger `prevent_self_role_escalation`.
- ✅ **Cabeçalhos de segurança** em `next.config.ts`: HSTS, `nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`.
- ✅ **Os dois caminhos de arquivo são validados**, com a **mesma lista fechada
  de MIME** (`TIPOS_COMPROVANTE`, em `lib/comprovante.ts`) e **tetos diferentes
  de propósito**: 4 MB em `/api/extract` (vira base64 na memória da função e
  tem a borda de ~4,5 MB da Vercel no caminho) e 10 MiB no upload do
  comprovante (vai cru para o Storage; o teto espelha o `file_size_limit` do
  bucket). Não unifique os tetos. No comprovante, a extensão do objeto e o
  `contentType` vêm do MIME validado, nunca do nome do arquivo. Ainda **não há
  conferência de magic number** em nenhum dos dois.
- ✅ **Rotas de IA não vazam erro cru** ao cliente: detalhe no log, mensagem
  genérica na resposta.
- ✅ **Sem `dangerouslySetInnerHTML`** em lugar nenhum.
- ✅ **Formatação de dinheiro consolidada** em `lib/format.ts` (`formatMoney`,
  `formatMoneySigned`, `formatPercent`). Não crie outra.
- ✅ **Acesso à sessão consolidado** em `lib/session.ts` (`getUserId`,
  `requireUserId`, `getAccessToken`, `getSessionUser`). Não copie o bloco de
  `getSession` de novo — 7 arquivos ainda o fazem e devem migrar.

- ✅ **Open Finance + WhatsApp (uso pessoal do dono)**: liberado só aos e-mails de `OPEN_FINANCE_ALLOWED_EMAILS`. Webhook da Pluggy autenticado por header secreto em tempo constante, e nada do corpo é aceito sem conferir na API dela (dono do item, conta do item, item realmente apagado). Links de transação só para `https://api.pluggy.ai` (hostname, não prefixo). Webhook da Meta valida `X-Hub-Signature-256` sobre o corpo bruto. Logs só com código de erro, nunca corpo de resposta. `lib/supabase-admin.ts` (service role) tem `import 'server-only'` e só os webhooks/rotas de Open Finance o usam.

**Regra ao alterar o banco:** toda tabela nova precisa de RLS por `user_id`
desde o início. Filtro só no frontend não protege nada.

---

## 7. Variáveis de ambiente (apenas nomes)

```env
NEXT_PUBLIC_SUPABASE_URL=      # obrigatória
NEXT_PUBLIC_SUPABASE_ANON_KEY= # obrigatória
GEMINI_API_KEY=                # apenas servidor — nunca expor ao cliente
NEXT_PUBLIC_AI_ENABLED=        # 'true' mostra os botões de IA
NEXT_PUBLIC_GOOGLE_LOGIN=      # 'true' mostra o login com Google

# Open Finance (Pluggy) + WhatsApp — opcionais, uso pessoal do dono
NEXT_PUBLIC_OPEN_FINANCE_ENABLED= # 'true' deixa o cliente perguntar se mostra "Conectar banco"
NEXT_PUBLIC_PLUGGY_SANDBOX=    # 'true' mostra o banco de teste no widget
OPEN_FINANCE_ALLOWED_EMAILS=   # e-mails liberados, separados por vírgula (servidor)
SUPABASE_SERVICE_ROLE_KEY=     # só servidor — usada SÓ pelos webhooks/rotas de Open Finance
PLUGGY_CLIENT_ID= PLUGGY_CLIENT_SECRET= PLUGGY_WEBHOOK_SECRET=
WHATSAPP_TOKEN= WHATSAPP_PHONE_NUMBER_ID= WHATSAPP_APP_SECRET= WHATSAPP_VERIFY_TOKEN=
WHATSAPP_TEMPLATE_NAME= WHATSAPP_TEMPLATE_LANG=   # template de Utilidade aprovado na Meta

# Entrega 1 — cadastro e lançamentos pelo WhatsApp (docs/PRD.md)
APP_URL=                       # URL pública usada nos links do bot (termos, login, link mágico)
WHATSAPP_SIGNUP_ENABLED=       # 'true' liga o cadastro de números novos (só com convite)
```

Bot do WhatsApp (Entrega 1): `lib/whatsapp-bot.ts` orquestra (service role,
sempre filtrando pelo `user_id` dono do número); regras puras em
`lib/whatsapp-lancamento.ts`, `lib/whatsapp-cadastro.ts`, `lib/perfis.ts` e
`lib/planos.ts`. O número só é ligado a uma conta depois do clique no link do
e-mail e da confirmação em `/vincular-whatsapp`. Tabelas e RPCs em
`supabase/2026-12-16-entrega1-multiusuario.sql`. "Perfil" (tabela `perfis`,
PF/MEI/PJ) não é `profiles` (a conta) nem o perfil financeiro de 5 estágios.

As flags estão em `lib/features.ts` e são **desligadas por padrão**: botão que
sempre falha é pior que botão ausente. O login com Google exige também habilitar
o provedor no painel do Supabase. `/api/health` informa o estado da configuração
sem expor valor nenhum.

---

## 8. Limitações conhecidas — não replicar, não reportar como descoberta

1. **`app/page.tsx` tem ~1.950 linhas** (eram ~2.150 antes da rodada 4; a Entrega 1B somou ~100) e ~30 flags de modal. É a maior fonte
   de atrito do projeto.
2. **44 de 46 queries não têm `limit()`** — o dashboard baixa o histórico
   inteiro do usuário a cada abertura.
3. **O lint não é barreira**: `next.config.ts` tem
   `eslint.ignoreDuringBuilds: true` e o CI não roda lint, então nada impede um
   erro novo de entrar sem ninguém ver. O código em si está limpo — `npm run
   lint` sai com 0 erros e 0 avisos em 139 arquivos (ESLint 9.39.1, verificado
   em 20/11/2026); a afirmação anterior de "~34 erros pré-existentes" estava
   vencida. Rode à mão.
4. **`components/ui/Sheet.tsx` tem 4 imports** — `IncomeListModal`,
   `PillarDetailModal`, `ReportsModal` e, desde 20/11/2026, o menu do `+` em
   `components/BottomNav.tsx` (quarta adoção, não a primeira: as outras três já
   estavam na `main`). Ainda são **26 arquivos** repetindo `role="dialog"` à
   mão. `EmptyState` e `Skeleton` (`ui/Surface.tsx`) são importados em 4
   arquivos de 46.
5. ~~`--color-ink-3` reprova no contraste~~ **RESOLVIDO.** `--color-ink-3` e
   `--color-cents` estão em **#7f8c98**, que mede **5,74:1 sobre
   `--color-canvas`** e **5,00:1 sobre o gradiente do `card`** — passa AA para
   texto normal (4,5:1) nos dois fundos. O valor antigo (#5d6975, ~3,6:1) saiu;
   o comentário em `app/globals.css` registra a subida e os números.
6. **O service worker é fachada:** `public/sw.js` intercepta `fetch` e não faz
   nada. **O app não funciona offline**, apesar de se anunciar como PWA.
7. **~84 usos de `any`** — não há tipos gerados do Supabase.
8. **CSP está em `Content-Security-Policy-Report-Only`**, com `'unsafe-inline'`
   e `'unsafe-eval'`. Não bloqueia nada hoje; é deliberado, para calibrar antes
   de ligar.
9. **`BetaGate` e o rate limit falham abertos** por decisão explícita (ver
   comentários nos arquivos). O rate limit também é *ler-depois-gravar*, sem
   operação atômica.
10. **Nenhum teste de componente React.** A cobertura é toda de `lib/`.

---

## 9. Como trabalhar neste projeto

**Convenções:**

- **Idioma:** UI, mensagens de erro e comentários em **português do Brasil**.
  Nomes de variáveis e funções em inglês ou português — o padrão é misto e
  já existente; siga o do arquivo que estiver editando.
- **Comentários explicam o PORQUÊ**, não o quê. O padrão da base é registrar a
  decisão e o que acontecia antes dela. Mantenha isso.
- **Modais:** um arquivo por modal em `components/`, *named export*
  (`export function XModal`), props `{ isOpen, onClose, onSave? }`, envolvidos
  em `<AnimatePresence>` + `motion.div`, usando o hook `use-modal-a11y`.
- **Cor e raio vêm dos tokens** de `app/globals.css`: `bg-canvas`, `bg-surface`,
  `text-ink`/`-2`/`-3`, `brand`, `pos`, `neg`, `warn`, `rounded-card`.
  Não escreva `bg-neutral-900` nem `indigo-500`.
- **`--color-line-contrast`** (branco a 42%, 3,65:1 a 4,09:1 medidos) é a borda de
  COMPONENTE GRÁFICO que precisa de 3:1 (WCAG 1.4.11): `line` e `line-strong`
  (1,3:1) são só para separar superfícies. Três usos — contorno e conector da
  escada de estágios, trilha do "Próximo passo", contorno tracejado do mês sem
  renda. Um quarto uso pede decisão, não cópia. **Sobre o `card-hero` evite
  `ink-3` em texto pequeno**: mede 3,83:1 na abertura clara do gradiente (#24323c); `ink-2` mede 5,94:1.
- Além dos padrões do Tailwind, há **dois breakpoints próprios**:
  - `--breakpoint-gutter` (1368px) = a largura a partir da qual sobra margem
    externa ao lado da **maior** coluna do app (`max-w-7xl` = 1280px, usada em
    `/casais` e `/admin`; a `/` usa 1120px). Conta: `V >= coluna + 72`, mais
    16px de folga. É o limiar de qualquer elemento flutuante nos cantos; use
    `gutter:` / `max-gutter:` em vez de recalcular.
  - `--breakpoint-xs` (360px) = o piso em que dois cards cabem lado a lado. O
    par de cards de resumo da Visão Geral é `grid-cols-1 xs:grid-cols-2`,
    porque em 320px o título do card "Renda Líquida" ficava com 26px.
- **Revelação por tipo de ponteiro (`components/TransactionRow.tsx`):** as ações
  da linha de lançamento nascem em `opacity-0` com cursor (`pointer-fine:`) e
  aparecem no hover/foco; no toque (`pointer-coarse:`) são uma disclosure aberta
  pelo botão sobreposto à linha. **Não é bug** e não se "conserta" trocando por
  `sm:`/`md:` — o `group-hover:` do Tailwind v4 só dispara em
  `@media (hover: hover)`, então um corte por largura prenderia as ações
  invisíveis num tablet de toque. A camada de conteúdo da linha é
  `pointer-events-none`; todo elemento interativo dentro dela precisa de
  `pointer-events-auto`.
- **Feedback:** sempre `toast(msg, "success"|"error"|"warning"|"info")` de
  `components/Toast`. Nunca `alert()`.
- **Dinheiro:** `amount` é sempre positivo no banco; o sinal é semântico, via
  `type`. Formate com `lib/format.ts`.
- **Regra nova de negócio vai para `lib/`**, como função pura, com teste. Não
  escreva cálculo dentro do JSX.

**Ao propor mudanças:**

- Não introduza biblioteca de UI nova (shadcn, MUI) sem ser pedido.
- Não converta tudo para Server Components de uma vez.
- Toda tabela nova precisa de policy de RLS junto.
- Não converta a data da parcela para `Date` nem reintroduza correção manual
  de fuso: `somarMeses` opera na string e é a regra certa (ver "Parcelamento").
- Prefira consolidar duplicação existente a criar mais uma cópia.
- Não altere `.github/workflows/` sem pedir — o token em uso não tem escopo
  para isso e o push é recusado.

**Comandos:**

```bash
npm install
npm run dev        # desenvolvimento
npm test           # 591 testes unitários em lib/ (Vitest)
npm run test:e2e   # fumaça (Playwright) — sobe o servidor
npx tsc --noEmit   # tipos
npm run lint       # ESLint — NÃO roda no build nem no CI
npm run build      # produção
```

> Não rode `npm run build` com o `npm run dev` ativo: os dois escrevem em
> `.next` e o cache corrompe. Se acontecer, apague `.next` e reinicie.
