import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type { Request } from 'express';

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function allowedOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter((o) => o !== '');
}

@Injectable()
export class OriginGuard implements CanActivate {
  private readonly origins = new Set(allowedOrigins());

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (!UNSAFE.has(req.method)) {
      return true;
    }
    const origin = req.headers.origin;
    if (typeof origin !== 'string' || !this.origins.has(origin)) {
      throw new ForbiddenException({ error: 'forbidden' });
    }
    const type = (req.headers['content-type'] ?? '').split(';')[0].trim();
    if (type.toLowerCase() !== 'application/json') {
      throw new UnsupportedMediaTypeException({
        error: 'unsupported_media_type',
      });
    }
    return true;
  }
}
