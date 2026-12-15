/**
 * Plano e trial (RF-003). Só regras; o registro é criado pelo banco no
 * cadastro e alterado apenas pelo servidor (cliente não edita o plano).
 */
export const TRIAL_DIAS = 7;

/** Preço de lançamento (R$ 24,90/mês), travado na assinatura de quem entra agora. */
export const PRECO_LANCAMENTO_CENTAVOS = 2490;

/** Fim do trial a partir da data de início (AAAA-MM-DD, calendário de SP). */
export function fimDoTrial(inicio: string, dias = TRIAL_DIAS): string {
  const [a, m, d] = inicio.split('-').map(Number);
  // Meio-dia UTC: somar dias nunca cruza a virada por causa de fuso.
  const t = new Date(Date.UTC(a, m - 1, d, 12));
  t.setUTCDate(t.getUTCDate() + dias);
  return t.toISOString().slice(0, 10);
}
