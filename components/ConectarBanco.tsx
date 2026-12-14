"use client";

import { useEffect, useState } from "react";
import { getAccessToken } from "../lib/session";
import { OPEN_FINANCE_ENABLED, PLUGGY_SANDBOX } from "../lib/features";
import { toast } from "./Toast";

/**
 * Open Finance no cliente: um hook que diz se a conta pode ver o item
 * "Conectar banco" e uma função que abre o widget oficial da Pluggy.
 *
 * Não é um botão próprio de propósito. No celular a Visão Geral só tem o menu
 * "Mais ferramentas" no topo (ver o comentário dos atalhos em app/page.tsx);
 * um chip a mais ali desfaria essa decisão. Então o recurso entra como item
 * do menu, que existe nas duas larguras.
 */
export function useOpenFinanceDisponivel(): boolean {
  const [ok, setOk] = useState(false);

  useEffect(() => {
    if (!OPEN_FINANCE_ENABLED) return;
    let vivo = true;
    (async () => {
      const token = await getAccessToken();
      if (!token) return;
      try {
        const res = await fetch("/api/pluggy/connect-token", { headers: { Authorization: `Bearer ${token}` } });
        const json = (await res.json().catch(() => ({}))) as { enabled?: boolean };
        if (vivo) setOk(json.enabled === true);
      } catch {
        // Falha de rede: o item só não aparece. Nada a avisar.
      }
    })();
    return () => {
      vivo = false;
    };
  }, []);

  return ok;
}

let abrindo = false;

export async function conectarBanco(): Promise<void> {
  // Dois toques rápidos abririam dois widgets sobrepostos.
  if (abrindo) return;
  abrindo = true;
  try {
    const token = await getAccessToken();
    if (!token) {
      window.location.href = "/login";
      return;
    }
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

    const res = await fetch("/api/pluggy/connect-token", { method: "POST", headers, body: "{}" });
    const { accessToken, error } = (await res.json().catch(() => ({}))) as { accessToken?: string; error?: string };
    if (!accessToken) {
      toast(error || "Não foi possível iniciar a conexão.", "error");
      return;
    }

    // Import dinâmico: o SDK só é baixado por quem de fato abre o widget.
    const { PluggyConnect } = await import("pluggy-connect-sdk");
    const widget = new PluggyConnect({
      connectToken: accessToken,
      includeSandbox: PLUGGY_SANDBOX,
      onSuccess: async ({ item }) => {
        const salvo = await fetch("/api/pluggy/items", {
          method: "POST",
          headers,
          body: JSON.stringify({ itemId: item.id }),
        }).catch(() => null);
        if (salvo?.ok) {
          toast("Banco conectado. As movimentações chegam ao Nexa em alguns minutos.", "success");
        } else {
          // O webhook item/created ainda pode vincular; não é perda.
          toast("Banco conectado, mas o vínculo ainda não foi confirmado. Confira em alguns minutos.", "warning");
        }
      },
      onError: (err) => {
        // O motivo mais comum na primeira vez: o domínio não está liberado
        // em "Allowed origins" no painel da Pluggy.
        if (err.code === "CONNECT_EMBED_ORIGIN_NOT_ALLOWED") {
          toast("Este endereço ainda não foi liberado no painel da Pluggy.", "error");
        } else if (!err.data?.item) {
          toast("Não foi possível conectar o banco agora.", "error");
        }
      },
    });
    await widget.init();
  } catch {
    toast("Não foi possível conectar o banco agora.", "error");
  } finally {
    abrindo = false;
  }
}
