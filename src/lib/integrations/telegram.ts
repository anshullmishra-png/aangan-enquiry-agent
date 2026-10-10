// Telegram Bot API over fetch. Plain text (no parse_mode) so caller-provided text can't break formatting.

export const telegramConfigured = () => Boolean(process.env.TELEGRAM_BOT_TOKEN);

export async function sendTelegram(chatId: string, text: string): Promise<{ messageId: string }> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not set");
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
  });
  const body = (await res.json().catch(() => null)) as { ok?: boolean; description?: string; result?: { message_id?: number } } | null;
  if (!res.ok || !body?.ok) {
    const retryAfter = res.headers.get("retry-after");
    throw new Error(`Telegram ${res.status}: ${body?.description ?? "request failed"}${retryAfter ? ` (retry after ${retryAfter}s)` : ""}`);
  }
  return { messageId: String(body.result?.message_id ?? "") };
}
