// Sends one Telegram message, repeating a send that failed in a way that can clear by itself: no
// response, 429 or a 5xx. Any other status (a blocked bot, a rejected message) is not repeated.

const RETRY_DELAYS_MS = [1_500, 10_000, 30_000];

export async function postTelegram(body: Record<string, unknown>, tag: string, delays: number[] = RETRY_DELAYS_MS): Promise<boolean> {
  for (let attempt = 0; ; attempt++) {
    let wait = delays[attempt];
    try {
      const resp = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
      if (resp.ok) return true;
      const text = await resp.text().catch(() => '');
      console.error(`${tag} send failed (attempt ${attempt + 1}): ${resp.status} ${text.slice(0, 200)}`);
      if (resp.status !== 429 && resp.status < 500) return false;
      if (resp.status === 429 && wait !== undefined) {
        let after = 0;
        try { after = Number(JSON.parse(text)?.parameters?.retry_after) || 0; } catch {}
        wait = Math.max(wait, Math.min(after, 60) * 1000);
      }
    } catch (e: any) {
      console.error(`${tag} send error (attempt ${attempt + 1}): ${e?.message}`);
    }
    if (wait === undefined) return false;
    await new Promise(r => setTimeout(r, wait));
  }
}
