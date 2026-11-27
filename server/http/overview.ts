import { Router } from 'express';
import { auditRequest } from '../audit';
import { todayOverview } from '../overview';
import { guard } from './guard';

/** The owner's Today screen (the front desk has its own list at GET /today). */
export const overviewRouter = Router();

overviewRouter.get('/overview', guard('overview.read'), async (req, res) => {
  await auditRequest(req, 'overview.read');
  res.json(await todayOverview(req.ctx!));
});
