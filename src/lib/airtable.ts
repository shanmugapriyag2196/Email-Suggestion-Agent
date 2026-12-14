import { suggestionSchema } from './suggest';
import type { Suggestion } from './types';

export class AirtableError extends Error {
  status: number;
  constructor(status: number) {
    super(`Airtable request failed (${status})`);
    this.name = 'AirtableError';
    this.status = status;
  }
}

export type StoredEntry = { suggestion: Suggestion | null; handled: boolean };

export type Store = {
  getByMessageIds(ids: string[]): Promise<Map<string, StoredEntry>>;
  saveSuggestion(id: string, suggestion: Suggestion): Promise<void>;
  setHandled(id: string, handled: boolean): Promise<void>;
};

type Config = { token: string; baseId: string; table: string };
type Row = { id: string; fields: Record<string, unknown> };

const ID_FIELD = 'Message ID';
const CHUNK = 10;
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
    async saveSuggestion(id, s) {
      await upsert({
        [ID_FIELD]: id,
        Summary: s.summary,
        Priority: s.priority,
        'Reply needed': s.replyNeeded,
        'Suggested reply': s.suggestedReply,
        'Key points': s.keyPoints.map(oneLine).join('\n'),
        Risks: s.risks.map(oneLine).join('\n'),
        'Generated at': new Date().toISOString(),
      });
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
