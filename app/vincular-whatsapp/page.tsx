"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { supabase } from "../../lib/supabase";

type Estado = "carregando" | "ok" | "erro";

/**
 * Destino do link mágico enviado pelo WhatsApp a quem já tinha conta no beta.
 * O Supabase troca o link por uma sessão (hash da URL); com ela, o token do
 * pedido vai para o servidor, que liga o número à conta.
 */
export default function VincularWhatsApp() {
  const [estado, setEstado] = useState<Estado>("carregando");
  const [mensagem, setMensagem] = useState("");

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("t") || "";
    let feito = false;

    async function vincular() {
      if (feito) return;
      const { data } = await supabase.auth.getSession();
      const jwt = data.session?.access_token;
      if (!jwt) return; // espera o onAuthStateChange
      feito = true;
      try {
        const res = await fetch("/api/whatsapp/vincular", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
          body: JSON.stringify({ token }),
        });
        const body = await res.json().catch(() => ({}));
        if (res.ok) {
          setEstado("ok");
        } else {
          setEstado("erro");
          setMensagem(body.error || "Não consegui ligar agora. Tente de novo.");
        }
      } catch {
        setEstado("erro");
        setMensagem("Sem conexão. Tente de novo.");
      }
    }

    const { data: sub } = supabase.auth.onAuthStateChange(() => { void vincular(); });
    void vincular();
    // Sem sessão depois de alguns segundos: o link venceu ou já foi usado.
    const timer = setTimeout(() => {
      if (!feito) {
        setEstado("erro");
        setMensagem("Este link venceu ou já foi usado. Mande o código de convite de novo no WhatsApp.");
      }
    }, 8000);
    return () => { sub.subscription.unsubscribe(); clearTimeout(timer); };
  }, []);

  return (
    <main className="min-h-[100dvh] bg-canvas flex items-center justify-center p-6">
      <div className="max-w-sm w-full bg-surface border border-white/10 rounded-card p-8 text-center space-y-4">
        {estado === "carregando" && (
          <>
            <Loader2 className="w-10 h-10 mx-auto animate-spin text-brand" />
            <p className="text-ink">Ligando seu WhatsApp ao Nexa…</p>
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
