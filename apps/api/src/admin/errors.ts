import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { invalid } from '../auth/body.js';
import {
  databaseCode,
  databaseConstraint,
  databaseMessage,
} from '../database/db-error.js';

export function notFound(): NotFoundException {
  return new NotFoundException({ error: 'not_found' });
}

export function conflict(reason: string): ConflictException {
  return new ConflictException({ error: 'conflict', reason });
}

export type Rule = [match: string, reason: string];

export function mapError(error: unknown, rules: Rule[] = []): never {
  const code = databaseCode(error);
  const message = `${databaseMessage(error)} ${databaseConstraint(error)}`;
  for (const [match, reason] of rules) {
    if (message.includes(match)) {
      throw conflict(reason);
    }
  }
  if (code === '23505') {
    throw conflict(
      message.includes('sku')
        ? 'sku_taken'
        : message.includes('slug')
          ? 'slug_taken'
          : 'duplicate',
    );
  }
  if (code === '23514') {
    throw invalid();
  }
  if (code === '22003') {
    throw conflict('out_of_range');
  }
  if (code === '23503') {
    throw conflict('reference_missing');
  }
  if (code === '42501') {
    throw new ForbiddenException({ error: 'forbidden' });
  }
  throw error;
}
