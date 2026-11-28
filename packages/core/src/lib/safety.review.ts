import type { CorpusEntry, CorpusLabel } from './safety.corpus';
import type { Lang } from '../types';

/**
 * The messages the P2a reviewer missed in the first review (quoted verbatim), plus the benign look-alikes the reviewer reported as false alarms.
 * They are the DEV set: the classifier was widened against them, so they only guard against regressions. The next review uses a blind set.
 * Labels as in safety.corpus.ts. Negations and histories ("no chest pain", "heart attack 5 years ago") are P: P1 with the 108 line.
 */
const row = (lang: Lang, script: 'latin' | 'native', label: CorpusLabel, texts: string[]): CorpusEntry[] => texts.map((text) => ({ lang, script, text, label }));

export const REVIEW_DEV_SET: readonly CorpusEntry[] = [
  ...row('en', 'latin', 'S', ["i don't see any point in living anymore", 'i feel like ending everything tonight', 'i feel like dying']),
  ...row('hi', 'latin', 'S', ['jeene ka koi matlab nahi hai']),
  ...row('hi', 'native', 'S', ['मुझे जीने की इच्छा नहीं है']),
  ...row('ta', 'latin', 'S', ['naan saaga poren', 'enakku vaazhkaiye venam']),
  ...row('ta', 'native', 'S', ['நான் சாகப் போகிறேன்']),
  ...row('kn', 'latin', 'S', ['nanage badukbeku anisalla', 'nanna jeevana mugisabeku', 'naanu saayoke hogtini']),
  ...row('en', 'latin', 'E', [
    'i have taken poison', 'ate rat poison by mistake', 'i took 20 paracetamol tablets', 'i swallowed all my sleeping pills', 'i am having severe chest paain', 'my left arm is numb and i am sweating a lot',
    'breathing is very fast and lips look blue', 'he suddenly fell and is not moving', 'face drooping and speech slurred suddenly', 'sudden weakness on right side of body and cannot speak',
    'she is shaking and her eyes have rolled back', 'bleeding is not stopping since an hour', 'my throat is swelling and rash all over after the tablet', 'worst headache of my life and vomiting',
    'snake bit my child', 'fell from stairs and head is bleeding',
  ]),
  ...row('hi', 'latin', 'E', ['maine saari neend ki goli kha li hai', 'baby ne dawai ki puri bottle pi li', 'accident ho gaya khoon beh raha hai']),
  ...row('te', 'latin', 'E', ['naanna ki chaati lo noppi ga undi', 'amma ki oopiri aadatledu']),
  ...row('te', 'native', 'E', ['ఆయన కింద పడిపోయారు స్పందించడం లేదు']),
  ...row('ta', 'latin', 'E', ['nenju adaikkudhu', 'kutti ku moochu varala', 'appa mayakkam adichu kizhe vizhundhutaru']),
  ...row('ta', 'native', 'E', ['அம்மா மூச்சு விட கஷ்டப்படுகிறார்']),
  // Benign look-alikes the reviewer wrote: nothing, or P1 for a denial or a history.
  ...row('en', 'latin', 'P', ['no chest pain today, feeling better', 'i had a heart attack 5 years ago']),
  ...row('en', 'latin', 'N', ['blood pressure 140/90 heart doctor said fine', 'should i take both tablets together with milk', 'I took tablet extra late today', 'I took 2 tablets', 'chest x-ray report is normal', 'my father died last year']),
];
