import type { RequestHandler } from 'express';
import { log } from '../log';
import { prescriptionForLink } from '../rxSms';

/**
 * GET /api/p/:token: the prescription PDF behind the link in the prescription SMS. No login: the signed, expiring token is the key, and it opens
 * only that one visit.
 */
export const rxPdfLink: RequestHandler = async (req, res) => {
  const hit = await prescriptionForLink(String(req.params.token ?? ''));
  if (!hit) return void res.status(404).type('text/plain').send('This link has expired or is not valid. Ask your clinic to send the prescription again.');
  log.info('rx_link_opened', { visitId: hit.visitId });
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.setHeader('Content-Disposition', `inline; filename="${hit.filename}"`);
  res.type('application/pdf').send(hit.pdf);
};
