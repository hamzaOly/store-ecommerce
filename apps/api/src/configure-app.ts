import type { NestExpressApplication } from '@nestjs/platform-express';
import { json } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { setClientIpHeader } from './net/client-address.js';

export const JSON_LIMIT = '16kb';
export const UPLOAD_JSON_LIMIT = '7mb';

const UPLOAD_PATH =
  /^\/staff\/catalog\/products\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/images$/i;

const EVIDENCE_PATH =
  /^\/staff\/finance\/orders\/KW-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}\/(claims|verifications)$/i;

const uploadParser = json({ limit: UPLOAD_JSON_LIMIT });

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Cross-Origin-Resource-Policy': 'same-origin',
};

export function configureApp(app: NestExpressApplication): void {
  app.disable('x-powered-by');
  app.set('trust proxy', false);
  setClientIpHeader(process.env.CLIENT_IP_HEADER);
  app.use((_req: Request, res: Response, next: NextFunction) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      res.setHeader(name, value);
    }
    next();
  });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (
      req.method === 'POST' &&
      (UPLOAD_PATH.test(req.path) || EVIDENCE_PATH.test(req.path))
    ) {
      uploadParser(req, res, next);
    } else {
      next();
    }
  });
  app.useBodyParser('json', { limit: JSON_LIMIT });
}
