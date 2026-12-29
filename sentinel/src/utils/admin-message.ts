// A private message to the people who run solgov: to each admin's own chat with the bot, or to the risk team
// thread when no admin is set.

import { postTelegram } from './telegram-post';

const RISK_TEAM_THREAD = 75;

export async function tellAdmins(text: string, tag: string): Promise<boolean> {
  const ids = (process.env.SOLGOV_BOT_ADMIN_IDS || '').split(',').map(s => s.trim()).filter(s => /^\d+$/.test(s));
  const rest = { text, parse_mode: 'HTML', disable_web_page_preview: true };
  const sent = await Promise.all(ids.map(chat_id => postTelegram({ chat_id, ...rest }, tag)));
  if (sent.some(Boolean)) return true;
  const chat = process.env.TELEGRAM_CHAT_ID;
  return !!chat && postTelegram({ chat_id: chat, message_thread_id: RISK_TEAM_THREAD, ...rest }, tag);
}
