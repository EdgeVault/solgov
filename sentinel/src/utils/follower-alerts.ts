// Private alerts to the people who follow a protocol. They get the same card, words and links as the
// public channel, straight away, with a button that opens their own alert settings in the bot.

import { matchSubscribersForAlert, touchNotified, type EventType, type Severity } from '../subscriptions';
import { ready, sendPost } from './broadcast';
import type { Post } from './broadcast-text';

export interface FollowedEvent { protocol: string; severity: Severity; type?: EventType | EventType[] }

export async function sendToFollowers(event: FollowedEvent, post: Post): Promise<number> {
  if (!process.env.TELEGRAM_BOT_TOKEN) return 0;
  let sent = 0;
  try {
    const matches = matchSubscribersForAlert(event);
    if (!matches.length) return 0;
    const message = ready(post, [[{ text: 'My alerts', callback_data: 'cmd:mysubs' }]]);
    for (const { userId, subscription } of matches) {
      if (await sendPost({ chat_id: subscription.chatId }, message, `[SUBS] ${userId}`) === 'failed') continue;
      touchNotified(userId);
      sent++;
    }
    console.log(`[SUBS] ${event.severity} ${event.protocol}: sent to ${sent} of ${matches.length} follower(s)`);
  } catch (e: any) {
    console.error('[SUBS] private alert failed:', e?.message);
  }
  return sent;
}
