import { Router } from 'express';
import { z } from 'zod';
import { llmConfigured, llmParse, type LlmCall } from '../llm';
import { guard } from './guard';

export const parseRouter = Router();

/** Test hook: replaces the provider call (tests never reach a real LLM). */
export const llmHook: { call?: LlmCall; timeoutMs?: number } = {};

const ParseIn = z.object({
  /** Only the dictation segment the rules could not settle: no patient header, no phone number. */
  segment: z.string().trim().min(1).max(2000),
  normalized: z.string().max(2000).default(''),
  custom: z.array(z.string().max(60)).max(500).default([]),
});

/**
 * PRODUCT_PLAN F10: the LLM runs on the server only, and only when the rules left unknown or ambiguous names. 8 s timeout. The answer is
 * `{ source: 'llm', parsed }` after validation, or `{ source: 'rules' }` and the client keeps what the rule parser made.
 */
parseRouter.post('/parse', guard('visit.parse'), async (req, res) => {
  const body = ParseIn.safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: 'invalid_request' });
  if (!llmHook.call && !llmConfigured()) return void res.json({ source: 'rules' });
  const parsed = await llmParse(body.data.segment, body.data.normalized || body.data.segment, body.data.custom, llmHook.call, llmHook.timeoutMs);
  res.json(parsed ? { source: 'llm', parsed } : { source: 'rules' });
});
