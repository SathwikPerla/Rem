import { spawn } from 'node:child_process';
import { inspectWav } from './index';

/**
 * Turns a WhatsApp voice note (Ogg/Opus, sometimes AAC or AMR) into the 16 kHz mono 16-bit WAV that Wispr Flow accepts, using the ffmpeg
 * binary (the container image installs it). A clip that is already such a WAV passes through. Anything that cannot be converted is null:
 * the caller then falls back to the "please call" flag. Audio is piped through memory only and never written to disk.
 */
export async function toWav16k(input: Buffer, maxSeconds: number, timeoutMs = 20_000): Promise<Buffer | null> {
  const direct = inspectWav(input);
  if (direct) return direct.seconds <= maxSeconds ? input : null;
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: Buffer | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(v);
    };
    let proc: ReturnType<typeof spawn>;
    try {
      proc = spawn('ffmpeg', ['-v', 'error', '-i', 'pipe:0', '-t', String(maxSeconds + 1), '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', '-f', 'wav', 'pipe:1'], { stdio: ['pipe', 'pipe', 'ignore'] });
    } catch {
      return resolve(null);
    }
    const timer = setTimeout(() => { proc.kill('SIGKILL'); finish(null); }, timeoutMs);
    const chunks: Buffer[] = [];
    proc.stdout!.on('data', (c: Buffer) => chunks.push(c));
    proc.on('error', () => finish(null)); // ffmpeg missing
    proc.on('close', (code) => {
      const out = Buffer.concat(chunks);
      const info = code === 0 ? fixHeader(out) : null;
      finish(info && info.seconds <= maxSeconds ? info.wav : null);
    });
    proc.stdin!.on('error', () => {});
    proc.stdin!.end(input);
  });
}

/** ffmpeg writing to a pipe leaves the RIFF and data sizes as 0xFFFFFFFF; set them to the real length so the file is a plain WAV. */
function fixHeader(b: Buffer): { wav: Buffer; seconds: number } | null {
  if (b.length < 44 || b.toString('ascii', 0, 4) !== 'RIFF') return null;
  const wav = Buffer.from(b);
  wav.writeUInt32LE(wav.length - 8, 4);
  let off = 12;
  while (off + 8 <= wav.length) {
    const id = wav.toString('ascii', off, off + 4);
    if (id === 'data') {
      wav.writeUInt32LE(wav.length - off - 8, off + 4);
      break;
    }
    off += 8 + wav.readUInt32LE(off + 4);
  }
  const info = inspectWav(wav);
  return info ? { wav, seconds: info.seconds } : null;
}
