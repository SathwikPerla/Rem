import { createApp } from './app';
import { env, whatsappLive } from './config';
import { listen } from './listen';
import { log } from './log';

listen(createApp());
log.info('api_started', { host: env.HOST, port: env.PORT, whatsapp: whatsappLive ? 'live' : 'mock', reminderSpeed: env.REMINDER_SPEED, demoLogin: !!(env.DEMO_LOGIN_PHONE && env.DEMO_LOGIN_CODE) });
