import type { Email, Suggestion } from './types';

export type Item = { email: Email; suggestion: Suggestion | null; handled: boolean };
export type Filter = 'all' | 'needsReply' | 'high' | 'handled';

const needsReply = (i: Item) => !i.handled && i.suggestion?.replyNeeded === true;
const isHigh = (i: Item) => !i.handled && i.suggestion?.priority === 'High';

export function applyFilter(items: Item[], filter: Filter): Item[] {
  switch (filter) {
    case 'needsReply':
      return items.filter(needsReply);
    case 'high':
      return items.filter(isHigh);
    case 'handled':
      return items.filter((i) => i.handled);
    default:
      return items;
  }
}

export function computeStats(items: Item[]) {
  return {
    newCount: items.filter((i) => !i.email.isRead).length,
    needsReply: items.filter(needsReply).length,
    high: items.filter(isHigh).length,
  };
}
