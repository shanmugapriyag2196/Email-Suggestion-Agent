import type { Email } from '@/lib/types';

export function EmailDetail({ email }: { email: Email }) {
  return (
    <article className="card email-detail">
      <h2>{email.subject}</h2>
      <p className="meta">
        From <strong>{email.fromName}</strong> &lt;{email.fromAddress}&gt; ·{' '}
        {new Date(email.receivedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
      </p>
      <pre className="body">{email.bodyText || '(empty body)'}</pre>
    </article>
  );
}
