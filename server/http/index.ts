import { clinicRouter } from './clinic';
import { connectRouter } from './connect';
import { dashboardRouter } from './dashboard';
import { inboxRouter } from './inbox';
import { overviewRouter } from './overview';
import { dictionaryRouter } from './dictionary';
import { rxRouter } from './rx';
import { parseRouter } from './parse';
import { transcribeRouter } from './transcribe';
import { patientDetailRouter } from './patientDetail';
import { patientsRouter } from './patients';
import { planRouter } from './plan';
import { pushRouter } from './push';
import { settingsRouter } from './settings';
import { visitsRouter } from './visits';
import { authedRouter } from './guard';
import { summaryRouter } from './summary';

/** Every logged-in API route, behind one session check. */
export const api = authedRouter();
api.use(clinicRouter, patientsRouter, visitsRouter, connectRouter, dashboardRouter, planRouter);
// The doctor app (P3a)
api.use(settingsRouter, overviewRouter, patientDetailRouter, inboxRouter, pushRouter);
// Live Rx (P3b)
api.use(parseRouter, dictionaryRouter, rxRouter, transcribeRouter, summaryRouter);
