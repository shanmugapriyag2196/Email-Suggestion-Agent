import { suggestionSchema } from './schema';
import type { Email, Suggestion } from './types';

export class AirtableError extends Error {
  status: number;
  constructor(status: number) {
    super(`Airtable request failed (${status})`);
    this.name = 'AirtableError';
    this.status = status;
  }
}

export type StoredEntry = { suggestion: Suggestion | null; handled: boolean };

/** What the scheduled Claude task sends for each email. */
export type EmailRecord = {
  id: string;
  subject: string;
  fromName: string;
  fromAddress: string;
  receivedAt: string;
  preview: string;
  isRead: boolean;
  outlookLink?: string;
  suggestion: Suggestion;
};

export type StoredEmail = { email: Email; suggestion: Suggestion | null; handled: boolean };

export type Store = {
  getByMessageIds(ids: string[]): Promise<Map<string, StoredEntry>>;
  saveEmails(records: EmailRecord[]): Promise<void>;
  listRecent(limit: number): Promise<StoredEmail[]>;
  setHandled(id: string, handled: boolean): Promise<void>;
};

type Config = { token: string; baseId: string; table: string };
type Row = { id: string; fields: Record<string, unknown> };

const ID_FIELD = 'Message ID';
const CHUNK = 10;
const MAX_LIST = 100;
const MAX_PAGES = 10;

const oneLine = (s: string) => s.replace(/\s*\n\s*/g, ' ').trim();
const lines = (v: unknown) => (typeof v === 'string' ? v.split('\n').map((l) => l.trim()).filter(Boolean) : []);
const quote = (id: string) => `"${id.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

function toEntry(fields: Record<string, unknown>): StoredEntry {
  const parsed = suggestionSchema.safeParse({
    summary: fields.Summary,
    priority: fields.Priority,
    replyNeeded: fields['Reply needed'] === true,
    suggestedReply: fields['Suggested reply'] ?? '',
    keyPoints: lines(fields['Key points']),
    risks: lines(fields.Risks),
  });
  return { suggestion: parsed.success ? parsed.data : null, handled: fields.Handled === true };
}

export function createStore(cfg: Config, fetchImpl: typeof fetch = fetch): Store {
  const base = `https://api.airtable.com/v0/${cfg.baseId}/${encodeURIComponent(cfg.table)}`;
  const headers = { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' };

  async function call(url: string, init: RequestInit = {}): Promise<{ records?: Row[]; offset?: string }> {
    const res = await fetchImpl(url, { ...init, headers, cache: 'no-store' });
    if (!res.ok) throw new AirtableError(res.status);
    return (await res.json()) as { records?: Row[]; offset?: string };
  }

  async function lookupChunk(ids: string[], into: Map<string, StoredEntry>) {
    const formula = `OR(${ids.map((id) => `{${ID_FIELD}}=${quote(id)}`).join(',')})`;
    let offset: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const q = `filterByFormula=${encodeURIComponent(formula)}&pageSize=100` + (offset ? `&offset=${encodeURIComponent(offset)}` : '');
      const data = await call(`${base}?${q}`, { method: 'GET' });
      for (const r of data.records ?? []) {
        const id = r.fields[ID_FIELD];
        if (typeof id === 'string') into.set(id, toEntry(r.fields));
      }
      offset = data.offset;
      if (!offset) return;
    }
  }

  function upsert(fields: Record<string, unknown>) {
    return call(base, {
      method: 'PATCH',
      body: JSON.stringify({ performUpsert: { fieldsToMergeOn: [ID_FIELD] }, records: [{ fields }] }),
    });
  }

  return {
    async getByMessageIds(ids) {
      const out = new Map<string, StoredEntry>();
      const chunks: string[][] = [];
      for (let i = 0; i < ids.length; i += CHUNK) chunks.push(ids.slice(i, i + CHUNK));
      await Promise.all(chunks.map((c) => lookupChunk(c, out)));
      return out;
    },
    async saveEmails(records) {
      for (let i = 0; i < records.length; i += CHUNK) {
        const generatedAt = new Date().toISOString();
        await call(base, {
          method: 'PATCH',
          body: JSON.stringify({
            performUpsert: { fieldsToMergeOn: [ID_FIELD] },
            records: records.slice(i, i + CHUNK).map((r) => ({
              fields: {
                [ID_FIELD]: r.id,
                Subject: r.subject,
                'From name': r.fromName,
                'From address': r.fromAddress,
                'Received at': r.receivedAt,
                Preview: r.preview,
                'Is read': r.isRead,
                ...(r.outlookLink ? { 'Outlook link': r.outlookLink } : {}),
                Summary: r.suggestion.summary,
                Priority: r.suggestion.priority,
                'Reply needed': r.suggestion.replyNeeded,
                'Suggested reply': r.suggestion.suggestedReply,
                'Key points': r.suggestion.keyPoints.map(oneLine).join('\n'),
                Risks: r.suggestion.risks.map(oneLine).join('\n'),
                'Generated at': generatedAt,
              },
            })),
          }),
        });
      }
    },
    async listRecent(limit) {
      const max = Math.min(Math.max(1, Math.floor(limit)), MAX_LIST);
      const q =
        `${encodeURIComponent('sort[0][field]')}=${encodeURIComponent('Received at')}` +
        `&${encodeURIComponent('sort[0][direction]')}=desc&maxRecords=${max}`;
      const data = await call(`${base}?${q}`, { method: 'GET' });
      const out: StoredEmail[] = [];
      for (const r of data.records ?? []) {
        const f = r.fields;
        const id = f[ID_FIELD];
        if (typeof id !== 'string' || typeof f.Subject !== 'string' || typeof f['Received at'] !== 'string') continue;
        const entry = toEntry(f);
        const preview = typeof f.Preview === 'string' ? f.Preview : '';
        out.push({
          email: {
            id,
            subject: f.Subject,
            fromName: typeof f['From name'] === 'string' ? f['From name'] : '',
            fromAddress: typeof f['From address'] === 'string' ? f['From address'] : '',
            receivedAt: f['Received at'],
            isRead: f['Is read'] === true,
            bodyText: preview,
            preview,
            ...(typeof f['Outlook link'] === 'string' && f['Outlook link'].startsWith('https://')
              ? { outlookLink: f['Outlook link'] }
              : {}),
          },
          suggestion: entry.suggestion,
          handled: entry.handled,
        });
      }
      return out;
    },
    async setHandled(id, handled) {
      await upsert({ [ID_FIELD]: id, Handled: handled });
    },
  };
}

export function storeFromEnv(
  env: Record<string, string | undefined> = process.env,
  fetchImpl: typeof fetch = fetch,
): Store | null {
  const token = env.AIRTABLE_TOKEN;
  const baseId = env.AIRTABLE_BASE_ID;
  if (!token || !baseId) return null;
  return createStore({ token, baseId, table: env.AIRTABLE_TABLE || 'Suggestions' }, fetchImpl);
}
