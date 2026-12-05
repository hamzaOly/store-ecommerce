import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  AUDIT_ACTIONS,
  FINANCE_AUDIT_EVENTS,
  KNOWN_GAPS,
  PLANNED_EVENTS,
  REQUIRED_EVENTS,
  REQUIRED_SECURITY_EVENTS,
  TRIGGER_ACTIONS,
} from '../src/audit/audit-events.js';

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (path.includes('generated') || path.endsWith('.spec.ts')) {
      continue;
    }
    if (statSync(path).isDirectory()) {
      out.push(...files(path));
    } else if (path.endsWith('.ts')) {
      out.push(path);
    }
  }
  return out;
}

function actionsOf(expression: string): string[] {
  const question = expression.indexOf('?');
  const source = question >= 0 ? expression.slice(question) : expression;
  if (question >= 0) {
    return [...source.matchAll(/'([a-z_.]+)'/g)].map((m) => m[1] as string);
  }
  const text = source.trim().replace(/,$/, '');
  if (text.startsWith('`')) {
    return [text.slice(1, -1).replace(/\$\{[^}]*\}/g, '*')];
  }
  return [...text.matchAll(/'([a-z_.]+)'/g)].map((m) => m[1] as string);
}

function written(): Set<string> {
  const pairs = new Set<string>();
  for (const file of files('src')) {
    const text = readFileSync(file, 'utf8');
    for (const block of text.matchAll(
      /recordAudit\(\s*\w+,\s*\{([\s\S]*?)\}\s*\)/g,
    )) {
      const body = block[1] as string;
      const type = /entityType:\s*'([a-z_]+)'/.exec(body);
      const action = /action:\s*([^\n]+)/.exec(body);
      if (type === null || action === null) {
        continue;
      }
      for (const a of actionsOf(action[1] as string)) {
        pairs.add(`${type[1]}:${a}`);
      }
    }
    for (const raw of text.matchAll(
      /INSERT INTO app\.audit_logs \([^)]*\)\s*VALUES \(([^`]*?)\)`/g,
    )) {
      const tokens = [...(raw[1] as string).matchAll(/'([a-z_.]+)'/g)].map(
        (m) => m[1] as string,
      );
      if (tokens.length >= 2) {
        pairs.add(`${tokens[0]}:${tokens[1]}`);
      }
    }
  }
  return pairs;
}

function registered(): Set<string> {
  const pairs = new Set<string>();
  for (const [type, actions] of Object.entries(AUDIT_ACTIONS)) {
    for (const action of actions) {
      pairs.add(`${type}:${action}`);
    }
  }
  return pairs;
}

describe('audit event coverage', () => {
  const sources = files('src');

  it('scans the application and finds the writers', () => {
    expect(sources.length).toBeGreaterThan(100);
    expect(written().size).toBeGreaterThan(40);
  });

  it('registers every action the code writes', () => {
    const known = registered();
    const missing = [...written()].filter((pair) => !known.has(pair));
    expect(missing).toEqual([]);
  });

  it('keeps no registered action that nothing writes', () => {
    const seen = written();
    const stale = [...registered()].filter((pair) => !seen.has(pair));
    expect(stale).toEqual([]);
  });

  it('writes every required event through a registered action', () => {
    const known = registered();
    for (const t of TRIGGER_ACTIONS) {
      known.add(`${t.entityType}:${t.action}`);
    }
    const missing = REQUIRED_EVENTS.filter(
      (e) => !known.has(`${e.entityType}:${e.action}`),
    ).map((e) => e.event);
    expect(missing).toEqual([]);
  });

  it('limits Finance to registered payment and refund actions', () => {
    const known = registered();
    const missing = FINANCE_AUDIT_EVENTS.filter(
      (e) => !known.has(`${e.entityType}:${e.action}`),
    );
    expect(missing).toEqual([]);
    expect(
      FINANCE_AUDIT_EVENTS.filter(
        (e) => !/^(payment\.|claim\.|refund\.|wallet\.payee)/.test(e.action),
      ),
    ).toEqual([]);
  });

  it('accounts for every planned event', () => {
    const covered = new Set([
      ...REQUIRED_EVENTS.map((e) => e.event),
      ...REQUIRED_SECURITY_EVENTS.map((e) => e.event),
      ...KNOWN_GAPS.map((g) => g.event),
    ]);
    expect(PLANNED_EVENTS.filter((e) => !covered.has(e))).toEqual([]);
  });

  it('lists a gap only for an event that is not covered', () => {
    const covered = new Set([
      ...REQUIRED_EVENTS.map((e) => e.event),
      ...REQUIRED_SECURITY_EVENTS.map((e) => e.event),
    ]);
    expect(KNOWN_GAPS.filter((g) => covered.has(g.event))).toEqual([]);
  });

  it('writes each trigger action in a migration', () => {
    const sql = readdirSync('prisma/migrations')
      .map((d) => join('prisma/migrations', d, 'migration.sql'))
      .filter((f) => existsSync(f))
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n');
    const missing = TRIGGER_ACTIONS.filter(
      (t) => !sql.includes(`'${t.action}'`),
    );
    expect(missing).toEqual([]);
  });

  it('records the security events for sign in, failure and sign out', () => {
    const text = sources
      .filter((s) => !s.endsWith('audit-events.ts'))
      .map((s) => readFileSync(s, 'utf8'))
      .join('\n');
    const missing = REQUIRED_SECURITY_EVENTS.flatMap((e) => e.types).filter(
      (type) => !text.includes(`'${type}'`),
    );
    expect(missing).toEqual([]);
  });

  it('uses names the database accepts', () => {
    for (const [type, actions] of Object.entries(AUDIT_ACTIONS)) {
      expect(type).toMatch(/^[a-z][a-z_]{0,63}$/);
      for (const action of actions) {
        expect(action.replace(/\*/g, 'x')).toMatch(/^[a-z][a-z_.]{0,63}$/);
      }
    }
  });
});
