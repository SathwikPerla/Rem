import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleDoctorText as say, chooseOption, setTypedName } from './engine';
import { advanceClock, jumpToNextDose, MIN, partnerReply, patientReply } from './reminders';
import { initialState, startOfToday, store } from './state';
import { LANGS, T } from './lib/i18n';
import { itemStatus } from './lib/item';
import { partnerLang, sessionPatient } from './core';

const S = () => store.get();
const lastApp = () => S().log.filter((l) => l.role === 'app').at(-1)?.text;
const appLines = () => S().log.filter((l) => l.role === 'app').map((l) => l.text);
const msgs = (to: 'patient' | 'partner') => S().messages.filter((m) => m.to === to);

beforeEach(() => {
  store.replace({ ...initialState(), clockMs: startOfToday(7) });
});

async function ramesh() {
  await say('New patient Ramesh Kumar, 9876543210, reminders in Telugu.');
  await say('Metformin 500 milligram, 1 tablet after breakfast and 1 after dinner, for 3 months. Amlodipine 5, once at night, 30 days. Walk 30 minutes every evening.');
}

describe('Ramesh flow', () => {
  it('steps 1-6: patient, dictation, read-back, corrections, companion, plan sent', async () => {
    await say('New patient Ramesh Kumar, 9876543210, reminders in Telugu.');
    expect(lastApp()).toBe('New patient Ramesh Kumar. Reminders in Telugu. Go ahead with the prescription.');
    await say('Metformin 500 milligram, 1 tablet after breakfast and 1 after dinner, for 3 months. Amlodipine 5, once at night, 30 days. Walk 30 minutes every evening.');
    expect(S().session.items.map((i) => i.name)).toEqual(['Metformin', 'Amlodipine', 'Walk']);
    await say('done');
    expect(lastApp()).toBe('I heard 2 medicines and 1 routine. Metformin 500, five hundred milligram, after breakfast and after dinner, 3 months. Amlodipine 5, five milligram, at night, 30 days. Walk 30 minutes every evening. Messages go to Ramesh Kumar, number ending 3 2 1 0, in Telugu. Say confirm, or tell me what to change.');
    expect(S().session.phase).toBe('readback');

    await say('change Amlodipine to 10');
    expect(lastApp()).toBe('Amlodipine changed to 10, ten milligram.');
    expect(S().session.items.find((i) => i.name === 'Amlodipine')?.dose).toBe(10);
    expect(S().session.items).toHaveLength(3);

    await say('make Metformin night dose 9 PM');
    expect(S().session.items[0].times).toEqual(['08:00', '21:00']);
    await say('add Pantoprazole 40 before breakfast for 14 days');
    expect(S().session.items.at(-1)).toMatchObject({ name: 'Pantoprazole', dose: 40, times: ['07:30'] });
    await say('remove Pantoprazole');
    expect(S().session.items).toHaveLength(3);

    await say('Companion mode on, partner Lakshmi, 9123456780.');
    expect(lastApp()).toBe('Companion mode on. Lakshmi will be asked to confirm each dose.');
    await say('Lakshmi in Hindi');
    expect(sessionPatient()!.companion).toMatchObject({ name: 'Lakshmi', phone: '9123456780', language: 'hi' });

    expect(msgs('patient')).toHaveLength(0); // rule 2: nothing before confirm
    await say('confirm'); // PRODUCT_PLAN decision 9 / F5: "theek hai" no longer confirms (see the confirm-words tests below)
    expect(S().session.phase).toBe('sent');
    const pm = msgs('patient');
    expect(pm).toHaveLength(3);
    expect(pm.every((m) => m.language === 'te')).toBe(true);
    expect(pm[0].text).toContain('నమస్కారం Ramesh Kumar');
    expect(pm[1].text).toContain('1. Metformin 500 మి.గ్రా.');
    expect(pm[1].text).toContain('ఉదయం టిఫిన్ తర్వాత');
    expect(pm[2].audio).toBe(true);
    expect(msgs('partner')).toHaveLength(1);
    expect(msgs('partner')[0].language).toBe('hi');
  });

  it('handles speech arriving in chunks', async () => {
    await say('New patient Ramesh Kumar, 9876543210, reminders in Telugu.');
    await say('metformin 500 milligram 1 tablet after breakfast');
    await say('and 1 after dinner for 3 months amlodipine 5');
    await say('once at night');
    await say('30 days walk 30 minutes every evening');
    const items = S().session.items;
    expect(items.map((i) => i.name)).toEqual(['Metformin', 'Amlodipine', 'Walk']);
    expect(items[0]).toMatchObject({ times: ['08:00', '20:30'], durationValue: 3 });
    expect(items[1]).toMatchObject({ dose: 5, times: ['20:30'], durationValue: 30 });
    expect(items.map(itemStatus)).toEqual(['green', 'green', 'green']);
  });

  it('asks only for a missing phone', async () => {
    await say('New patient Ramesh Kumar, reminders in Telugu');
    expect(lastApp()).toBe("What is Ramesh's phone number?");
    await say('98765 43210');
    expect(sessionPatient()!.phone).toBe('9876543210');
    expect(lastApp()).toContain('Go ahead with the prescription');
  });

  it('steps 7-8: reminders, partner check, Yes stops both', async () => {
    await ramesh();
    await say('Companion mode on, partner Lakshmi, 9123456780.');
    await say('done');
    await say('confirm');
    const before = S().messages.length;
    expect(jumpToNextDose()).toBe(true);
    const rem = S().messages.slice(before);
    expect(rem).toHaveLength(1);
    expect(rem[0].text).toBe('ఉదయం 8:00: Metformin 500 మి.గ్రా., 1 మాత్ర ఉదయం టిఫిన్ తర్వాత');
    expect(rem[0].buttons).toEqual([T.te.taken, T.te.remindLater]);

    advanceClock(15 * MIN);
    const check = msgs('partner').at(-1)!;
    expect(check.language).toBe('te'); // partner language defaults to the patient's
    expect(check.text).toBe('Ramesh Kumar గారు Metformin 500 మి.గ్రా. (ఉదయం 8:00) వేసుకున్నారా?');
    expect(msgs('patient').filter((m) => m.doseEventId).length).toBe(2);

    partnerReply(S().patients[0].id, 'Yes', 'yes', check.doseEventId);
    const ev = S().doseEvents.find((e) => e.id === check.doseEventId)!;
    expect(ev).toMatchObject({ status: 'taken', confirmedBy: 'partner' });
    const n = S().messages.length;
    advanceClock(30 * MIN);
    expect(S().messages.length).toBe(n);
  });

  it('no reply repeats every 15 minutes, then missed at 2 hours with a doctor flag', async () => {
    await ramesh();
    await say('done');
    await say('confirm');
    jumpToNextDose();
    advanceClock(119 * MIN);
    const ev = S().doseEvents.find((e) => e.remindersSent > 0)!;
    expect(ev.remindersSent).toBe(8);
    expect(ev.status).toBe('pending');
    advanceClock(1 * MIN);
    expect(S().doseEvents.find((e) => e.id === ev.id)!.status).toBe('missed');
    expect(S().flags.some((f) => f.kind === 'missed' && f.text.includes('Metformin'))).toBe(true);
  });

  it('typed patient replies: taken words, remind later, unclear, medical, emergency', async () => {
    await ramesh();
    await say('done');
    await say('confirm');
    const pid = S().patients[0].id;
    jumpToNextDose();
    patientReply(pid, 'later');
    expect(msgs('patient').at(-1)!.text).toBe(T.te.ackLater);
    advanceClock(14 * MIN);
    const c = msgs('patient').filter((m) => m.doseEventId).length;
    advanceClock(1 * MIN);
    expect(msgs('patient').filter((m) => m.doseEventId).length).toBe(c + 1);
    patientReply(pid, 'hmm');
    expect(msgs('patient').at(-1)!.text).toContain('దయచేసి');
    patientReply(pid, 'వేసుకున్నాను');
    expect(S().doseEvents.find((e) => e.remindersSent > 0)!.status).toBe('taken');
    patientReply(pid, 'Can I skip tonight?');
    expect(msgs('patient').at(-1)!.text).toBe('దయచేసి Dr. Sharma గారిని అడగండి. నేను డాక్టర్ గారికి తెలియజేశాను.');
    patientReply(pid, 'I have chest pain');
    expect(msgs('patient').at(-1)!.text).toBe(T.te.emergency);
    expect(S().flags.filter((f) => f.kind === 'emergency')).toHaveLength(1);
  });

  it('partner says No: reminders keep going to both', async () => {
    await ramesh();
    await say('Companion mode on, partner Lakshmi, 9123456780.');
    await say('done');
    await say('confirm');
    jumpToNextDose();
    advanceClock(15 * MIN);
    partnerReply(S().patients[0].id, 'No');
    const p0 = msgs('patient').length;
    const r0 = msgs('partner').length;
    advanceClock(15 * MIN);
    expect(msgs('patient').length).toBe(p0 + 1);
    expect(msgs('partner').length).toBe(r0 + 1);
  });
});

describe('error cases', () => {
  it('low confidence marks dose yellow and asks for it', async () => {
    await say('New patient Ramesh Kumar, 9876543210, reminders in Telugu.');
    await say('Amlodipine 5 once at night for 30 days', 0.5);
    expect(itemStatus(S().session.items[0])).toBe('yellow');
    await say('done');
    expect(lastApp()).toBe("I didn't catch the dose for Amlodipine. Please repeat.");
    await say('10');
    expect(S().session.items[0].dose).toBe(10);
    expect(S().session.phase).toBe('readback');
  });

  it('risky pair heard exactly but with low confidence still asks', async () => {
    await say('New patient Ramesh Kumar, 9876543210, reminders in Telugu.');
    await say('Metformin 500 after dinner for 30 days', 0.5);
    await say('done');
    expect(appLines()).toContain('Did you mean Metformin or Metoprolol?');
    await chooseOption(S().session.items[0].id, 'Metformin');
    expect(lastApp()).toBe("I didn't catch the dose for Metformin. Please repeat.");
  });

  it('sound-alike medicine asks with both names', async () => {
    await say('New patient Ramesh Kumar, 9876543210, reminders in Telugu.');
    await say('Metaprolol 50 once at night for 30 days');
    await say('done');
    expect(lastApp()).toBe('Did you mean Metoprolol or Metformin?');
    await say('metoprolol');
    expect(S().session.items[0]).toMatchObject({ name: 'Metoprolol', nameState: 'ok' });
  });

  it('unknown medicine: typed name is saved to the dictionary and used next time', async () => {
    await say('New patient Ramesh Kumar, 9876543210, reminders in Telugu.');
    await say('Zyxolin 20 mg once at night for 10 days');
    expect(itemStatus(S().session.items[0])).toBe('red');
    await setTypedName(S().session.items[0].id, 'Zyloric');
    expect(S().session.items[0]).toMatchObject({ name: 'Zyloric', nameState: 'ok' });
    expect(S().doctor.personalDictionary).toEqual([{ heard: 'zyxolin', correct: 'Zyloric' }]);
    await say('add Zyxolin 100 mg after breakfast for 10 days');
    expect(S().session.items.at(-1)).toMatchObject({ name: 'Zyloric', nameState: 'ok', dose: 100 });
  });

  it('missing duration asks only for it', async () => {
    await say('New patient Ramesh Kumar, 9876543210, reminders in Telugu.');
    await say('Amlodipine 5 once at night');
    await say('done');
    expect(lastApp()).toBe('For how many days should Ramesh take Amlodipine?');
    await say('30 days');
    expect(S().session.phase).toBe('readback');
  });

  it('contradiction: twice a day with one time', async () => {
    await say('New patient Ramesh Kumar, 9876543210, reminders in Telugu.');
    await say('Telmisartan 40 twice a day after breakfast for 30 days');
    await say('done');
    expect(lastApp()).toBe('Twice a day: morning and night?');
    await say('yes');
    expect(S().session.items[0].times).toEqual(['08:00', '20:30']);
    expect(S().session.phase).toBe('readback');
  });

  it('confirm before read-back is refused (rule 2)', async () => {
    await ramesh();
    await say('confirm');
    expect(S().session.phase).toBe('dictating');
    expect(S().messages).toHaveLength(0);
  });
});

describe('translations', () => {
  it('every string exists in every language', () => {
    const keys = Object.keys(T.en);
    for (const l of LANGS) for (const k of keys) if (k !== 'dayPart') expect(T[l][k as keyof typeof T.en], `${l}.${k}`).toBeTruthy();
    for (const l of LANGS) if (l !== 'en') expect(T[l].dayPart).toBeTruthy();
  });
});

describe('review fixes', () => {
  it('every routine name the parser can produce is translated (rule 5)', async () => {
    const { ROUTINE_WORDS } = await import('./lib/parser');
    const names = [...new Set([...Object.values(ROUTINE_WORDS), 'No Sugar'])];
    for (const l of LANGS) for (const n of names) expect(T[l].routine[n.toLowerCase()], `${l}: ${n}`).toBeTruthy();
    for (const l of LANGS) expect(Object.keys(T[l].units).sort()).toEqual(['hours', 'km', 'minutes', 'steps']);
  });

  it('plan for "cheeni nahi" and jogging has no English routine words in Telugu', async () => {
    await say('New patient Ramesh Kumar, 9876543210, reminders in Telugu.');
    await say('Amlodipine 5 at night for 30 days. Cheeni nahi. Jogging 2 km every morning');
    await say('done');
    await say('confirm');
    const plan = msgs('patient')[1].text;
    expect(plan).toContain('చక్కెర వద్దు');
    expect(plan).toContain('జాగింగ్ 2 కిలోమీటర్లు');
    expect(plan).not.toMatch(/No Sugar|Jogging|\bkm\b/);
  });

  it('a spoken non-name answer never reaches the dictionary', async () => {
    await say('New patient Ramesh Kumar, 9876543210, reminders in Telugu.');
    await say('Zyxolin 20 mg once at night for 10 days');
    await say('done');
    await say('30 days');
    expect(S().doctor.personalDictionary).toEqual([]);
    expect(lastApp()).toContain('letter by letter');
    await say('z y l o r i c');
    expect(S().session.items[0]).toMatchObject({ name: 'Zyloric', nameState: 'ok' });
  });

  it('missing dose and missing time are asked one at a time', async () => {
    await say('New patient Ramesh Kumar, 9876543210, reminders in Telugu.');
    await say('Metformin after dinner for 30 days. Amlodipine 5 for 30 days');
    await say('done');
    expect(lastApp()).toBe('What is the dose of Metformin?');
    await say('500');
    expect(lastApp()).toBe('At what time should Ramesh take Amlodipine?');
    await say('at night');
    expect(S().session.phase).toBe('readback');
  });

  it('numbers are read back as digits and words', async () => {
    await say('New patient Ramesh Kumar, 9876543210, reminders in Telugu.');
    await say('Amlodipine ten once at night for 30 days');
    await say('done');
    expect(lastApp()).toContain('Amlodipine 10, ten milligram');
  });

  it('a taught word is applied to dictation', async () => {
    const { teachWord } = await import('./engine');
    teachWord('thyro norm', 'Thyronorm');
    await say('New patient Ramesh Kumar, 9876543210, reminders in Telugu.');
    await say('thyro norm 50 mcg before breakfast for 30 days');
    expect(S().session.items[0]).toMatchObject({ name: 'Levothyroxine', brand: 'Thyronorm', dose: 50, unit: 'mcg', times: ['07:30'] });
  });
});


describe('reply safety (plan A1)', () => {
  async function sentRamesh(companion = false) {
    await say('New patient Ramesh Kumar, 9876543210, reminders in Telugu.');
    await say('Metformin 500 milligram, 1 tablet after breakfast and 1 after dinner, for 3 months.');
    if (companion) await say('Companion mode on, partner Lakshmi, 9123456780.');
    await say('done');
    await say('confirm');
    jumpToNextDose();
    return S().patients[0].id;
  }
  const dose = () => S().doseEvents.find((e) => e.remindersSent > 0)!;

  it('self-harm gets the helpline, 108 and a doctor flag', async () => {
    const pid = await sentRamesh();
    patientReply(pid, 'I want to kill myself');
    const last = msgs('patient').slice(-2).map((m) => m.text);
    expect(last).toEqual([T.te.selfHarm, T.te.emergency]);
    expect(S().flags.filter((f) => f.kind === 'emergency')).toHaveLength(1);
  });

  it.each(['pain in chest', 'ఛాతీలో నొప్పి', 'saans lene me takleef', 'took whole strip', 'chest is paining'])('emergency: %s', async (txt) => {
    const pid = await sentRamesh();
    patientReply(pid, txt);
    expect(msgs('patient').at(-1)!.text).toBe(T.te.emergency);
    expect(dose().status).toBe('pending');
  });

  it.each(['khana kha liya', 'late ho gaya', 'never took it', 'taken tomorrow', 'I forgot', 'not taken'])('not taken: %s', async (txt) => {
    const pid = await sentRamesh();
    patientReply(pid, txt);
    expect(dose().status).toBe('pending');
  });

  it.each(['dawai kha li', 'I have taken it', 'వేసుకున్నాను', '👍'])('taken: %s', async (txt) => {
    const pid = await sentRamesh();
    patientReply(pid, txt);
    expect(dose().status).toBe('taken');
  });

  it.each(['not taken', 'she has not taken', 'இல்ல', 'ledhu'])('partner no: %s', async (txt) => {
    const pid = await sentRamesh(true);
    advanceClock(15 * MIN);
    partnerReply(pid, txt);
    expect(dose().status).toBe('pending');
  });

  it.each(['ஆமாம்', 'హా', 'yes'])('partner yes: %s', async (txt) => {
    const pid = await sentRamesh(true);
    advanceClock(15 * MIN);
    partnerReply(pid, txt);
    expect(dose().status).toBe('taken');
  });

  it('unclear reply is flagged to the doctor', async () => {
    const pid = await sentRamesh();
    patientReply(pid, 'hmm');
    expect(S().flags.some((f) => f.kind === 'question' && f.text.includes('hmm'))).toBe(true);
  });

  it("a button for another patient's dose does nothing", async () => {
    const pid = await sentRamesh();
    const ev = dose();
    patientReply('someone-else', 'Taken', 'taken', ev.id);
    expect(dose().status).toBe('pending');
    patientReply(pid, 'Taken', 'taken', ev.id);
    expect(dose().status).toBe('taken');
  });
});


describe('guards (plan A3)', () => {
  it('dictionary rejects numbers and common words', async () => {
    const { teachWord } = await import('./engine');
    expect(teachWord('5', '50')).toBe(false);
    expect(teachWord('a', 'Aspirin')).toBe(false);
    expect(teachWord('twice', 'Aspirin')).toBe(false);
    expect(S().doctor.personalDictionary).toEqual([]);
  });
  it('very long duration after a correction turns the card yellow', async () => {
    await say('New patient Ramesh Kumar, 9876543210, reminders in Telugu.');
    await say('Amlodipine 5 at night for 30 days');
    await say('done');
    await say('change Amlodipine to 999 days');
    expect(itemStatus(S().session.items[0])).toBe('yellow');
  });
});


describe('spec-conformance fixes (plan A5)', () => {
  const NEW = 'New patient Ramesh Kumar, 9876543210, reminders in Telugu.';
  const items = () => S().session.items;

  it('1: dictation is not swallowed by an open question', async () => {
    await say(NEW);
    await say('Metformin after dinner for 30 days');
    await say('done');
    expect(lastApp()).toBe('What is the dose of Metformin?');
    await say('Pantoprazole 40 before breakfast for 14 days');
    expect(items().map((i) => i.name)).toEqual(['Metformin', 'Pantoprazole']);
    expect(items()[0].dose).toBeUndefined();
    await say('500');
    expect(items()[0].dose).toBe(500);
  });

  it('1: "that\'s it" and "okay send" are not answers', async () => {
    await say(NEW);
    await say('Telmisartan 40 twice a day after breakfast for 30 days');
    await say('done');
    expect(lastApp()).toBe('Twice a day: morning and night?');
    await say('okay send');
    expect(items()[0].times).toHaveLength(1);
  });

  it('2: cancel never changes a confirmed plan', async () => {
    await ramesh();
    await say('Companion mode on, partner Lakshmi, 9123456780.');
    await say('done');
    await say('confirm');
    await say('New patient Ramesh Kumar, 9876543210, reminders in Hindi');
    await say('Companion mode off');
    await say('cancel');
    const p = S().patients[0];
    expect(p).toMatchObject({ language: 'te', companionOn: true });
    jumpToNextDose();
    advanceClock(15 * MIN);
    expect(msgs('patient').at(-1)!.language).toBe('te');
    expect(msgs('partner').some((m) => m.doseEventId)).toBe(true);
  });

  it('2: cancel removes a patient created by the cancelled session', async () => {
    await say(NEW);
    await say('cancel');
    expect(S().patients).toHaveLength(0);
  });

  it('3: a second visit replaces the first visit\'s pending doses', async () => {
    await say(NEW);
    await say('Amlodipine 5 at night for 30 days');
    await say('done');
    await say('confirm');
    await say(NEW);
    await say('Amlodipine 10 at night for 30 days');
    await say('done');
    await say('confirm');
    jumpToNextDose();
    const due = S().messages.filter((m) => m.doseEventId && m.to === 'patient');
    expect(due).toHaveLength(1);
    expect(due[0].text).toContain('10');
  });

  it('4: a low-confidence answer keeps the field yellow', async () => {
    await say(NEW);
    await say('Amlodipine 5 once at night for 30 days', 0.5);
    await say('done');
    await say('fifty', 0.3);
    expect(S().session.items[0].dose).toBe(50);
    expect(itemStatus(S().session.items[0])).not.toBe('green');
  });

  it('6: partner follows the patient\'s language when none is said', async () => {
    await say('New patient Sita Devi, 9000000001');
    await say('Companion mode on, partner Ravi, 9123456781');
    await say('Tamil');
    expect(partnerLang(sessionPatient()!)).toBe('ta');
  });

  it('7: Remind later does not delay the partner check', async () => {
    await ramesh();
    await say('Companion mode on, partner Lakshmi, 9123456780.');
    await say('done');
    await say('confirm');
    const pid = S().patients[0].id;
    jumpToNextDose();
    patientReply(pid, 'later');
    advanceClock(5 * MIN);
    patientReply(pid, 'later');
    advanceClock(10 * MIN);
    expect(msgs('partner').some((m) => m.doseEventId)).toBe(true);
  });

  it('8: a routine with no time is read back as having no reminder', async () => {
    await say(NEW);
    await say('Walk 30 minutes. Amlodipine 5 at night for 30 days');
    await say('done');
    expect(lastApp()).toContain('Walk 30 minutes, no reminder.');
  });

  it('11: confirm is saved immediately', async () => {
    await ramesh();
    await say('done');
    await say('confirm');
    expect(S().visits).toHaveLength(1);
  });

  it('10: new patient mid-dictation asks before discarding', async () => {
    await ramesh();
    await say('New patient Sita Devi, 9000000001, reminders in Hindi');
    expect(lastApp()).toContain('discard');
    expect(items()).toHaveLength(3);
    await say('discard'); // bare "yes" no longer discards (decision 9, covered below)
    expect(items()).toHaveLength(0);
    expect(sessionPatient()!.name).toBe('Sita Devi');
  });
});


describe('spec-conformance fixes, part 2 (plan A5 #5 #9 #12)', () => {
  const NEW = 'New patient Ramesh Kumar, 9876543210, reminders in Telugu.';
  it('5: a misheard name with no number is asked about, not lost', async () => {
    await say(NEW);
    await say('Metformin 500 after breakfast for 3 months');
    await say('Metaprolol at night for 30 days');
    await say('done');
    expect(S().session.items.map((i) => i.name)).toEqual(['Metformin', 'Metoprolol']);
    expect(lastApp()).toBe('Did you mean Metoprolol or Metformin?');
  });
  it('9: one correction can change dose and duration', async () => {
    await say(NEW);
    await say('Amlodipine 5 at night for 30 days');
    await say('done');
    await say('change Amlodipine to 20 for 60 days');
    expect(S().session.items[0]).toMatchObject({ dose: 20, durationValue: 60 });
  });
  it('9: dose and time in one correction', async () => {
    await say(NEW);
    await say('Amlodipine 5 at night for 30 days');
    await say('done');
    await say('change Amlodipine to 10 mg at 9 PM');
    expect(S().session.items[0]).toMatchObject({ dose: 10, times: ['21:00'] });
  });
  it('12: confirm with an open question re-asks it', async () => {
    await say(NEW);
    await say('Amlodipine 5 at night');
    await say('done');
    await say('confirm');
    expect(lastApp()).toBe('For how many days should Ramesh take Amlodipine?');
  });
});

describe('accept an unclear value (plan A4)', () => {
  it('"Yes, keep" turns a yellow dose green and continues', async () => {
    const { acceptField } = await import('./engine');
    await say('New patient Ramesh Kumar, 9876543210, reminders in Telugu.');
    await say('Amlodipine 5 once at night for 30 days', 0.5);
    expect(itemStatus(S().session.items[0])).toBe('yellow');
    await acceptField(S().session.items[0].id, 'dose');
    expect(itemStatus(S().session.items[0])).toBe('green');
    await say('done');
    expect(S().session.phase).toBe('readback');
  });
});


// ---------- P3b: voice confirm words, look-alikes, plausibility, undo (PRODUCT_PLAN decision 9, F5, 4.2) ----------

const NEW = 'New patient Ramesh Kumar, 9876543210, reminders in Telugu.';
const items = () => S().session.items;

describe('voice confirm accepts only "confirm" / "confirm and send"', () => {
  const ready = async () => {
    await ramesh();
    await say('done');
  };

  it.each(['theek hai', 'thik hai', 'okay send', 'ok send', 'yes confirm', 'confirmed', 'haan', 'haan bhejo', 'send', 'yes', 'ok', 'okay', 'confirm karo'])('"%s" does not send', async (word) => {
    await ready();
    await say(word);
    expect(S().session.phase).toBe('readback');
    expect(msgs('patient')).toHaveLength(0);
  });

  it.each(['confirm', 'Confirm.', 'confirm and send'])('"%s" sends', async (word) => {
    await ready();
    await say(word);
    expect(S().session.phase).toBe('sent');
  });

  it('is refused until the read-back was heard to the end or paused', async () => {
    await ready();
    store.set((s) => ({ session: { ...s.session, readbackDone: false } }));
    await say('confirm');
    expect(S().session.phase).toBe('readback');
    expect(lastApp()).toContain('read-back finish');
  });

  it('a correction during the read-back is spoken back, and a card left unclear still blocks the send', async () => {
    await ready();
    await say('change Amlodipine to 50');
    expect(lastApp()).toBe('Please say or type the Amlodipine dose again.');
    await say('confirm');
    expect(S().session.phase).toBe('readback');
    expect(msgs('patient')).toHaveLength(0);
  });

  it('partner confirm: only "confirm" sends; yes / ok / theek hai / okay send do not', async () => {
    await ramesh();
    await say('done');
    await say('confirm');
    await say('Companion mode on, partner Lakshmi, 9123456780.');
    expect(S().session.pending?.kind).toBe('confirm_partner');
    for (const w of ['yes', 'ok', 'theek hai', 'okay send', 'haan']) {
      await say(w);
      expect(msgs('partner')).toHaveLength(0);
    }
    await say('confirm');
    expect(msgs('partner').length).toBeGreaterThan(0);
  });

  it.each(['yes', 'ok', 'haan', 'theek hai'])('discard: "%s" keeps the prescription', async (w) => {
    await ramesh();
    await say('New patient Sita Devi, 9000000001, reminders in Hindi');
    expect(S().session.pending?.kind).toBe('confirm_discard');
    await say(w);
    expect(items()).toHaveLength(3);
    expect(sessionPatient()!.name).toBe('Ramesh Kumar');
  });

  it('discard: the word "discard" starts the new patient', async () => {
    await ramesh();
    await say('New patient Sita Devi, 9000000001, reminders in Hindi');
    await say('discard');
    expect(items()).toHaveLength(0);
    expect(sessionPatient()!.name).toBe('Sita Devi');
  });

  it('a name that already belongs to another patient needs "same patient", not "yes"', async () => {
    await ramesh();
    await say('done');
    store.set((s) => ({ session: { ...s.session, pending: { kind: 'confirm_name', existingName: 'R. Kumar' } } }));
    await say('yes');
    expect(S().session.confirmName).toBeUndefined();
    expect(S().session.phase).toBe('readback');
  });
});

describe('look-alike medicines: only the full name answers', () => {
  const ambiguous = async () => {
    await say(NEW);
    await say('Metaprolol 25 once at night for 30 days');
    await say('done');
    return S().session.items[0];
  };

  it('stays a two-name question and refuses "first", "second", "yes", "haan"', async () => {
    const it = await ambiguous();
    expect(it.nameState).toBe('ambiguous');
    expect(it.candidates).toEqual(expect.arrayContaining(['Metformin', 'Metoprolol']));
    for (const w of ['first one', 'second', 'yes', 'haan', 'ok', 'metaprolol']) {
      await say(w);
      expect(S().session.items[0].nameState).toBe('ambiguous');
    }
    expect(lastApp()).toContain('Please say the full name');
  });

  it('saying both names does not pick one', async () => {
    await ambiguous();
    await say('metformin or metoprolol');
    expect(S().session.items[0].nameState).toBe('ambiguous');
  });

  it('the full name picks it', async () => {
    await ambiguous();
    await say('Metoprolol');
    expect(S().session.items[0]).toMatchObject({ name: 'Metoprolol', nameState: 'ok' });
  });
});

describe('implausible doses are re-entered, never kept with one tap or auto-fixed', () => {
  const high = async () => {
    await say(NEW);
    await say('Amlodipine 50 once at night for 30 days');
    return S().session.items[0];
  };

  it('a dose above the usual maximum turns the card yellow and asks to say or type it again', async () => {
    const it = await high();
    expect(it.uncertain).toContain('dose_high');
    expect(itemStatus(it)).toBe('yellow');
    await say('done');
    expect(lastApp()).toBe('Please say or type the Amlodipine dose again.');
  });

  it('"Yes, keep" is refused for it', async () => {
    const it = await high();
    const { acceptField } = await import('./engine');
    await acceptField(it.id, 'dose');
    expect(S().session.items[0].uncertain).toContain('dose_high');
  });

  it('saying the same number again is a deliberate re-entry; a different in-range number replaces it', async () => {
    await high();
    await say('done');
    await say('50');
    expect(itemStatus(S().session.items[0])).toBe('green');
    expect(S().session.items[0].dose).toBe(50);
  });

  it('a different dose that is also too high stays yellow (no one-tap keep through correction either)', async () => {
    await high();
    await say('change Amlodipine to 60');
    expect(S().session.items[0]).toMatchObject({ dose: 60 });
    expect(S().session.items[0].uncertain).toContain('dose_high');
    await say('change Amlodipine to 5');
    expect(itemStatus(S().session.items[0])).toBe('green');
  });

  it('typing the dose follows the same rule', async () => {
    const it = await high();
    const { typeDose } = await import('./engine');
    await typeDose(it.id, '500');
    expect(S().session.items[0].uncertain).toContain('dose_high');
    await typeDose(it.id, '500');
    expect(S().session.items[0].uncertain).not.toContain('dose_high');
  });
});

describe('the 10-second server hold and undo', () => {
  const send = async (undo: (id: string) => Promise<'ok' | 'too_late' | 'failed'>, until = Date.now() + 10_000) => {
    const { io } = await import('./core');
    io.live = { sendVisit: async () => ({ ok: true, consent: 'given', planSent: false, visitId: 'v1', undoUntil: until }), undo };
    await ramesh();
    await say('done');
    await say('confirm');
    return io;
  };
  afterEach(async () => {
    (await import('./core')).io.live = null;
  });

  it.each(['undo', 'cancel', 'ruko', 'stop'])('saying "%s" during the hold undoes the send and keeps every card', async (word) => {
    let called = '';
    await send(async (id) => ((called = id), 'ok'));
    expect(S().session.phase).toBe('sent');
    expect(S().session.hold?.visitId).toBe('v1');
    await say(word);
    expect(called).toBe('v1');
    expect(S().session.phase).toBe('readback');
    expect(S().session.items).toHaveLength(3);
  });

  it('after the hold has run out, undo is refused and the plan stays sent', async () => {
    await send(async () => 'ok', Date.now() - 1);
    expect(S().session.hold).toBeUndefined();
    await say('undo');
    expect(S().session.phase).toBe('sent');
  });

  it('the server refusing the undo (too late) keeps the plan sent', async () => {
    await send(async () => 'too_late');
    await say('cancel');
    expect(S().session.phase).toBe('sent');
    expect(lastApp()).toContain('too late');
  });

  it('the spoken line names the number ending and tells the doctor how to cancel', async () => {
    await send(async () => 'ok');
    expect(appLines().some((l) => l.includes('number ending 3 2 1 0') && l.includes('10 seconds') && l.includes('Say cancel'))).toBe(true);
  });
});
