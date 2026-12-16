import { nomeValido } from './whatsapp-cadastro';

/**
 * Nome da pessoa, guardado na própria conta de login (`user_metadata.full_name`),
 * e não numa coluna de `profiles`.
 *
 * Três caminhos já gravam ou passam a gravar esse campo: o cadastro pelo
 * WhatsApp (`lib/whatsapp-bot.ts`), o login com Google (que o preenche sozinho)
 * e o cadastro por e-mail e os Ajustes do painel (desde 16/12/2026). Por isso
 * não foi preciso SQL.
 */
export function nomeDaConta(meta: Record<string, unknown> | null | undefined): string | null {
  for (const chave of ['full_name', 'name']) {
    const valor = meta?.[chave];
    if (typeof valor === 'string') {
      const nome = nomeValido(valor);
      if (nome) return nome;
    }
  }
  return null;
}

/** Mensagem do campo "Seu nome", ou `null` se o texto pode ser salvo. */
export function erroDoNome(texto: string): string | null {
  const t = texto.trim();
  if (!t) return 'Digite seu nome.';
  if (t.length < 2) return 'O nome precisa de pelo menos 2 letras.';
  if (t.replace(/\s+/g, ' ').length > 60) return 'Use até 60 caracteres.';
  if (!nomeValido(t)) return 'Use só letras, espaços, hífen ou apóstrofo.';
  return null;
}
