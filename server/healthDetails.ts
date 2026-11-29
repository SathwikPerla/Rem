/** The patient's recorded health details (age, weight, height, conditions, allergies): encrypted at rest, doctor-only. */
import { z } from 'zod';
import { NOTE_GROUPS, emptyDetails, mergeDetails, type ConsultNote, type NoteGroup, type PatientDetails } from '@rem/core';
import { decrypt, encrypt } from './crypto';

const words = z.array(z.string().trim().min(1).max(60)).max(20);
export const DetailsIn = z.object({
  age: z.number().min(0).max(120).optional(),
  weightKg: z.number().min(1).max(300).optional(),
  heightCm: z.number().min(40).max(250).optional(),
  conditions: words,
  allergies: words,
});

export const readDetails = (blob: string | null): PatientDetails => (blob ? (JSON.parse(decrypt(blob)) as PatientDetails) : emptyDetails());

/**
 * `loaded`: the doctor's screen showed everything saved before, so what it sends replaces it. Otherwise (a patient named again by voice)
 * what was heard is added to what is saved, so nothing recorded earlier is lost.
 */
export const detailsToStore = (saved: string | null, sent: PatientDetails, loaded: boolean): string => encrypt(JSON.stringify(loaded ? sent : mergeDetails(readDetails(saved), sent)));

/** Consultation notes the doctor accepted. The quote is kept so a note can always be traced to what was said. */
export const NotesIn = z.array(z.object({
  group: z.enum(NOTE_GROUPS as [NoteGroup, ...NoteGroup[]]), text: z.string().trim().min(1).max(200), quote: z.string().max(600),
  source: z.enum(['voice', 'photo', 'typed']).optional(), patientText: z.string().trim().min(1).max(300).optional(), meaning: z.string().trim().min(1).max(200).optional(),
})).max(100);
export const readNotes = (blob: string | null): ConsultNote[] => (blob ? (JSON.parse(decrypt(blob)) as ConsultNote[]) : []);
export const notesToStore = (notes: ConsultNote[]) => (notes.length ? encrypt(JSON.stringify(notes)) : null);
