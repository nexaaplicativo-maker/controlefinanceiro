"use client";

import { useEffect, useState } from "react";
import { Gauge, X } from "lucide-react";
import { Card } from "./ui/Surface";
import { supabase } from "../lib/supabase";
import { hojeEmSaoPaulo } from "../lib/data";
import { formatMoney } from "../lib/format";
import {
  AVISO_CONTADOR,
  resumirTeto,
  textoAlertaTeto,
  type FaturamentoMei,
  type ResumoTeto,
} from "../lib/teto-mei";
import type { PerfilPainel } from "../lib/perfil-ativo";

const COR_BARRA = { ok: "bg-brand", atencao: "bg-warn", estourou: "bg-neg" } as const;

interface AlertaNovo { ano: number; nivel: 80 | 100; faturamento: number; teto: number }

/**
 * Termômetro do teto do MEI no painel (RF-014) e alerta de 80%/100% (RF-015).
 *
 * O faturamento vem do banco (`faturamento_mei`), igual ao do bot. A cada
 * atualização da lista de lançamentos (`gatilho`), o card pede ao banco que
 * registre os alertas cruzados (`registrar_alertas_teto`), venha o lançamento
 * do formulário, da IA, do "Desfazer" ou do bot. O banco devolve o alerta
 * PENDENTE: ele só deixa de voltar quando o usuário fecha o aviso
 * (`marcar_alerta_teto_exibido`). Por isso uma resposta descartada (recarga no
 * meio, troca de perfil) não perde o alerta. Em janeiro confere também o ano
 * anterior: lançamento de dezembro feito em janeiro conta no ano dele.
 * Enquanto a Meta não existe, o alerta do painel aparece só aqui (PRD v1.5).
 */
export function TetoMeiCard({
  perfil,
  gatilho,
  showValues,
}: {
  perfil: PerfilPainel;
  /** Muda a cada recarga dos lançamentos; dispara a nova conferência. */
  gatilho: unknown;
  showValues: boolean;
}) {
  const hoje = hojeEmSaoPaulo();
  const ano = Number(hoje.slice(0, 4));
  const mesHoje = Number(hoje.slice(5, 7));
  const [resumo, setResumo] = useState<ResumoTeto | null>(null);
  const [carregado, setCarregado] = useState(false);
  const [erro, setErro] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  const [alerta, setAlerta] = useState<AlertaNovo | null>(null);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const fat = await supabase.rpc("faturamento_mei", { p_perfil: perfil.id, p_ano: ano });
      if (!vivo) return;
      if (fat.error) { setErro(true); setResumo(null); return; }
      const linha = (Array.isArray(fat.data) ? fat.data[0] : fat.data) as FaturamentoMei | undefined;
      setErro(false);
      setResumo(resumirTeto(linha ?? null));
      setCarregado(true);

      // Falha aqui não esconde o termômetro: o alerta segue pendente no banco
      // e volta na próxima conferência.
      const anos = mesHoje === 1 ? [ano, ano - 1] : [ano];
      for (const a of anos) {
        const reg = await supabase.rpc("registrar_alertas_teto", { p_perfil: perfil.id, p_ano: a });
        if (!vivo) return;
        if (reg.error || !Array.isArray(reg.data) || reg.data.length === 0) continue;
        const p = reg.data[0] as { nivel: number; faturamento: number | string; teto: number | string };
        setAlerta({ ano: a, nivel: Number(p.nivel) === 100 ? 100 : 80, faturamento: Number(p.faturamento), teto: Number(p.teto) });
        return;
      }
    })();
    return () => { vivo = false; };
  }, [perfil.id, ano, mesHoje, gatilho, tentativa]);

  // Fechar = "vi o aviso". Se a marcação falhar, o alerta volta depois.
  const fecharAlerta = () => {
    if (!alerta) return;
    void supabase.rpc("marcar_alerta_teto_exibido", { p_ano: alerta.ano, p_nivel: alerta.nivel });
    setAlerta(null);
  };

  // Sem teto cadastrado para o ano: nada a medir, e card vazio não ajuda.
  if (carregado && !resumo && !erro) return null;

  const dinheiro = (v: number) => formatMoney(v, showValues);

  return (
    <Card>
      <div className="flex items-center gap-2">
        <Gauge aria-hidden className="h-5 w-5 text-brand" />
        <h2 className="text-base font-semibold text-ink">Teto do MEI em {ano}</h2>
      </div>

      {erro && (
        <div role="alert" className="mt-3 flex items-center justify-between gap-3 rounded-field border border-line bg-white/5 p-3 text-sm text-ink-2">
          <span>Não consegui calcular o faturamento do ano.</span>
          <button type="button" onClick={() => { setErro(false); setCarregado(false); setTentativa((n) => n + 1); }} className="min-h-11 shrink-0 font-medium text-brand hover:text-brand-strong cursor-pointer">
            Tentar de novo
          </button>
        </div>
      )}

      {alerta && (
        <div role="alert" className={`mt-3 flex items-start gap-3 rounded-field border p-3 text-sm ${alerta.nivel === 100 ? "border-neg/30 bg-neg/10 text-neg" : "border-warn/30 bg-warn/10 text-warn"}`}>
          <p className="flex-1">{textoAlertaTeto(alerta.nivel, alerta.ano, alerta.faturamento, alerta.teto, showValues)}</p>
          <button type="button" onClick={fecharAlerta} aria-label="Fechar aviso" className="-m-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-field hover:bg-white/5 cursor-pointer">
            <X aria-hidden className="h-4 w-4" />
          </button>
        </div>
      )}

      {!carregado && !erro && (
        <div aria-hidden className="mt-4 h-16 animate-pulse rounded-field bg-white/5" />
      )}

      {resumo && (
        <div className="mt-4">
          <p className="text-sm text-ink-2">
            Você faturou <strong className="text-ink tabular-nums">{dinheiro(resumo.total)}</strong> de{" "}
            <span className="tabular-nums">{dinheiro(resumo.teto)}</span>
          </p>
          <div
            role="progressbar"
            aria-label="Faturamento do ano em relação ao teto do MEI"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.min(resumo.percentual, 100)}
            aria-valuetext={`${resumo.percentual}% do teto`}
            className="mt-3 h-2.5 overflow-hidden rounded-full bg-white/10"
          >
            <div className={`h-full rounded-full ${COR_BARRA[resumo.nivel]}`} style={{ width: `${Math.max(2, Math.min(resumo.percentual, 100))}%` }} />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-3 text-xs">
            <span className={`font-semibold tabular-nums ${resumo.nivel === "ok" ? "text-ink-2" : resumo.nivel === "atencao" ? "text-warn" : "text-neg"}`}>
              {resumo.percentual}% do teto
            </span>
            <span className="text-ink-3 tabular-nums">
              {resumo.excesso > 0 ? `Passou ${dinheiro(resumo.excesso)}` : `Faltam ${dinheiro(resumo.falta)}`}
            </span>
          </div>
          {resumo.aReceber > 0 && (
            <p className="mt-2 text-xs text-ink-3">Inclui {dinheiro(resumo.aReceber)} ainda a receber.</p>
          )}
          <p className="mt-3 text-xs text-ink-3">
            Soma das entradas do MEI no ano, sem as transferências entre seus perfis. {AVISO_CONTADOR}
          </p>
        </div>
      )}
    </Card>
  );
}
