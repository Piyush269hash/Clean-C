import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import {
  checkInstantIronAvailability,
  reservePairForInstantIron,
} from '../services/instantIron.service';

export const instantIronRouter = Router();

instantIronRouter.use(requireAuth, requireRole('CUSTOMER'));

const checkSchema = z.object({
  addressId: z.string().min(1),
});

const reserveSchema = z.object({
  pairId: z.string().min(1),
  sessionKey: z.string().min(6),
});

instantIronRouter.post('/check', validateBody(checkSchema), async (req, res, next) => {
  try {
    const result = await checkInstantIronAvailability({
      addressId: req.body.addressId,
      customerId: req.user!.customerProfileId!,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

instantIronRouter.post('/reserve', validateBody(reserveSchema), async (req, res, next) => {
  try {
    const reservation = await reservePairForInstantIron({
      pairId: req.body.pairId,
      sessionKey: req.body.sessionKey,
    });
    res.json(reservation);
  } catch (err) {
    next(err);
  }
});
