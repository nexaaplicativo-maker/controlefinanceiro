/**
 * Categorias dos perfis de empresa (MEI e PJ) — RF-026.
 *
 * Lista PROVISÓRIA (premissa 7 do PRD): pode mudar depois. A categoria é
 * gravada como texto no lançamento, então trocar esta lista não altera nada
 * que já foi salvo — o lançamento antigo continua com o nome antigo.
 */

export type TipoLancamento = 'expense' | 'income';

export const CATEGORIAS_EMPRESA_ENTRADA = [
  'Vendas',
  'Serviços prestados',
  'Outras entradas',
] as const;

export const CATEGORIAS_EMPRESA_SAIDA = [
  'Impostos e DAS',
  'Fornecedores e mercadorias',
  'Aluguel e contas do negócio',
  'Ferramentas e software',
  'Marketing',
  'Transporte',
  'Tarifas bancárias',
  'Outras despesas',
] as const;

/** Categorias fixas do perfil Pessoal (as customizadas vêm do banco). */
export const CATEGORIAS_PESSOAL_SAIDA = ['Variáveis', 'Contas Fixas', 'Cartões', 'Investimentos'] as const;
export const CATEGORIAS_PESSOAL_ENTRADA = ['Salário', 'Investimentos', 'Outros'] as const;

/** Rótulo exibido quando difere do valor gravado. */
export const ROTULO_CATEGORIA: Record<string, string> = {
  'Cartões': 'Cartões de Crédito',
};

export function rotuloCategoria(nome: string): string {
  return ROTULO_CATEGORIA[nome] ?? nome;
}

/** Categorias fixas oferecidas no formulário para o tipo e o modo do perfil. */
export function categoriasFixas(tipo: TipoLancamento, empresa: boolean): readonly string[] {
  if (empresa) return tipo === 'expense' ? CATEGORIAS_EMPRESA_SAIDA : CATEGORIAS_EMPRESA_ENTRADA;
  return tipo === 'expense' ? CATEGORIAS_PESSOAL_SAIDA : CATEGORIAS_PESSOAL_ENTRADA;
}

/** Categoria que vem marcada ao abrir o formulário ou trocar entre entrada e saída. */
export function categoriaPadrao(tipo: TipoLancamento, empresa: boolean): string {
  if (empresa) return tipo === 'expense' ? 'Outras despesas' : 'Vendas';
  return tipo === 'expense' ? 'Variáveis' : 'Salário';
}

/**
 * Lista final do seletor. No Pessoal, as fixas mais as customizadas do tipo.
 * Na empresa, só as de empresa: as customizadas são do Pessoal.
 * `atual` entra no fim se não estiver na lista — na edição, um lançamento com
 * categoria antiga ou de outro modo continua mostrando o que tem gravado.
 */
export function opcoesDeCategoria(
  tipo: TipoLancamento,
  empresa: boolean,
  customizadas: readonly { name: string; type: string }[] = [],
  atual?: string,
): string[] {
  const lista = [...categoriasFixas(tipo, empresa)];
  if (!empresa) {
    for (const c of customizadas) {
      if (c.type === tipo && !lista.includes(c.name)) lista.push(c.name);
    }
  }
  if (atual && !lista.includes(atual)) lista.push(atual);
  return lista;
}
