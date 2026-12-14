import type { Email } from '@/lib/types';

export function EmailDetail({ email }: { email: Email }) {
  return (
    <article className="card email-detail">
      <h2>{email.subject}</h2>
      <p className="meta">
        From <strong>{email.fromName || email.fromAddress}</strong>
        {email.fromAddress && email.fromName ? <> &lt;{email.fromAddress}&gt;</> : null} ·{' '}
        {new Date(email.receivedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
      </p>
      <h4>Preview</h4>
      <pre className="body">{email.bodyText || '(no preview)'}</pre>
      {email.outlookLink && (
        <p className="small">
          <a href={email.outlookLink} target="_blank" rel="noopener noreferrer">Open in Outlook</a> to read the full email.
        </p>
      )}
    </article>
  );
}
