"use client";

import { useId, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { ArrowLeftRight, Loader2, X } from "lucide-react";
import { supabase } from "../lib/supabase";
import { toast } from "./Toast";
import { useModalA11y } from "../hooks/use-modal-a11y";
import { ordenarPerfis, rotuloPerfil, type PerfilPainel } from "../lib/perfil-ativo";
import { parseValorBR } from "../lib/whatsapp-lancamento";
import { hojeEmSaoPaulo } from "../lib/data";

/** Mensagens da RPC `criar_transferencia` em português. */
const ERROS: Record<string, string> = {
  origem_igual_destino: "Escolha um perfil de destino diferente do de origem.",
  valor_invalido: "O valor precisa ser maior que zero.",
  perfil_nao_encontrado: "Não encontrei um dos perfis. Recarregue a página.",
  nao_autorizado: "Sua sessão expirou. Entre de novo.",
};

/**
 * Transferência entre perfis pelo painel (RF-012). Origem = perfil aberto.
 * Grava as duas pernas de uma vez pela RPC; não é entrada nem saída da
 * empresa, e no Pessoal a entrada conta como renda (pró-labore).
 */
export function TransferenciaModal({
  isOpen,
  onClose,
  perfis,
  origemId,
  userId,
  onSalvo,
}: {
  isOpen: boolean;
  onClose: () => void;
  perfis: PerfilPainel[];
  origemId: string | null;
  userId: string;
  onSalvo: () => void;
}) {
  const a11yRef = useModalA11y(isOpen, onClose);
  const id = useId();
  const [destino, setDestino] = useState("");
  const [valor, setValor] = useState("");
  const [data, setData] = useState("");
  const [descricao, setDescricao] = useState("");
  const [erroValor, setErroValor] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [abertoPara, setAbertoPara] = useState<string | null>(null);

  const origem = perfis.find((p) => p.id === origemId) ?? null;
  const destinos = ordenarPerfis(perfis.filter((p) => p.id !== origemId));

  // Limpa o formulário a cada abertura (durante o render, como nos outros modais).
  const chave = isOpen ? origemId ?? "" : null;
  if (chave !== abertoPara) {
    setAbertoPara(chave);
    if (chave !== null) {
      setDestino(destinos[0]?.id ?? "");
      setValor("");
      setData(hojeEmSaoPaulo());
      setDescricao("");
      setErroValor(null);
    }
  }

  if (!isOpen || !origem) return null;

  const salvar = async () => {
    const centavos = parseValorBR(valor);
    if (centavos === null) { setErroValor("Digite um valor, ex.: 1.000,00"); return; }
    if (!destino) return;
    setSalvando(true);
    const { error } = await supabase.rpc("criar_transferencia", {
      p_user_id: userId,
      p_origem: origem.id,
      p_destino: destino,
      p_valor: centavos / 100,
      p_data: data || null,
      p_descricao: descricao.trim() || null,
    });
    setSalvando(false);
    if (error) {
      const codigo = Object.keys(ERROS).find((k) => error.message.includes(k));
      toast(codigo ? ERROS[codigo] : "Não consegui registrar a transferência. Tente de novo.", "error");
      return;
    }
    toast("Transferência registrada.", "success");
    onSalvo();
    onClose();
  };

  const campo = "w-full bg-black/30 border border-white/10 rounded-field py-3 px-4 text-ink placeholder:text-ink-3 focus:outline-none focus:border-brand transition-colors";

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[110] flex items-end justify-center p-0 sm:items-center sm:p-4">
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} className="absolute inset-0 bg-black/70 backdrop-blur-md" />
        <motion.div
          ref={a11yRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={`${id}-titulo`}
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 20 }}
          className="relative w-full max-w-md sheet-panel rounded-t-card sm:rounded-card sheet-grab pb-safe sm:pb-0 p-6 shadow-[0_24px_60px_rgba(0,0,0,0.65)]"
        >
          <div className="mb-5 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="rounded-inner border border-brand/20 bg-brand/10 p-2.5">
                <ArrowLeftRight aria-hidden className="h-5 w-5 text-brand" />
              </div>
              <div>
                <h2 id={`${id}-titulo`} className="text-xl font-bold leading-tight text-ink">Transferir entre perfis</h2>
                <p className="text-xs text-ink-3">Não conta como faturamento nem como gasto da empresa.</p>
              </div>
            </div>
            <button onClick={onClose} aria-label="Fechar" className="rounded-full bg-white/5 p-2 text-ink-2 transition-colors hover:bg-white/10 hover:text-ink cursor-pointer">
              <X className="h-5 w-5" />
            </button>
          </div>

          <form onSubmit={(e) => { e.preventDefault(); void salvar(); }} className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="mb-2 text-sm font-medium text-ink-2">De</p>
                <p className="truncate rounded-field border border-white/10 bg-white/5 px-4 py-3 text-ink">{rotuloPerfil(origem)}</p>
              </div>
              <div>
                <label htmlFor={`${id}-destino`} className="mb-2 block text-sm font-medium text-ink-2">Para</label>
                <select id={`${id}-destino`} value={destino} onChange={(e) => setDestino(e.target.value)} className={`${campo} cursor-pointer`}>
                  {destinos.map((p) => <option key={p.id} value={p.id}>{rotuloPerfil(p)}</option>)}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor={`${id}-valor`} className="mb-2 block text-sm font-medium text-ink-2">Valor</label>
              <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-sm text-ink-3">R$</span>
                <input
                  id={`${id}-valor`}
                  inputMode="decimal"
                  autoComplete="off"
                  value={valor}
                  onChange={(e) => { setValor(e.target.value); setErroValor(null); }}
                  placeholder="0,00"
                  aria-invalid={!!erroValor}
                  aria-describedby={erroValor ? `${id}-valor-erro` : undefined}
                  className={`${campo} pl-12 font-semibold ${erroValor ? "border-neg focus:border-neg" : ""}`}
                />
              </div>
              {erroValor && <p id={`${id}-valor-erro`} className="mt-1.5 text-xs text-neg">{erroValor}</p>}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor={`${id}-data`} className="mb-2 block text-sm font-medium text-ink-2">Data</label>
                <input id={`${id}-data`} type="date" value={data} onChange={(e) => setData(e.target.value)} className={campo} />
              </div>
              <div>
                <label htmlFor={`${id}-desc`} className="mb-2 block text-sm font-medium text-ink-2">Descrição</label>
                <input id={`${id}-desc`} maxLength={120} value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Opcional" className={campo} />
              </div>
            </div>

            <button
              type="submit"
              disabled={salvando || !destino}
              className="mt-1 flex w-full items-center justify-center gap-2 rounded-field bg-brand py-3.5 font-bold text-canvas transition-all hover:bg-brand-strong active:scale-95 disabled:opacity-50 cursor-pointer"
            >
              {salvando ? <Loader2 className="h-5 w-5 animate-spin" /> : "Transferir"}
            </button>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
