"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2, MessageCircle, XCircle } from "lucide-react";
import { supabase } from "../../lib/supabase";

type Estado = "carregando" | "confirmar" | "ligando" | "ok" | "erro";

/**
 * Destino do link mágico enviado pelo WhatsApp a quem já tinha conta no beta.
 * O Supabase troca o link por uma sessão (hash da URL). Com ela, a página
 * mostra o número que pediu a ligação e só liga depois do clique em
 * "Ligar este número": quem recebeu um e-mail que não pediu não liga o número
 * de um estranho à própria conta sem perceber.
 */
export default function VincularWhatsApp() {
  const [estado, setEstado] = useState<Estado>("carregando");
  const [mensagem, setMensagem] = useState("");
  const [telefone, setTelefone] = useState("");
  const jwt = useRef<string | null>(null);
  const token = useRef("");

  async function chamar(confirmar: boolean) {
    const res = await fetch("/api/whatsapp/vincular", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt.current}` },
      body: JSON.stringify({ token: token.current, confirmar }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || "Não consegui ligar agora. Tente de novo.");
    return body as { phone?: string; ok?: boolean };
  }

  useEffect(() => {
    token.current = new URLSearchParams(window.location.search).get("t") || "";
    let iniciado = false;

    async function iniciar() {
      // Marca antes do await: getSession direto e onAuthStateChange chegam
      // juntos, e dois POSTs fariam o segundo falhar depois do primeiro ligar.
      if (iniciado) return;
      iniciado = true;
      const { data } = await supabase.auth.getSession();
      if (!data.session) { iniciado = false; return; } // espera o onAuthStateChange
      jwt.current = data.session.access_token;
      try {
        const r = await chamar(false);
        setTelefone(r.phone || "");
        setEstado("confirmar");
      } catch (e) {
        setEstado("erro");
        setMensagem(e instanceof Error ? e.message : "Sem conexão. Tente de novo.");
      }
    }

    const { data: sub } = supabase.auth.onAuthStateChange(() => { void iniciar(); });
    void iniciar();
    // Sem sessão depois de alguns segundos: o link venceu ou já foi usado.
    const timer = setTimeout(() => {
      if (!iniciado) {
        setEstado("erro");
        setMensagem("Este link venceu ou já foi usado. Mande o código de convite de novo no WhatsApp.");
      }
    }, 8000);
    return () => { sub.subscription.unsubscribe(); clearTimeout(timer); };
  }, []);

  async function confirmar() {
    setEstado("ligando");
    try {
      await chamar(true);
      setEstado("ok");
    } catch (e) {
      setEstado("erro");
      setMensagem(e instanceof Error ? e.message : "Sem conexão. Tente de novo.");
    }
  }

  return (
    <main className="min-h-[100dvh] bg-canvas flex items-center justify-center p-6">
      <div className="max-w-sm w-full bg-surface border border-white/10 rounded-card p-8 text-center space-y-4">
        {estado === "carregando" && (
          <>
            <Loader2 className="w-10 h-10 mx-auto animate-spin text-brand" />
            <p className="text-ink">Conferindo o seu link…</p>
          </>
        )}
        {(estado === "confirmar" || estado === "ligando") && (
          <>
            <MessageCircle className="w-12 h-12 mx-auto text-brand" />
            <h1 className="text-xl font-bold text-ink">Ligar este WhatsApp à sua conta?</h1>
            <p className="text-2xl font-semibold text-ink tabular-nums">{telefone}</p>
            <p className="text-ink-2 text-sm">
              Depois disso, este número poderá registrar lançamentos e ver o resumo da sua conta.
              Se você não pediu isso pelo WhatsApp, apenas feche esta página.
            </p>
            <button
              type="button"
              onClick={confirmar}
              disabled={estado === "ligando"}
              className="w-full bg-brand hover:bg-brand-strong text-canvas font-bold py-3.5 rounded-field flex items-center justify-center gap-2 transition-all disabled:opacity-50"
            >
              {estado === "ligando" ? <Loader2 className="w-5 h-5 animate-spin" /> : "Ligar este número"}
            </button>
          </>
        )}
        {estado === "ok" && (
          <>
            <CheckCircle2 className="w-12 h-12 mx-auto text-brand" />
            <h1 className="text-xl font-bold text-ink">WhatsApp ligado!</h1>
            <p className="text-ink-2 text-sm">Pode voltar para o WhatsApp e mandar seu primeiro lançamento.</p>
            <Link href="/" className="inline-block text-brand text-sm font-medium">Abrir o painel</Link>
          </>
        )}
        {estado === "erro" && (
          <>
            <XCircle className="w-12 h-12 mx-auto text-red-400" />
            <h1 className="text-xl font-bold text-ink">Não deu certo</h1>
            <p className="text-ink-2 text-sm">{mensagem}</p>
          </>
        )}
      </div>
    </main>
  );
}
