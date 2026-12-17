/**
 * Termômetro do teto do MEI (RF-014) e textos dos alertas de 80% e 100% (RF-015).
 *
 * O FATURAMENTO VEM DO BANCO (`faturamento_mei`), nunca da lista do navegador:
 * só assim o painel e o bot enxergam o mesmo número. Aqui ficam só as contas
 * e os textos, puros e testáveis.
 *
 * Decisões do dono (17/12/2026):
 *  - conta TODA entrada do MEI no ano, recebida ou não (o "a receber" aparece
 *    separado); transferências entre perfis não contam;
 *  - cada alerta sai uma vez por ano; se pular direto de < 80% para ≥ 100%,
 *    avisa só o de 100%;
 *  - teto anual cheio (o proporcional pela data de abertura fica para depois).
 *
 * Informativo: não é orientação tributária.
 */
import { formatMoney } from './format';

export const AVISO_CONTADOR = 'Isto não é orientação tributária; fale com seu contador.';

export type NivelTeto = 'ok' | 'atencao' | 'estourou';

export interface FaturamentoMei {
  recebido: number;
  a_receber: number;
  /** Teto vigente no ano; `null` quando a `config_oficial` não tem o ano. */
  teto: number | null;
}

export interface ResumoTeto {
  total: number;
  aReceber: number;
  teto: number;
  /** 0–∞, arredondado para inteiro (pode passar de 100). */
  percentual: number;
  /** Quanto falta até o teto; 0 quando já passou. */
  falta: number;
  /** Quanto passou do teto; 0 quando não passou. */
  excesso: number;
  nivel: NivelTeto;
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** Resume o faturamento contra o teto. `null` sem teto cadastrado para o ano. */
export function resumirTeto(f: FaturamentoMei | null | undefined): ResumoTeto | null {
  const teto = num(f?.teto);
  if (!f || teto === 0) return null;
  const aReceber = num(f.a_receber);
  const total = Math.round((num(f.recebido) + aReceber) * 100) / 100;
  const razao = total / teto;
  return {
    total,
    aReceber,
    teto,
    percentual: Math.floor(razao * 100),
    falta: Math.max(0, Math.round((teto - total) * 100) / 100),
    excesso: Math.max(0, Math.round((total - teto) * 100) / 100),
    nivel: razao >= 1 ? 'estourou' : razao >= 0.8 ? 'atencao' : 'ok',
  };
}

const reais = (v: number) => formatMoney(v).replace(/ /g, ' ');

/** Frase do RF-014: "Você faturou R$ X de R$ Y em 2027 (Z%). Faltam R$ W." */
export function textoTeto(ano: number, r: ResumoTeto): string {
  const base = `Você faturou ${reais(r.total)} de ${reais(r.teto)} em ${ano} (${r.percentual}%).`;
  const resto = r.excesso > 0
    ? ` Passou ${reais(r.excesso)} do teto.`
    : r.falta === 0
      ? ' Chegou ao teto.'
      : ` Faltam ${reais(r.falta)}.`;
  const receber = r.aReceber > 0 ? ` Inclui ${reais(r.aReceber)} ainda a receber.` : '';
  return base + resto + receber;
}

/** Texto do alerta de 80% ou 100% (RF-015), sempre com o aviso do contador. */
export function textoAlertaTeto(nivel: 80 | 100, ano: number, faturamento: number, teto: number, mostrarValores = true): string {
  // "Ocultar valores" do painel também vale para o alerta.
  const reais = (v: number) => formatMoney(v, mostrarValores).replace(/\u00a0/g, ' ');
  const corpo = nivel === 100
    ? `Seu MEI passou do teto de ${reais(teto)} em ${ano}: o faturamento chegou a ${reais(faturamento)}. Passar do limite pode tirar a empresa do MEI.`
    : `Seu MEI chegou a 80% do teto de ${reais(teto)} em ${ano}: o faturamento está em ${reais(faturamento)}. Faltam ${reais(Math.max(0, teto - faturamento))}.`;
  return `${corpo} ${AVISO_CONTADOR}`;
}

/** "teto", "meu teto", "teto do mei"… (sem acento, caixa ou pontuação). */
export function isComandoTeto(texto: string): boolean {
  const t = String(texto ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  return /^(qual (e )?)?(o )?(meu )?teto( do| da)?( meu)?( mei)?$/.test(t);
}

/** Resposta ao `teto` de quem não tem perfil MEI (RF-014). */
export const MSG_TETO_SEM_MEI =
  'O teto de faturamento é do MEI, e você ainda não tem esse perfil. Para criar, mande um lançamento começando com "mei", por exemplo: mei recebi 500 cliente.';
