import 'server-only';
import { toTemplateParam } from './open-finance';

/**
 * Envio pela WhatsApp Cloud API OFICIAL (Meta). Nada de API não oficial por
 * QR code: elas violam os termos do WhatsApp e o número pode ser banido.
 */
const API_VERSION = process.env.WHATSAPP_API_VERSION || 'v23.0';

interface SendResult {
  ok: boolean;
  errorCode?: number;
}

async function send(payload: Record<string, unknown>): Promise<SendResult> {
  const res = await fetch(
    `https://graph.facebook.com/${API_VERSION}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ messaging_product: 'whatsapp', ...payload }),
    },
  );
  if (res.ok) return { ok: true };
  const data = (await res.json().catch(() => ({}))) as { error?: { code?: number } };
  return { ok: false, errorCode: data.error?.code };
}

/**
 * Tenta texto livre primeiro: é grátis dentro da janela de 24h que se abre
 * quando o dono manda qualquer mensagem para o número do Nexa. Fora da janela
 * a Meta devolve 131047 e só aceita template aprovado (pago, centavos).
 */
/** `true` só quando a Meta aceitou a mensagem (texto ou template). */
export async function sendWhatsApp(to: string, text: string): Promise<boolean> {
  if (!process.env.WHATSAPP_TOKEN || !process.env.WHATSAPP_PHONE_NUMBER_ID) return false;

  const first = await send({ to, type: 'text', text: { body: text, preview_url: false } });
  if (first.ok) return true;

  const template = process.env.WHATSAPP_TEMPLATE_NAME;
  if (first.errorCode === 131047 && template) {
    const viaTemplate = await send({
      to,
      type: 'template',
      template: {
        name: template,
        language: { code: process.env.WHATSAPP_TEMPLATE_LANG || 'pt_BR' },
        components: [{ type: 'body', parameters: [{ type: 'text', text: toTemplateParam(text) }] }],
      },
    });
    // Só o código: o corpo do erro da Meta ecoa o número e o texto enviado.
    if (!viaTemplate.ok) console.error('WhatsApp (template) falhou, código', viaTemplate.errorCode);
    return viaTemplate.ok;
  }
  console.error('WhatsApp falhou, código', first.errorCode);
  return false;
}
