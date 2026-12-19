import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { validateBody } from '../middleware/validate';
import { authRateLimiter } from '../middleware/rateLimit';
import { requireAuth, signAuthToken } from '../middleware/auth';
import { issueOtp, verifyOtp } from '../services/otp.service';
import { BadRequestError, UnauthorizedError } from '../lib/errors';
import { recordAuditLog } from '../lib/audit';
import { clearSessionCookieOptions, sessionCookieOptions, SESSION_COOKIE_NAME } from '../lib/sessionCookie';
import { env } from '../config/env';
import type { UserRole } from '../config/constants';

export const authRouter = Router();

const requestOtpSchema = z.object({
  phone: z.string().min(10).max(16),
  name: z.string().min(1).max(80).optional(),
});

const verifyOtpSchema = z.object({
  phone: z.string().min(10).max(16),
  code: z.string().length(6),
  name: z.string().min(1).max(80).optional(),
});

const staffLoginSchema = z.object({
  identifier: z.string().min(3), // phone or email
  password: z.string().min(6),
});

authRouter.post('/customer/request-otp', authRateLimiter, validateBody(requestOtpSchema), async (req, res, next) => {
  try {
    const { phone } = req.body;
    const existing = await prisma.user.findUnique({ where: { phone } });
    if (existing && existing.role !== 'CUSTOMER') {
      throw new BadRequestError('This phone belongs to a staff/admin account. Use staff login.', 'ROLE_MISMATCH');
    }

    const result = await issueOtp({ purpose: 'LOGIN', phone, ttlMinutes: 10 });
    res.json({
      message: 'OTP sent successfully',
      expiresAt: result.expiresAt,
      ...(env.devOtpEnabled && result.devCode ? { devOtp: result.devCode, devMode: true } : {}),
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/customer/verify-otp', authRateLimiter, validateBody(verifyOtpSchema), async (req, res, next) => {
  try {
    const { phone, code, name } = req.body;
    await verifyOtp({ purpose: 'LOGIN', phone, code });

    let user = await prisma.user.findUnique({
      where: { phone },
      include: { customerProfile: true },
    });

    if (!user) {
      user = await prisma.user.create({
        data: {
          phone,
          name: name?.trim() || `Customer ${phone.slice(-4)}`,
          role: 'CUSTOMER',
          customerProfile: { create: { preferredLanguage: 'en' } },
        },
        include: { customerProfile: true },
      });
    } else if (user.role !== 'CUSTOMER') {
      throw new UnauthorizedError('Invalid login portal for this account');
    } else if (!user.isActive || user.deletedAt) {
      throw new UnauthorizedError('Account is deactivated');
    }

    const token = signAuthToken({ userId: user.id, role: 'CUSTOMER' });
    res.cookie(SESSION_COOKIE_NAME, token, sessionCookieOptions());

    await recordAuditLog({
      actorUserId: user.id,
      actorRole: 'CUSTOMER',
      action: 'CUSTOMER_LOGIN',
      entityType: 'User',
      entityId: user.id,
      ipAddress: req.ip,
    });

    res.json({
      user: {
        id: user.id,
        name: user.name,
        phone: user.phone,
        email: user.email,
        role: user.role,
        customerProfileId: user.customerProfile?.id,
      },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/staff/login', authRateLimiter, validateBody(staffLoginSchema), async (req, res, next) => {
  try {
    const { identifier, password } = req.body;
    const user = await prisma.user.findFirst({
      where: {
        OR: [{ phone: identifier }, { email: identifier }],
        role: { in: ['ADMIN', 'DRIVER', 'WASHER'] },
      },
      include: { employeeProfile: true },
    });

    if (!user || !user.passwordHash || !user.isActive || user.deletedAt) {
      throw new UnauthorizedError('Invalid credentials or inactive account');
    }

    const match = await bcrypt.compare(password, user.passwordHash);
    if (!match) {
      throw new UnauthorizedError('Invalid credentials');
    }

    if (user.employeeProfile && !user.employeeProfile.isActive) {
      throw new UnauthorizedError('Employee profile is deactivated');
    }

    const token = signAuthToken({ userId: user.id, role: user.role as UserRole });
    res.cookie(SESSION_COOKIE_NAME, token, sessionCookieOptions());

    await recordAuditLog({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'STAFF_LOGIN',
      entityType: 'User',
      entityId: user.id,
      ipAddress: req.ip,
    });

    res.json({
      user: {
        id: user.id,
        name: user.name,
        phone: user.phone,
        email: user.email,
        role: user.role,
        employeeProfileId: user.employeeProfile?.id,
      },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', requireAuth, async (req, res) => {
  res.json({ user: req.user });
});

authRouter.post('/logout', (_req, res) => {
  res.clearCookie(SESSION_COOKIE_NAME, clearSessionCookieOptions());
  res.json({ message: 'Logged out successfully' });
});
