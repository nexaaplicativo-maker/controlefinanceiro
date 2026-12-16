/**
 * Perfil ativo no painel (Entrega 1B, RF-020 a RF-026).
 *
 * Regras puras: quem lê e grava a escolha é `app/page.tsx`. O painel já baixa
 * a janela inteira de lançamentos do usuário, então trocar de perfil só
 * filtra em memória, sem consulta nova.
 *
 * "Perfil" aqui é PF/MEI/PJ (tabela `perfis`), não a conta (`profiles`) nem o
 * perfil financeiro de 5 estágios.
 */
import type { TipoPerfil } from './whatsapp-lancamento';
import type { AtividadeMei } from './config-oficial';

export interface PerfilPainel {
  id: string;
  tipo: TipoPerfil;
  is_padrao: boolean;
  nome?: string | null;
  /** Só MEI (RF-016): define o valor sugerido do DAS. */
  atividade_mei?: AtividadeMei | null;
}

/** Id de um perfil, ou 'todos' para a visão consolidada (só consulta). */
export type PerfilAtivo = string;
export const TODOS = 'todos';

const ORDEM: Record<TipoPerfil, number> = { pf: 0, mei: 1, pj: 2 };

export function ordenarPerfis<T extends Pick<PerfilPainel, 'tipo'>>(perfis: T[]): T[] {
  return [...perfis].sort((a, b) => ORDEM[a.tipo] - ORDEM[b.tipo]);
}

/** Rótulo fixo do tipo, decidido pelo dono: PF = "Pessoal (CPF)", PJ = "Empresa (PJ)". */
export function rotuloTipo(tipo: TipoPerfil): string {
  if (tipo === 'pf') return 'Pessoal (CPF)';
  if (tipo === 'mei') return 'MEI';
  return 'Empresa (PJ)';
}

/** Rótulo curto para o seletor: o nome dado ao perfil, ou o rótulo do tipo. */
export function rotuloPerfil(p: Pick<PerfilPainel, 'tipo' | 'nome'>): string {
  if (p.tipo === 'pf') return 'Pessoal';
  const nome = (p.nome || '').trim();
  return nome || rotuloTipo(p.tipo);
}

export function perfilPF<T extends Pick<PerfilPainel, 'tipo' | 'is_padrao'>>(perfis: T[]): T | undefined {
  return perfis.find((p) => p.tipo === 'pf') || perfis.find((p) => p.is_padrao);
}

/**
 * Qual perfil abrir depois do login.
 * - Só um perfil: entra nele direto (`escolher: false`).
 * - 2+ perfis e escolha salva válida: entra nela.
 * - 2+ perfis sem escolha válida (nunca escolheu, ou o perfil sumiu): mostra a
 *   tela "Em qual perfil você quer entrar?" (`escolher: true`).
 * A escolha salva vem da conta; um id que não está na lista do usuário (a RLS
 * só devolve os dele) é tratado como "sem escolha".
 */
export function resolverPerfilAtivo(
  perfis: PerfilPainel[],
  salvo: string | null | undefined,
): { ativo: PerfilAtivo | null; escolher: boolean } {
  if (perfis.length === 0) return { ativo: null, escolher: false };
  if (perfis.length === 1) return { ativo: perfis[0].id, escolher: false };
  if (salvo === TODOS) return { ativo: TODOS, escolher: false };
  if (salvo && perfis.some((p) => p.id === salvo)) return { ativo: salvo, escolher: false };
  return { ativo: null, escolher: true };
}

/**
 * Lançamentos do perfil ativo. "Tudo junto" e `null` (perfis ainda não
 * carregados, ou conta antiga sem perfil) não filtram.
 * Lançamento sem `perfil_id` (não deveria existir: o banco obriga) conta no PF.
 */
export function filtrarPorPerfil<T extends { perfil_id?: string | null }>(
  txs: T[],
  ativo: PerfilAtivo | null,
  idPF?: string,
): T[] {
  if (!ativo || ativo === TODOS) return txs;
  return txs.filter((t) => (t.perfil_id || idPF) === ativo);
}

export function tiposQueFaltam(perfis: Pick<PerfilPainel, 'tipo'>[]): TipoPerfil[] {
  const tem = new Set(perfis.map((p) => p.tipo));
  return (['mei', 'pj'] as TipoPerfil[]).filter((t) => !tem.has(t));
}

export type ModoPainel = 'pessoal' | 'empresa' | 'todos';

export function modoDoPerfil(ativo: PerfilAtivo | null, perfis: PerfilPainel[]): ModoPainel {
  if (ativo === TODOS) return 'todos';
  const p = perfis.find((x) => x.id === ativo);
  if (!p || p.tipo === 'pf') return 'pessoal';
  return 'empresa';
}

/**
 * O que aparece em cada modo (RF-024). O Pessoal continua exatamente como era.
 * Empresa: lançamentos, resumo, gráficos/relatórios, raio-x e calendário.
 * Metas, dívidas, investimentos, cartões, jornada e perfil financeiro são só
 * do Pessoal. "Tudo junto" é só consulta: sem lançar (RF-022).
 */
export interface Recursos {
  lancar: boolean;
  jornada: boolean;
  quantoSobra: boolean;
  organizacao: boolean;
  ferramentasPessoais: boolean;
  cartoes: boolean;
  relatorios: boolean;
  resumoEmpresa: boolean;
  resumoConsolidado: boolean;
}

export function recursosDoModo(modo: ModoPainel): Recursos {
  const pessoal = modo === 'pessoal';
  return {
    lancar: modo !== 'todos',
    jornada: pessoal,
    quantoSobra: pessoal,
    organizacao: pessoal,
    ferramentasPessoais: pessoal,
    cartoes: pessoal,
    relatorios: true,
    resumoEmpresa: modo === 'empresa',
    resumoConsolidado: modo === 'todos',
  };
}

/** Modais do BottomNav/menu que só existem no Pessoal. "config" (Ajustes da conta) vale em todos. */
const MODAIS_SO_PESSOAL = new Set(['poupar', 'cartoes', 'casais']);

export function modalPermitido(nome: string, modo: ModoPainel): boolean {
  if (modo === 'pessoal') return true;
  if (nome === 'manual' || nome === 'camera') return modo === 'empresa';
  return !MODAIS_SO_PESSOAL.has(nome);
}

export interface ResumoPerfil {
  entradas: number;
  saidas: number;
  /** Saldo das transferências entre perfis (RF-012): + recebeu, − enviou. */
  transferencias: number;
  /** entradas − saídas + transferências. */
  resultado: number;
}

type TxResumo = { amount: number | string; type: string; transferencia_id?: string | null };

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Entradas, saídas e resultado de uma lista de lançamentos. As pernas de uma
 * transferência entre perfis (RF-012) ficam fora de entradas e saídas, numa
 * linha própria; no total de todos os perfis elas se anulam.
 */
export function resumir(txs: TxResumo[]): ResumoPerfil {
  let entradas = 0;
  let saidas = 0;
  let transferencias = 0;
  for (const t of txs) {
    const v = Math.abs(Number(t.amount) || 0);
    if (t.transferencia_id) {
      if (t.type === 'income') transferencias += v;
      else if (t.type === 'expense') transferencias -= v;
    } else if (t.type === 'income') entradas += v;
    else if (t.type === 'expense') saidas += v;
  }
  entradas = r2(entradas);
  saidas = r2(saidas);
  transferencias = r2(transferencias);
  return { entradas, saidas, transferencias, resultado: r2(entradas - saidas + transferencias) };
}

/** Resumo de cada perfil + o total, para o "Tudo junto" (RF-022). */
export function resumoPorPerfil<T extends TxResumo & { perfil_id?: string | null }>(
  txs: T[],
  perfis: PerfilPainel[],
): { porPerfil: (ResumoPerfil & { perfil: PerfilPainel })[]; total: ResumoPerfil } {
  const pf = perfilPF(perfis);
  const porPerfil = ordenarPerfis(perfis).map((perfil) => ({
    perfil,
    ...resumir(txs.filter((t) => (t.perfil_id || pf?.id) === perfil.id)),
  }));
  return { porPerfil, total: resumir(txs) };
}

/** Nome digitado ao criar MEI/PJ: opcional, até 60 caracteres. */
export function nomePerfilValido(texto: string | null | undefined): string | null | false {
  const n = (texto || '').trim().replace(/\s+/g, ' ');
  if (!n) return null;
  if (n.length > 60) return false;
  return n;
}

/**
 * Lançamentos que entram em somas (relatórios) conforme o modo do painel.
 * No Pessoal, a transferência recebida do MEI/PJ (pró-labore) é renda e a
 * enviada é saída, de verdade para a pessoa (decisão de 16/12/2026). Na
 * empresa e no "Tudo junto", as pernas não são faturamento nem gasto (RF-012).
 */
export function lancamentosParaSomar<T extends { transferencia_id?: string | null }>(txs: T[], modo: ModoPainel): T[] {
  return modo === 'pessoal' ? txs : txs.filter((t) => !t.transferencia_id);
}
