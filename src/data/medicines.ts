export const MEDICINES = [
  'Metformin', 'Glimepiride', 'Gliclazide', 'Sitagliptin', 'Vildagliptin', 'Insulin glargine',
  'Amlodipine', 'Telmisartan', 'Losartan', 'Olmesartan', 'Atenolol', 'Metoprolol', 'Ramipril',
  'Hydrochlorothiazide', 'Chlorthalidone', 'Furosemide', 'Spironolactone', 'Atorvastatin',
  'Rosuvastatin', 'Aspirin', 'Clopidogrel', 'Warfarin', 'Levothyroxine', 'Pantoprazole',
  'Omeprazole', 'Rabeprazole', 'Domperidone', 'Ondansetron', 'Paracetamol', 'Ibuprofen',
  'Diclofenac', 'Aceclofenac', 'Cetirizine', 'Levocetirizine', 'Montelukast', 'Salbutamol',
  'Budesonide', 'Amoxicillin', 'Amoxicillin-Clavulanate', 'Azithromycin', 'Ciprofloxacin',
  'Doxycycline', 'Metronidazole', 'Cefixime', 'Prednisolone', 'Vitamin D3', 'Calcium carbonate',
  'Folic acid', 'Ferrous sulphate', 'Methylcobalamin',
];

/** Common Indian brand names → generic. */
export const BRANDS: Record<string, string> = {
  thyronorm: 'Levothyroxine', eltroxin: 'Levothyroxine', thyrox: 'Levothyroxine',
  dolo: 'Paracetamol', crocin: 'Paracetamol', calpol: 'Paracetamol',
  pan: 'Pantoprazole', pantocid: 'Pantoprazole', pantop: 'Pantoprazole',
  glycomet: 'Metformin', glucophage: 'Metformin',
  amaryl: 'Glimepiride', diamicron: 'Gliclazide', januvia: 'Sitagliptin', galvus: 'Vildagliptin',
  lantus: 'Insulin glargine', basalog: 'Insulin glargine',
  amlokind: 'Amlodipine', stamlo: 'Amlodipine', amlong: 'Amlodipine',
  telma: 'Telmisartan', telmikind: 'Telmisartan', losar: 'Losartan', repace: 'Losartan', olmezest: 'Olmesartan',
  tenormin: 'Atenolol', aten: 'Atenolol', betaloc: 'Metoprolol', metolar: 'Metoprolol',
  cardace: 'Ramipril', aquazide: 'Hydrochlorothiazide', lasix: 'Furosemide', aldactone: 'Spironolactone',
  atorva: 'Atorvastatin', storvas: 'Atorvastatin', rosuvas: 'Rosuvastatin', rozavel: 'Rosuvastatin',
  ecosprin: 'Aspirin', clopitab: 'Clopidogrel', plavix: 'Clopidogrel',
  omez: 'Omeprazole', razo: 'Rabeprazole', rablet: 'Rabeprazole', domstal: 'Domperidone',
  emeset: 'Ondansetron', zofer: 'Ondansetron', ondem: 'Ondansetron', vomikind: 'Ondansetron', brufen: 'Ibuprofen', voveran: 'Diclofenac',
  zerodol: 'Aceclofenac', cetzine: 'Cetirizine', okacet: 'Cetirizine', levocet: 'Levocetirizine',
  montair: 'Montelukast', asthalin: 'Salbutamol', budecort: 'Budesonide', mox: 'Amoxicillin',
  augmentin: 'Amoxicillin-Clavulanate', moxclav: 'Amoxicillin-Clavulanate', azee: 'Azithromycin',
  azithral: 'Azithromycin', ciplox: 'Ciprofloxacin', cifran: 'Ciprofloxacin', doxy: 'Doxycycline',
  flagyl: 'Metronidazole', metrogyl: 'Metronidazole', taxim: 'Cefixime', zifi: 'Cefixime',
  wysolone: 'Prednisolone', omnacortil: 'Prednisolone', shelcal: 'Calcium carbonate',
  folvite: 'Folic acid', livogen: 'Ferrous sulphate', methycobal: 'Methylcobalamin',
};

/** Brand words that are also everyday words: only treat them as medicines when a number follows ("Pan 40"). */
export const BRANDS_NEED_NUMBER = new Set(['pan', 'mox', 'aten', 'doxy']);

/** Sound-alike pairs that must always be confirmed when the name was not heard exactly. */
export const RISKY_PAIRS: [string, string][] = [
  ['Metformin', 'Metoprolol'],
  ['Cetirizine', 'Levocetirizine'],
  ['Losartan', 'Telmisartan'],
  ['Omeprazole', 'Rabeprazole'],
  ['Prednisolone', 'Pantoprazole'],
];

export function riskyPartner(name: string): string | undefined {
  for (const [a, b] of RISKY_PAIRS) {
    if (a === name) return b;
    if (b === name) return a;
  }
  return undefined;
}

export function defaultUnit(generic: string): string {
  if (/insulin/i.test(generic)) return 'units';
  if (/vitamin d3/i.test(generic)) return 'IU';
  if (/salbutamol|budesonide|levothyroxine|methylcobalamin/i.test(generic)) return 'mcg';
  return 'mg';
}

/**
 * Largest usual single dose, in the default unit. Not advice: a dose above this is only
 * marked "please confirm" so a misheard number ("fifty" for "fifteen") is caught.
 */
export const MAX_SINGLE_DOSE: Record<string, number> = {
  Metformin: 1000, Glimepiride: 8, Gliclazide: 320, Sitagliptin: 100, Vildagliptin: 100, 'Insulin glargine': 100,
  Amlodipine: 10, Telmisartan: 80, Losartan: 100, Olmesartan: 40, Atenolol: 100, Metoprolol: 200, Ramipril: 10,
  Hydrochlorothiazide: 50, Chlorthalidone: 50, Furosemide: 250, Spironolactone: 200, Atorvastatin: 80, Rosuvastatin: 40,
  Aspirin: 1000, Clopidogrel: 600, Warfarin: 15, Levothyroxine: 300, Pantoprazole: 80, Omeprazole: 40, Rabeprazole: 40,
  Domperidone: 20, Ondansetron: 16, Paracetamol: 1000, Ibuprofen: 800, Diclofenac: 100, Aceclofenac: 200, Cetirizine: 10,
  Levocetirizine: 5, Montelukast: 10, Amoxicillin: 1000, 'Amoxicillin-Clavulanate': 1000, Azithromycin: 500,
  Ciprofloxacin: 750, Doxycycline: 200, Metronidazole: 800, Cefixime: 400, Prednisolone: 60, 'Vitamin D3': 60000,
  'Calcium carbonate': 1500, 'Folic acid': 5, 'Ferrous sulphate': 325, Methylcobalamin: 1500,
};

export function doseLooksHigh(generic: string, dose: number, unit?: string): boolean {
  const max = MAX_SINGLE_DOSE[generic];
  return max !== undefined && (unit ?? defaultUnit(generic)) === defaultUnit(generic) && dose > max;
}
