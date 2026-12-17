"use client";

import { useEffect, useId, useState } from "react";
import { CalendarDays, Check, Gauge, Loader2, X } from "lucide-react";
import { Card } from "./ui/Surface";
import { supabase } from "../lib/supabase";
import { hojeEmSaoPaulo } from "../lib/data";
import { formatMoney } from "../lib/format";
import { toast } from "./Toast";
import {
  AVISO_CONTADOR,
  DICA_CNPJ_ANTIGO,
  aberturaDepoisDoAno,
  nivelAlerta,
  notasTeto,
  resumirTeto,
  textoAlertaTeto,
  validarDataAbertura,
  type FaturamentoMei,
  type NivelAlerta,
  type ResumoTeto,
  type TetoDetalhe,
} from "../lib/teto-mei";
import type { PerfilPainel } from "../lib/perfil-ativo";

const COR_BARRA = { ok: "bg-brand", atencao: "bg-warn", estourou: "bg-neg", excesso: "bg-neg" } as const;

interface AlertaNovo { ano: number; nivel: NivelAlerta; faturamento: number; teto: number }

const dataBR = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/**
 * Termômetro do teto do MEI no painel (RF-014) e alerta de 80%/100%/120% (RF-015).
 * PRD v1.7: o teto é o proporcional no ano da abertura (`teto_mei_detalhe`,
 * calculado no banco) e a data de abertura é informada aqui mesmo.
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
  const [detalhe, setDetalhe] = useState<TetoDetalhe | null>(null);
  const [editandoData, setEditandoData] = useState(false);
  const [dataDigitada, setDataDigitada] = useState("");
  const [erroData, setErroData] = useState<string | null>(null);
  const [salvandoData, setSalvandoData] = useState(false);
  const id = useId();

  useEffect(() => {
    let vivo = true;
    (async () => {
      const [fat, det] = await Promise.all([
        supabase.rpc("faturamento_mei", { p_perfil: perfil.id, p_ano: ano }),
        supabase.rpc("teto_mei_detalhe", { p_perfil: perfil.id, p_ano: ano }),
      ]);
      if (!vivo) return;
      if (fat.error || det.error) { setErro(true); setResumo(null); return; }
      const linha = (Array.isArray(fat.data) ? fat.data[0] : fat.data) as FaturamentoMei | undefined;
      const d = (Array.isArray(det.data) ? det.data[0] : det.data) as TetoDetalhe | undefined;
      setErro(false);
      setDetalhe(d ?? null);
      setResumo(resumirTeto(linha ?? null, d?.tolerancia ?? null));
      setCarregado(true);

      // Falha aqui não esconde o termômetro: o alerta segue pendente no banco
      // e volta na próxima conferência.
      const anos = mesHoje === 1 ? [ano, ano - 1] : [ano];
      for (const a of anos) {
        const reg = await supabase.rpc("registrar_alertas_teto", { p_perfil: perfil.id, p_ano: a });
        if (!vivo) return;
        if (reg.error || !Array.isArray(reg.data) || reg.data.length === 0) continue;
        const p = reg.data[0] as { nivel: number; faturamento: number | string; teto: number | string };
        setAlerta({ ano: a, nivel: nivelAlerta(p.nivel), faturamento: Number(p.faturamento), teto: Number(p.teto) });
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

  const abrirData = () => {
    setDataDigitada(detalhe?.data_abertura ?? "");
    setErroData(null);
    setEditandoData(true);
  };

  // p_data null = apagar ("não sei").
  const salvarData = async (data: string | null) => {
    if (data !== null) {
      const msg = validarDataAbertura(data, hoje);
      if (msg) { setErroData(msg); return; }
    }
    setSalvandoData(true);
    const { error } = await supabase.rpc("definir_data_abertura_mei", { p_perfil_id: perfil.id, p_data: data });
    setSalvandoData(false);
    if (error) {
      if (error.message?.includes("data_invalida")) { setErroData("Confira a data: ela não pode ser no futuro."); return; }
      toast("Não consegui salvar a data de abertura. Tente de novo.", "error");
      return;
    }
    toast(data === null ? "Data de abertura apagada." : "Data de abertura salva.", "success");
    setEditandoData(false);
    setCarregado(false);
    setTentativa((n) => n + 1);
  };

  const dataFutura = aberturaDepoisDoAno(detalhe?.data_abertura, ano);
  // Sem teto cadastrado para o ano: nada a medir, e card vazio não ajuda.
  // Exceção: data de abertura posterior ao ano, que o usuário precisa corrigir aqui.
  if (carregado && !resumo && !erro && !dataFutura) return null;

  const notas = notasTeto(detalhe, ano);
  const corAlerta = alerta && alerta.nivel >= 100 ? "border-neg/30 bg-neg/10 text-neg" : "border-warn/30 bg-warn/10 text-warn";
  const campo = "w-full rounded-field border border-white/10 bg-black/30 px-4 py-3 text-ink focus:border-brand focus:outline-none";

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
        <div role="alert" className={`mt-3 flex items-start gap-3 rounded-field border p-3 text-sm ${corAlerta}`}>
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

      {carregado && !erro && notas.length > 0 && (
        <ul className="mt-3 space-y-1 text-xs text-ink-2">
          {notas.map((n) => <li key={n}>{n}</li>)}
        </ul>
      )}

      {carregado && !erro && !editandoData && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-sm">
          <span className="flex items-center gap-2 text-ink-2">
            <CalendarDays aria-hidden className="h-4 w-4 text-ink-3" />
            {detalhe?.data_abertura ? `Aberto em ${dataBR(detalhe.data_abertura)}` : "Data de abertura não informada"}
          </span>
          <button type="button" onClick={abrirData} className="min-h-11 font-medium text-brand hover:text-brand-strong cursor-pointer">
            {detalhe?.data_abertura ? "Alterar" : "Informar data"}
          </button>
        </div>
      )}

      {editandoData && (
        <form
          onSubmit={(e) => { e.preventDefault(); void salvarData(dataDigitada); }}
          className="mt-3 space-y-3 border-t border-line pt-3"
        >
          <div>
            <label htmlFor={`${id}-abertura`} className="mb-2 block text-sm text-ink-2">Data de abertura do MEI</label>
            <input
              id={`${id}-abertura`}
              type="date"
              max={hoje}
              value={dataDigitada}
              onChange={(e) => { setDataDigitada(e.target.value); setErroData(null); }}
              aria-invalid={!!erroData}
              aria-describedby={`${id}-abertura-ajuda`}
              className={`${campo} ${erroData ? "border-neg focus:border-neg" : ""}`}
            />
            <p id={`${id}-abertura-ajuda`} className={`mt-2 text-xs ${erroData ? "text-neg" : "text-ink-3"}`}>
              {erroData ?? `A data do cartão CNPJ. ${DICA_CNPJ_ANTIGO}`}
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="submit"
              disabled={salvandoData || !dataDigitada}
              className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-field bg-brand text-sm font-semibold text-canvas hover:bg-brand-strong disabled:opacity-50 cursor-pointer"
            >
              {salvandoData ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : <Check aria-hidden className="h-4 w-4" />}
              Salvar data
            </button>
            {detalhe?.data_abertura && (
              <button
                type="button"
                onClick={() => void salvarData(null)}
                disabled={salvandoData}
                className="flex min-h-11 flex-1 items-center justify-center rounded-field border border-line bg-white/5 text-sm font-medium text-ink-2 hover:text-ink disabled:opacity-50 cursor-pointer"
              >
                Não sei / apagar
              </button>
            )}
          </div>
          <button type="button" onClick={() => setEditandoData(false)} className="min-h-11 w-full text-sm text-ink-3 hover:text-ink cursor-pointer">
            Cancelar
          </button>
        </form>
      )}
    </Card>
  );
}
