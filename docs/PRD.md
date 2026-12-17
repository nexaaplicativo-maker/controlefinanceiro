# PRD — Nexa (assistente financeiro no WhatsApp para MEI, PJ e PF)
Versão: 1.7 | Atualizado em: 2026-12-17 | Status: Aprovado (v1.7, 17/12/2026) — itens marcados [PENDENTE] seguem em aberto

> Este PRD é a fonte da verdade de ESCOPO. A fonte da verdade TÉCNICA continua sendo
> `CONTEXTO-IA.md` (schema, segurança, comandos). Em conflito sobre "o que fazer", vale este PRD;
> sobre "como o código/banco é hoje", vale o `CONTEXTO-IA.md` conferido no painel.

## 1. Resumo
"Seu dinheiro pessoal e da empresa no WhatsApp, separados, organizados e em dia com as regras de 2027."
O Nexa passa de app web de finanças pessoais (beta fechado) para um assistente no WhatsApp em que
o usuário lança entradas e saídas por texto ou áudio, em até 3 perfis separados (PF, MEI, PJ), e
recebe alertas informativos de 2027 (teto do MEI, DAS, IR). O painel web atual vira a visão
consolidada. Pelo cofre, o usuário manda foto ou PDF de nota, recibo ou PIX: a IA lê, lança e
guarda o comprovante, que alimenta a Pasta do IR (mar–mai/2027) e o aviso de garantias.
O Nexa informa e alerta; não calcula imposto, não recomenda regime, não emite nota.

## 2. Problema e público-alvo
- **Persona inicial:** MEI prestador de serviço (ex.: designer, eletricista, manicure, técnico de
  informática) que usa a mesma conta/cabeça para o dinheiro pessoal e o da empresa.
- **Dor principal:** não sabe quanto faturou como MEI no ano (risco de estourar o teto sem
  perceber), esquece o DAS e mistura gastos pessoais com os da empresa.
- **Como resolve hoje:** planilha abandonada, caderno, app do banco, memória; ou nada.
- **Públicos secundários (mesma base, sem funcionalidade exclusiva no MVP):** PF que quer só
  controle pessoal; dono de PJ pequena (foco de mai–jun/2027, ver Roadmap).

## 3. Proposta de valor e diferenciais
1. **3 perfis separados (PF/MEI/PJ)** no mesmo número de WhatsApp; nada se mistura, e a
   transferência empresa→pessoa não conta em dobro.
2. **Alertas de 2027:** termômetro do teto do MEI, lembrete do DAS (perdão de dívidas exige DAS
   em dia nas competências de jan a jun/2027, vencimentos de fev a jul/2027), relatório de gastos dedutíveis para o IR.
3. **Zero app para instalar:** lançar é mandar mensagem ou áudio.
4. Valores oficiais vêm de uma tabela de configuração versionada por vigência, nunca do código.
5. **Cofre "manda a foto que eu guardo":** uma mensagem resolve lançamento + comprovante + IR.
6. **Pasta do IR pronta** para a declaração (mar–mai/2027), com os comprovantes anexados, e
   **garantias** que avisam antes de vencer.

## 4. Modelo de negócio
| Item | Valor |
|---|---|
| Plano | Único ("Nexa"), todas as funcionalidades do MVP |
| Preço de lançamento | R$ 24,90/mês ou R$ 199,00/ano — "preço de lançamento válido por 12 meses" |
| Trial | 7 dias grátis, sem cartão (enquanto não houver gateway) |
| Fundadores | Os 100 primeiros assinantes pagantes mantêm o preço de lançamento após os 12 meses |
| Limites por plano | Até 3 perfis (1 PF, 1 MEI, 1 PJ) por usuário; cofre (RF-028): 1 GB por usuário no plano pago e 100 MB no trial |
| Plano grátis | Não existe (decidido em 15/12/2026): só teste grátis de 7 dias + plano pago |
| O que gravar | Plano, periodicidade, preço travado, data de entrada, fim do trial, flag/número de fundador, status |
| Gateway de pagamento | **[PENDENTE]** — não decidido; cobrança fica FORA do MVP técnico até o dono decidir |

Custos variáveis a monitorar (contexto, não funcionalidade): mensagens recebidas no WhatsApp são
grátis; respostas dentro da janela de 24h a partir da mensagem do usuário têm cota gratuita (dono
informou 1.000/mês por número — **confirmar na tabela vigente da Meta**); mensagens iniciadas pelo
Nexa fora da janela exigem **template aprovado e são pagas**. Decisão de 15/12/2026: template
pago **só** para o lembrete do DAS (RF-016) e os alertas de teto em 80%, 100% e 120% (RF-015; o de 120% entrou em 17/12/2026, v1.7, no mesmo caso permitido). Todo o
resto vai de carona numa resposta dentro da janela de 24h (RF-031), no painel ou no e-mail.

## 5. Escopo do MVP (30 dias, dividido em entregas)

Convenções de linguagem usadas abaixo:
- **Usuário** = conta (linha em `auth.users` + `profiles`). **Perfil** = PF, MEI ou PJ
  (entidade nova). Atenção: a tabela `profiles` atual é o *usuário*, não o perfil; o nome técnico
  da tabela nova fica com o arquiteto/banco-dados, mas NÃO pode se confundir com `profiles` nem com
  o "perfil financeiro de 5 estágios" já existente.
- **Prefixo** = primeira palavra da mensagem: `pf`, `mei` ou `pj` (sem diferenciar maiúsculas).
- Mensagens do bot citadas entre aspas são o texto de referência; ajustes de redação são livres,
  desde que mantenham as informações.

### Entrega 1 — Fundação multiusuário (primeira tarefa)
Objetivo: um número desconhecido se cadastra pelo WhatsApp, ganha perfil PF e consegue lançar por
texto com confirmação.

**RF-001 Perfis PF/MEI/PJ (Must)** — Cada usuário tem de 1 a 3 perfis, no máximo um de cada tipo,
e exatamente um marcado como padrão. Todo usuário novo nasce com o perfil PF como padrão.
- Dado um usuário com perfis PF e MEI, quando tentar criar um segundo MEI, então o sistema recusa.
- Dado um usuário, quando consultar seus perfis, então existe exatamente um perfil padrão.
- Dado o usuário A, quando consultar perfis via API com o próprio JWT, então nunca vê perfis do usuário B (RLS por `user_id`).

**RF-002 Lançamento pertence a um perfil (Must)** — `transactions` ganha `perfil_id` (obrigatório
para lançamentos novos). Toda soma, resumo e teto é calculada por perfil.
- Dado um lançamento criado pelo WhatsApp, quando gravado, então tem `user_id` e `perfil_id` de um perfil do mesmo usuário.
- Dado um `perfil_id` de outro usuário, quando alguém tentar gravar com ele, então o banco recusa.
- Lançamentos já existentes do beta: todos vão para o perfil PF padrão do dono (backfill na migration),
  e `perfil_id` passa a ser obrigatório para todos depois do backfill. (Decidido em 15/12/2026.)

**RF-003 Registro de plano e entrada (Must)** — Ao se cadastrar, o usuário recebe registro de
assinatura com: status `trial`, início e fim do trial (início + 7 dias), data de entrada, preço de
lançamento travado e posição de fundador (1–100, atribuída na primeira conversão para pago).
Alteração de status nesta fase é só manual (admin/service role); cliente não edita.
- Dado um cadastro concluído em 14/12/2026, então o fim do trial é 21/12/2026.
- Dado um usuário autenticado, quando tentar alterar o próprio plano via API, então o banco recusa.
- O que acontece ao fim do trial sem gateway: **[PENDENTE — pergunta 5]**.

**RF-004 Cadastro pelo WhatsApp (Must)** — Número desconhecido que manda mensagem entra no fluxo
de cadastro: boas-vindas, link dos Termos/Privacidade com aceite explícito ("sim"/"aceito"),
**código de convite do beta** (`beta_invites.code`; sem convite válido não há cadastro) e nome; o
 e-mail é o do convite. O bot manda um link para esse e-mail; **só depois do clique e da confirmação do
 número na tela** a conta é ativada (Supabase Auth com esse e-mail),
`profiles` com `whatsapp_phone` (só dígitos, com 55+DDD), aceite de termos com data/versão, perfil
PF padrão e registro de plano (RF-003). Responde com 3 exemplos de uso.
- Dado um número sem cadastro, quando mandar "oi", então recebe boas-vindas e o pedido de aceite, e nenhum lançamento é criado.
- Dado um número sem cadastro, quando mandar "gastei 45 mercado", então a mensagem NÃO vira lançamento; o bot inicia o cadastro.
- Dado um cadastro concluído, então existe usuário no Auth capaz de entrar depois no painel web por **link mágico no e-mail** do convite.
- Dado um número sem convite, quando mandar qualquer coisa, então recebe só "O Nexa está em beta fechado; peça um convite" e nada é criado.
- Dado um código de convite cujo e-mail JÁ tem conta (usuário atual do beta), então nenhuma conta nova é criada: o bot envia link mágico para esse e-mail e só liga o número à conta depois do clique (prova de posse do e-mail).
- Dado um código já usado, expirado ou inexistente, então o cadastro não avança e nada é criado.
- Dado um número já cadastrado, quando reenviar o fluxo, então não é criado usuário duplicado (`whatsapp_phone` único).
- Dado o fluxo interrompido, quando o número voltar após 24h, então o cadastro recomeça do passo pendente ou do início, sem criar usuário pela metade.

**RF-005 Webhook seguro (Must)** — Webhook único da WhatsApp Cloud API na Vercel.
- Dado um POST sem assinatura `X-Hub-Signature-256` válida, então responde 401 e não processa.
- Dado o mesmo `message.id` entregue duas vezes pela Meta, então só um lançamento é criado (idempotência).
- Dado um número não cadastrado, então o único caminho disponível é o cadastro (RF-004): nenhum dado financeiro é lido ou gravado.
- Dado um número cadastrado, então toda leitura/escrita é limitada ao `user_id` dono daquele número.
- O webhook responde 200 à Meta em até 3 s (processamento pode continuar depois, se a arquitetura permitir).
- O número/conta da Meta do dono (já usado no PR #10) é reaproveitado.

**RF-006 Leitura de lançamento por texto via regex (Must)** — Formato: `[prefixo] verbo valor descrição`.
- Verbos de saída: gastei, paguei, comprei. Verbos de entrada: recebi, ganhei, vendi.
- Valor aceito: `45`, `45,90`, `45.90`, `R$ 45`, `R$45,90`, `1.200`, `1.200,50`, `1200,50`.
- Descrição: o texto depois do valor (ex.: "mercado", "cliente", "fornecedor"); vazia → "Sem descrição".
- Data = data da mensagem (fuso America/Sao_Paulo); `is_paid = true`; `source = 'whatsapp'`.
- Categoria: **[PENDENTE — pergunta 6]** (premissa provisória: "Variáveis" para saída e "Renda Extra" para entrada).
- Dado "gastei 45 mercado", então cria saída de 45,00 "Mercado" no perfil padrão.
- Dado "pj recebi 800 cliente", então cria entrada de 800,00 "Cliente" no perfil PJ.
- Dado "mei paguei 200 fornecedor", então cria saída de 200,00 "Fornecedor" no perfil MEI.
- Dado "pj recebi 800 cliente" e o usuário sem perfil PJ, então NÃO lança e pergunta se quer criar o perfil PJ.
- Dado "gastei 1.200,50 aluguel", então o valor gravado é 1200.50.

**RF-007 Confirmação (Must)** — Todo lançamento criado responde no formato
"✅ Saída de R$ 45,00 – Mercado (PF) registrada" / "✅ Entrada de R$ 800,00 – Cliente (PJ) registrada".
- Dado um lançamento gravado com sucesso, então a confirmação chega em até 5 s (p95) após a mensagem.
- Dado erro ao gravar, então o usuário recebe "Não consegui registrar, tente de novo" e nada é gravado pela metade.

**Critério de aceite da Entrega 1 (ponta a ponta):** um número novo se cadastra pelo WhatsApp,
manda "gastei 45 mercado" e recebe a confirmação; o lançamento aparece no banco com `perfil_id` do
PF; um segundo número cadastrado não enxerga nada do primeiro (nem pela API com JWT, nem pelo bot).

### Entrega 1B — Painel por perfil (decidida em 15/12/2026; executar ANTES da Entrega 2)
Objetivo: no painel web, o usuário escolhe em qual perfil entrar (Pessoal, MEI, PJ ou "Tudo
junto"), cria MEI/PJ ali mesmo e lança direto no perfil escolhido. O foco agora é o painel;
ativação do WhatsApp/Meta e domínio ficam para o fim (ver Calendário). O nome "1B" evita
renumerar as Entregas 2 a 5, já citadas em outros documentos.

Rótulos fixos na interface: PF = **"Pessoal (CPF)"** (abreviado "Pessoal" no seletor), MEI =
**"MEI"**, PJ = **"Empresa (PJ)"** (decidido em 15/12/2026).

**RF-020 Tela "Em qual perfil você quer entrar?" (Must)** — Após o login, usuário com 2+ perfis
vê a tela com um cartão por perfil que possui, o cartão "Tudo junto" e os botões
"+ Adicionar MEI" / "+ Adicionar PJ" (só os que ainda não existem, RF-001: máx. um de cada).
- Dado usuário só com PF, quando fizer login, então entra direto no Pessoal, sem ver a tela.
- Dado usuário com PF e MEI e sem escolha salva, quando fizer login, então vê a tela com "Pessoal (CPF)", "MEI", "Tudo junto" e "+ Adicionar PJ" (sem "+ Adicionar MEI").
- Dado usuário com 2+ perfis e uma última escolha salva (RF-021), quando fizer login, então entra direto nessa escolha, sem ver a tela.
- Dado o usuário com os 3 perfis, então não aparece nenhum botão "+ Adicionar".

**RF-021 Seletor de perfil no topo e última escolha (Must)** — Com 2+ perfis, um seletor no topo
de todas as telas do painel mostra o perfil ativo e permite trocar (perfis + "Tudo junto").
A última escolha fica salva na conta (vale em qualquer aparelho).
- Dado o usuário no MEI, quando trocar para "Pessoal" no seletor, então a tela recarrega com os dados do PF em até 2 s (p95) e o seletor mostra "Pessoal".
- Dado que o usuário escolheu "Tudo junto" e saiu, quando fizer login de novo (mesmo em outro aparelho), então entra em "Tudo junto".
- Dado que o perfil salvo deixou de existir ou não pertence ao usuário, quando fizer login, então vê a tela do RF-020 (com 1 perfil, entra direto no Pessoal).
- Dado uma requisição que tente ativar um perfil de outro usuário, então é recusada e nenhum dado é exibido (isolamento por RLS).
- Dado usuário só com PF, então o seletor não aparece.

**RF-022 "Tudo junto" — visão consolidada somente consulta (Must)** — Mostra o resumo do mês
somado (entradas, saídas, saldo), um cartão por perfil com os mesmos três números e a lista de
lançamentos de todos os perfis, cada um com a etiqueta do perfil e filtro por perfil.
Transferências entre perfis (quando RF-012 existir) não são somadas em dobro.
- Dado PF com saída de R$ 100 e MEI com entrada de R$ 1.000 no mês, quando abrir "Tudo junto", então o resumo mostra entradas R$ 1.000, saídas R$ 100, saldo R$ 900, e os cartões mostram cada perfil separado.
- Dado o usuário em "Tudo junto", então não existe botão de novo lançamento nem edição/exclusão; no lugar aparece "Para lançar, escolha um perfil" com atalho para o seletor.
- Dado o usuário em "Tudo junto", quando tocar em um lançamento, então vê os detalhes e o botão "Abrir no perfil X", que troca o perfil ativo para editar lá.
- Dado o usuário em "Tudo junto", então metas, dívidas, investimentos e o perfil financeiro de 5 estágios não aparecem (são só do Pessoal, RF-024).

**RF-023 Criar MEI ou PJ pelo painel (Must)** — "+ Adicionar MEI" / "+ Adicionar PJ" (na tela do
RF-020 e no seletor do RF-021) abrem um formulário curto que cria o perfil. Campos mínimos:
nome de exibição (obrigatório). PJ: só o nome (decidido em 15/12/2026). MEI: [PENDENTE] se pede a atividade (pergunta 4); CNPJ entra na Entrega 2B (RF-032); a data de abertura foi antecipada em 17/12/2026 (v1.7) como campo opcional no perfil MEI do painel (RF-032).
- Dado usuário só com PF, quando criar um MEI, então o MEI aparece no seletor, vira o perfil ativo e o próximo login já mostra a tela do RF-020 (salvo se houver escolha salva).
- Dado usuário que já tem MEI, então a opção "+ Adicionar MEI" não aparece e a API recusa um segundo MEI (RF-001).
- Dado nome vazio, quando salvar, então aparece erro no campo e nada é criado.
- Dado perfil criado pelo painel, então o bot do WhatsApp reconhece o prefixo correspondente (`mei`/`pj`) sem passo extra.

**RF-024 Painel por tipo de perfil (Must)** — **Pessoal** mantém o app atual (lançamentos,
resumo, metas, dívidas, investimentos, perfil financeiro de 5 estágios), só com dados do PF.
**MEI e PJ** usam a "versão de empresa": lançamentos, resumo do mês (entradas, saídas, saldo,
gasto por categoria) e categorias de empresa (RF-026). No MEI, o cartão de teto (RF-014) e DAS
(RF-016) aparecem só depois que a Entrega 3 existir; antes disso, não aparecem (sem cartão vazio).
- Dado o usuário no MEI, então o menu não mostra metas, dívidas, investimentos nem o perfil de 5 estágios, e acessar essas rotas pela URL redireciona para o resumo do MEI.
- Dado o usuário no Pessoal, então nenhum lançamento de MEI/PJ entra no resumo, nas metas nem no cálculo do perfil de 5 estágios.
- Dado a Entrega 3 ainda não lançada, quando abrir o MEI, então não há cartão de teto nem de DAS.

**RF-025 Lançar no painel grava no perfil ativo (Must)** — Novo lançamento, edição e exclusão
feitos no painel valem para o perfil ativo; o formulário mostra o perfil ("Lançando em: MEI")
e não deixa escolher outro.
- Dado o usuário no PJ, quando lançar "Saída R$ 50 – Software", então o lançamento é gravado com `perfil_id` do PJ e aparece só no PJ e em "Tudo junto".
- Dado um lançamento do PF, quando o usuário estiver no MEI, então ele não aparece na lista e não pode ser editado por requisição direta com o perfil errado.
- Dado lançamento feito pelo WhatsApp com prefixo `mei`, quando abrir o MEI no painel, então ele aparece (e vice-versa).

**RF-026 Categorias de empresa (Must, lista provisória)** — MEI e PJ usam uma lista própria de
categorias, diferente da do Pessoal. Lista provisória até a resposta da pergunta 6 (ver Premissa 7):
Entradas — Vendas; Serviços prestados; Outras entradas. Saídas — Impostos e DAS; Fornecedores e
mercadorias; Aluguel e contas do negócio; Ferramentas e software; Marketing; Transporte;
Tarifas bancárias; Outras despesas.
- Dado o usuário no MEI, quando abrir o formulário de lançamento, então só vê categorias de empresa.
- Dado o usuário no Pessoal, então só vê as categorias atuais do app.
- Dado que a pergunta 6 seja respondida com outra lista, então a troca é feita sem mexer nos lançamentos já gravados (categoria antiga continua exibida).

**Fora da Entrega 1B:** excluir/arquivar MEI ou PJ; mais de um MEI ou PJ (Roadmap); lançar em
"Tudo junto"; metas, dívidas, investimentos e perfil de 5 estágios em MEI/PJ; teto e DAS antes
da Entrega 3; transferência entre perfis pelo painel (RF-012 é da Entrega 2); categorias
personalizadas pelo usuário; relatório de IR (RF-018); configuração da Meta/WhatsApp e domínio.

**Critério de aceite da Entrega 1B (ponta a ponta):** usuário do beta (só PF) entra direto no
Pessoal, cria um MEI, sai e entra de novo, vê a tela de escolha, entra no MEI, lança uma entrada,
confere que ela não aparece no Pessoal, abre "Tudo junto" e vê os dois perfis somados sem
conseguir lançar; no login seguinte entra direto em "Tudo junto".

### Entrega 2 — Lançamento completo e comandos
**RF-008 Perfil padrão e ambiguidade (Must)** — Sem prefixo → perfil padrão; usuário com 1 perfil
nunca é perguntado. Mensagem ambígua gera UMA pergunta curta e fica pendente por 10 min
(depois disso é descartada). Ambígua = sem verbo de entrada/saída, sem valor, mais de um valor,
ou prefixo desconhecido.
- Dado "45 mercado", então o bot pergunta "Foi entrada ou saída?" e lança após a resposta.
- Dado "gastei mercado", então pergunta o valor.
- Dado uma pendência e o usuário mandar um lançamento novo e completo, então a pendência é descartada e o novo é lançado.
- Comando para trocar o perfil padrão: Should ("padrão mei").

**RF-009 IA como fallback (Should)** — Só quando a regex não entende, uma chamada de IA tenta
extrair tipo, valor, descrição e perfil. Se a IA não tiver confiança, cai na pergunta do RF-008.
Respeita o limite de chamadas por usuário (padrão de `ai_rate_limits`).
- Dado "paguei quarenta e cinco no mercado", então a IA extrai saída de 45,00 e o bot confirma.
- Dado mais chamadas que o limite por dia, então o bot pede o formato simples em vez de chamar a IA.

**RF-010 Áudio (Should)** — Mensagem de áudio é transcrita e segue o mesmo caminho do texto
(regex → IA → pergunta). O áudio não é armazenado após a transcrição. Provedor e custo:
**[PENDENTE — pergunta 2]**.
- Dado um áudio "pj recebi oitocentos do cliente", então lança entrada de 800,00 no PJ e confirma citando o texto entendido.
- Dado um áudio acima de 60 s, então responde pedindo um áudio mais curto e não transcreve.

**RF-011 Comandos (Must)** — Palavras-chave, sem diferenciar maiúsculas/acentos:
| Comando | Resposta |
|---|---|
| `ajuda` | Lista de comandos e exemplos |
| `resumo` | Mês corrente, por perfil: entradas, saídas, resultado; e total consolidado |
| `saldo` | Saldo acumulado (entradas − saídas, transferências incluídas) por perfil |
| `apagar último` | Apaga o último lançamento criado pelo WhatsApp por este usuário e mostra o que foi apagado |
| `teto` | Ver RF-014 |
| `paguei das` | Ver RF-016 |
| `ir` | Ver RF-018 e RF-029 |
| `garantias` | Ver RF-030 (Entrega 4) |
- Dado "resumo" com lançamentos em PF e MEI, então a resposta separa PF e MEI e mostra o consolidado.
- Dado "apagar último" sem lançamentos pelo WhatsApp, então responde "Nada para apagar".
- Dado "apagar último" duas vezes, então apaga os dois últimos, um por vez, na ordem inversa.

**RF-012 Transferência entre perfis (Must)** *[implementado 17/12/2026: painel + comando do bot, aguardando a Meta]* — Ex.: "transferi 1000 pj pf", "tirei 500 do mei"
(destino padrão PF). Sintaxe: as duas formas são aceitas (decidido em 16/12/2026). Registra a saída na origem e a
entrada no destino, ligadas entre si e marcadas como transferência.
- Dado uma transferência de 1.000 de PJ para PF, então o saldo do PJ cai 1.000, o do PF sobe 1.000 e o saldo consolidado não muda.
- Dado uma transferência, então ela NÃO entra no faturamento do teto MEI nem em "entradas/saídas" do resumo (aparece em linha própria "Transferências").
- Dado "apagar último" logo após uma transferência, então apaga as duas pernas juntas.
- Decidido em 16/12/2026: a entrada no Pessoal vinda do MEI/PJ (pró-labore) conta como renda do Pessoal nos cálculos do Pessoal (quanto sobra, estágio, orçamento), mas nunca no faturamento do MEI nem na soma de "Tudo junto".

### Entrega 2B — Cofre pelo WhatsApp e dados do MEI (decidida em 15/12/2026; jan/2027)
Objetivo: o usuário manda foto ou PDF de nota, recibo ou PIX; a IA lê, lança e guarda o
comprovante no perfil certo. O nome "2B" evita renumerar as Entregas 3 a 5.
**Pré-requisito:** migrar o projeto para o Supabase Pro (~US$ 25/mês, 100 GB de armazenamento
**[CONFIRMAR]**) antes de liberar a 2B; o plano grátis tem ~1 GB no projeto inteiro
**[CONFIRMAR]**, incompatível com o RF-028.

**RF-027 Cofre pelo WhatsApp (Must)** — Foto (JPG/PNG) ou PDF de até 10 MB enviado ao bot é
baixado da Meta, guardado em bucket privado no perfil do prefixo da legenda (ou no padrão) e lido
pela IA já existente: tipo (nota fiscal, recibo, PIX, boleto, outro), valor, data e emissor
(CNPJ/CPF). O Nexa cria o lançamento e responde, por exemplo: "Nota de R$ 350,00 – Clínica X,
12/03. Lancei como saída em Saúde (Pessoal) [e marquei para o IR]. Está certo?" (Premissa 9).
- Dado um comprovante de PIX legível, então lança, anexa o arquivo e confirma em até 20 s (p95).
- Dado que a IA não lê o valor, então guarda o arquivo, não lança e pergunta o valor (fluxo do RF-008).
- Dado "mei" na legenda, então guarda e lança no perfil MEI.
- Dado arquivo acima de 10 MB ou de outro formato, então recusa sem guardar e explica os formatos aceitos.
- Dado "apagar último" logo depois, então apaga o lançamento e o arquivo.
- Dado o mesmo `message.id` entregue duas vezes, então guarda um único arquivo e cria um único lançamento.

**RF-028 Limite e retenção do cofre (Must)** — Limite somando todos os perfis: **1 GB por
usuário no plano pago** e **100 MB no trial**. O painel mostra o uso; o aviso de 80% vai de
carona (RF-031).
- Dado o uso no limite, quando chegar um arquivo, então o lançamento é criado, o arquivo não é guardado e o usuário é avisado.
- Dado o trial encerrado sem assinatura, então os arquivos ficam só para leitura (consultar e baixar, sem enviar novos) por 90 dias; o usuário recebe aviso por e-mail antes da exclusão; ao fim dos 90 dias os arquivos são apagados. Antecedência do e-mail: **[PENDENTE]** (sugestão: 15 e 3 dias antes).
- Dado o usuário que assina dentro dos 90 dias, então os arquivos voltam ao uso normal sem perda.

**RF-031 Avisos de carona (Must)** — Avisos pendentes que não usam template (garantia, uso do
cofre, DAS quando há conversa aberta) são anexados ao fim da próxima resposta do bot, dentro da
janela de 24h; no máximo 1 aviso por resposta e cada aviso uma única vez (controle de avisos
enviados). Os mesmos avisos aparecem no painel.
- Dado 2 avisos pendentes, então a resposta leva o mais urgente e o outro vai na resposta seguinte.
- Dado um aviso já enviado, então ele não se repete no WhatsApp (continua visível no painel).

**RF-032 Dados do MEI: CNPJ e data de abertura (Must)** — Ao criar o perfil MEI (WhatsApp ou
painel, RF-023), o Nexa pergunta o CNPJ e a data de abertura; as duas aceitam "não sei" e podem
ser preenchidas depois no painel. CNPJ guardado como texto, sem máscara, no formato alfanumérico
(12 caracteres A–Z/0–9 + 2 dígitos verificadores), nunca como número. A data de abertura
alimenta o teto proporcional (RF-014).
*Nota v1.7 (17/12/2026, decisão do dono): a **data de abertura** foi antecipada para a entrega do
teto proporcional — SÓ a data, campo opcional no perfil MEI do painel (editável depois). O CNPJ e a
pergunta pelo WhatsApp ao criar o MEI continuam na Entrega 2B.*
- Dado o CNPJ "12.ABC.345/01DE-35" (formato válido com DV correto), então é aceito e gravado sem máscara.
- Dado um CNPJ com dígito verificador inválido, então é recusado com mensagem de erro e nada é gravado.
- Dado "não sei" nas duas perguntas, então o MEI é criado e o painel mostra "Complete os dados do MEI".
- Dado MEI sem data de abertura, então o teto usa o valor anual cheio e avisa que o proporcional precisa da data.

**Critério de aceite da Entrega 2B:** usuário manda foto de um recibo médico com legenda "pf",
recebe a confirmação com valor e data, o lançamento aparece no Pessoal com o arquivo anexado e o
uso do cofre aumenta no painel; um segundo usuário não consegue abrir o arquivo nem pela URL.

### Entrega 3 — Regras de 2027 (teto, DAS, configuração oficial)
*Nota v1.4: RF-013 e RF-016 são antecipados para dez/2026–jan/2027 (antes do lançamento), junto
com a Entrega 2; RF-014 e RF-015 ficam para jan–fev/2027, depois da transferência (RF-012).*
*Nota v1.7: RF-014/RF-015 com teto anual cheio já implementados em 17/12/2026; teto proporcional,
data de abertura (parte do RF-032) e alerta de 120% entram na entrega seguinte (dez/2026).*
**RF-013 Tabela de configuração oficial (Must)** *[implementado 17/12/2026; valores de 2026 e fontes a confirmar]* — Valores oficiais em tabela com chave, valor,
início e fim de vigência, fonte (norma/URL) e data de atualização. Leitura para todos; escrita só
admin/service role. Código nunca tem esses números fixos.
Valores iniciais informados pelo dono (conferir fonte oficial antes do lançamento):
teto MEI 2027 = R$ 110.000; teto MEI 2028 = R$ 140.000; salário mínimo 2027 (previsto) = R$ 1.741;
faixas do IR 2027 = **[PENDENTE]**; componentes do DAS por atividade = derivados da configuração.
- Dado o teto de 2028 cadastrado com vigência 01/01/2028, quando a data for 31/12/2027, então o termômetro usa R$ 110.000.
- Dado um valor alterado na tabela, então o próximo cálculo usa o novo valor sem deploy.

**RF-014 Termômetro do teto MEI (Must)** *[implementado 17/12/2026: cartão no painel do MEI e comando `teto` no bot (aguarda a Meta); teto proporcional e data de abertura no painel implementados 17/12/2026 (v1.7)]* — Faturamento do ano civil = soma das ENTRADAS do perfil
MEI (sem transferências), **recebidas ou não** (decidido em 17/12/2026: o "a receber" aparece separado; confirmar o regime com o contador). Comando `teto`: "Você faturou R$ X de R$ 110.000 em 2027 (Y%). Faltam R$ Z."
- Dado entradas de R$ 55.000 no MEI em 2027, então mostra 50%.
- Dado usuário sem perfil MEI, então explica que o teto é do MEI e oferece criar o perfil.
- ~~Teto proporcional: Should~~ → **Must desde v1.7 (17/12/2026)**. Regra (LC 123/2006 art. 18-A §2º e §7º III/IV; LC 238/2026 art. 2º par. único; Res. CGSN 140 art. 2º V):
  - Só no **ano civil da abertura do CNPJ** (data de abertura do RF-032, antecipada). Nos anos seguintes, teto anual cheio.
  - Meses = 12 − mês(abertura) + 1 (o mês de abertura conta inteiro, qualquer que seja o dia).
  - Teto proporcional = valor mensal × meses. O valor mensal vem da `config_oficial` por vigência, chave `teto_mei_mensal_inicio` (R$ 6.750 em 2026; R$ 9.166,67 a partir de 2027 — valor fixado em lei, **não** calcular teto anual / 12). Resultado em `numeric`, 2 casas.
  - Cartão do painel e comando `teto` mostram "teto proporcional (aberto em mm/aaaa)".
  - MEI sem data de abertura → usa o teto anual cheio e mostra o aviso "complete a data de abertura".
  - Data de abertura posterior ao ano consultado → não calcula o teto; pede para conferir a data.
- Dado abertura em 15/08/2026, então o teto de 2026 é R$ 33.750,00 (6.750 × 5) e o de 2027 é R$ 110.000,00 (ano cheio).
- Dado abertura em 31/12/2026, então o teto de 2026 é R$ 6.750,00 (1 mês).
- Dado MEI sem data de abertura, então usa o teto cheio do ano e mostra "complete a data de abertura".
- Dado data de abertura em 2027 e consulta do ano de 2026, então não mostra percentual e pede para conferir a data.
- Respondido pelo agente contador em 17/12/2026 (Res. CGSN 140 lida em cópia não oficial; conferir no DOU): (a) ME/EI que optou pelo SIMEI depois da abertura usa o **teto cheio** (a opção de empresa já constituída é feita em janeiro e vale desde 1º/01; proporcional só no início de atividade, Res. 140 art. 100 §1º e art. 102). O campo do painel orienta: "se o CNPJ já existia antes de virar MEI, informe a data do CNPJ". (b) Reenquadrado em ano posterior usa o **teto cheio**. (c) Excesso de até 20%: há diferença a pagar, sem juros nem multa, em parcela única no vencimento do DAS de janeiro do ano seguinte (LC 123 art. 18-A **§10**; Res. 140 art. 115 §8º); o Nexa só informa, não calcula. (d) LC 238/2026 art. 3º: os R$ 110.000 dependem da LOA 2027 (sem confirmação oficial até 17/12/2026; a Res. CGSN 198/2026 já usa o valor). Decisão do dono: o app usa R$ 110.000 e, enquanto a linha da `config_oficial` estiver com `previsao = true`, mostra no cartão e no bot "valor previsto na LC 238/2026, sujeito à lei orçamentária". Conferir a LOA 2027 no DOU em jan/2027 e trocar a marca, sem deploy. **[CONFIRMAR com contador com CRC]**: ME aberta em 2026 que opta pelo SIMEI em jan/2027 pode ter a receita de 2026 testada (novo art. 100, a partir de 2027); fórmula exata da diferença do §10. A partir de 2027 a Res. 140 art. 2º V fala em "data de inscrição no CNPJ" (mesma data).

**RF-015 Alertas de teto 80%, 100% e 120% (Must)** *[80% e 100% implementados 17/12/2026; 120% e textos novos da v1.7 implementados 17/12/2026]* — Disparados no momento do lançamento que cruza o
limite; cada um uma única vez por ano civil por usuário. Decidido em 17/12/2026: se o faturamento cair e voltar a subir, o alerta não se repete no ano; se um lançamento pular de menos de 80% direto para 100% ou mais, sai só o alerta de 100%. **Até a Meta existir, o alerta originado no painel aparece só no próprio painel**; o template pago entra depois (a tabela `alertas_teto` guarda `template_enviado_em`). O alerta fica pendente até ser visto (fechado no painel ou mensagem do bot entregue): recarga ou falha de envio não o perdem. LGPD: o admin consegue ver o faturamento de qualquer MEI, como já vê os lançamentos — citar na Política de Privacidade. Texto informativo + "isto não é
orientação tributária; fale com seu contador".
- Dado faturamento de 87.000 e lançamento de 1.000, então envia o alerta de 80% (88.000 ≥ 88.000) uma vez.
- Dado o alerta de 80% já enviado, quando outra entrada for lançada abaixo de 100%, então não reenvia.
- Dado que o lançamento que cruza o limite veio do WhatsApp, então o alerta vai na própria resposta (sem template). Dado que veio do painel, então vai por template pago (um dos 2 casos permitidos, §4).
- **Alerta de 120% (v1.7, 17/12/2026):** dispara quando faturamento **> 1,20 × teto** (chave `teto_mei_tolerancia_excesso` = 0,20 na `config_oficial`); exatamente 120% não dispara. Vale também sobre o teto proporcional (RF-014). Uma vez por ano civil. Se um lançamento pular direto para acima de 120%, sai só o de 120% e os de 80%/100% ficam marcados como já registrados. Mesmo canal do 80%/100% (resposta no WhatsApp, painel ou template pago no caso permitido do §4).
- O alerta de 100% continua disparando em **≥ 100%** do teto (decisão do dono, 17/12/2026).
- Textos (v1.7): 100% — "Seu MEI chegou a R$ X, o limite de R$ Y de [ano]. Se passar do limite, a lei pede que você comunique a saída do MEI até o fim do mês seguinte e pague a diferença sobre o que passou. Isto não é orientação tributária; fale com seu contador." 120% — "Seu faturamento (R$ X) passou de 120% do limite de [ano]. Nessa situação, a saída do MEI pode valer desde o início do ano (ou desde a abertura) e há impostos a recalcular. Procure seu contador logo. Isto não é orientação tributária."
- Dado teto cheio de 2026 (R$ 81.000), quando o faturamento chegar a R$ 97.200,00, então não dispara o 120%; com R$ 97.200,01, dispara.
- Dado abertura em 02/03/2027 (teto proporcional 2027 = 9.166,67 × 10 = R$ 91.666,70; 120% = R$ 110.000,04), quando o faturamento chegar a R$ 110.000,04, então não dispara o 120%; com R$ 110.000,05, dispara.
- Dado faturamento em 70% e um lançamento que leva a 125%, então sai só o alerta de 120% (80% e 100% marcados como registrados, sem envio).

**RF-016 DAS: registro e lembrete mensal (Must)** *[registro e aviso no painel implementados 17/12/2026; lembrete por WhatsApp aguarda a Meta]* — `paguei das` registra saída no perfil MEI
(valor da configuração para a atividade do MEI, editável na confirmação), categoria de impostos, e
marca a competência como paga. Lembrete mensal por template (pago) para quem tem perfil MEI e não
marcou o DAS da competência. Mensagem cita que o perdão de dívidas exige DAS em dia nas competências de jan a jun/2027,
com vencimentos de fev a jul/2027 (texto informativo; corrigido em 17/12/2026 — antes dizia nov/2026 a abr/2027 —
conforme a Portaria Conjunta RFB/PGFN 740/2026, art. 10; atraso cancela o perdão). Vencimento: dia 20 do mês
seguinte ou, sem expediente bancário, o próximo dia útil (Manual do PGMEI); feriados bancários nacionais na
`config_oficial`; feriado municipal não entra (decisão do dono, 17/12/2026). MEI caminhoneiro (DAS de 12%) fica no backlog. Decidido em 16/12/2026: aviso a partir do dia 15 (vencimento dia 20); a atividade do MEI (serviço, comércio, ambos ou "não sei") é perguntada ao criar o perfil; com "não sei", sugere o valor de "ambos" e avisa para conferir no app MEI. Também é possível marcar a competência como paga sem criar lançamento ("Já lancei, só marcar como pago"), para não contar a saída em dobro.
- Dado o DAS de dezembro marcado como pago, então não recebe lembrete de dezembro.
- Dado usuário sem perfil MEI, então nunca recebe lembrete de DAS.
- Dado o usuário que responder "parar lembretes", então para de recebê-los (opt-out obrigatório).
- Dado que o usuário conversou no período do lembrete (janela de 24h aberta), então o aviso do DAS vai de carona na resposta (RF-031) e o template daquela competência não é enviado.

### Entrega 4 — Painel web consolidado e IR
**RF-017 Visão consolidada no painel (Must)** — O painel web mostra filtro por perfil (PF/MEI/PJ/
Todos) e cards por perfil com entradas, saídas e saldo do mês; "Todos" soma sem contar
transferências em dobro. Lançamentos do WhatsApp aparecem no painel e vice-versa.
*Nota v1.3: filtro, cartões e soma foram antecipados pela Entrega 1B (RF-021, RF-022). Aqui resta
validar o acesso de quem se cadastrou pelo WhatsApp e a soma com transferências (RF-012).*
- Dado um usuário cadastrado pelo WhatsApp, quando entrar no painel (método da pergunta 1), então vê os mesmos lançamentos.
- Dado filtro "MEI", então só aparecem lançamentos do MEI.

**RF-018 Dedutíveis para IR (Must desde v1.4)** — Gastos de saúde e educação no perfil PF ficam marcados
como dedutíveis (automaticamente pela categoria/subcategoria, com possibilidade de desmarcar no
painel). Comando `ir` e relatório no painel: total por tipo no ano, lista de itens, e aviso
"informativo; confira limites e comprovantes com seu contador". Antes do primeiro gasto de saúde
marcado, o Nexa pede **consentimento específico para dado de saúde** (dado sensível, LGPD art. 11),
com data e versão gravadas.
- Dado 3 gastos de saúde e 1 de educação em PF em 2027, então `ir` mostra os dois totais e a contagem.
- Dado um gasto de saúde no perfil PJ, então NÃO entra no relatório de IR da PF.
- Dado que não há consentimento de saúde, então o gasto é lançado sem a marca de dedutível e sem anexo no IR, e o bot pede o consentimento uma única vez.
- Dado que o consentimento foi revogado, então novas marcas de saúde deixam de ser criadas.

**RF-029 Pasta do IR (Must)** — No painel, por ano: total por tipo (saúde, educação), lista de
itens e comprovantes do PF (RF-027). Botão "Baixar" gera um PDF-resumo e um zip com os anexos.
O comando `ir` responde o resumo e o link do painel. Aviso: "informativo; confira limites e
comprovantes com seu contador". Pronta para a temporada do IRPF (mar–mai/2027).
- Dado 3 recibos de saúde com anexo em 2027, então o zip traz os 3 arquivos e o PDF soma os 3.
- Dado um item dedutível sem comprovante, então aparece marcado "sem comprovante".
- Dado um gasto do MEI ou do PJ, então não entra na Pasta.

**RF-030 Garantias (Should)** — Ao guardar nota de produto acima de R$ 200, ou quando o usuário
escrever "garantia", o bot pergunta "Tem garantia? 3 meses, 1 ano, outro ou não". A data de fim
fica no documento. Comando `garantias` lista o que vence nos próximos 60 dias, com link da nota.
O aviso de vencimento sai a partir de 30 dias antes, só de carona (RF-031) e no painel, **nunca
por template**.
- Dado nota de produto de R$ 150 sem a palavra "garantia", então o bot não pergunta.
- Dado uma garantia que vence em 30 dias, quando o usuário mandar qualquer mensagem, então a resposta inclui o aviso uma única vez.
- Dado que o usuário não conversa, então o aviso fica só no painel.

### Entrega 5 — Plano e trial (sem gateway)
**RF-019 Controle de trial e fundadores (Should)** — Painel admin lista usuários com status,
fim do trial, plano, preço travado e número de fundador; admin altera status manualmente.
- Dado o 100º fundador registrado, quando um 101º converter, então não recebe flag de fundador.
Cobrança automática, checkout e recibos: fora até o gateway ser decidido.

### Calendário alvo
| Quando | O quê |
|---|---|
| Dez/2026 | Entregas 1, 1B (painel por perfil) e 2 + RF-013 e RF-016 (DAS) antecipados → beta com 10–20 pessoas |
| Dez/2026 (v1.7) | RF-014 teto proporcional + data de abertura no painel (parte do RF-032) + RF-015 alerta de 120% (teto cheio e 80/100% já entregues em 17/12/2026) |
| Antes do lançamento | Configuração da Meta/WhatsApp e domínio (por último, decisão de 15/12) |
| Jan/2027 | Lançamento (exige decisão de gateway ou cobrança manual — pergunta 5); migração para o Supabase Pro; Entrega 2B (cofre, RF-027/028/031/032) |
| Fev–mar/2027 | Entrega 4 (RF-018 dedutíveis, RF-029 Pasta do IR, RF-030 garantias) |
| Jul/2027 | Campanha "DAS em dia" (fim da janela do perdão: competência jun/2027 vence em 20/07/2027) |
| Mai–jun/2027 | PJ pequena (Roadmap) |

## 6. FORA DO ESCOPO (MVP)
- Open Finance para clientes. O PR #10 (Pluggy + avisos) fica só para uso pessoal do dono, atrás de flag.
- Gateway, checkout, cobrança recorrente automática, nota fiscal, cupons.
- Orientação tributária, cálculo de imposto devido, emissão/geração de guia DAS, integração com PGMEI/Receita, declaração de IR.
- Mais de um perfil do mesmo tipo; contas/carteiras por perfil; orçamento, metas, dívidas e investimentos separados por perfil (seguem como hoje, sem perfil).
- Plano grátis (decidido em 15/12/2026: só trial de 7 dias + plano pago).
- Template pago da Meta para qualquer aviso além do lembrete do DAS e dos alertas de teto 80%/100%.
- Calcular imposto, recomendar regime tributário, emitir nota fiscal.
- Importação de XML de NF-e/NFS-e (o cofre lê foto/PDF).
- Pacote mensal do contador (alternativa D) e aviso "a regra mudou" (alternativa G): backlog (§13).
- Usuários compartilhando o mesmo perfil (sócios, contador com acesso).
- Outro canal (Telegram, SMS) e WhatsApp não oficial.
- Aquisição: vídeos, anúncios clique-para-WhatsApp, programa de contadores (20–30%), indicação (1 mês grátis) — contexto de negócio, não funcionalidade do MVP.
- Painel para contadores; exportação contábil.

## 7. Requisitos não funcionais
- **Multi-tenant:** RLS por `user_id` em toda tabela nova; o webhook usa service role e por isso
  filtra explicitamente pelo `user_id` resolvido do número em TODA consulta.
- **Segurança:** assinatura da Meta validada; idempotência por `message.id`; `whatsapp_phone`
  definido só pelo servidor (trigger já existente); cliente não altera plano nem configuração oficial.
- **LGPD:** aceite de Termos/Privacidade no cadastro com data e versão; telefone e nome são dados
  pessoais; áudio descartado após transcrição; texto de mensagens não guardado além do lançamento
  (log técnico sem conteúdo financeiro); exclusão de conta disponível (painel já tem `delete_user`).
  Termos e Política precisam citar WhatsApp/Meta e o provedor de transcrição.
  Desde v1.4: gasto de saúde é **dado sensível** (art. 11) e exige consentimento específico
  (RF-018); arquivos do cofre ficam em bucket privado, acessíveis só por link temporário, e são
  apagados junto com a conta; Termos citam que a IA (provedor do `/api/extract`) lê os
  documentos e que o Nexa não é aconselhamento tributário. Retenção do cofre sem assinatura:
  só leitura por 90 dias após o fim do trial, aviso por e-mail antes, depois exclusão (RF-028).
- **Performance:** confirmação de texto em até 5 s p95; áudio em até 15 s p95.
- **Disponibilidade:** falha no processamento não perde a mensagem silenciosamente: o usuário
  recebe aviso de erro ou a Meta reentrega.
- **Custos/limites:** monitorar mensalmente uso do Supabase grátis (banco, egress, MAU) e volume
  de mensagens/templates na Meta; alerta ao passar de 80% de qualquer limite.
  Decisão de 15/12/2026: migrar para o **Supabase Pro** (~US$ 25/mês, 100 GB de armazenamento
  **[CONFIRMAR]** na tabela vigente) antes da Entrega 2B; o grátis tem ~1 GB no projeto inteiro
  **[CONFIRMAR]**. Templates pagos só para DAS e teto (§4).
- **Infra:** Vercel + Supabase grátis. Risco a validar com o arquiteto: o plano Hobby da Vercel
  restringe uso comercial — avaliar antes do lançamento pago.
- **Idioma/dispositivos:** pt-BR; moeda R$ com vírgula decimal; WhatsApp em qualquer celular;
  painel web mobile-first (como hoje).
- **Linguagem regulatória:** toda mensagem sobre teto, DAS ou IR é informativa e não usa verbos
  de recomendação ("você deve", "recomendamos").

## 8. Jornadas principais
1. **Cadastro:** MEI clica num link/anúncio → abre WhatsApp → "oi" → aceita termos → informa nome
   (e e-mail, se decidido) → recebe exemplos → trial de 7 dias começa.
2. **Ativação:** cria perfil MEI ("criar mei" ou ao lançar "mei ..."), faz o 1º lançamento, recebe confirmação.
3. **Uso:** lança no dia a dia; pede `resumo`, `teto`; recebe lembrete de DAS; transfere MEI→PF.
4. **Painel:** entra na web para ver o consolidado e o relatório de IR.
4b. **Cofre:** manda foto do recibo do dentista → Nexa lança em Saúde (PF), guarda o arquivo e
   marca para o IR → em março baixa a Pasta do IR com o comprovante. Nota de produto acima de
   R$ 200 → informa a garantia → recebe o aviso de carona 30 dias antes de vencer.
5. **Pagamento:** ao fim do trial — **[PENDENTE]** (sem gateway).
6. **Cancelamento:** **[PENDENTE]** (depende do gateway); exclusão de conta já existe no painel.

## 9. Métricas de sucesso (90 dias após o lançamento)
| Métrica | Meta |
|---|---|
| Assinantes pagantes | 100 |
| MRR | ~R$ 2.500 |
| Conversão trial → pago | ≥ 25% |
| Churn mensal | < 6% |
| CAC | < R$ 60 |
| Ativação (≥ 5 lançamentos nos 7 dias de trial) | meta [PENDENTE] |
| Mensagens entendidas sem pergunta (regex+IA) | ≥ 85% (meta proposta) |
| Usuários que mandam ≥ 1 documento ao cofre no trial | meta [PENDENTE] |

## 10. Stack e restrições técnicas
- Decidido: Next.js + Supabase (plano grátis) + Vercel; WhatsApp Cloud API oficial; **adaptar**
  o banco atual (`profiles`, `transactions`) em vez de criar tabelas paralelas; cadastro pelo
  WhatsApp cria usuário no Supabase Auth.
- SQL segue as regras do `CLAUDE.md` do projeto (arquivo idempotente, rollback, rodado à mão pelo dono).
- Valor de `transactions.type` para transferência (novo tipo vs. par income/expense marcado): arquiteto-saas/banco-dados.
- Nome da tabela de perfis, fila/processamento assíncrono do webhook, provedor de IA e de transcrição: arquiteto-saas.
- O beta atual é por convite (`has_beta_access`); como isso convive com cadastro aberto pelo WhatsApp: pergunta 7.
- Cofre (Entrega 2B), para arquiteto-saas/banco-dados: download de mídia da Meta, tabela de
  documentos com RLS, reaproveitar `/api/extract` e o bucket de `receipts`, geração do zip da
  Pasta do IR, controle de avisos enviados. Rascunho de schema em `docs/analise-2027.md` §4 (não aplicado).

## 11. Premissas
1. Cada usuário tem no máximo 1 perfil de cada tipo (até 3 no total).
2. Faturamento do MEI = soma das entradas do perfil MEI no ano civil, sem transferências.
3. Funcionalidades atuais do painel (5 estágios, metas, dívidas etc.) continuam como estão, ligadas ao usuário (na prática, à PF), sem trabalho novo.
4. Datas e "mês" usam o fuso America/Sao_Paulo.
5. Categoria provisória de lançamentos via WhatsApp: "Variáveis" (saída) e "Renda Extra" (entrada), até a pergunta 6 ser respondida.
6. A cota grátis de respostas da Meta informada pelo dono será conferida na tabela de preços vigente antes do lançamento.
7. Categorias de empresa (RF-026): a lista provisória da Entrega 1B vale para MEI e PJ até o dono responder a pergunta 6; trocar depois não altera lançamentos já gravados.
8. A última escolha de perfil (RF-021) é salva na conta, não no aparelho, para valer em qualquer dispositivo.
9. No cofre (RF-027), a IA lança direto e o usuário corrige depois (resposta "Está certo?" ou `apagar último`), sem passo extra de confirmação.
10. Números da pesquisa de 2027 ainda sem fonte oficial entram na configuração oficial (RF-013) marcados como previsão e seguem [PREVISÃO]/[CONFIRMAR] até a fonte oficial.

## 12. Perguntas em aberto ([PENDENTE] para o dono)
1. ~~**Cadastro e e-mail:**~~ DECIDIDO 15/12: link mágico no e-mail (o do convite). — como o usuário do WhatsApp entra depois no painel? (a) pedir e-mail no WhatsApp e mandar link mágico; (b) login por número com código enviado pelo próprio WhatsApp; (c) e-mail só quando ele quiser usar o painel.
2. **Áudio:** entra já no beta de dezembro ou depois? Provedor de transcrição: (a) OpenAI Whisper/gpt-4o-transcribe; (b) Google; (c) decidir pelo menor custo — teto de custo por usuário/mês?
3. ~~**Usuários atuais do beta:**~~ DECIDIDO 15/12: lançamentos viram PF; ligam o número mandando o código de convite e clicando no link mágico do e-mail. — os lançamentos existentes viram todos perfil PF? E eles ligam o número de WhatsApp como (a) pelo painel, (b) mandando mensagem e confirmando o e-mail?
4. ~~**DAS:**~~ DECIDIDO 16/12: dia 15; perguntar a atividade com "não sei" (sugere "ambos"). — em que dia enviar o lembrete (sugestão: dia 15, vencimento dia 20)? Perguntar a atividade do MEI (serviço/comércio/ambos) ao criar o perfil, para o valor do DAS?
5. **Fim do trial sem gateway:** (a) beta inteiro grátis até o gateway existir; (b) bloquear lançamentos e cobrar via Pix manual; (c) decidir o gateway antes de jan/2027.
6. ~~**Categorias e transferência:**~~ DECIDIDO 16/12: mantém a lista atual de categorias de empresa (DAS em "Impostos e DAS"); aceita as duas sintaxes. — usar as categorias atuais ou criar categorias por perfil (ex.: MEI "Serviços prestados", "Impostos")? Sintaxe preferida para transferência: "transferi 1000 pj pf" ou "tirei 1000 do pj"? (Lista provisória de categorias de empresa já usada no RF-026 — confirmar ou trocar.)
8. ~~**Criar MEI/PJ no painel (RF-023):**~~ DECIDIDO 15/12: PJ só com o nome; rótulo "Empresa (PJ)". — além do nome, pedir (a) nada mais; (b) CNPJ opcional; (c) CNPJ obrigatório? E o rótulo de PJ na interface: "Empresa (PJ)" ou só "PJ"?
7. ~~**Acesso:**~~ DECIDIDO 15/12: só com convite (reaproveita `beta_invites`). — cadastro pelo WhatsApp fica aberto a qualquer número ou exige código de convite enquanto for beta (10–20 pessoas)?

## 13. Roadmap pós-MVP
- Gateway e cobrança recorrente; página de assinatura e cancelamento.
- Pacote mensal do contador (alternativa D): link com o mês fechado por perfil.
- Aviso "a regra mudou" (alternativa G) quando um valor da configuração oficial mudar.
- Importação de XML de NF-e/NFS-e; "a receber" por competência (PJ do Simples); sócios e dividendos.
- PJ pequena (mai–jun/2027): categorias próprias, pró-labore, mais de um PJ.
- Projeção de faturamento até dezembro (o teto proporcional entrou no escopo pelo RF-032/RF-014).
- Acesso do contador (somente leitura) e programa de parceiros.
- Relatório mensal automático por template.

## 14. Histórico de mudanças
| Versão | Data | Mudança |
|---|---|---|
| 1.0 | 2026-12-14 | Criação. Nova direção: assistente no WhatsApp com perfis PF/MEI/PJ e alertas de 2027. RF-001 a RF-019. |
| 1.7 | 2026-12-17 | Dono decidiu: teto proporcional (RF-014) passa de Should a Must — só no ano da abertura, meses = 12 − mês + 1, valor mensal da `config_oficial` (`teto_mei_mensal_inicio`: 6.750 em 2026; 9.166,67 em 2027+), sem data usa teto cheio com aviso, data futura não calcula. Data de abertura antecipada do RF-032 (só o campo opcional no painel; CNPJ e WhatsApp seguem na 2B). RF-015 ganha alerta de 120% (> 1,20 × teto, `teto_mei_tolerancia_excesso`), uma vez por ano, também sobre o proporcional, incluso no template pago do §4; 100% continua em ≥ 100%; textos novos de 100% e 120%. Pontos a confirmar respondidos pelo agente contador (RF-014): ME que virou MEI depois e reenquadrado usam teto cheio; diferença do excesso de até 20% (§10) citada no texto do 100% (decisão do dono); teto 2027 com ressalva "sujeito à lei orçamentária" enquanto for previsão (decisão do dono). Calendário atualizado. |
| 1.6 | 2026-12-17 | Auditoria do especialista-financas, aprovada pelo dono: janela do perdão corrigida para as competências jan–jun/2027 (Portaria RFB/PGFN 740/2026); vencimento do DAS no próximo dia útil (feriados bancários nacionais; municipal não); teto 2028 vira previsão (condicionado ao orçamento). Backlog: MEI caminhoneiro, feriado municipal. Próxima entrega: teto proporcional e aviso em 120% (faixa de 20% da LC 123, art. 18-A §§ 7º–8º). |
| 1.5 | 2026-12-17 | Dono decidiu RF-014/015: faturamento conta entradas recebidas e a receber; alerta não repete no ano; pulo direto para 100% avisa só o 100%; alerta do painel aparece só no painel até a Meta. Valores de 2026 na `config_oficial` confirmados (salário mínimo R$ 1.621, teto R$ 81.000). |
| 1.4 | 2026-12-15 | Dono decidiu (análise 2027): entram o cofre pelo WhatsApp (nova Entrega 2B: RF-027 cofre, RF-028 limite 1 GB pago/100 MB trial e retenção de 90 dias só leitura após o trial, RF-031 avisos de carona, RF-032 CNPJ alfanumérico e data de abertura do MEI ligados ao RF-014), Pasta do IR (RF-029) e garantias (RF-030: nota > R$ 200 ou "garantia", aviso 30 dias antes, sem template). RF-018 vira Must com consentimento de dado de saúde. RF-013/016 antecipados para antes do lançamento; RF-014/015 em jan–fev. Template pago só para DAS e teto 80%/100%. Sem plano grátis. Migração para o Supabase Pro antes da 2B. D e G no backlog. Leitura de foto sai do Fora do escopo. Premissas 9–10. |
| 1.3 | 2026-12-15 | Dono decidiu o painel por perfil: nova Entrega 1B (antes da Entrega 2) com RF-020 a RF-026 — tela de escolha de perfil, seletor no topo, "Tudo junto" só consulta, criar MEI/PJ no painel, versão de empresa, lançamento no perfil ativo, categorias de empresa provisórias. RF-017 parcialmente antecipado. Meta/WhatsApp e domínio ficam para o fim. Premissas 7–8 e pergunta 8 novas. |
| 1.2 | 2026-12-15 | Auditoria de segurança: cadastro novo também exige o link no e-mail (ter o código não basta). Retenção LGPD: cadastros abandonados apagados em 48h, ids de mensagem em 7 dias, dados do número apagados com a conta. |
| 1.1 | 2026-12-15 | Dono decidiu perguntas 1, 3 e 7: link mágico por e-mail, beta vira PF, cadastro só com convite. Aprovado para a Entrega 1. |
