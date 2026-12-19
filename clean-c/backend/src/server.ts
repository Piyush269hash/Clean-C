import { createApp } from './app';
import { env } from './config/env';
import { logger } from './lib/logger';

const app = createApp();

app.listen(env.PORT, () => {
  logger.info(`Clean C backend running on http://localhost:${env.PORT}`, {
    nodeEnv: env.NODE_ENV,
    devOtpEnabled: env.devOtpEnabled,
    devMockPaymentEnabled: env.devMockPaymentEnabled,
  });
});
