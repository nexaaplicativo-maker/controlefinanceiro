"use client";

import { ArrowLeftRight, Briefcase, Layers, Plus, Store, User } from "lucide-react";
import { ordenarPerfis, rotuloPerfil, tiposQueFaltam, TODOS, type PerfilPainel } from "../lib/perfil-ativo";
import type { TipoPerfil } from "../lib/whatsapp-lancamento";

export function IconePerfil({ tipo, className = "h-4 w-4" }: { tipo: TipoPerfil | "todos"; className?: string }) {
  if (tipo === "pf") return <User className={className} aria-hidden />;
  if (tipo === "mei") return <Store className={className} aria-hidden />;
  if (tipo === "pj") return <Briefcase className={className} aria-hidden />;
  return <Layers className={className} aria-hidden />;
}

/**
 * Faixa com os perfis, abaixo do cabeçalho (RF-021). Só aparece com 2+
 * perfis: quem só tem o Pessoal não vê nada novo. Fica numa faixa própria,
 * rolável na horizontal, para não mexer no cabeçalho de 320px.
 */
export function SeletorPerfil({
  perfis,
  ativo,
  onTrocar,
  onAdicionar,
  onTransferir,
}: {
  perfis: PerfilPainel[];
  ativo: string | null;
  onTrocar: (id: string) => void;
  onAdicionar: () => void;
  /** Transferência entre perfis (RF-012); ausente no "Tudo junto". */
  onTransferir?: () => void;
}) {
  if (perfis.length < 2) return null;
  const opcoes = [
    ...ordenarPerfis(perfis).map((p) => ({ id: p.id, tipo: p.tipo as TipoPerfil | "todos", rotulo: rotuloPerfil(p) })),
    { id: TODOS, tipo: "todos" as const, rotulo: "Tudo junto" },
  ];
  return (
    <nav aria-label="Perfil" className="relative z-10 -mx-6 mb-6 overflow-x-auto px-6 md:mx-0 md:px-0">
      <div className="flex w-max gap-2">
        {opcoes.map((o) => {
          const sel = o.id === ativo;
          return (
            <button
              key={o.id}
              type="button"
              onClick={() => onTrocar(o.id)}
              aria-pressed={sel}
              className={`flex min-h-[40px] items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors cursor-pointer ${
                sel ? "border-brand bg-brand/15 text-ink" : "border-line bg-white/5 text-ink-2 hover:text-ink"
              }`}
            >
              <IconePerfil tipo={o.tipo} />
              <span className="max-w-[160px] truncate">{o.rotulo}</span>
            </button>
          );
        })}
        {tiposQueFaltam(perfis).length > 0 && (
          <button
            type="button"
            onClick={onAdicionar}
            aria-label="Adicionar perfil"
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full border border-dashed border-line text-ink-3 hover:text-ink cursor-pointer"
          >
            <Plus className="h-4 w-4" aria-hidden />
          </button>
        )}
        {onTransferir && (
          <button
            type="button"
            onClick={onTransferir}
            className="flex min-h-[40px] items-center gap-2 rounded-full border border-line bg-white/5 px-4 text-sm font-medium text-ink-2 transition-colors hover:text-ink cursor-pointer"
          >
            <ArrowLeftRight className="h-4 w-4" aria-hidden />
            Transferir
          </button>
        )}
      </div>
    </nav>
  );
}
