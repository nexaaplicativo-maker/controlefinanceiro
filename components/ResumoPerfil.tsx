"use client";

import { Card } from "./ui/Surface";
import { Money } from "./ui/Money";
import { resumir, resumoPorPerfil, rotuloPerfil, type PerfilPainel } from "../lib/perfil-ativo";

interface Tx {
  perfil_id?: string | null;
  amount: number | string;
  type: string;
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
        <p className="mt-1 text-xs text-ink-3">Resultado do mês (entradas − saídas)</p>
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
        {porPerfil.map(({ perfil, entradas, saidas, resultado }) => (
          <li key={perfil.id} className="flex items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-ink">{rotuloPerfil(perfil)}</p>
              <p className="text-xs text-ink-3">
                <Money value={entradas} visible={showValues} className="inline text-xs" tom="pos" /> ·{" "}
                <Money value={saidas} visible={showValues} className="inline text-xs" tom="neg" />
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
