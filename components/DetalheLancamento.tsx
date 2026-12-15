"use client";

import { ArrowRight } from "lucide-react";
import { Sheet } from "./ui/Sheet";
import { formatMoney } from "../lib/format";

/**
 * Detalhe de um lançamento em "Tudo junto" (RF-022): a visão é só consulta,
 * então em vez de editar a pessoa vê os dados e o atalho "Abrir no perfil X",
 * que troca o perfil ativo para editar lá.
 */
export function DetalheLancamento({
  tx,
  nomePerfil,
  showValues,
  onClose,
  onAbrirPerfil,
}: {
  tx: { title?: string | null; amount: number; type: string; category?: string | null; date?: string | null; is_paid?: boolean | null } | null;
  nomePerfil: string;
  showValues: boolean;
  onClose: () => void;
  onAbrirPerfil: () => void;
}) {
  const linhas: [string, string][] = tx
    ? [
        ['Perfil', nomePerfil],
        ['Tipo', tx.type === 'income' ? 'Entrada' : 'Saída'],
        ['Valor', showValues ? formatMoney(Number(tx.amount) || 0) : '••••'],
        ['Categoria', tx.category || 'Sem categoria'],
        ['Data', tx.date ? tx.date.split('T')[0].split('-').reverse().join('/') : '—'],
        ['Situação', tx.is_paid === false ? (tx.type === 'income' ? 'A receber' : 'A pagar') : 'Pago'],
      ]
    : [];

  return (
    <Sheet
      isOpen={!!tx}
      onClose={onClose}
      title={tx?.title || 'Lançamento'}
      subtitle="Em “Tudo junto” é só consulta. Para editar, abra o perfil."
      largura="sm"
      footer={
        <button
          type="button"
          onClick={onAbrirPerfil}
          className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-field bg-brand px-4 text-sm font-semibold text-canvas transition-colors hover:bg-brand-strong"
        >
          Abrir no perfil {nomePerfil} <ArrowRight className="h-4 w-4" />
        </button>
      }
    >
      <dl className="divide-y divide-line">
        {linhas.map(([rotulo, valor]) => (
          <div key={rotulo} className="flex items-center justify-between gap-4 py-2.5 text-sm">
            <dt className="text-ink-3">{rotulo}</dt>
            <dd className="text-right font-medium text-ink">{valor}</dd>
          </div>
        ))}
      </dl>
    </Sheet>
  );
}
