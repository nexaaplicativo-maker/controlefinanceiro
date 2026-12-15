import { rotuloPerfil, type PerfilPainel } from './perfil-ativo';

/**
 * Montagem do CSV de lançamentos — puro, sem banco, para ser testado.
 * A coluna "Perfil" (Entrega 1B) separa Pessoal, MEI e Empresa (PJ) na
 * planilha; sem ela, quem tem mais de um perfil receberia tudo misturado.
 */

export interface LinhaTxCsv {
  date?: string | null;
  title?: string | null;
  category?: string | null;
  type?: string | null;
  amount?: number | string | null;
  is_paid?: boolean | null;
  installment_info?: string | null;
  perfil_id?: string | null;
}

export const CABECALHO_CSV = ['Data', 'Descrição', 'Categoria', 'Tipo', 'Valor', 'Pago', 'Parcela', 'Perfil'];

/** Campo com ; " ou quebra de linha precisa de aspas, e aspas internas dobram.
 *  Campo que começa com = + - @ (ou tab/CR) ganha um apóstrofo: sem isso o
 *  Excel executa a descrição de um lançamento como fórmula. Valores nunca são
 *  negativos (o sinal vem do Tipo), então números não são afetados. */
export function escaparCsv(valor: string): string {
  let v = String(valor ?? '');
  if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`;
  return /[;"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function montarCsvLancamentos(
  txs: readonly LinhaTxCsv[],
  perfis: readonly Pick<PerfilPainel, 'id' | 'tipo' | 'nome'>[],
): string {
  const nomePorId = new Map(perfis.map((p) => [p.id, rotuloPerfil(p)]));

  const linhas = txs.map((t) => [
    t.date ?? '',
    t.title ?? '',
    t.category ?? '',
    t.type === 'income' ? 'Receita' : 'Despesa',
    // Vírgula decimal: o Excel em pt-BR não entende ponto.
    String(t.amount ?? 0).replace('.', ','),
    t.is_paid === false ? 'Não' : 'Sim',
    t.installment_info ?? '',
    // Perfil não encontrado (ex.: a consulta de perfis falhou) fica em
    // branco em vez de derrubar a exportação.
    (t.perfil_id && nomePorId.get(t.perfil_id)) || '',
  ]);

  return [CABECALHO_CSV, ...linhas]
    .map((linha) => linha.map(escaparCsv).join(';'))
    .join('\r\n');
}
