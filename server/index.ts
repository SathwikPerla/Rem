import { createApp } from './app';
import { env, whatsappLive } from './config';
import { startScheduler } from './scheduler';

const app = createApp();
app.listen(env.PORT, '127.0.0.1', () => {
  console.log(`[rem] server on http://127.0.0.1:${env.PORT}  WhatsApp: ${whatsappLive ? 'LIVE' : 'mock (no token)'}  reminder speed: ${env.REMINDER_SPEED}x`);
  startScheduler();
});
