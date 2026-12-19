import 'express';

declare global {
  namespace Express {
    interface Request {
      /**
       * Exact bytes received for a JSON request. Required for HMAC webhook
       * verification, which must never run over a re-serialized body.
       */
      rawBody?: Buffer;
    }
  }
}
