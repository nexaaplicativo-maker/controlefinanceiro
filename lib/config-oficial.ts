/**
 * Valores oficiais com vigência (RF-013), lidos da tabela `config_oficial`.
 *
 * O código nunca guarda esses números: teto do MEI, salário mínimo e as partes
 * do DAS vêm da tabela, que muda sem deploy. Aqui ficam só as regras de escolha.
 */

export interface LinhaConfig {
  chave: string;
  valor: number | string;
  /** `AAAA-MM-DD`. */
  vigencia_inicio: string;
  /** `AAAA-MM-DD` ou `null` (vale até nova linha). */
  vigencia_fim: string | null;
  /** `true` enquanto o valor é previsão, sem fonte oficial publicada. */
  previsao?: boolean | null;
  fonte?: string | null;
}

export interface ValorVigente {
  valor: number;
  previsao: boolean;
}

/**
 * Valor de `chave` que vale em `data` (`AAAA-MM-DD`). Com mais de uma linha
 * válida, vence a de início mais recente. `null` se nenhuma vale na data.
 */
export function valorVigente(linhas: LinhaConfig[], chave: string, data: string): ValorVigente | null {
  let melhor: LinhaConfig | null = null;
  for (const l of linhas) {
    if (l.chave !== chave) continue;
    if (l.vigencia_inicio > data) continue;
    if (l.vigencia_fim && l.vigencia_fim < data) continue;
    if (!melhor || l.vigencia_inicio > melhor.vigencia_inicio) melhor = l;
  }
  if (!melhor) return null;
  const valor = Number(melhor.valor);
  if (!Number.isFinite(valor)) return null;
  return { valor, previsao: melhor.previsao === true };
}

export type AtividadeMei = 'servico' | 'comercio' | 'ambos' | 'nao_sei';

export const ROTULO_ATIVIDADE: Record<AtividadeMei, string> = {
  servico: 'Serviço',
  comercio: 'Comércio ou indústria',
  ambos: 'Comércio e serviço',
  nao_sei: 'Não sei',
};

export interface DasSugerido {
  valor: number;
  /** "Não sei" ou atividade vazia: sugere o de "ambos" e pede para conferir. */
  conferir: boolean;
  previsao: boolean;
}

/**
 * Valor sugerido do DAS-MEI da competência (`AAAA-MM-01`): INSS (percentual do
 * salário mínimo vigente) + ICMS (comércio) + ISS (serviço). `null` quando
 * falta algum valor na tabela: aí o campo fica vazio para a pessoa digitar.
 */
export function valorDasSugerido(
  atividade: AtividadeMei | null | undefined,
  competencia: string,
  linhas: LinhaConfig[],
): DasSugerido | null {
  const sm = valorVigente(linhas, 'salario_minimo', competencia);
  const pct = valorVigente(linhas, 'das_inss_pct', competencia);
  const icms = valorVigente(linhas, 'das_icms', competencia);
  const iss = valorVigente(linhas, 'das_iss', competencia);
  if (!sm || !pct || !icms || !iss) return null;

  const conferir = !atividade || atividade === 'nao_sei';
  const efetiva = conferir ? 'ambos' : atividade;
  let valor = sm.valor * pct.valor;
  if (efetiva === 'comercio' || efetiva === 'ambos') valor += icms.valor;
  if (efetiva === 'servico' || efetiva === 'ambos') valor += iss.valor;
  return {
    valor: Math.round(valor * 100) / 100,
    conferir,
    previsao: sm.previsao || pct.previsao || icms.previsao || iss.previsao,
  };
}

/** Feriados bancários nacionais (`feriado_bancario`), como `AAAA-MM-DD`. */
export function feriadosBancarios(linhas: LinhaConfig[]): string[] {
  return linhas.filter((l) => l.chave === 'feriado_bancario').map((l) => l.vigencia_inicio);
}
