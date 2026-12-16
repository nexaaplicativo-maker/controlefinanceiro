"use client";

import { Card } from "./ui/Surface";
import { Money } from "./ui/Money";
import { resumir, resumoPorPerfil, rotuloPerfil, type PerfilPainel } from "../lib/perfil-ativo";

interface Tx {
  perfil_id?: string | null;
  amount: number | string;
  type: string;
  transferencia_id?: string | null;
}

/**
 * Resumo do mês para a versão de empresa (RF-024) e para o "Tudo junto"
 * (RF-022). Entradas, saídas e resultado; no "Tudo junto", uma linha por
 * perfil e o total. Só consulta.
 */
export function ResumoPerfil({
  modo,
  transacoes,
  perfis,
  perfilAtivo,
  mes,
  showValues,
  onAbrirPerfil,
}: {
  modo: "empresa" | "todos";
  transacoes: Tx[];
  perfis: PerfilPainel[];
  perfilAtivo?: PerfilPainel;
  mes: string;
  showValues: boolean;
  onAbrirPerfil?: (id: string) => void;
}) {
  if (modo === "empresa") {
    const r = resumir(transacoes);
    return (
      <Card hero>
        <p className="text-sm text-ink-2">
          {perfilAtivo ? rotuloPerfil(perfilAtivo) : "Empresa"} · {mes}
        </p>
        <p className="mt-1 text-xs text-ink-3">
          {r.transferencias !== 0 ? "Resultado do mês (entradas − saídas ± transferências)" : "Resultado do mês (entradas − saídas)"}
        </p>
        <Money value={r.resultado} visible={showValues} className="mt-2 text-4xl font-semibold tracking-tight" tom={r.resultado < 0 ? "neg" : "ink"} />
        <div className="mt-5 grid grid-cols-2 gap-3">
          <div className="rounded-field bg-white/5 p-3">
            <p className="text-xs text-ink-3">Entradas</p>
            <Money value={r.entradas} visible={showValues} className="text-lg font-semibold" tom="pos" />
          </div>
          <div className="rounded-field bg-white/5 p-3">
            <p className="text-xs text-ink-3">Saídas</p>
            <Money value={r.saidas} visible={showValues} className="text-lg font-semibold" tom="neg" />
          </div>
        </div>
        {/* Transferências entre perfis (RF-012) não são faturamento nem gasto. */}
        {r.transferencias !== 0 && (
          <div className="mt-3 flex items-center justify-between rounded-field bg-white/5 p-3">
            <p className="text-xs text-ink-3">Transferências entre perfis</p>
            <Money value={Math.abs(r.transferencias)} visible={showValues} className="text-sm font-semibold" tom="muted" sinal={r.transferencias > 0 ? "entrada" : "saida"} />
          </div>
        )}
        {perfilAtivo?.tipo === "mei" && (
          <p className="mt-4 text-xs text-ink-3">Em breve: termômetro do teto do MEI e lembrete do DAS.</p>
        )}
      </Card>
    );
  }

  const { porPerfil, total } = resumoPorPerfil(transacoes, perfis);
  return (
    <Card hero>
      <p className="text-sm text-ink-2">Tudo junto · {mes}</p>
      <p className="mt-1 text-xs text-ink-3">Soma de todos os perfis, só para consulta</p>
      <Money value={total.resultado} visible={showValues} className="mt-2 text-4xl font-semibold tracking-tight" tom={total.resultado < 0 ? "neg" : "ink"} />
      <ul className="mt-5 divide-y divide-white/5">
        {porPerfil.map(({ perfil, entradas, saidas, transferencias, resultado }) => (
          <li key={perfil.id} className="flex items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-ink">{rotuloPerfil(perfil)}</p>
              <p className="text-xs text-ink-3">
                <Money value={entradas} visible={showValues} className="inline text-xs" tom="pos" /> ·{" "}
                <Money value={saidas} visible={showValues} className="inline text-xs" tom="neg" />
                {transferencias !== 0 && (
                  <>
                    {" · "}
                    <span className="sr-only">transferências </span>
                    <Money value={Math.abs(transferencias)} visible={showValues} className="inline text-xs" tom="muted" sinal={transferencias > 0 ? "entrada" : "saida"} />
                  </>
                )}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <Money value={resultado} visible={showValues} className="text-base font-semibold" tom={resultado < 0 ? "neg" : "ink"} />
              {onAbrirPerfil && (
                <button
                  type="button"
                  onClick={() => onAbrirPerfil(perfil.id)}
                  className="text-xs font-medium text-brand hover:text-brand-strong cursor-pointer"
                >
                  Abrir
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-ink-3">Para lançar, abra o perfil.</p>
    </Card>
  );
}
