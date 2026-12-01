import { coreLang, languageName } from '@rem/core';
import { useEffect, useRef, useState } from 'react';
import { LANG_BCP, LANG_NAME, T } from '../lib/i18n';
import { Listener, recognitionSupported, speak, stopSpeaking } from '../lib/speech';
import { blobToWavBase64, recorderSupported } from '../lib/wispr';
import { partnerReply, patientReply } from '../reminders';
import { partnerLang } from '../core';
import { useStore } from '../state';
import { devInbound, liveState, loadMessages, useLive, type LiveMessage } from '../live';
import type { ButtonAction, Message } from '../types';
import { MicIcon, simTime } from './ui';

type Tab = 'patient' | 'partner';

export default function PhoneFrame() {
  const sessionPid = useStore((s) => s.session.patientId);
  const patients = useStore((s) => s.patients);
  const messages = useStore((s) => s.messages);
  const events = useStore((s) => s.doseEvents);
  const clinic = useStore((s) => s.doctor.clinic);
  const [tab, setTab] = useState<Tab>('patient');
  const [chosen, setChosen] = useState<string | null>(null);
  const mode = useLive((s) => s.mode);
  const liveMsgs = useLive((s) => s.messages);
  const livePid = useLive((s) => s.messagePatientId);
  const wa = useLive((s) => s.whatsapp);
  const live = mode === 'live';

  useEffect(() => {
    if (!live || !livePid) return;
    const t = setInterval(() => void loadMessages(livePid), 4000);
    return () => clearInterval(t);
  }, [live, livePid]);

  const withMsgs = patients.filter((p) => messages.some((m) => m.patientId === p.id));
  const lastMsgPid = messages.at(-1)?.patientId;
  const pid = chosen && patients.some((p) => p.id === chosen) ? chosen : sessionPid ?? lastMsgPid ?? null;
  const patient = patients.find((p) => p.id === pid);
  const asMessage = (m: LiveMessage): Message => ({
    id: m.id, to: m.to, patientId: livePid ?? '', language: m.language, text: m.text, audio: m.audio, from: m.direction === 'in' ? 'user' : 'bot',
    buttons: m.buttons ?? undefined, buttonActions: (m.buttonActions ?? undefined) as Message['buttonActions'], doseEventId: m.doseEventId ?? undefined, sentAt: Date.parse(m.sentAt),
  });
  const list = live ? liveMsgs.filter((m) => m.to === tab).map(asMessage) : messages.filter((m) => m.patientId === pid && m.to === tab);
  const threadEvents = live ? list.filter((m) => m.doseEventId).map((m) => ({ id: m.doseEventId!, status: 'pending' })) : events;
  const partnerUnread = messages.filter((m) => m.patientId === pid && m.to === 'partner').length;

  const contact = tab === 'patient' ? patient?.name : patient?.companion?.name;
  const lang = tab === 'patient' ? patient?.language : (patient ? partnerLang(patient) : undefined);

  /** Live mode: act as the patient's or partner's phone. Only possible while the server's WhatsApp is in mock mode. */
  const sendLive = (text: string, payload?: string) => {
    const from = tab === 'patient' ? patient?.phone : patient?.companion?.phone;
    if (!from || liveState().whatsapp === 'live') return;
    void devInbound(from, text, payload).then(() => (livePid ? loadMessages(livePid) : undefined));
  };

  /** Live mode, mock WhatsApp: the patient's phone sends a voice note (the server transcribes it when Wispr Flow is on, else the "please call" path). */
  const sendVoiceNote = (audio: string) => {
    const from = patient?.phone;
    if (!from || liveState().whatsapp === 'live') return;
    void devInbound(from, '', undefined, audio).then(() => (livePid ? loadMessages(livePid) : undefined));
  };

  const send = (text: string, action?: ButtonAction, doseEventId?: string) => {
    if (!pid) return;
    if (live) return sendLive(text);
    if (tab === 'patient') patientReply(pid, text, action, doseEventId);
    else partnerReply(pid, text, action, doseEventId);
  };

  return (
    <aside className="keep-light mx-auto w-full max-w-[400px] lg:sticky lg:top-16 lg:self-start">
      <div className="rounded-[2.5rem] border-[10px] border-slate-900 bg-slate-900 shadow-2xl">
        <div className="flex h-[min(760px,calc(100vh-7rem))] min-h-[560px] flex-col overflow-hidden rounded-[1.9rem] bg-[#efeae2]">
          <div className="bg-[#075e54] px-4 pb-2 pt-3 text-white">
            <div className="flex items-center justify-between text-[11px] opacity-80">
              <span>WhatsApp (simulated)</span>
              {withMsgs.length > 1 && (
                <select className="rounded bg-[#0b7a6d] px-1 text-[11px]" value={pid ?? ''} onChange={(e) => setChosen(e.target.value)} aria-label="Choose patient">
                  {withMsgs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              )}
            </div>
            <div className="mt-1 flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-200 text-sm font-bold text-emerald-900">Rx</div>
              <div className="min-w-0">
                <div className="truncate font-semibold">Rem · {clinic || 'Clinic'}</div>
                <div className="truncate text-xs opacity-80">
                  to {contact ?? (tab === 'partner' ? 'no partner yet' : 'no patient yet')}{lang ? ` · ${languageName(lang)}` : ''}
                </div>
              </div>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-1 rounded-lg bg-[#054d44] p-0.5 text-sm" role="tablist">
              {(['patient', 'partner'] as Tab[]).map((t) => (
                <button key={t} role="tab" aria-selected={tab === t} className={`min-h-9 rounded-md py-2 ${tab === t ? 'bg-white font-semibold text-[#075e54]' : 'text-white/80'}`} onClick={() => setTab(t)}>
                  {t === 'patient' ? 'Patient' : `Partner${partnerUnread ? ` (${partnerUnread})` : ''}`}
                </button>
              ))}
            </div>
          </div>

          <Thread messages={list} events={threadEvents} onButton={(m, i) => (live ? sendLive(m.buttons![i], m.buttonActions?.[i]) : send(m.buttons![i], m.buttonActions?.[i], m.doseEventId))} empty={tab === 'partner' && !patient?.companionOn ? 'Companion mode is off for this patient.' : 'Messages appear here after the doctor confirms.'} />

          <Composer disabled={!pid || (tab === 'partner' && !patient?.companion) || (live && wa === 'live')} lang={coreLang(lang)} onSend={(t) => send(t)} onVoiceNote={live && tab === 'patient' ? sendVoiceNote : undefined} />
        </div>
      </div>
    </aside>
  );
}

function Thread({ messages, events, onButton, empty }: { messages: Message[]; events: { id: string; status: string }[]; onButton: (m: Message, i: number) => void; empty: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight, behavior: 'smooth' });
  }, [messages.length]);
  const lastForEvent = new Map<string, string>();
  for (const m of messages) if (m.doseEventId && m.buttons) lastForEvent.set(m.doseEventId, m.id);
  // Buttons not tied to a dose (the consent request): only the newest one is active.
  const lastPlain = [...messages].reverse().find((m) => m.buttons && !m.doseEventId && m.from === 'bot')?.id;

  return (
    <div ref={ref} className="flex-1 space-y-2 overflow-y-auto px-3 py-3">
      {!messages.length && <div className="mx-auto mt-10 max-w-[80%] rounded-lg bg-[#fff5c4] px-3 py-2 text-center text-xs text-slate-700">{empty}</div>}
      {messages.map((m) => {
        const mine = m.from === 'user';
        const ev = m.doseEventId ? events.find((e) => e.id === m.doseEventId) : undefined;
        const live = m.doseEventId ? !!ev && ev.status === 'pending' && lastForEvent.get(ev.id) === m.id : m.id === lastPlain;
        return (
          <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[85%] rounded-lg px-2.5 py-1.5 text-[14px] shadow-sm ${mine ? 'rounded-tr-none bg-[#d9fdd3]' : 'rounded-tl-none bg-white'}`}>
              {m.audio ? <VoiceNote m={m} /> : <div className="whitespace-pre-wrap break-words" lang={LANG_BCP[m.language]}>{m.text}</div>}
              <div className="mt-0.5 text-right text-[10px] text-slate-500">{simTime(m.sentAt)}{mine && ' ✓✓'}</div>
              {m.buttons && !mine && (
                <div className="-mx-2.5 mt-1 grid border-t border-slate-100" style={{ gridTemplateColumns: `repeat(${m.buttons.length}, 1fr)` }}>
                  {m.buttons.map((b, i) => (
                    <button
                      key={b}
                      disabled={!live}
                      onClick={() => onButton(m, i)}
                      className="min-h-11 border-slate-100 px-1 py-2 text-[15px] font-medium text-[#008069] hover:bg-slate-50 disabled:text-slate-500 [&:not(:first-child)]:border-l"
                    >
                      {b}
                    </button>
                  ))}
                </div>
              )}
              {ev && !mine && m.buttons && ev.status !== 'pending' && lastForEvent.get(ev.id) === m.id && (
                <div className="mt-1 text-[11px] text-slate-500">{ev.status === 'taken' ? T[m.language].confirmed : T[m.language].missed}</div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function VoiceNote({ m }: { m: Message }) {
  const [state, setState] = useState<'idle' | 'playing' | 'novoice'>('idle');
  const play = async () => {
    if (state === 'playing') {
      stopSpeaking();
      setState('idle');
      return;
    }
    setState('playing');
    const ok = await speak(m.text, m.language);
    setState(ok ? 'idle' : 'novoice');
  };
  return (
    <div className="w-60">
      <div className="flex items-center gap-2">
        <button className="flex h-9 w-9 items-center justify-center rounded-full bg-[#00a884] text-white" onClick={() => void play()} aria-label={state === 'playing' ? 'Stop' : 'Play voice message'}>
          {state === 'playing' ? '■' : '▶'}
        </button>
        <div className="flex h-6 flex-1 items-center gap-[2px]" aria-hidden>
          {Array.from({ length: 28 }, (_, i) => (
            <span key={i} className={`w-[3px] rounded-full ${state === 'playing' ? 'bg-[#00a884]' : 'bg-slate-400'}`} style={{ height: `${30 + ((i * 37) % 70)}%` }} />
          ))}
        </div>
      </div>
      <div className="mt-1 text-[11px] text-slate-500">🎤 {T[m.language].voiceNote}</div>
      {state === 'novoice' && (
        <div className="mt-1 rounded bg-slate-50 p-1.5 text-[12px]">
          <div className="text-[11px] text-amber-700">{T[m.language].noVoice} <span className="text-slate-500">(Voice not available on this device)</span></div>
          <div className="whitespace-pre-wrap">{m.text}</div>
        </div>
      )}
    </div>
  );
}

function Composer({ disabled, lang, onSend, onVoiceNote }: { disabled: boolean; lang: keyof typeof LANG_BCP; onSend: (t: string) => void; onVoiceNote?: (audioBase64: string) => void }) {
  const [text, setText] = useState('');
  const [recording, setRecording] = useState<MediaRecorder | null>(null);

  /** Records a voice note from the mic; tap again to send. */
  const recordNote = async () => {
    if (recording) return recording.stop();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => null);
    if (!stream) return;
    const chunks: Blob[] = [];
    const r = new MediaRecorder(stream);
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    r.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      setRecording(null);
      void blobToWavBase64(new Blob(chunks, { type: r.mimeType })).then((b64) => b64 && onVoiceNote?.(b64));
    };
    r.start();
    setRecording(r);
  };
  const [listening, setListening] = useState(false);
  const listener = useRef<Listener | null>(null);

  const voice = () => {
    if (listening) {
      listener.current?.stop();
      return;
    }
    listener.current = new Listener({
      lang: LANG_BCP[lang],
      continuous: false,
      onFinal: (t) => onSend(t),
      onState: setListening,
    });
    listener.current.start();
  };

  return (
    <form
      className="flex items-center gap-1.5 bg-[#f0f2f5] px-2 py-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        onSend(text.trim());
        setText('');
      }}
    >
      <button type="button" disabled={disabled} className="flex h-11 w-11 items-center justify-center rounded-full text-xl disabled:opacity-40" onClick={() => onSend('👍')} aria-label="Send thumbs up">👍</button>
      <input
        disabled={disabled}
        className="min-w-0 flex-1 rounded-full bg-white px-3 py-2 text-sm outline-none disabled:opacity-50"
        placeholder="Type a reply"
        aria-label="Reply"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {onVoiceNote && recorderSupported() && !text.trim() && (
        <button type="button" disabled={disabled} onClick={() => void recordNote()} aria-pressed={!!recording} className={`flex h-10 shrink-0 items-center rounded-full px-3 text-xs font-medium text-white disabled:opacity-40 ${recording ? 'mic-live bg-rose-500' : 'bg-slate-600'}`}>
          {recording ? 'Send voice note' : 'Record voice note'}
        </button>
      )}
      {text.trim() ? (
        <button type="submit" className="flex h-10 w-10 items-center justify-center rounded-full bg-[#00a884] text-white" aria-label="Send">➤</button>
      ) : (
        <button
          type="button"
          disabled={disabled || !recognitionSupported()}
          onClick={voice}
          className={`flex h-10 w-10 items-center justify-center rounded-full text-white disabled:opacity-40 ${listening ? 'mic-live bg-rose-500' : 'bg-[#00a884]'}`}
          aria-label={`Reply by voice in ${LANG_NAME[lang]}`}
          title={`Voice reply (${LANG_BCP[lang]})`}
        >
          <MicIcon />
        </button>
      )}
    </form>
  );
}
