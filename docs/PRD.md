# PRD — Nexa (assistente financeiro no WhatsApp para MEI, PJ e PF)
Versão: 1.2 | Atualizado em: 2026-12-15 | Status: Aprovado para a Entrega 1 (demais entregas com [PENDENTE])

> Este PRD é a fonte da verdade de ESCOPO. A fonte da verdade TÉCNICA continua sendo
> `CONTEXTO-IA.md` (schema, segurança, comandos). Em conflito sobre "o que fazer", vale este PRD;
> sobre "como o código/banco é hoje", vale o `CONTEXTO-IA.md` conferido no painel.

## 1. Resumo
"Seu dinheiro pessoal e da empresa no WhatsApp, separados, organizados e em dia com as regras de 2027."
O Nexa passa de app web de finanças pessoais (beta fechado) para um assistente no WhatsApp em que
o usuário lança entradas e saídas por texto ou áudio, em até 3 perfis separados (PF, MEI, PJ), e
recebe alertas informativos de 2027 (teto do MEI, DAS, IR). O painel web atual vira a visão
consolidada. O Nexa só informa; não dá orientação tributária.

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
   em dia de nov/2026 a abr/2027), relatório de gastos dedutíveis para o IR.
3. **Zero app para instalar:** lançar é mandar mensagem ou áudio.
4. Valores oficiais vêm de uma tabela de configuração versionada por vigência, nunca do código.

## 4. Modelo de negócio
| Item | Valor |
|---|---|
| Plano | Único ("Nexa"), todas as funcionalidades do MVP |
| Preço de lançamento | R$ 24,90/mês ou R$ 199,00/ano — "preço de lançamento válido por 12 meses" |
| Trial | 7 dias grátis, sem cartão (enquanto não houver gateway) |
| Fundadores | Os 100 primeiros assinantes pagantes mantêm o preço de lançamento após os 12 meses |
| Limites por plano | Nenhum limite funcional; até 3 perfis (1 PF, 1 MEI, 1 PJ) por usuário |
| O que gravar | Plano, periodicidade, preço travado, data de entrada, fim do trial, flag/número de fundador, status |
| Gateway de pagamento | **[PENDENTE]** — não decidido; cobrança fica FORA do MVP técnico até o dono decidir |

Custos variáveis a monitorar (contexto, não funcionalidade): mensagens recebidas no WhatsApp são
grátis; respostas dentro da janela de 24h a partir da mensagem do usuário têm cota gratuita (dono
informou 1.000/mês por número — **confirmar na tabela vigente da Meta**); mensagens iniciadas pelo
Nexa fora da janela (lembrete DAS, alertas de teto) exigem **template aprovado e são pagas**.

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
| `ir` | Ver RF-018 |
- Dado "resumo" com lançamentos em PF e MEI, então a resposta separa PF e MEI e mostra o consolidado.
- Dado "apagar último" sem lançamentos pelo WhatsApp, então responde "Nada para apagar".
- Dado "apagar último" duas vezes, então apaga os dois últimos, um por vez, na ordem inversa.

**RF-012 Transferência entre perfis (Must)** — Ex.: "transferi 1000 pj pf", "tirei 500 do mei"
(destino padrão PF). Sintaxe final: **[PENDENTE — pergunta 6]**. Registra a saída na origem e a
entrada no destino, ligadas entre si e marcadas como transferência.
- Dado uma transferência de 1.000 de PJ para PF, então o saldo do PJ cai 1.000, o do PF sobe 1.000 e o saldo consolidado não muda.
- Dado uma transferência, então ela NÃO entra no faturamento do teto MEI nem em "entradas/saídas" do resumo (aparece em linha própria "Transferências").
- Dado "apagar último" logo após uma transferência, então apaga as duas pernas juntas.

### Entrega 3 — Regras de 2027 (teto, DAS, configuração oficial)
**RF-013 Tabela de configuração oficial (Must)** — Valores oficiais em tabela com chave, valor,
início e fim de vigência, fonte (norma/URL) e data de atualização. Leitura para todos; escrita só
admin/service role. Código nunca tem esses números fixos.
Valores iniciais informados pelo dono (conferir fonte oficial antes do lançamento):
teto MEI 2027 = R$ 110.000; teto MEI 2028 = R$ 140.000; salário mínimo 2027 (previsto) = R$ 1.741;
faixas do IR 2027 = **[PENDENTE]**; componentes do DAS por atividade = derivados da configuração.
- Dado o teto de 2028 cadastrado com vigência 01/01/2028, quando a data for 31/12/2027, então o termômetro usa R$ 110.000.
- Dado um valor alterado na tabela, então o próximo cálculo usa o novo valor sem deploy.

**RF-014 Termômetro do teto MEI (Must)** — Faturamento do ano civil = soma das ENTRADAS do perfil
MEI (sem transferências). Comando `teto`: "Você faturou R$ X de R$ 110.000 em 2027 (Y%). Faltam R$ Z."
- Dado entradas de R$ 55.000 no MEI em 2027, então mostra 50%.
- Dado usuário sem perfil MEI, então explica que o teto é do MEI e oferece criar o perfil.
- Teto proporcional para MEI aberto no meio do ano: Should, **[PENDENTE]** (exige data de abertura).

**RF-015 Alertas de teto 80% e 100% (Must)** — Disparados no momento do lançamento que cruza o
limite; cada um uma única vez por ano civil por usuário. Texto informativo + "isto não é
orientação tributária; fale com seu contador".
- Dado faturamento de 87.000 e lançamento de 1.000, então envia o alerta de 80% (88.000 ≥ 88.000) uma vez.
- Dado o alerta de 80% já enviado, quando outra entrada for lançada abaixo de 100%, então não reenvia.

**RF-016 DAS: registro e lembrete mensal (Must)** — `paguei das` registra saída no perfil MEI
(valor da configuração para a atividade do MEI, editável na confirmação), categoria de impostos, e
marca a competência como paga. Lembrete mensal por template (pago) para quem tem perfil MEI e não
marcou o DAS da competência. Mensagem cita que o perdão de dívidas exige DAS em dia de nov/2026 a
abr/2027 (texto informativo). Dia do envio e atividade do MEI: **[PENDENTE — pergunta 4]**.
- Dado o DAS de dezembro marcado como pago, então não recebe lembrete de dezembro.
- Dado usuário sem perfil MEI, então nunca recebe lembrete de DAS.
- Dado o usuário que responder "parar lembretes", então para de recebê-los (opt-out obrigatório).

### Entrega 4 — Painel web consolidado e IR
**RF-017 Visão consolidada no painel (Must)** — O painel web mostra filtro por perfil (PF/MEI/PJ/
Todos) e cards por perfil com entradas, saídas e saldo do mês; "Todos" soma sem contar
transferências em dobro. Lançamentos do WhatsApp aparecem no painel e vice-versa.
- Dado um usuário cadastrado pelo WhatsApp, quando entrar no painel (método da pergunta 1), então vê os mesmos lançamentos.
- Dado filtro "MEI", então só aparecem lançamentos do MEI.

**RF-018 Dedutíveis para IR (Should)** — Gastos de saúde e educação no perfil PF ficam marcados
como dedutíveis (automaticamente pela categoria/subcategoria, com possibilidade de desmarcar no
painel). Comando `ir` e relatório no painel: total por tipo no ano, lista de itens, e aviso
"informativo; confira limites e comprovantes com seu contador".
- Dado 3 gastos de saúde e 1 de educação em PF em 2027, então `ir` mostra os dois totais e a contagem.
- Dado um gasto de saúde no perfil PJ, então NÃO entra no relatório de IR da PF.

### Entrega 5 — Plano e trial (sem gateway)
**RF-019 Controle de trial e fundadores (Should)** — Painel admin lista usuários com status,
fim do trial, plano, preço travado e número de fundador; admin altera status manualmente.
- Dado o 100º fundador registrado, quando um 101º converter, então não recebe flag de fundador.
Cobrança automática, checkout e recibos: fora até o gateway ser decidido.

### Calendário alvo
| Quando | O quê |
|---|---|
| Dez/2026 | Entregas 1, 2 e 3 → beta com 10–20 pessoas |
| Jan/2027 | Lançamento (exige decisão de gateway ou cobrança manual — pergunta 5) |
| Fev–mar/2027 | Entrega 4 (foco IR) |
| Abr/2027 | Campanha "DAS em dia" (fim da janela do perdão) |
| Mai–jun/2027 | PJ pequena (Roadmap) |

## 6. FORA DO ESCOPO (MVP)
- Open Finance para clientes. O PR #10 (Pluggy + avisos) fica só para uso pessoal do dono, atrás de flag.
- Gateway, checkout, cobrança recorrente automática, nota fiscal, cupons.
- Orientação tributária, cálculo de imposto devido, emissão/geração de guia DAS, integração com PGMEI/Receita, declaração de IR.
- Mais de um perfil do mesmo tipo; contas/carteiras por perfil; orçamento, metas, dívidas e investimentos separados por perfil (seguem como hoje, sem perfil).
- Leitura de foto/comprovante/PDF pelo WhatsApp.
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
- **Performance:** confirmação de texto em até 5 s p95; áudio em até 15 s p95.
- **Disponibilidade:** falha no processamento não perde a mensagem silenciosamente: o usuário
  recebe aviso de erro ou a Meta reentrega.
- **Custos/limites:** monitorar mensalmente uso do Supabase grátis (banco, egress, MAU) e volume
  de mensagens/templates na Meta; alerta ao passar de 80% de qualquer limite.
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

## 10. Stack e restrições técnicas
- Decidido: Next.js + Supabase (plano grátis) + Vercel; WhatsApp Cloud API oficial; **adaptar**
  o banco atual (`profiles`, `transactions`) em vez de criar tabelas paralelas; cadastro pelo
  WhatsApp cria usuário no Supabase Auth.
- SQL segue as regras do `CLAUDE.md` do projeto (arquivo idempotente, rollback, rodado à mão pelo dono).
- Valor de `transactions.type` para transferência (novo tipo vs. par income/expense marcado): arquiteto-saas/banco-dados.
- Nome da tabela de perfis, fila/processamento assíncrono do webhook, provedor de IA e de transcrição: arquiteto-saas.
- O beta atual é por convite (`has_beta_access`); como isso convive com cadastro aberto pelo WhatsApp: pergunta 7.

## 11. Premissas
1. Cada usuário tem no máximo 1 perfil de cada tipo (até 3 no total).
2. Faturamento do MEI = soma das entradas do perfil MEI no ano civil, sem transferências.
3. Funcionalidades atuais do painel (5 estágios, metas, dívidas etc.) continuam como estão, ligadas ao usuário (na prática, à PF), sem trabalho novo.
4. Datas e "mês" usam o fuso America/Sao_Paulo.
5. Categoria provisória de lançamentos via WhatsApp: "Variáveis" (saída) e "Renda Extra" (entrada), até a pergunta 6 ser respondida.
6. A cota grátis de respostas da Meta informada pelo dono será conferida na tabela de preços vigente antes do lançamento.

## 12. Perguntas em aberto ([PENDENTE] para o dono)
1. ~~**Cadastro e e-mail:**~~ DECIDIDO 15/12: link mágico no e-mail (o do convite). — como o usuário do WhatsApp entra depois no painel? (a) pedir e-mail no WhatsApp e mandar link mágico; (b) login por número com código enviado pelo próprio WhatsApp; (c) e-mail só quando ele quiser usar o painel.
2. **Áudio:** entra já no beta de dezembro ou depois? Provedor de transcrição: (a) OpenAI Whisper/gpt-4o-transcribe; (b) Google; (c) decidir pelo menor custo — teto de custo por usuário/mês?
3. ~~**Usuários atuais do beta:**~~ DECIDIDO 15/12: lançamentos viram PF; ligam o número mandando o código de convite e clicando no link mágico do e-mail. — os lançamentos existentes viram todos perfil PF? E eles ligam o número de WhatsApp como (a) pelo painel, (b) mandando mensagem e confirmando o e-mail?
4. **DAS:** em que dia enviar o lembrete (sugestão: dia 15, vencimento dia 20)? Perguntar a atividade do MEI (serviço/comércio/ambos) ao criar o perfil, para o valor do DAS?
5. **Fim do trial sem gateway:** (a) beta inteiro grátis até o gateway existir; (b) bloquear lançamentos e cobrar via Pix manual; (c) decidir o gateway antes de jan/2027.
6. **Categorias e transferência:** usar as categorias atuais ou criar categorias por perfil (ex.: MEI "Serviços prestados", "Impostos")? Sintaxe preferida para transferência: "transferi 1000 pj pf" ou "tirei 1000 do pj"?
7. ~~**Acesso:**~~ DECIDIDO 15/12: só com convite (reaproveita `beta_invites`). — cadastro pelo WhatsApp fica aberto a qualquer número ou exige código de convite enquanto for beta (10–20 pessoas)?

## 13. Roadmap pós-MVP
- Gateway e cobrança recorrente; página de assinatura e cancelamento.
- Leitura de comprovante/foto pelo WhatsApp.
- PJ pequena (mai–jun/2027): categorias próprias, pró-labore, mais de um PJ.
- Teto proporcional e projeção de faturamento até dezembro.
- Acesso do contador (somente leitura) e programa de parceiros.
- Relatório mensal automático por template.

## 14. Histórico de mudanças
| Versão | Data | Mudança |
|---|---|---|
| 1.0 | 2026-12-14 | Criação. Nova direção: assistente no WhatsApp com perfis PF/MEI/PJ e alertas de 2027. RF-001 a RF-019. |
| 1.2 | 2026-12-15 | Auditoria de segurança: cadastro novo também exige o link no e-mail (ter o código não basta). Retenção LGPD: cadastros abandonados apagados em 48h, ids de mensagem em 7 dias, dados do número apagados com a conta. |
| 1.1 | 2026-12-15 | Dono decidiu perguntas 1, 3 e 7: link mágico por e-mail, beta vira PF, cadastro só com convite. Aprovado para a Entrega 1. |
