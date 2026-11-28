import { useEffect, useState } from 'react';
import { groupPhone } from '../app/logic/phone';
import { Button } from '../app/ui/kit';
import type { Lang } from '../types';
import ConnectQr from './ConnectQr';
import { connectCode, type Connect } from './server';

const ASK: Record<Lang, string> = { en: 'Is this your number?', hi: 'क्या यह आपका नंबर है?', te: 'ఇది మీ నంబరేనా?', ta: 'இது உங்கள் எண்ணா?', kn: 'ಇದು ನಿಮ್ಮ ಸಂಖ್ಯೆಯೇ?' };
const NATIVE: Record<Lang, string> = { en: 'English', hi: 'हिन्दी', te: 'తెలుగు', ta: 'தமிழ்', kn: 'ಕನ್ನಡ' };
const MSG_IN: Record<Lang, string> = { en: 'Messages in', hi: 'संदेश इस भाषा में', te: 'సందేశాలు', ta: 'செய்திகள்', kn: 'ಸಂದೇಶಗಳು' };

/**
 * Full screen for the patient to read (PRODUCT_PLAN 4.2): the number in huge digits in the patient's own script and in English, so a
 * misheard digit is caught while they are still in the room, plus the "Scan to connect" QR when the patient is known to the server.
 */
export default function ShowToPatient({ name, phone, language, partner, patientId, ensureId, onCorrect, onWrong, onClose }: {
  name: string; phone: string; language: Lang; partner?: { name: string; phone?: string } | null;
  patientId?: string | null; ensureId: () => Promise<string | null>; onCorrect: () => void; onWrong: () => void; onClose: () => void;
}) {
  const [connect, setConnect] = useState<Connect | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle');

  const makeCode = async () => {
    setState('loading');
    const id = patientId ?? (await ensureId());
    const c = id ? await connectCode(id) : null;
    setConnect(c);
    setState(c ? 'idle' : 'failed');
  };
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);

  return (
    <div role="dialog" aria-modal="true" aria-label="Show to patient" className="fixed inset-0 z-50 flex flex-col items-center overflow-y-auto bg-white px-4 py-6 text-center">
      <p className="text-2xl font-semibold text-ink">{ASK[language]}</p>
      {language !== 'en' && <p className="mt-1 text-lg text-muted">{ASK.en}</p>}
      <p className="num mt-6 text-[40px] font-semibold leading-tight tracking-wide text-ink" aria-label={`Number ${phone.split('').join(' ')}`}>{groupPhone(phone)}</p>
      <p className="mt-2 text-lg text-ink">{name}</p>
      <p className="mt-4 text-xl text-ink">{MSG_IN[language]}: <b>{NATIVE[language]}</b></p>
      {partner?.phone && <p className="mt-2 text-lg text-muted">Support person: {partner.name} <span className="num">{groupPhone(partner.phone)}</span></p>}

      <div className="mt-6 flex w-full max-w-sm flex-col gap-3">
        <Button variant="primary" icon="check" onClick={onCorrect}>Correct</Button>
        <Button variant="danger" icon="x" onClick={onWrong}>Wrong number</Button>
      </div>

      <div className="mt-8 w-full max-w-sm border-t border-line pt-6">
        <p className="text-lg font-semibold text-ink">Scan to connect</p>
        <p className="mb-3 text-base text-muted">The patient scans this with their own phone to open WhatsApp and agree to get messages.</p>
        {connect ? <ConnectQr link={connect.link} code={connect.code} /> : (
          <Button onClick={() => void makeCode()} disabled={state === 'loading'}>{state === 'loading' ? 'Making the code…' : 'Show QR code'}</Button>
        )}
        {state === 'failed' && <p role="alert" className="mt-2 text-base text-rose-700">Could not make a code. Check the number and the connection, then try again.</p>}
      </div>
      <button type="button" className="mt-6 min-h-12 px-4 text-base font-medium text-muted underline" onClick={onClose}>Close</button>
    </div>
  );
}
