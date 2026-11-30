import { describe, expect, it } from 'vitest';
import { patientFromTalk } from './patientFromTalk';

describe('patient details from the conversation', () => {
  it('reads name, number and the language asked for', () => {
    const t = 'Good morning. My name is Ramesh Kumar. My number is 98765 43210. Please send reminders in Telugu. I have fever since two days.';
    expect(patientFromTalk(t)).toEqual({ name: 'Ramesh Kumar', phone: '9876543210', language: 'te', languageFrom: 'said' });
  });
  it('Hindi and Telugu introductions in Latin letters, honorifics dropped', () => {
    expect(patientFromTalk('namaste doctor, mera naam Sita Devi hai, bukhaar hai').name).toBe('Sita Devi');
    expect(patientFromTalk('naa peru Lakshmi garu, jvaram undi').name).toBe('Lakshmi');
    expect(patientFromTalk('नमस्ते, मेरा नाम सीता है').name).toBe('सीता');
  });
  it('spoken digits, "double" and a +91 prefix', () => {
    expect(patientFromTalk('my number is nine eight seven six five double four three two one').phone).toBe('9876544321');
    expect(patientFromTalk('phone +91 98480-22338 ok').phone).toBe('9848022338');
  });
  it('doses and durations are never read as a phone number', () => {
    expect(patientFromTalk('Paracetamol 650 1-0-1 after food for 5 days, Metformin 500 twice a day for 3 months').phone).toBeUndefined();
  });
  it('two different numbers or names: left empty (never guess)', () => {
    expect(patientFromTalk('my number is 9876543210, or my son 9123456789').phone).toBeUndefined();
    expect(patientFromTalk('my name is Ravi. his name is Kiran').name).toBeUndefined();
  });
  it('"I am" is only a name when it clearly is one', () => {
    expect(patientFromTalk('I am having fever and I am feeling tired').name).toBeUndefined();
    expect(patientFromTalk('I am fine now, I am 45 years old').name).toBeUndefined();
    expect(patientFromTalk('Hello doctor, I am Suresh').name).toBe('Suresh');
    expect(patientFromTalk('naam kya hai aapka?').name).toBeUndefined();
  });
  it('language from what was heard: mostly Telugu (speech-service detection), or Telugu script', () => {
    const t = 'Meeru medicines paracetamol six fifty poddunne okati, malli raatri poota food thinakunda okati vesukovaali';
    expect(patientFromTalk(t, { te: 40, en: 6 })).toMatchObject({ language: 'te', languageFrom: 'spoken' });
    expect(patientFromTalk(t, { te: 5, hi: 5 }).language).toBeUndefined(); // no clear majority
    expect(patientFromTalk('రోజుకు రెండు సార్లు భోజనం తర్వాత వేసుకోండి, ఐదు రోజులు').language).toBe('te');
    expect(patientFromTalk('take rest', { en: 40 }).language).toBe('en');
  });
  it('a named language beats what was heard; "reminders in X" beats other names', () => {
    expect(patientFromTalk('reminders Hindi lo pampandi', { te: 50 })).toMatchObject({ language: 'hi', languageFrom: 'said' });
    expect(patientFromTalk('I speak Telugu and Hindi, but send reminders in Hindi').language).toBe('hi');
    expect(patientFromTalk('I speak Telugu and Hindi').language).toBeUndefined();
  });
});
