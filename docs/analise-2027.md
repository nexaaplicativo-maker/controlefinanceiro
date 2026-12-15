# Análise: mudanças de 2027 x o que o Nexa já faz

Feita em 15/12/2026 a partir da pesquisa do dono (colada na conversa, com fontes na seção F dela).
**Status: proposta. Nada aqui está no PRD nem foi implementado.** Entrar no PRD exige o
gerente-produto e a confirmação do dono.

> Os números da pesquisa (tetos, alíquotas, datas) **não foram conferidos** aqui; são premissas.
> Os marcados [PREVISÃO] e [CONFIRMAR] continuam assim. Regra que vale para tudo: o Nexa **informa e
> alerta**; não calcula imposto, não recomenda regime e não emite nota.

---

## 1. O que o app já tem e serve de base

| Já existe | Onde | Serve para |
|---|---|---|
| Perfis PF / MEI / PJ, cada lançamento com `perfil_id` | Entregas 1 e 1B | Separar o faturamento do MEI do dinheiro pessoal (base do teto) |
| Comprovante anexado ao lançamento (foto ou PDF, até 10 MB, privado, link de 5 min) | painel, `receipts` | Começo do "cofre de documentos" |
| IA que lê foto/PDF de fatura e devolve lançamentos | `/api/extract` (Gemini) | Ler nota, recibo e PIX enviados como foto |
| Subcategorias "Saúde" e "Educação" | `lib/subcategorias.ts` | Marcar dedutíveis do IR quase sem trabalho |
| "A receber" (entrada com `is_paid = false`) | lista do painel | Base do painel "a receber" do Simples |
| Exportação JSON e CSV com coluna Perfil | `lib/export-data.ts` | Base do pacote para o contador |
| Cadastro e lançamento por texto no WhatsApp, RLS por usuário | Entrega 1 | Itens 9 e 10 da seção D já estão feitos |

**O que falta de base:** o webhook do WhatsApp hoje só aceita **texto**
(`app/api/whatsapp/webhook/route.ts`). Foto, PDF e áudio são ignorados.

---

## 2. Matriz de viabilidade (seção D da pesquisa)

Esforço: **P** = até 2 dias · **M** = até 1 semana · **G** = mais de 1 semana.

| # | Funcionalidade | Veredito | Esforço | Banco | Riscos |
|---|---|---|---|---|---|
| 1 | Termômetro do teto MEI, proporcional no ano de abertura | **Viável** (já é RF-014/015) | P–M | `perfis.data_abertura`; `config_oficial` | Faturamento = só entradas reais: transferência, empréstimo e reembolso não contam. Precisa da transferência (RF-012) antes |
| 2 | Lembretes de DAS e calendário fiscal | **Viável** (RF-016) | M | `alertas`, `calendario_fiscal` | Mensagem que o app manda por conta própria usa **template pago da Meta** e precisa de aprovação. Ver alternativas na seção 3 |
| 3 | Data de competência x data de caixa + "a receber" | **Parcial** | M | `transactions.data_recebimento` | Só importa para **ME/EPP no Simples** (PJ), não para o MEI, que paga DAS fixo. Perguntar duas datas em todo lançamento atrapalha o WhatsApp: perguntar só no PJ do Simples |
| 4 | Lucros e dividendos por sócio, alerta de R$ 50 mil/mês | **Parcial**, baixa prioridade | M | `socios`, tipo de transferência | Nosso público (MEI e PJ pequena) quase nunca passa de R$ 50 mil por mês para uma pessoa. Fica para o foco PJ (mai–jun/2027) |
| 5 | Dedutíveis e relatório de IR | **Viável** (RF-018) | P | `transactions.dedutivel_ir` | Dado de saúde é **dado sensível na LGPD**: consentimento específico |
| 6 | Importar XML de NF-e e NFS-e | **Viável**, mas tardio | M | `documentos.chave_acesso` | Pouca gente sabe pegar o XML. Ler **foto ou PDF da nota** pela IA cobre a maioria dos casos antes |
| 7 | Exportação para o contador | **Viável** | P–M | nenhum (usa `documentos`) | Pacote grande (zip com arquivos) pesa; gerar por mês |
| 8 | CNPJ alfanumérico | **Viável** | P | `perfis.cnpj` (texto) | Validar o novo dígito verificador; nunca guardar como número |
| 9 | Multiusuário, RLS, limites do plano | **Pronto** (Entrega 1) | — | — | A pesquisa fala em "plano grátis"; o PRD tem **teste grátis de 7 dias + plano pago**. Decidir |
| 10 | Onboarding no WhatsApp com perfis e regime | **Parcial** (cadastro pronto) | P | `perfis.regime` | Perguntar o regime no cadastro afasta. Perguntar só ao criar PJ, com "não sei" como resposta válida |

**Fora do MVP:** concordo com a seção C3 da pesquisa (emitir nota, apurar CBS/IBS, comparar
regimes, split payment, Open Finance).

---

## 3. Alternativas para facilitar a vida de quem usa

A pesquisa olha para as regras. Abaixo está o que tira trabalho da pessoa, em ordem de impacto.

### A. "Manda a foto que eu guardo" (cofre de documentos pelo WhatsApp) — a sua ideia
A pessoa manda **foto ou PDF** de nota fiscal, recibo, comprovante de PIX ou boleto pago.
O Nexa:
1. guarda o arquivo no cofre do perfil certo (prefixo `mei`, `pj` ou o perfil padrão);
2. lê com a IA que já existe: valor, data, quem emitiu (CNPJ/CPF), tipo de documento;
3. responde: *"Nota de R$ 350,00 da Clínica X, 12/03. Lancei como saída em Saúde (Pessoal) e
   marquei para o IR. Está certo?"*

Uma mensagem resolve lançamento + comprovante + IR. É o maior ganho de toda a lista.
**Esforço M–G** (baixar mídia da Meta, reaproveitar `/api/extract`, tabela `documentos`).

### B. Garantia que avisa antes de vencer
Ao guardar a nota de um produto, o Nexa pergunta *"Tem garantia? 3 meses, 1 ano ou outro?"* e
guarda a data de fim. Comando `garantias` lista o que vence nos próximos 60 dias, com a nota
pronta para mostrar à loja. **Esforço P** depois do item A.

### C. "Pasta do IR" pronta para a declaração (mar–mai/2027)
Tudo que foi marcado como dedutível vira uma pasta do ano, com total por tipo, lista e
**os comprovantes anexados**, para baixar em PDF/zip ou mandar ao contador.
Responde o maior medo da pessoa física: *"perdi o recibo do dentista"*. **Esforço M.**

### D. Pacote mensal do contador
No dia 5, um link (painel) com o mês fechado: entradas, saídas, notas e comprovantes por perfil.
O contador para de cobrar "me manda as notas". **Esforço M.**

### E. Lembrete sem custo onde der
Para não pagar template a cada aviso:
- **Grátis:** depois que a pessoa manda qualquer mensagem, o Nexa pode responder por 24h sem
  custo. O aviso vai "de carona": *"Lançado. Ah, seu DAS vence dia 20."*
- **Pago, só o essencial:** template apenas para o DAS (perdão em abril) e o teto em 80%/100%.
- **Painel e e-mail:** o resto (garantias, prazos) aparece no painel e no resumo.

### F. Termômetro do teto e "DAS em dia" com contagem regressiva
Já estão no PRD (Entrega 3). A pesquisa reforça a urgência: o perdão exige DAS em dia de
nov/2026 a **abr/2027**, ou seja, a janela **já está correndo**. O comando `paguei das` + o
lembrete mensal são o argumento de venda mais forte para o lançamento de janeiro.

### G. Avisos de "a regra mudou"
Quando um valor da `config_oficial` mudar (ex.: salário mínimo oficial em janeiro), quem é
afetado recebe uma mensagem curta: *"O DAS de 2027 ficou em R$ X (era R$ Y)."* Isso usa a
tabela que já está prevista (RF-013).

---

## 4. Mudanças no banco (proposta, NÃO aplicada)

Rascunho para o agente banco-dados revisar antes de virar `supabase/AAAA-MM-DD-*.sql`.
Tudo aditivo; nada apaga dados.

```sql
-- Perfis: dados de empresa
alter table perfis
  add column if not exists cnpj text
    check (cnpj is null or cnpj ~ '^[A-Z0-9]{12}[0-9]{2}$'),      -- alfanumérico, sem máscara
  add column if not exists data_abertura date,                       -- teto proporcional
  add column if not exists regime text
    check (regime is null or regime in ('mei','simples_puro','simples_hibrido','presumido','real','nao_sei'));

-- Lançamentos
alter table transactions
  add column if not exists data_recebimento date,      -- competência = date; caixa = esta (só PJ Simples)
  add column if not exists dedutivel_ir boolean,       -- null = automático pela subcategoria
  add column if not exists transferencia_id uuid;      -- liga as duas pernas (RF-012)

-- Cofre de documentos (nota, recibo, PIX, garantia, informe)
create table if not exists documentos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  perfil_id uuid not null,
  transaction_id uuid references transactions(id) on delete set null,
  tipo text not null check (tipo in ('nota_fiscal','recibo','comprovante_pix','boleto','informe_rendimentos','outro')),
  arquivo_path text not null,                 -- bucket privado, {user_id}/...
  emissor_nome text,
  emissor_doc text,                           -- CNPJ alfanumérico ou CPF
  valor numeric check (valor is null or valor >= 0),
  data_documento date,
  chave_acesso text check (chave_acesso is null or chave_acesso ~ '^[0-9]{44}$'),
  garantia_ate date,
  origem text not null default 'painel' check (origem in ('whatsapp','painel')),
  created_at timestamptz not null default now(),
  foreign key (perfil_id, user_id) references perfis(id, user_id) deferrable initially deferred
);
alter table documentos enable row level security;
-- policies select/insert/update/delete por user_id = auth.uid()

-- Valores oficiais com vigência (RF-013)
create table if not exists config_oficial (
  chave text not null,
  valor numeric not null,
  vigencia_inicio date not null,
  vigencia_fim date,
  fonte_url text not null,
  previsao boolean not null default false,    -- [PREVISÃO] até sair o oficial
  primary key (chave, vigencia_inicio)
);

-- Datas fiscais editáveis e controle de avisos já enviados
create table if not exists calendario_fiscal (
  id uuid primary key default gen_random_uuid(),
  data date not null, publico text not null check (publico in ('pf','mei','simples','pj')),
  titulo text not null, fonte_url text
);
create table if not exists alertas (
  user_id uuid not null references auth.users(id) on delete cascade,
  perfil_id uuid,
  tipo text not null,                 -- teto_80, teto_100, das, garantia, ir, regra_mudou
  referencia text not null,           -- ex.: '2027-03', id do documento
  enviado_em timestamptz not null default now(),
  primary key (user_id, tipo, referencia)   -- nunca avisar duas vezes a mesma coisa
);
-- config_oficial e calendario_fiscal: leitura para authenticated, escrita só service_role
```

---

## 5. Ordem sugerida

| Fase | Quando | O quê | Por quê |
|---|---|---|---|
| 1 | Antes do lançamento (jan/2027) | `config_oficial` (RF-013), **DAS: `paguei das` + lembrete** (RF-016), transferência (RF-012) | A janela do perdão já está correndo; é o melhor argumento de venda |
| 2 | Jan/2027 | **Cofre pelo WhatsApp** (alternativa A) + CNPJ e data de abertura no MEI | Maior ganho de facilidade; prepara o IR |
| 3 | Jan–fev/2027 | Termômetro do teto proporcional + alertas 80/100% (RF-014/015) | Depende da transferência para não contar errado |
| 4 | Fev–mar/2027 | Dedutíveis + **Pasta do IR** (RF-018, alternativa C) + garantias (B) | Temporada do IRPF é mar–mai |
| 5 | Abr–jun/2027 | Pacote do contador (D), "a receber" por competência (PJ Simples), XML, sócios/dividendos | Foco PJ do roadmap |

---

## 6. Perguntas para o contador

Da pesquisa (seção E), mais as que surgem do produto:

1. Prazos e troca entre Simples puro e híbrido; limite do nanoempreendedor (R$ 40,5 mil ou R$ 55 mil).
2. Limite de receita para o autônomo PF precisar de CNPJ em 2027.
3. Valor da CBS dentro do DAS-MEI; salário mínimo e teto do INSS oficiais (janeiro).
4. Imposto Seletivo em 02/02/2027 ou não.
5. Limite de obrigatoriedade e prazos do IRPF 2027.
6. Tolerância de 20% sobre o teto do MEI em 2027 e regras de desenquadramento.
7. Cronograma do CNPJ alfanumérico.
8. **Para o teto do MEI, o que conta como faturamento?** Pix recebido de parente, reembolso,
   empréstimo e venda de bem pessoal entram? (Define o que o termômetro soma.)
9. **Por quanto tempo cada documento precisa ser guardado** (nota de venda do MEI, nota de compra,
   recibo médico, informe de rendimentos)? (Define o "guardar até" do cofre.)
10. **Foto ou PDF guardado no app vale como comprovante** perante a Receita, ou é preciso o original?
11. Quais despesas de saúde e educação são dedutíveis e o que precisa constar no recibo
    (CPF/CNPJ do prestador, nome do paciente)? (Define o que a IA confere ao ler o recibo.)
12. O MEI precisa guardar as notas de **compra**, ou só as de venda?

---

## 7. Decisões que são do dono

1. Levar as alternativas A–G ao PRD (gerente-produto) e em qual ordem.
2. "Plano grátis" (pesquisa) ou "teste de 7 dias + pago" (PRD hoje).
3. Quais avisos podem usar template pago da Meta (sugestão: só DAS e teto).
4. Limite de armazenamento do cofre por plano (custo de arquivos).
5. Texto dos termos: "não é aconselhamento tributário" + consentimento para dados de saúde.
