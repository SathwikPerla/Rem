import { Router } from 'express';
import { z } from 'zod';
import { isPatientLang } from '@rem/core';
import { PHOTO_TYPES, consultConfigured, organiseConsult, type ConsultCall } from '../consult';
import { guard } from './guard';

export const summaryRouter = Router();

/** Test hook: replaces the Gemini call (tests never reach the network). */
export const consultHook: { call?: ConsultCall; timeoutMs?: number } = {};

const SummaryIn = z.object({
  transcript: z.string().trim().max(60000).default(''),
  /** Removed from the text before it leaves the server. */
  names: z.array(z.string().max(80)).max(4).default([]),
  /** The doctor's written prescription: up to 4 photos or PDFs, base64, about 8 MB each at most. Read once, never stored. */
  photos: z.array(z.object({ mime: z.enum(PHOTO_TYPES), data: z.string().min(16).max(11_000_000).regex(/^[A-Za-z0-9+/]+=*$/) })).max(4).default([]),
  /** The patient's language, for the lines that go to the patient. */
  language: z.string().refine(isPatientLang).optional(),
}).refine((b) => b.transcript.length > 0 || b.photos.length > 0, { message: 'transcript or photo required' });

/** Sorts one consultation (what was said and what the doctor wrote) into notes for the doctor to accept or ignore. Nothing is saved here. */
summaryRouter.post('/summarize', guard('visit.parse'), async (req, res) => {
  const body = SummaryIn.safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: 'invalid_request' });
  if (!consultHook.call && !consultConfigured()) return void res.json({ ok: false, reason: 'not_configured' });
  const { transcript, names, photos, language } = body.data;
  res.json(await organiseConsult(transcript, names, consultHook.call, consultHook.timeoutMs, { photos, language }));
});
