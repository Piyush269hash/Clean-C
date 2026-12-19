import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { env } from './config/env';
import { apiRateLimiter } from './middleware/rateLimit';
import { errorHandler } from './middleware/errorHandler';
import { authRouter } from './routes/auth.routes';
import { customerRouter } from './routes/customer.routes';
import { instantIronRouter } from './routes/instantIron.routes';
import { paymentRouter } from './routes/payment.routes';
import { driverRouter } from './routes/driver.routes';
import { washerRouter } from './routes/washer.routes';
import { adminRouter } from './routes/admin.routes';
import { mapsAdapter } from './adapters/maps.adapter';
import { paymentAdapter } from './adapters/payment.adapter';

export function createApp() {
  const app = express();

  app.use(
    helmet({
      // Explicit, deny-by-default policy for the single-URL deployment. The
      // built frontend loads its own hashed JS/CSS plus Google Fonts, so no
      // inline script or eval permission is needed.
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'self'"],
          baseUri: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          scriptSrc: ["'self'"],
          scriptSrcAttr: ["'none'"],
          styleSrc: ["'self'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:', 'https:'],
          connectSrc: ["'self'"],
          formAction: ["'self'"],
          manifestSrc: ["'self'"],
          mediaSrc: ["'self'", 'https:'],
          ...(env.isProduction ? { upgradeInsecureRequests: [] } : {}),
        },
      },
    }),
  );
  app.use(
    cors({
      origin: env.CORS_ORIGIN.split(',').map((o) => o.trim()),
      credentials: true,
    }),
  );
  app.use(
    express.json({
      limit: '1mb',
      // Keep the exact bytes so webhook signatures are verified over the raw
      // payload rather than a re-serialized object.
      verify: (req, _res, buf) => {
        (req as unknown as { rawBody?: Buffer }).rawBody = Buffer.from(buf);
      },
    }),
  );
  app.use(cookieParser());
  app.use('/api', apiRateLimiter);

  app.get('/api/v1/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'clean-c-backend',
      environment: env.NODE_ENV,
      devOtpEnabled: env.devOtpEnabled,
      payment: paymentAdapter.isAvailable(),
      maps: mapsAdapter.status(),
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/customer', customerRouter);
  app.use('/api/v1/instant-iron', instantIronRouter);
  app.use('/api/v1/payments', paymentRouter);
  app.use('/api/v1/driver', driverRouter);
  app.use('/api/v1/washer', washerRouter);
  app.use('/api/v1/admin', adminRouter);

  // Unknown API routes return 404 JSON
  app.use('/api', (_req, res) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: 'API endpoint not found',
      },
    });
  });

  // Serve built frontend (single-URL deployment on http://localhost:4000)
  const frontendDist = path.resolve(__dirname, '..', '..', 'frontend', 'dist');
  if (fs.existsSync(frontendDist)) {
    app.use(express.static(frontendDist));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(frontendDist, 'index.html'));
    });
  } else {
    app.use((_req, res) => {
      res.status(404).json({
        error: {
          code: 'NOT_FOUND',
          message: 'Endpoint not found (build frontend to serve UI from this URL)',
        },
      });
    });
  }

  app.use(errorHandler);

  return app;
}
