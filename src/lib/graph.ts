import type { Email } from './types';

const GRAPH = 'https://graph.microsoft.com/v1.0';
const SELECT = 'id,subject,from,receivedDateTime,isRead,bodyPreview,body';

export class GraphError extends Error {
  status: number;
  constructor(status: number, message = `Graph request failed (${status})`) {
    super(message);
    this.name = 'GraphError';
    this.status = status;
  }
}

const ENTITIES: Record<string, string> = {
  '&nbsp;': ' ',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
};

const MAX_HTML_CHARS = 200_000;
export const MAX_BODY_TEXT = 20_000;

/** Removes <style>/<script> blocks in linear time (an unclosed block drops the rest). */
function stripBlocks(html: string): string {
  const lower = html.toLowerCase();
  let out = '';
  let i = 0;
  for (;;) {
    const style = lower.indexOf('<style', i);
    const script = lower.indexOf('<script', i);
    const starts = [style, script].filter((n) => n !== -1);
    if (starts.length === 0) return out + html.slice(i);
    const j = Math.min(...starts);
    out += html.slice(i, j);
    const close = lower.indexOf(j === style ? '</style' : '</script', j);
    if (close === -1) return out;
    const end = lower.indexOf('>', close);
    if (end === -1) return out;
    i = end + 1;
  }
}

/** Removes tags in linear time (a '<' with no later '>' is kept as text). */
function stripTags(html: string): string {
  let out = '';
  let i = 0;
  for (;;) {
    const lt = html.indexOf('<', i);
    if (lt === -1) return out + html.slice(i);
    const gt = html.indexOf('>', lt);
    if (gt === -1) return out + html.slice(i);
    out += html.slice(i, lt);
    i = gt + 1;
  }
}

function codePoint(n: number): string {
  return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
}

export function htmlToText(html: string): string {
  const withBreaks = stripBlocks(html.slice(0, MAX_HTML_CHARS)).replace(
    /<br\s*\/?>|<\/(p|div|li|tr|h[1-6])>/gi,
    '\n',
  );
  return stripTags(withBreaks)
    .replace(/&(nbsp|lt|gt|quot|apos|#39);/g, (m) => ENTITIES[m] ?? m)
    .replace(/&#(\d{1,8});/g, (_, n) => codePoint(Number(n)))
    .replace(/&amp;/g, '&')
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

type GraphMessage = {
  id: string;
  subject?: string | null;
  from?: { emailAddress?: { name?: string; address?: string } };
  receivedDateTime: string;
  isRead?: boolean;
  bodyPreview?: string;
  body?: { contentType?: string; content?: string };
};

function toEmail(m: GraphMessage): Email {
  const content = m.body?.content ?? '';
  const isHtml = (m.body?.contentType ?? '').toLowerCase() === 'html';
  const addr = m.from?.emailAddress;
  return {
    id: m.id,
    subject: m.subject?.trim() || '(no subject)',
    fromName: addr?.name || addr?.address || 'Unknown sender',
    fromAddress: addr?.address ?? '',
    receivedAt: m.receivedDateTime,
    isRead: m.isRead ?? false,
    bodyText: (isHtml ? htmlToText(content) : content.trim()).slice(0, MAX_BODY_TEXT),
    preview: m.bodyPreview ?? '',
  };
}

function query(params: Record<string, string>): string {
  return Object.entries(params)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
}

function headers(accessToken: string): Record<string, string> {
  return { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' };
}

export async function fetchRecentEmails(
  accessToken: string,
  top = 25,
  fetchImpl: typeof fetch = fetch,
): Promise<Email[]> {
  const url =
    `${GRAPH}/me/mailFolders/inbox/messages?` +
    query({ $top: String(top), $orderby: 'receivedDateTime desc', $select: SELECT });
  const res = await fetchImpl(url, { method: 'GET', headers: headers(accessToken), cache: 'no-store' });
  if (!res.ok) throw new GraphError(res.status);
  const data = (await res.json()) as { value?: GraphMessage[] };
  return (data.value ?? []).map(toEmail);
}

export async function fetchEmailById(
  accessToken: string,
  id: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Email | null> {
  const url = `${GRAPH}/me/messages/${encodeURIComponent(id)}?${query({ $select: SELECT })}`;
  const res = await fetchImpl(url, { method: 'GET', headers: headers(accessToken), cache: 'no-store' });
  if (res.status === 404) return null;
  if (!res.ok) throw new GraphError(res.status);
  return toEmail((await res.json()) as GraphMessage);
}
