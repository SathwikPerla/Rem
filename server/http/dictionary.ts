import { teachableWord } from '@rem/core';
import { Router } from 'express';
import { z } from 'zod';
import { auditRequest } from '../audit';
import { readDictionary, writeDictionary } from '../dictionary';
import { clean } from './clinic';
import { guard } from './guard';

export const dictionaryRouter = Router();

const DictIn = z.object({ entries: z.array(z.object({ heard: clean(60), correct: clean(60) })).max(500).optional(), share: z.boolean().optional() });

/** The doctor's own taught words, kept on the server so they follow the doctor to any device (PRODUCT_PLAN 4.2). */
dictionaryRouter.get('/dictionary', guard('dictionary.manage'), async (req, res) => void res.json(await readDictionary(req.ctx!.user.id)));

/** `share` is "Help improve Rem's medicine list (anonymous)": it stays off until the doctor turns it on. */
dictionaryRouter.put('/dictionary', guard('dictionary.manage'), async (req, res) => {
  const body = DictIn.safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: 'invalid_request' });
  const { entries, share } = body.data;
  if (entries?.some((e) => !teachableWord(e.heard) || /\d/.test(e.correct))) return void res.status(400).json({ error: 'invalid_dictionary_entry' });
  const out = await writeDictionary(req.ctx!.user.id, { entries, share });
  if (share !== undefined) await auditRequest(req, 'dictionary.share', { metadata: { share } });
  res.json(out);
});
