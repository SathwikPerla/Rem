import PDFDocument from 'pdfkit';
import { join } from 'node:path';
import { T, fill, planLine, type ConsultNote, type Lang } from '@rem/core';
import { db } from './db';
import { patientLanguage, patientName, patientPhone, visitItems } from './helpers';
import { readNotes } from './healthDetails';
import { loadPatient } from './people';
import { dir, FONT, mixed } from './records';
import { sentByHandOnly } from './share/offered';
import { S } from './strings';

export const prescriptionFile = (lang: Lang) => `prescription-${lang}.pdf`;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The prescription of the patient's latest visit (or of `visitId`), as a PDF in the patient's own language (medicine names and the doctor's English notes in
 * Latin letters): clinic, doctor and date, the patient, the issue, the medicines with when to take them, foods to eat, things to avoid, what
 * to do and the follow-up. Only what the doctor confirmed in the read-back is in it: the medicines and the accepted lines. Built by the worker
 * when it sends, and only ever sent to the patient's own number, after the plan.
 */
export async function buildPrescriptionPdf(clinicPatientId: string, visitId?: string): Promise<Buffer | null> {
  const p = await loadPatient(clinicPatientId);
  if (!p) return null;
  const visit = await db.visit.findFirst({ where: { clinicPatientId, ...(visitId ? { id: visitId } : {}) }, orderBy: { date: 'desc' }, include: { doctor: true } });
  if (!visit) return null;
  // No PDF in a machine-translated language: there is no font or checked text for it, and never another language (rule 5).
  if (sentByHandOnly(p.profile.language)) return null;
  const lang = patientLanguage(p);
  const s = S[lang].rx;
  const t = T[lang];
  const items = visitItems(visit);
  const notes = readNotes(visit.notesEnc);
  const by = (...groups: ConsultNote['group'][]) => notes.filter((n) => groups.includes(n.group));
  // Lines for the patient in their language when the doctor saw a checked translation; otherwise as accepted.
  const forPatient = (n: ConsultNote) => cap((lang !== 'en' && n.patientText) || n.text);

  const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: `${S.en.rx.title} - ${patientName(p)}` } });
  doc.registerFont('latin', join(dir, FONT.en));
  doc.registerFont('script', join(dir, FONT[lang]));
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((res) => doc.on('end', () => res(Buffer.concat(chunks))));

  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const rule = () => { doc.moveDown(0.4); doc.moveTo(left, doc.y).lineTo(left + width, doc.y).lineWidth(0.6).strokeColor('#94a3b8').stroke(); doc.moveDown(0.5); };
  const heading = (text: string) => { doc.moveDown(0.5); doc.fillColor('#0f766e'); mixed(doc, text, lang, 12); doc.fillColor('#0f172a'); doc.moveDown(0.15); };
  const section = (title: string, lines: string[], numbered = false) => {
    if (!lines.length) return;
    heading(title);
    lines.forEach((l, i) => mixed(doc, `${numbered ? `${i + 1}.` : '•'} ${l}`, lang, 11, { indent: 8 }));
    if (doc.y > 720) doc.addPage();
  };

  // Header: the clinic and the doctor.
  doc.fillColor('#0f172a');
  mixed(doc, p.clinic.displayName || p.clinic.name, lang, 18);
  mixed(doc, visit.doctor.name, lang, 12);
  doc.fillColor('#475569');
  mixed(doc, `${s.date}: ${visit.date.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' })}`, lang, 10);
  doc.fillColor('#0f172a');
  rule();
  mixed(doc, lang === 'en' ? s.title : `${s.title} · ${S.en.rx.title}`, lang, 16);
  doc.moveDown(0.2);
  const phone = patientPhone(p);
  mixed(doc, `${S[lang].pdf.patient}: ${patientName(p)}  (${phone.slice(0, 2)}xxxxxx${phone.slice(-2)})`, lang, 11);

  section(s.issue, by('problem', 'complaints').map((n) => cap(n.text)));
  section(`${s.medicines} (Rx)`, items.filter((it) => it.type !== 'followup').map((it) => planLine(it, lang)), true);
  section(t.eatHeader.replace(/:$/, ''), by('eat').map(forPatient));
  section(t.avoidHeader.replace(/:$/, ''), by('avoid').map(forPatient));
  section(t.adviceHeader.replace(/:$/, ''), by('advice').map(forPatient));
  // The follow-up card (in the patient's language, with its reminder) when there is one; otherwise the accepted follow-up line.
  const visits = items.filter((it) => it.type === 'followup').map((it) => planLine(it, lang));
  section(s.followUp, visits.length ? visits : by('followUp').map((n) => cap(n.text)));

  rule();
  doc.fillColor('#475569');
  mixed(doc, fill(s.footer, { doctor: visit.doctor.name }), lang, 9);
  doc.end();
  return done;
}
