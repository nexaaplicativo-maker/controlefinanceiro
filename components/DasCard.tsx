"use client";

import { useEffect, useId, useState } from "react";
import { CalendarCheck, Check, Loader2 } from "lucide-react";
import { Card } from "./ui/Surface";
import { toast } from "./Toast";
import { supabase } from "../lib/supabase";
import { hojeEmSaoPaulo } from "../lib/data";
import { formatMoney } from "../lib/format";
import { parseValorBR } from "../lib/whatsapp-lancamento";
import { ROTULO_ATIVIDADE, valorDasSugerido, type AtividadeMei, type LinhaConfig } from "../lib/config-oficial";
import {
  avisoDas,
  competenciasRecentes,
  rotuloCompetencia,
  statusJanelaPerdao,
  type SituacaoDas,
} from "../lib/das";
import type { PerfilPainel } from "../lib/perfil-ativo";

const ATIVIDADES: AtividadeMei[] = ["servico", "comercio", "ambos", "nao_sei"];

const ESTILO_SITUACAO: Record<SituacaoDas, string> = {
  pago: "border-pos/30 bg-pos/10 text-pos",
  pendente: "border-neg/30 bg-neg/10 text-neg",
  a_vencer: "border-line bg-white/5 text-ink-3",
};
const TEXTO_SITUACAO: Record<SituacaoDas, string> = { pago: "pago", pendente: "em aberto", a_vencer: "a vencer" };

/** "20/12" a partir de "2026-12-20". */
const diaMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/**
 * DAS do MEI no painel (RF-016, sem WhatsApp): aviso a partir do dia 15,
 * "Paguei o DAS" (lança em "Impostos e DAS" e marca a competência) ou "Já
 * lancei, só marcar", e a faixa nov/26–abr/27 do perdão. Informativo: não é
 * orientação tributária.
 */
export function DasCard({
  perfil,
  userId,
  onLancado,
  onAtividadeSalva,
}: {
  perfil: PerfilPainel;
  userId: string;
  onLancado: () => void;
  onAtividadeSalva: (atividade: AtividadeMei) => void;
}) {
  const id = useId();
  const hoje = hojeEmSaoPaulo();
  const [config, setConfig] = useState<LinhaConfig[]>([]);
  const [pagas, setPagas] = useState<string[]>([]);
  const [carregado, setCarregado] = useState(false);
  const [erroCarga, setErroCarga] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  const [formAberto, setFormAberto] = useState(false);
  const [competencia, setCompetencia] = useState(() => competenciasRecentes(hoje, 1)[0]);
  const [valor, setValor] = useState("");
  const [erroValor, setErroValor] = useState<string | null>(null);
  const [salvando, setSalvando] = useState<null | "lancar" | "marcar" | "atividade">(null);

  useEffect(() => {
    let vivo = true;
    Promise.all([
      supabase.from("config_oficial").select("chave, valor, vigencia_inicio, vigencia_fim, previsao"),
      supabase.from("das_pagamentos").select("competencia").eq("perfil_id", perfil.id),
    ]).then(([cfg, pg]) => {
      if (!vivo) return;
      if (cfg.data) setConfig(cfg.data as LinhaConfig[]);
      if (pg.error) { setErroCarga(true); return; }
      setErroCarga(false);
      setPagas((pg.data ?? []).map((p: { competencia: string }) => p.competencia));
      setCarregado(true);
    });
    return () => { vivo = false; };
  }, [perfil.id, tentativa]);

  const sugerido = valorDasSugerido(perfil.atividade_mei ?? null, competencia, config);

  const abrirForm = () => {
    const c = competenciasRecentes(hoje, 6).find((x) => !pagas.includes(x)) ?? competenciasRecentes(hoje, 1)[0];
    setCompetencia(c);
    const s = valorDasSugerido(perfil.atividade_mei ?? null, c, config);
    setValor(s ? s.valor.toFixed(2).replace(".", ",") : "");
    setErroValor(null);
    setFormAberto(true);
  };

  const trocarCompetencia = (c: string) => {
    setCompetencia(c);
    const s = valorDasSugerido(perfil.atividade_mei ?? null, c, config);
    setValor(s ? s.valor.toFixed(2).replace(".", ",") : "");
  };

  const salvarAtividade = async (a: AtividadeMei) => {
    setSalvando("atividade");
    const { error } = await supabase.rpc("definir_atividade_mei", { p_perfil_id: perfil.id, p_atividade: a });
    setSalvando(null);
    if (error) { toast("Não consegui salvar a atividade. Tente de novo.", "error"); return; }
    onAtividadeSalva(a);
  };

  const registrar = async (lancar: boolean) => {
    const centavos = valor.trim() ? parseValorBR(valor) : null;
    if (lancar && centavos === null) { setErroValor("Digite o valor do DAS, ex.: 86,05"); return; }
    if (!lancar && valor.trim() && centavos === null) { setErroValor("Valor inválido. Deixe vazio se não souber."); return; }
    setSalvando(lancar ? "lancar" : "marcar");

    let transactionId: string | null = null;
    if (lancar) {
      const { data, error } = await supabase
        .from("transactions")
        .insert({
          user_id: userId,
          perfil_id: perfil.id,
          title: `DAS ${rotuloCompetencia(competencia)}`,
          amount: (centavos as number) / 100,
          type: "expense",
          category: "Impostos e DAS",
          date: hoje,
          is_paid: true,
        })
        .select("id")
        .single();
      if (error || !data) { setSalvando(null); toast("Não consegui lançar o DAS. Tente de novo.", "error"); return; }
      transactionId = data.id;
    }

    const { error } = await supabase.from("das_pagamentos").insert({
      user_id: userId,
      perfil_id: perfil.id,
      competencia,
      transaction_id: transactionId,
      valor: centavos === null ? null : centavos / 100,
    });
    if (error) {
      // Sem a marcação, o lançamento solto confundiria: desfaz.
      if (transactionId) await supabase.from("transactions").delete().eq("id", transactionId).eq("user_id", userId);
      setSalvando(null);
      toast(
        error.code === "23505" ? `O DAS de ${rotuloCompetencia(competencia)} já está marcado como pago.` : "Não consegui marcar o DAS. Tente de novo.",
        "error",
      );
      return;
    }
    setSalvando(null);
    setFormAberto(false);
    setPagas((p) => [...p, competencia]);
    toast(lancar ? `DAS de ${rotuloCompetencia(competencia)} lançado e marcado como pago.` : `DAS de ${rotuloCompetencia(competencia)} marcado como pago.`, "success");
    if (lancar) onLancado();
  };

  const aviso = carregado ? avisoDas(hoje, pagas) : null;
  const janela = statusJanelaPerdao(hoje, pagas);
  const campo = "w-full rounded-field border border-white/10 bg-black/30 px-4 py-3 text-ink focus:border-brand focus:outline-none";

  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <CalendarCheck aria-hidden className="h-5 w-5 text-brand" />
          <h2 className="text-base font-semibold text-ink">DAS do MEI</h2>
        </div>
        {!formAberto && perfil.atividade_mei && carregado && (
          <button
            type="button"
            onClick={abrirForm}
            className="min-h-11 shrink-0 rounded-field bg-brand px-4 text-sm font-semibold text-canvas transition-colors hover:bg-brand-strong cursor-pointer"
          >
            Paguei o DAS
          </button>
        )}
      </div>

      {erroCarga && (
        <div role="alert" className="mt-3 flex items-center justify-between gap-3 rounded-field border border-line bg-white/5 p-3 text-sm text-ink-2">
          <span>Não consegui ver quais DAS estão pagos.</span>
          <button type="button" onClick={() => setTentativa((n) => n + 1)} className="min-h-11 shrink-0 font-medium text-brand hover:text-brand-strong cursor-pointer">
            Tentar de novo
          </button>
        </div>
      )}

      {aviso && (
        <p role="status" className={`mt-3 rounded-field border p-3 text-sm ${aviso.atrasado ? "border-neg/30 bg-neg/10 text-neg" : "border-warn/30 bg-warn/10 text-warn"}`}>
          {aviso.atrasado
            ? `O DAS de ${rotuloCompetencia(aviso.competencia)} venceu em ${diaMes(aviso.vencimento)} e não está marcado como pago.`
            : `O DAS de ${rotuloCompetencia(aviso.competencia)} vence em ${diaMes(aviso.vencimento)}.`}
        </p>
      )}

      {!perfil.atividade_mei ? (
        <fieldset className="mt-4" disabled={salvando === "atividade"}>
          <legend className="mb-1 text-sm text-ink">O que o seu MEI faz?</legend>
          <p className="mb-3 text-xs text-ink-3">Precisamos disso para sugerir o valor do DAS.</p>
          <div className="grid grid-cols-2 gap-2">
            {ATIVIDADES.map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => void salvarAtividade(a)}
                className="min-h-11 rounded-field border border-line bg-white/5 px-3 text-sm text-ink-2 transition-colors hover:text-ink disabled:opacity-50 cursor-pointer"
              >
                {ROTULO_ATIVIDADE[a]}
              </button>
            ))}
          </div>
        </fieldset>
      ) : formAberto ? (
        <form onSubmit={(e) => { e.preventDefault(); void registrar(true); }} className="mt-4 flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${id}-comp`} className="mb-2 block text-sm text-ink-2">Mês de referência</label>
              <select id={`${id}-comp`} value={competencia} onChange={(e) => trocarCompetencia(e.target.value)} className={`${campo} cursor-pointer`}>
                {competenciasRecentes(hoje, 6).map((c) => (
                  <option key={c} value={c} disabled={pagas.includes(c)}>
                    {rotuloCompetencia(c)}{pagas.includes(c) ? " (pago)" : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={`${id}-valor`} className="mb-2 block text-sm text-ink-2">Valor pago</label>
              <input
                id={`${id}-valor`}
                inputMode="decimal"
                value={valor}
                onChange={(e) => { setValor(e.target.value); setErroValor(null); }}
                placeholder="0,00"
                aria-invalid={!!erroValor}
                aria-describedby={`${id}-valor-ajuda`}
                className={`${campo} font-semibold ${erroValor ? "border-neg focus:border-neg" : ""}`}
              />
            </div>
          </div>
          <p id={`${id}-valor-ajuda`} className={`text-xs ${erroValor ? "text-neg" : "text-ink-3"}`}>
            {erroValor ??
              (sugerido
                ? `Sugestão: ${formatMoney(sugerido.valor)}${sugerido.previsao ? " (com salário mínimo previsto)" : ""}. ${
                    sugerido.conferir ? "Confira o valor no app MEI e escolha a atividade certa." : "Confira com o boleto."
                  }`
                : "Digite o valor do boleto.")}
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="submit"
              disabled={!!salvando}
              className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-field bg-brand text-sm font-semibold text-canvas hover:bg-brand-strong disabled:opacity-50 cursor-pointer"
            >
              {salvando === "lancar" ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : <Check aria-hidden className="h-4 w-4" />}
              Lançar e marcar como pago
            </button>
            <button
              type="button"
              onClick={() => void registrar(false)}
              disabled={!!salvando}
              className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-field border border-line bg-white/5 text-sm font-medium text-ink-2 hover:text-ink disabled:opacity-50 cursor-pointer"
            >
              {salvando === "marcar" && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
              Já lancei, só marcar
            </button>
          </div>
          <button type="button" onClick={() => setFormAberto(false)} className="min-h-11 text-sm text-ink-3 hover:text-ink cursor-pointer">
            Cancelar
          </button>
        </form>
      ) : null}

      {carregado && <div className="mt-5">
        <p className="text-xs text-ink-3">Perdão de dívidas do MEI: exige o DAS em dia de nov/26 a abr/27.</p>
        <ul className="mt-2 grid grid-cols-3 gap-2 xs:grid-cols-6">
          {janela.map((m) => (
            <li key={m.competencia} className={`rounded-field border px-2 py-1.5 text-center text-xs ${ESTILO_SITUACAO[m.situacao]}`}>
              <span className="block font-medium">{m.rotulo}</span>
              <span className="block text-[11px]">{TEXTO_SITUACAO[m.situacao]}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[11px] text-ink-3">
          {perfil.atividade_mei ? `Atividade: ${ROTULO_ATIVIDADE[perfil.atividade_mei]}. ` : ""}
          Informativo; não é orientação tributária. Confira com seu contador.
        </p>
      </div>}
    </Card>
  );
}
