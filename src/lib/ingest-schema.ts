import { z } from 'zod';

export const MAX_BATCH = 25;
export const MAX_CHECK_IDS = 50;
export const MAX_PREVIEW = 1000;
export const MAX_BODY_BYTES = 1_000_000;

const id = z.string().min(1).max(512);

const suggestion = z.object({
  summary: z.string().min(1).max(2000),
  priority: z.enum(['High', 'Medium', 'Low']),
  replyNeeded: z.boolean(),
  suggestedReply: z.string().max(10_000),
  keyPoints: z.array(z.string().max(500)).max(20),
  risks: z.array(z.string().max(500)).max(20),
});

const email = z.object({
  id,
  subject: z.string().max(500),
  fromName: z.string().max(200),
  fromAddress: z.string().max(320),
  receivedAt: z
    .string()
    .refine((s) => !Number.isNaN(Date.parse(s)), 'invalid date')
    .transform((s) => new Date(s).toISOString()),
  preview: z.string().transform((s) => s.slice(0, MAX_PREVIEW)),
  isRead: z.boolean(),
  outlookLink: z
    .string()
    .max(2000)
    .refine((s) => s.startsWith('https://'), 'must be https')
    .optional(),
  suggestion,
});

export const ingestBody = z.object({
  emails: z
    .array(email)
    .min(1)
    .max(MAX_BATCH)
    // Airtable rejects a request that upserts the same Message ID twice: keep the last copy of each.
    .transform((list) => {
      const byId = new Map<string, (typeof list)[number]>();
      for (const e of list) {
        byId.delete(e.id);
        byId.set(e.id, e);
      }
      return [...byId.values()];
    }),
});
export const checkBody = z.object({ ids: z.array(id).max(MAX_CHECK_IDS) });

/** Reads and parses a JSON body, refusing anything over MAX_BODY_BYTES. Returns undefined when invalid. */
export async function readJson(req: Request): Promise<unknown | undefined> {
  try {
    const text = await req.text();
    if (text.length > MAX_BODY_BYTES) return undefined;
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
