/**
 * Barra de baixo (BottomNav) fora da Visão Geral.
 *
 * Quem abre Cartões, Gráficos e Ajustes é o `app/page.tsx`, pelo evento
 * `openModal`. Em `/casais` e `/admin` ninguém escuta esse evento, e os botões
 * não faziam nada. Agora eles voltam para a Visão Geral com `?abrir=<tela>`,
 * e a página abre a tela pedida assim que termina de carregar.
 */

/** Telas que a barra de baixo pode pedir pela URL. */
const TELAS_DA_BARRA = new Set(['cartoes', 'relatorios', 'config']);

/** Para onde a barra leva quando não está na Visão Geral. */
export function destinoDaBarra(nome: string): string {
  return TELAS_DA_BARRA.has(nome) ? `/?abrir=${nome}` : '/';
}

/** Lê `?abrir=` da URL. Devolve só nomes conhecidos; qualquer outro valor é ignorado. */
export function lerPedidoDeAbertura(search: string): string | null {
  const nome = new URLSearchParams(search).get('abrir');
  return nome && TELAS_DA_BARRA.has(nome) ? nome : null;
}
