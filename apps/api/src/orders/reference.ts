import { NotFoundException } from '@nestjs/common';

const REFERENCE = /^KW-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;

export function referenceOf(value: string): string {
  const text = value.trim().toUpperCase();
  if (!REFERENCE.test(text)) {
    throw new NotFoundException({ error: 'not_found' });
  }
  return text;
}
