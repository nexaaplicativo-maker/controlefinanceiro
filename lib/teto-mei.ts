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
 *  - PRD v1.7: teto proporcional no ano da abertura (calculado no banco,
 *    `_teto_mei`/`teto_mei_detalhe`); alerta de 120% só ACIMA de teto × 1,20;
 *    100% continua em ≥ teto; ressalva quando o teto é previsão (LC 238/2026).
 *
 * Informativo: não é orientação tributária.
 */
import { formatMoney } from './format';

export const AVISO_CONTADOR = 'Isto não é orientação tributária; fale com seu contador.';

export type NivelTeto = 'ok' | 'atencao' | 'estourou' | 'excesso';

/** Níveis de alerta gravados em `alertas_teto` (RF-015). */
export type NivelAlerta = 80 | 100 | 120;

/** Converte o nível vindo do banco; desconhecido cai no 80 (o mais brando). */
export function nivelAlerta(v: unknown): NivelAlerta {
  const n = Number(v);
  return n === 120 ? 120 : n === 100 ? 100 : 80;
}

/** Retorno de `teto_mei_detalhe` (RF-014, PRD v1.7). */
export interface TetoDetalhe {
  /** Teto efetivo; `null` sem valor cadastrado ou abertura depois do ano. */
  teto: number | null;
  teto_anual: number | null;
  proporcional: boolean;
  meses: number | null;
  /** O valor ainda depende da lei orçamentária (config_oficial.previsao). */
  previsao: boolean;
  /** Folga do excesso (0,20); `null` = sem nível 120 cadastrado. */
  tolerancia: number | null;
  /** AAAA-MM-DD ou null. */
  data_abertura: string | null;
}

export const RESSALVA_PREVISAO = 'Valor previsto na LC 238/2026, sujeito à lei orçamentária.';
export const DICA_SEM_DATA = 'Se o seu MEI abriu este ano, informe a data de abertura para usar o teto proporcional.';
/** No bot a data ainda só pode ser informada no painel (RF-032 parcial, PRD v1.7). */
export const DICA_SEM_DATA_BOT = 'Se o seu MEI abriu este ano, informe a data de abertura no painel do Nexa para usar o teto proporcional.';
export const DICA_CNPJ_ANTIGO = 'Se o CNPJ já existia antes de virar MEI, informe a data do CNPJ.';

/** "08/2026" a partir de "2026-08-15". */
export function mesAnoAbertura(data: string): string {
  return `${data.slice(5, 7)}/${data.slice(0, 4)}`;
}

/** Abertura num ano posterior ao consultado: o teto não é calculado. */
export function aberturaDepoisDoAno(data: string | null | undefined, ano: number): boolean {
  return !!data && Number(String(data).slice(0, 4)) > ano;
}

/**
 * Valida a data digitada no painel (AAAA-MM-DD); `hoje` em São Paulo.
 * Devolve a mensagem de erro, ou null quando a data serve.
 */
export function validarDataAbertura(data: string, hoje: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(data ?? ''))) return 'Informe uma data válida.';
  const d = new Date(`${data}T12:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== data) return 'Informe uma data válida.';
  if (data < '1900-01-01') return 'Informe uma data válida.';
  if (data > hoje) return 'A data de abertura não pode ser no futuro.';
  return null;
}

/** Frases que acompanham o teto: proporcional, falta de data, previsão, data posterior. */
export function notasTeto(det: TetoDetalhe | null | undefined, ano: number, canal: 'painel' | 'bot' = 'painel'): string[] {
  if (!det) return [];
  const notas: string[] = [];
  if (aberturaDepoisDoAno(det.data_abertura, ano)) {
    notas.push(`A data de abertura informada é depois de ${ano}; confira a data.`);
    return notas;
  }
  if (det.proporcional && det.data_abertura) {
    notas.push(`Teto proporcional: MEI aberto em ${mesAnoAbertura(det.data_abertura)}.`);
  }
  if (!det.data_abertura) notas.push(canal === 'bot' ? DICA_SEM_DATA_BOT : DICA_SEM_DATA);
  if (det.previsao && det.teto != null) notas.push(RESSALVA_PREVISAO);
  return notas;
}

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

/**
 * total > teto × (1 + tol), em inteiros (centavos × pontos-base), como o banco
 * faz em numeric: arredondar o limite para centavos erraria por 1 centavo
 * (ex.: teto 82.500,03 → limite 99.000,036; 99.000,04 já passou).
 */
function passouDaTolerancia(total: number, teto: number, tol: number): boolean {
  const totalC = Math.round(total * 100);
  const tetoC = Math.round(teto * 100);
  const tolBp = Math.round(tol * 10000);
  return totalC * 10000 > tetoC * (10000 + tolBp);
}

/**
 * Resume o faturamento contra o teto. `null` sem teto cadastrado para o ano.
 * `tolerancia` (0,20 da config_oficial) liga o nível 'excesso': ACIMA de
 * teto × (1 + tolerância); exatamente 120% ainda é 'estourou'.
 */
export function resumirTeto(f: FaturamentoMei | null | undefined, tolerancia?: number | null): ResumoTeto | null {
  const teto = num(f?.teto);
  if (!f || teto === 0) return null;
  const aReceber = num(f.a_receber);
  const total = Math.round((num(f.recebido) + aReceber) * 100) / 100;
  const razao = total / teto;
  const tolN = Number(tolerancia);
  const tol = tolerancia != null && Number.isFinite(tolN) && tolN > 0 ? tolN : null;
  return {
    total,
    aReceber,
    teto,
    percentual: Math.floor(razao * 100),
    falta: Math.max(0, Math.round((teto - total) * 100) / 100),
    excesso: Math.max(0, Math.round((total - teto) * 100) / 100),
    nivel: tol != null && passouDaTolerancia(total, teto, tol) ? 'excesso'
      : razao >= 1 ? 'estourou' : razao >= 0.8 ? 'atencao' : 'ok',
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

/** Texto do alerta de 80%, 100% ou 120% (RF-015, textos do PRD v1.7). */
export function textoAlertaTeto(nivel: NivelAlerta, ano: number, faturamento: number, teto: number, mostrarValores = true): string {
  // "Ocultar valores" do painel também vale para o alerta.
  const reais = (v: number) => formatMoney(v, mostrarValores).replace(/\u00a0/g, ' ');
  if (nivel === 120) {
    return `Seu faturamento (${reais(faturamento)}) passou de 120% do limite de ${ano}. Nessa situação, a saída do MEI pode valer desde o início do ano (ou desde a abertura) e há impostos a recalcular. Procure seu contador logo. Isto não é orientação tributária.`;
  }
  const corpo = nivel === 100
    ? `Seu MEI chegou a ${reais(faturamento)}, o limite de ${reais(teto)} de ${ano}. Se passar do limite, a lei pede que você comunique a saída do MEI até o fim do mês seguinte e pague a diferença sobre o que passou.`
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
