/**
 * Perfis PF/MEI/PJ (RF-001). Não confundir com a tabela `profiles` (o
 * usuário) nem com o perfil financeiro de 5 estágios.
 */
import type { TipoPerfil } from './whatsapp-lancamento';

export interface PerfilLike {
  id: string;
  tipo: TipoPerfil;
  is_padrao: boolean;
}

export type PerfilResolvido =
  | { ok: true; perfil: PerfilLike }
  /** O usuário escreveu um prefixo de perfil que ainda não tem. */
  | { ok: false; faltando: TipoPerfil };

/**
 * Sem prefixo → perfil padrão. Com prefixo → o perfil daquele tipo. Se o
 * usuário não tiver perfil nenhum (não deveria acontecer: o banco cria o PF
 * junto com a conta), trata como faltando PF.
 */
export function resolvePerfil(prefixo: TipoPerfil | null, perfis: PerfilLike[]): PerfilResolvido {
  if (prefixo) {
    const p = perfis.find((x) => x.tipo === prefixo);
    return p ? { ok: true, perfil: p } : { ok: false, faltando: prefixo };
  }
  const padrao = perfis.find((x) => x.is_padrao) || perfis.find((x) => x.tipo === 'pf');
  return padrao ? { ok: true, perfil: padrao } : { ok: false, faltando: 'pf' };
}
