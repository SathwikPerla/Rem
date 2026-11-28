import { Router } from 'express';
import { z } from 'zod';
import { consultConfigured, organiseConsult, type ConsultCall } from '../consult';
import { guard } from './guard';

export const summaryRouter = Router();

/** Test hook: replaces the Gemini call (tests never reach the network). */
export const consultHook: { call?: ConsultCall; timeoutMs?: number } = {};

const SummaryIn = z.object({
  transcript: z.string().trim().min(1).max(60000),
  /** Removed from the text before it leaves the server. */
  names: z.array(z.string().max(80)).max(4).default([]),
});

/** Sorts one consultation into notes for the doctor to accept or ignore. Nothing is saved here. */
summaryRouter.post('/summarize', guard('visit.parse'), async (req, res) => {
  const body = SummaryIn.safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: 'invalid_request' });
  if (!consultHook.call && !consultConfigured()) return void res.json({ ok: false, reason: 'not_configured' });
  res.json(await organiseConsult(body.data.transcript, body.data.names, consultHook.call, consultHook.timeoutMs));
});
