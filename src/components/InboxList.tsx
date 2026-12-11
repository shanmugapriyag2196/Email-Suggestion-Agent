import type { Item } from '@/lib/filters';

function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const today = new Date();
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

type Props = { items: Item[]; selectedId: string | null; onSelect: (id: string) => void };

export function InboxList({ items, selectedId, onSelect }: Props) {
  return (
    <ul className="inbox" aria-label="Inbox">
      {items.map(({ email, suggestion, handled }) => (
        <li key={email.id}>
          <button
            type="button"
            className={`row${email.id === selectedId ? ' selected' : ''}${email.isRead ? '' : ' unread'}${handled ? ' handled' : ''}`}
            onClick={() => onSelect(email.id)}
            aria-current={email.id === selectedId}
          >
            <span className="row-top">
              <span className="sender">{email.fromName}</span>
              <span className="when">{formatWhen(email.receivedAt)}</span>
            </span>
            <span className="subject">{email.subject}</span>
            <span className="row-bottom">
              <span className="preview">{email.preview}</span>
              {suggestion && (
                <span className={`badge ${suggestion.priority.toLowerCase()}`}>{suggestion.priority}</span>
              )}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
