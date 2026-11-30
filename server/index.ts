import { createApp } from './app';
import { env, whatsappLive } from './config';
import { listen } from './listen';
import { log } from './log';

listen(createApp());
// One service only (free hosting): the worker's jobs run here too. Never together with a separate worker.
if (env.RUN_WORKER_IN_API === 'true') void import('./worker').then((w) => w.startWorker());
log.info('api_started', { host: env.HOST, port: env.PORT, whatsapp: whatsappLive ? 'live' : 'mock', reminderSpeed: env.REMINDER_SPEED, demoLogin: !!(env.DEMO_LOGIN_PHONE && env.DEMO_LOGIN_CODE), workerInApi: env.RUN_WORKER_IN_API === 'true' });
