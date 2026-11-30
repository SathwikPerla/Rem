/* Hand send: "Confirm & send on WhatsApp" asks for the patient's chat to open as soon as the confirmed message is ready. */

/** A browser only opens another app within a few seconds of a real click, so an older request is dropped. */
const FRESH_MS = 8000;
let requestedAt: number | null = null;
let opened = false;

export const handSend = {
  request() {
    requestedAt = Date.now();
    opened = false;
  },
  /** True once, for a request that is still fresh. */
  take(): boolean {
    const fresh = requestedAt !== null && Date.now() - requestedAt < FRESH_MS;
    requestedAt = null;
    return fresh;
  },
  open(url: string) {
    opened = true;
    window.location.href = url;
  },
  /** WhatsApp was opened for this prescription, so the doctor may already have pressed send. */
  wasOpened: () => opened,
  markOpened() {
    opened = true;
  },
};
