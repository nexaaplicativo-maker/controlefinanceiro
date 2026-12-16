/**
 * Tamanho do valor grande do card "Quanto sobra".
 *
 * O card tem 232px por dentro em telas de 320px e corta o que passa
 * (`overflow-hidden`). Em 40px, "R$ 11.954,00" cabe; "R$ 100.000,00" e
 * "-R$ 100.000,00" perdiam os centavos sem aviso. O tamanho desce conforme o
 * número de caracteres do valor já formatado.
 */
export function classeDoValorGrande(textoFormatado: string): string {
  const n = textoFormatado.replace(/\s/g, '').length;
  if (n <= 11) return 'text-[40px]'; // até "R$99.999,99"
  if (n <= 13) return 'text-[34px]'; // até "-R$999.999,99"
  return 'text-[28px]'; // milhões
}
