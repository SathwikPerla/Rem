import cron from 'node-cron';
import express from 'express';
import { env, whatsappLive } from './config';
import { healthRouter } from './http/health';
import { runEscalations } from './escalation';
import { runInbox } from './inbox';
import { releaseDuePlans } from './planning';
import { runPauseJobs } from './stops';
import { runConsentJobs, runErasureJob } from './jobs';
import { log } from './log';
import { runOutbox } from './outbox';
import { runRetention } from './retention';
import { tick } from './scheduler';
import { workerBeat } from './admin/heartbeat';
import { rollupUsage } from './admin/usage';

/**
 * The worker process (`npm run worker`), PRODUCT_PLAN 11.4: node-cron, one instance. The API never sends or processes anything itself.
 * Every job has an overlap guard (a run that is still going makes the next trigger a no-op) and the queues are claimed with
 * FOR UPDATE SKIP LOCKED, so a second instance during a deploy is safe. Also: the plan release after the undo window, the P0 escalation ladder, pause reviews.
 */
export function guarded(name: string, fn: () => Promise<unknown>): () => Promise<void> {
  let running = false;
  return async () => {
    if (running) return;
    running = true;
    try {
      await fn();
    } catch (e) {
      log.error('job_failed', e, { job: name });
    } finally {
      running = false;
    }
  };
}

export const jobs = {
  outbox: guarded('outbox', () => runOutbox()),
  inbox: guarded('inbox', () => runInbox()),
  reminders: guarded('reminders', () => tick()),
  plans: guarded('plans', () => releaseDuePlans()),
  escalations: guarded('escalations', () => runEscalations()),
  pauses: guarded('pauses', () => runPauseJobs()),
  consent: guarded('consent', () => runConsentJobs()),
  erasure: guarded('erasure', () => runErasureJob()),
  retention: guarded('retention', () => runRetention()),
  // Super admin console (P4): the heartbeat it watches, and the hourly usage rollup for today and yesterday.
  heartbeat: guarded('heartbeat', () => workerBeat()),
  usage: guarded('usage', async () => { const now = Date.now(); await rollupUsage(new Date(now - 86_400_000)); await rollupUsage(new Date(now)); }),
};

export function startWorker() {
  // Emergency replies wait on these two, so they run every 2 seconds (node-cron supports a seconds field).
  cron.schedule('*/2 * * * * *', () => void jobs.inbox());
  cron.schedule('*/2 * * * * *', () => void jobs.outbox());
  // The 10-second undo window and the P0 ladder are time-sensitive too.
  cron.schedule('*/2 * * * * *', () => void jobs.plans());
  cron.schedule('*/10 * * * * *', () => void jobs.escalations());
  // Reminders: every minute (every 5 seconds when REMINDER_SPEED is raised for live testing).
  cron.schedule(env.REMINDER_SPEED > 1 ? '*/5 * * * * *' : '0 * * * * *', () => void jobs.reminders());
  cron.schedule('*/10 * * * *', () => void jobs.consent());
  cron.schedule('*/10 * * * *', () => void jobs.pauses());
  cron.schedule('*/10 * * * *', () => void jobs.erasure());
  cron.schedule('17 3 * * *', () => void jobs.retention());
  cron.schedule('*/15 * * * * *', () => void jobs.heartbeat());
  cron.schedule('7 * * * *', () => void jobs.usage());
  log.info('worker_started', { whatsapp: whatsappLive ? 'live' : 'mock', reminderSpeed: env.REMINDER_SPEED });
}

// Run directly (`npm run worker`), not when imported by the tests.
if (process.argv[1] && /worker\.(ts|js)$/.test(process.argv[1])) {
  startWorker();
  // Cloud Run and the compose healthcheck need something to probe: /healthz and /readyz only, nothing else is served here.
  // Containers get their own PORT; on one machine (API + worker side by side) WORKER_HEALTH_PORT avoids the clash.
  const healthPort = Number(process.env.WORKER_HEALTH_PORT ?? env.PORT);
  express().use(healthRouter).listen(healthPort, env.HOST);
}
