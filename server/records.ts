import PDFDocument from 'pdfkit';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { planLine, type Lang } from '@rem/core';
import { db } from './db';
import { patientLanguage, patientName, patientPhone, visitItems } from './helpers';
import { sentByHandOnly } from './share/offered';
import { loadPatient } from './people';
import { S } from './strings';

export const dir = join(dirname(fileURLToPath(import.meta.url)), 'fonts');
export const FONT: Record<Lang, string> = { en: 'NotoSans-Regular.ttf', hi: 'NotoSansDevanagari-Regular.ttf', te: 'NotoSansTelugu-Regular.ttf', ta: 'NotoSansTamil-Regular.ttf', kn: 'NotoSansKannada-Regular.ttf' };
const LATIN = /[\x00-\x7F–—•·‘’“”]/;

/** Draw text where Latin runs (medicine names, digits) use Noto Sans and the rest uses the patient's script font. */
export function mixed(doc: PDFKit.PDFDocument, text: string, lang: Lang, size: number, opts: PDFKit.Mixins.TextOptions = {}) {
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

export const recordsFile = (lang: Lang) => `rem-records-${lang}.pdf`;

/**
 * One clinic's records for one person, in the person's own language (PRODUCT_PLAN 5.4: a PDF per clinic). Returns null when the clinic has no plan for them.
 * Built by the worker when it sends; only ever sent to the person's own number.
 */
export async function buildRecordsPdf(clinicPatientId: string): Promise<Buffer | null> {
  const p = await loadPatient(clinicPatientId);
  if (!p || sentByHandOnly(p.profile.language)) return null;
  const lang = patientLanguage(p);
  const visits = await db.visit.findMany({ where: { clinicPatientId }, orderBy: { date: 'desc' }, include: { doctor: true, doseEvents: true } });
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
  mixed(doc, `${pdf.patient}: ${patientName(p)} (${phone.slice(0, 2)}xxxxxx${phone.slice(-2)})  ·  ${p.clinic.displayName || p.clinic.name}`, lang, 11);
  mixed(doc, `${pdf.generated}: ${new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}`, lang, 9, { align: 'left' });
  for (const v of visits) {
    doc.moveDown(0.8);
    mixed(doc, `${pdf.visit}: ${v.date.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}   ${pdf.doctor}: ${v.doctor.name}`, lang, 12);
    doc.moveDown(0.2);
    const items = visitItems(v);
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
