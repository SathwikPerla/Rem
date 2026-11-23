import PDFDocument from 'pdfkit';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { T, planLine } from '../src/lib/i18n';
import type { Lang } from '../src/types';
import { waNumber } from './crypto';
import { db } from './db';
import type { Patient } from './generated/client';
import { itemsOf, patientPhone } from './helpers';
import * as wa from './whatsapp';
import { S } from './strings';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'fonts');
const FONT: Record<Lang, string> = { en: 'NotoSans-Regular.ttf', hi: 'NotoSansDevanagari-Regular.ttf', te: 'NotoSansTelugu-Regular.ttf', ta: 'NotoSansTamil-Regular.ttf', kn: 'NotoSansKannada-Regular.ttf' };
const LATIN = /[\x00-\x7F–—•‘’“”]/;

/** Draw text where Latin runs (medicine names, digits) use Noto Sans and the rest uses the patient's script font. */
function mixed(doc: PDFKit.PDFDocument, text: string, lang: Lang, size: number, opts: PDFKit.Mixins.TextOptions = {}) {
  doc.fontSize(size);
  const runs: { latin: boolean; s: string }[] = [];
  for (const ch of text) {
    const latin = LATIN.test(ch) || (/\s/.test(ch) && runs.at(-1)?.latin !== false);
    if (runs.length && runs[runs.length - 1].latin === latin) runs[runs.length - 1].s += ch;
    else runs.push({ latin, s: ch });
  }
  runs.forEach((r, i) => doc.font(r.latin || lang === 'en' ? 'latin' : 'script').text(r.s, { ...opts, continued: i < runs.length - 1 }));
  if (!runs.length) doc.text('', opts);
}

export async function buildRecordsPdf(p: Patient): Promise<Buffer | null> {
  const lang = p.language as Lang;
  const visits = await db.visit.findMany({ where: { patientId: p.id }, orderBy: { date: 'desc' }, include: { doctor: true, doseEvents: true } });
  if (!visits.length) return null;
  const doc = new PDFDocument({ size: 'A4', margin: 48 });
  doc.registerFont('latin', join(dir, FONT.en));
  doc.registerFont('script', join(dir, FONT[lang]));
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((res) => doc.on('end', () => res(Buffer.concat(chunks))));
  const pdf = S[lang].pdf;
  mixed(doc, pdf.title, lang, 20);
  doc.moveDown(0.3);
  const phone = patientPhone(p);
  mixed(doc, `${pdf.patient}: ${p.name} (${phone.slice(0, 2)}xxxxxx${phone.slice(-2)})`, lang, 11);
  mixed(doc, `${pdf.generated}: ${new Date().toLocaleDateString('en-IN')}`, lang, 9, { align: 'left' });
  for (const v of visits) {
    doc.moveDown(0.8);
    mixed(doc, `${pdf.visit}: ${v.date.toLocaleDateString('en-IN')}   ${pdf.doctor}: ${v.doctor.name}`, lang, 12);
    doc.moveDown(0.2);
    const items = itemsOf(v.items);
    items.forEach((it, i) => mixed(doc, `${i + 1}. ${planLine(it, lang)}`, lang, 10.5));
    const due = v.doseEvents.filter((e) => e.tracked && e.scheduledTime.getTime() <= Date.now());
    const taken = due.filter((e) => e.status === 'taken').length;
    const missed = due.filter((e) => e.status === 'missed').length;
    doc.moveDown(0.2);
    mixed(doc, `${pdf.adherence}: ${taken} / ${due.length}  (${taken} ${pdf.taken}, ${missed} ${pdf.missed})`, lang, 9.5);
    if (doc.y > 740) doc.addPage();
  }
  doc.end();
  return done;
}

/** "send my records": the patient's own full history as a PDF on WhatsApp. Only ever sent to the patient's own number. */
export async function sendRecords(p: Patient) {
  const lang = p.language as Lang;
  const buf = await buildRecordsPdf(p);
  const to = waNumber(patientPhone(p));
  if (!buf) {
    const r = await wa.sendText(to, S[lang].recordsNone);
    await db.message.create({ data: { patientId: p.id, to: 'patient', direction: 'out', language: lang, text: S[lang].recordsNone, status: r.ok ? (r.mock ? 'mock' : 'sent') : 'failed' } });
    return;
  }
  const r = await wa.sendDocument(to, buf, 'rem-records.pdf', S[lang].recordsCaption);
  await db.message.create({ data: { patientId: p.id, to: 'patient', direction: 'out', language: lang, text: `${S[lang].recordsCaption} (PDF)`, status: r.ok ? (r.mock ? 'mock' : 'sent') : 'failed', error: r.ok ? undefined : r.error } });
  void T;
}
