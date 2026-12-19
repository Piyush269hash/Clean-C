import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import type { UserRole } from '../config/constants';
import { prisma } from '../lib/prisma';
import { SESSION_COOKIE_NAME } from '../lib/sessionCookie';
import { ForbiddenError, UnauthorizedError } from '../lib/errors';

export interface AuthUser {
  id: string;
  role: UserRole;
  name: string;
  phone: string;
  customerProfileId?: string;
  employeeProfileId?: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signAuthToken(payload: { userId: string; role: UserRole }): string {
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    // Cookie-only sessions: the token is never exposed to JavaScript, and a
    // bearer header is deliberately not accepted as an alternate credential.
    const token = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;

    if (!token) {
      throw new UnauthorizedError('Authentication cookie required');
    }

    let decoded: { userId: string; role: UserRole };
    try {
      decoded = jwt.verify(token, env.JWT_SECRET) as { userId: string; role: UserRole };
    } catch {
      throw new UnauthorizedError('Invalid or expired authentication token');
    }

    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      include: {
        customerProfile: { select: { id: true } },
        employeeProfile: { select: { id: true, isActive: true } },
      },
    });

    if (!user || !user.isActive || user.deletedAt) {
      throw new UnauthorizedError('Account is inactive or unavailable');
    }

    if (user.employeeProfile && !user.employeeProfile.isActive) {
      throw new UnauthorizedError('Employee account is deactivated');
    }

    req.user = {
      id: user.id,
      role: user.role as UserRole,
      name: user.name,
      phone: user.phone,
      customerProfileId: user.customerProfile?.id,
      employeeProfileId: user.employeeProfile?.id,
    };

    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(new UnauthorizedError());
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(new ForbiddenError(`Role ${req.user.role} cannot access this resource`));
    }
    next();
  };
}
