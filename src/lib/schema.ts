import { z } from 'zod';

export const suggestionSchema = z.object({
  summary: z.string(),
  priority: z.enum(['High', 'Medium', 'Low']),
  replyNeeded: z.boolean(),
  suggestedReply: z.string(),
  keyPoints: z.array(z.string()),
  risks: z.array(z.string()),
});
