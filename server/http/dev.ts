import { handleInbound } from '../inbound';
import { releaseDuePlans } from '../planning';
import { tick } from '../scheduler';
import { authedRouter, guard } from './guard';

/** Development helpers: act as the patient/partner phone, and run the plan release and the scheduler at a chosen time. Mounted only when ENABLE_DEV_ROUTES=true (never in production). */
export const devRouter = authedRouter();

devRouter.post('/inbound', guard('dev.use'), async (req, res) => {
  const b = (req.body ?? {}) as { from?: string; text?: string; payload?: string; audio?: string };
  if (!b.from) return void res.status(400).json({ error: 'from_required' });
  // A voice note: `audio` is the base64 clip (WAV, Ogg/Opus ...). Mock WhatsApp has nothing to download, so the bytes come with the message.
  const audio = typeof b.audio === 'string' && b.audio ? Buffer.from(b.audio, 'base64') : undefined;
  await releaseDuePlans(); // what the worker does every 2 seconds: plans whose undo window has passed are released first
  await handleInbound({ from: b.from, id: `dev-${Date.now()}-${Math.random().toString(36).slice(2)}`, at: new Date(), kind: audio ? 'audio' : b.payload ? 'button' : 'text', text: audio ? '' : (b.text ?? ''), payload: b.payload }, new Date(), { audio });
  res.json({ ok: true });
});

devRouter.post('/tick', guard('dev.use'), async (req, res) => {
  const at = (req.body as { at?: string })?.at;
  await releaseDuePlans(at ? new Date(at) : new Date());
  await tick(at ? new Date(at) : new Date());
  res.json({ ok: true });
});
