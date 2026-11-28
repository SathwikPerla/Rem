import { db } from '../db';

const startedAt = new Date();

/** The worker calls this every few seconds; the console reads the age (system health). */
export const workerBeat = (name = 'worker') =>
  db.systemHeartbeat.upsert({ where: { name }, create: { name, beatAt: new Date(), startedAt }, update: { beatAt: new Date(), startedAt } });
