import { supabase } from './supabase';
import { hojeEmSaoPaulo } from './data';
import { buscarTudo } from './consultas';
import { montarCsvLancamentos } from './export-csv';

/**
 * Exportação de dados — portabilidade da LGPD.
 *
 * A política de privacidade promete que o usuário pode levar os dados embora.
 * Promessa em política que o produto não cumpre é pior que não prometer.
 *
 * Dois formatos, porque servem a propósitos diferentes:
 *   JSON — tudo, inclusive perfil, dívidas e posições. É o que a LGPD pede.
 *   CSV  — só transações, para abrir em planilha. É o que a pessoa realmente
 *          usa quando quer conferir ou migrar.
 */

/** Tabelas exportadas. `profiles` é filtrada por `id`, as demais por `user_id`.
 *  `ordem` é a coluna de ordenação estável da paginação: `subscriptions` não
 *  tem `id` (uma linha por usuário). Ficam de fora `whatsapp_signups` e
 *  `whatsapp_inbound`: só o servidor lê, são apagadas em 48h e 7 dias, e o
 *  telefone vinculado já sai em `perfil` (profiles.whatsapp_phone). */
const TABELAS: readonly { tabela: string; ordem: string }[] = [
  { tabela: 'perfis', ordem: 'id' },
  { tabela: 'subscriptions', ordem: 'user_id' },
  ...[
    'transactions', 'wallets', 'categories', 'goals', 'budgets',
    'debts', 'debt_payments', 'investments',
    'couple_settings', 'couple_goals',
  ].map((tabela) => ({ tabela, ordem: 'id' })),
];

export interface ExportResult {
  filename: string;
  content: string;
  mime: string;
}

export async function exportAllDataAsJson(userId: string): Promise<ExportResult> {
  const dump: Record<string, unknown> = {
    exportadoEm: new Date().toISOString(),
    aviso: 'Export de dados pessoais do Nexa. Guarde com cuidado: contém suas informações financeiras.',
  };

  const { data: profile } = await supabase
    .from('profiles').select('*').eq('id', userId).maybeSingle();
  dump.perfil = profile ?? null;

  for (const { tabela, ordem } of TABELAS) {
    /* Paginado, e não uma consulta só.
       O PostgREST corta em 1.000 linhas sem avisar. Numa exportação que o
       arquivo chama de "seus dados", entregar as mil primeiras transações
       como se fossem todas é o pior tipo de falha: a pessoa só descobre
       quando precisar do que não veio — provavelmente num lugar onde não dá
       mais para voltar e pedir de novo.

       Uma tabela ausente (ex.: SQL de alguma fase não rodado) não pode
       derrubar a exportação inteira — a pessoa tem direito ao resto. */
    const { linhas, truncado, erro } = await buscarTudo<Record<string, unknown>>(
      async (de, ate) =>
        await supabase
          .from(tabela)
          .select('*')
          .eq('user_id', userId)
          .order(ordem, { ascending: true })
          .range(de, ate),
    );

    if (erro) { dump[tabela] = { erro: erro.message }; continue; }

    // Se nem o teto de 20 mil linhas bastou, isso vai DENTRO do arquivo:
    // quem abrir precisa saber que está incompleto.
    dump[tabela] = truncado
      ? { incompleto: true, aviso: `Exportadas as primeiras ${linhas.length} linhas. Peça o restante pelo suporte.`, linhas }
      : linhas;
  }

  return {
    filename: `nexa-meus-dados-${hojeEmSaoPaulo()}.json`,
    content: JSON.stringify(dump, null, 2),
    mime: 'application/json',
  };
}

export async function exportTransactionsAsCsv(userId: string): Promise<ExportResult> {
  /* Mesmo motivo do JSON: sem paginar, uma planilha de "todas as minhas
     transações" pararia calada na milésima linha. O desempate por `id`
     deixa a ordem total, senão duas linhas da mesma data podem trocar de
     lugar entre páginas e uma se perder na emenda. */
  const [{ linhas: data }, perfisRes] = await Promise.all([
    buscarTudo<Record<string, any>>(
      async (de, ate) =>
        await supabase
          .from('transactions')
          .select('date, title, category, type, amount, is_paid, installment_info, perfil_id, id')
          .eq('user_id', userId)
          .order('date', { ascending: false })
          .order('id', { ascending: false })
          .range(de, ate),
    ),
    // Só para dar nome à coluna "Perfil"; se falhar, ela sai em branco.
    supabase.from('perfis').select('id, tipo, nome').eq('user_id', userId),
  ]);

  const csv = montarCsvLancamentos(data ?? [], perfisRes.data ?? []);

  return {
    filename: `nexa-lancamentos-${hojeEmSaoPaulo()}.csv`,
    // BOM no início: sem ele o Excel abre acentuação quebrada.
    content: '﻿' + csv,
    mime: 'text/csv;charset=utf-8',
  };
}

/** Dispara o download no navegador. */
export function baixarArquivo({ filename, content, mime }: ExportResult) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Libera a memória do blob; sem isto ele fica preso até a aba fechar.
  URL.revokeObjectURL(url);
}
