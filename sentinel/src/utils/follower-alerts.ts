// Private alerts to the people who follow a protocol. They get the same card, words and links as the
// public channel, straight away, with a button that opens their own alert settings in the bot.

import { matchMoneyFollowers, matchSubscribersForAlert, touchNotified, type EventType, type Severity, type Subscription } from '../subscriptions';
import { ready, sendPost } from './broadcast';
import type { Post } from './broadcast-text';
import { moneyAlertsOpen } from './money-alerts';

export interface FollowedEvent { protocol: string; severity: Severity; type?: EventType | EventType[] }

export const sendToFollowers = (event: FollowedEvent, post: Post): Promise<number> =>
  sendTo(() => matchSubscribersForAlert(event), `${event.severity} ${event.protocol}`, post);

/** Only people who asked for money alerts, and nobody until an admin has switched them on. */
export const sendMoneyAlert = (protocol: string, post: Post): Promise<number> =>
  sendTo(() => (moneyAlertsOpen() ? matchMoneyFollowers(protocol) : []), `money ${protocol}`, post);

async function sendTo(find: () => { userId: string; subscription: Subscription }[], what: string, post: Post): Promise<number> {
  if (!process.env.TELEGRAM_BOT_TOKEN) return 0;
  let sent = 0;
  try {
    const matches = find();
    if (!matches.length) return 0;
    const message = ready(post, [[{ text: 'My alerts', callback_data: 'cmd:mysubs' }]]);
    for (const { userId, subscription } of matches) {
      if (await sendPost({ chat_id: subscription.chatId }, message, `[SUBS] ${userId}`) === 'failed') continue;
      touchNotified(userId);
      sent++;
    }
    console.log(`[SUBS] ${what}: sent to ${sent} of ${matches.length} follower(s)`);
  } catch (e: any) {
    console.error('[SUBS] private alert failed:', e?.message);
  }
  return sent;
}
