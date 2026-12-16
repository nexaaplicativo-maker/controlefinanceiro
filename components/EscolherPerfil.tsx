"use client";

import { useState } from "react";
import { ChevronRight, Loader2, Plus, X } from "lucide-react";
import { supabase } from "../lib/supabase";
import { toast } from "./Toast";
import { useModalA11y } from "../hooks/use-modal-a11y";
import { IconePerfil } from "./SeletorPerfil";
import { ordenarPerfis, rotuloPerfil, rotuloTipo, tiposQueFaltam, TODOS, type PerfilPainel } from "../lib/perfil-ativo";
import type { TipoPerfil } from "../lib/whatsapp-lancamento";
import { ROTULO_ATIVIDADE, type AtividadeMei } from "../lib/config-oficial";

const ATIVIDADES: AtividadeMei[] = ["servico", "comercio", "ambos", "nao_sei"];

/**
 * "Em qual perfil você quer entrar?" (RF-020) e criação de MEI/PJ (RF-023).
 *
 * Aparece depois do login para quem tem 2+ perfis e ainda não escolheu, e
 * também pelo "+" do seletor (aí com botão de fechar). O perfil novo é criado
 * pelo servidor (/api/perfis), nunca direto no banco pelo navegador.
 */
export function EscolherPerfil({
  perfis,
  podeFechar,
  onEscolher,
  onCriado,
  onFechar,
}: {
  perfis: PerfilPainel[];
  podeFechar: boolean;
  onEscolher: (id: string) => void;
  onCriado: (perfil: PerfilPainel) => void;
  onFechar: () => void;
}) {
  const [criando, setCriando] = useState<TipoPerfil | null>(null);
  const [nome, setNome] = useState("");
  const [atividade, setAtividade] = useState<AtividadeMei | null>(null);
  const [erroAtividade, setErroAtividade] = useState(false);
  const [salvando, setSalvando] = useState(false);
  // Fechar no meio do "Criar perfil" deixaria a resposta trocar o perfil
  // depois, sem a pessoa esperar: enquanto salva, não fecha.
  const fechar = () => { if (podeFechar && !salvando) onFechar(); };
  // Esc e foco preso só quando dá para fechar: na escolha obrigatória do
  // login não há para onde voltar.
  const a11yRef = useModalA11y(podeFechar, fechar);

  async function criar(e: React.FormEvent) {
    e.preventDefault();
    if (!criando) return;
    if (criando === "mei" && !atividade) { setErroAtividade(true); return; }
    setSalvando(true);
    try {
      const { data } = await supabase.auth.getSession();
      const res = await fetch("/api/perfis", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` },
        body: JSON.stringify({ tipo: criando, nome, atividade: criando === "mei" ? atividade : undefined }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.perfil) throw new Error(body.error || "Não consegui criar o perfil agora.");
      toast(
        body.jaExistia
          ? `Você já tem o perfil ${rotuloPerfil(body.perfil)}. Abrindo ele.`
          : `${rotuloPerfil(body.perfil)} criado.`,
        body.jaExistia ? "info" : "success",
      );
      setCriando(null);
      setNome("");
      setAtividade(null);
      onCriado(body.perfil as PerfilPainel);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Não consegui criar o perfil agora.", "error");
    } finally {
      setSalvando(false);
    }
  }

  const faltam = tiposQueFaltam(perfis);
  const temVarios = perfis.length >= 2;

  return (
    <div ref={a11yRef} className="fixed inset-0 z-[60] overflow-y-auto bg-canvas" role="dialog" aria-modal="true" aria-labelledby="titulo-escolher-perfil">
      <div className="mx-auto flex min-h-[100dvh] max-w-md flex-col justify-center px-6 py-10">
        <div className="mb-8 flex items-start justify-between gap-4">
          <div>
            <h1 id="titulo-escolher-perfil" className="text-2xl font-semibold tracking-tight text-ink">
              {temVarios ? "Em qual perfil você quer entrar?" : "Adicionar perfil"}
            </h1>
            <p className="mt-2 text-sm text-ink-2">
              {temVarios
                ? "Cada perfil tem os seus lançamentos. Nada se mistura."
                : "Separe o dinheiro da empresa do seu dinheiro pessoal."}
            </p>
          </div>
          {podeFechar && (
            <button
              type="button"
              onClick={fechar}
              disabled={salvando}
              aria-label="Fechar"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/5 text-ink-2 hover:text-ink cursor-pointer"
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
          )}
        </div>

        {temVarios && (
          <ul className="flex flex-col gap-3">
            {ordenarPerfis(perfis).map((p) => (
              <li key={p.id}>
                <OpcaoPerfil tipo={p.tipo} titulo={rotuloPerfil(p)} subtitulo={rotuloTipo(p.tipo)} onClick={() => onEscolher(p.id)} />
              </li>
            ))}
            <li>
              <OpcaoPerfil tipo="todos" titulo="Tudo junto" subtitulo="Soma de todos os perfis, só para consulta" onClick={() => onEscolher(TODOS)} />
            </li>
          </ul>
        )}

        {faltam.length > 0 && (
          <div className="mt-6">
            {criando ? (
              <form onSubmit={criar} className="card flex flex-col gap-4 p-5">
                <p className="text-sm font-medium text-ink">Novo perfil: {rotuloTipo(criando)}</p>
                <label className="flex flex-col gap-2 text-sm text-ink-2">
                  Nome (opcional)
                  <input
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                    maxLength={60}
                    autoFocus
                    placeholder={criando === "mei" ? "Ex.: Salão da Ana" : "Ex.: Ana Design Ltda"}
                    className="w-full rounded-field border border-white/10 bg-black/50 px-4 py-3 text-ink focus:border-brand focus:outline-none"
                  />
                </label>
                {criando === "mei" && (
                  <fieldset aria-describedby={erroAtividade ? "atividade-mei-erro" : "atividade-mei-ajuda"}>
                    <legend className="mb-1 text-sm text-ink-2">O que o MEI faz?</legend>
                    <p id="atividade-mei-ajuda" className="mb-2 text-xs text-ink-3">Serve para sugerir o valor do DAS. Dá para mudar depois.</p>
                    <div className="grid grid-cols-2 gap-2">
                      {ATIVIDADES.map((a) => (
                        <label
                          key={a}
                          className={`flex min-h-11 cursor-pointer items-center justify-center rounded-field border px-3 text-center text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand ${
                            atividade === a ? "border-brand bg-brand/15 text-ink" : "border-line bg-white/5 text-ink-2 hover:text-ink"
                          }`}
                        >
                          <input
                            type="radio"
                            name="atividade-mei"
                            value={a}
                            checked={atividade === a}
                            onChange={() => { setAtividade(a); setErroAtividade(false); }}
                            className="sr-only"
                          />
                          {ROTULO_ATIVIDADE[a]}
                        </label>
                      ))}
                    </div>
                    {erroAtividade && <p id="atividade-mei-erro" className="mt-1.5 text-xs text-neg">Escolha uma opção. Se não souber, toque em &ldquo;Não sei&rdquo;.</p>}
                  </fieldset>
                )}
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => { setCriando(null); setNome(""); setAtividade(null); setErroAtividade(false); }}
                    className="flex-1 rounded-field border border-line py-3 text-sm font-medium text-ink-2 hover:text-ink cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={salvando}
                    className="flex flex-1 items-center justify-center gap-2 rounded-field bg-brand py-3 text-sm font-semibold text-canvas hover:bg-brand-strong disabled:opacity-50 cursor-pointer"
                  >
                    {salvando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : "Criar perfil"}
                  </button>
                </div>
              </form>
            ) : (
              <div className="flex flex-col gap-3">
                {faltam.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setCriando(t)}
                    className="flex min-h-[48px] items-center justify-center gap-2 rounded-field border border-dashed border-line text-sm font-medium text-ink-2 hover:text-ink cursor-pointer"
                  >
                    <Plus className="h-4 w-4" aria-hidden />
                    Adicionar {rotuloTipo(t)}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function OpcaoPerfil({
  tipo,
  titulo,
  subtitulo,
  onClick,
}: {
  tipo: TipoPerfil | "todos";
  titulo: string;
  subtitulo: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="card flex w-full items-center gap-4 p-5 text-left transition-colors hover:border-brand cursor-pointer"
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand/15 text-brand">
        <IconePerfil tipo={tipo} className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base font-semibold text-ink">{titulo}</span>
        <span className="block truncate text-xs text-ink-3">{subtitulo}</span>
      </span>
      <ChevronRight className="h-5 w-5 shrink-0 text-ink-3" aria-hidden />
    </button>
  );
}
