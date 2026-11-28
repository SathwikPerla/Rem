import qrcode from 'qrcode-generator';
import { useMemo } from 'react';

/** The QR for "Scan to connect": the patient's own phone opens WhatsApp with `JOIN <code>` (PRODUCT_PLAN 4.2, decision 6). */
export default function ConnectQr({ link, code, size = 240 }: { link: string | null; code: string; size?: number }) {
  const svg = useMemo(() => {
    if (!link) return null;
    const q = qrcode(0, 'M');
    q.addData(link);
    q.make();
    return q.createSvgTag({ cellSize: 6, margin: 4, scalable: true });
  }, [link]);
  return (
    <div className="flex flex-col items-center gap-2">
      {svg ? (
        <div role="img" aria-label="QR code: scan with your phone camera to open WhatsApp" className="rounded-lg border border-line bg-white p-2" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: svg }} />
      ) : (
        <p className="max-w-xs rounded-lg bg-warn-soft p-3 text-center text-base text-amber-900">The Rem WhatsApp number is not set up on the server yet, so no QR can be drawn. Ask the patient to send the code below to Rem on WhatsApp.</p>
      )}
      <p className="text-center text-base text-muted">Or send <b className="num text-ink">JOIN {code}</b> to Rem on WhatsApp</p>
    </div>
  );
}
