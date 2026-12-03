import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const FORBIDDEN =
  /\b(xpath|xpath_exists|xmlparse|xmltable|xmlelement|xmlforest|xmlagg|xmlconcat|xmlroot|xmlserialize|xmlpi|xmlcomment|query_to_xml|table_to_xml|cursor_to_xml|schema_to_xml|database_to_xml|xml_is_well_formed|xmlexists)\b|::\s*xml\b|\bxml\s*\)/i;

function files(dir: string, ext: string[], skip: string[]): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (skip.some((s) => path.includes(s))) {
      continue;
    }
    if (statSync(path).isDirectory()) {
      out.push(...files(path, ext, skip));
    } else if (ext.some((e) => path.endsWith(e))) {
      out.push(path);
    }
  }
  return out;
}

describe('no PostgreSQL XML functions', () => {
  const sources = [
    ...files('src', ['.ts'], ['generated', '.spec.ts']),
    ...files('scripts', ['.ts'], []),
    ...files('prisma/migrations', ['.sql'], []),
  ];

  it('scans the application, the scripts and every migration', () => {
    expect(sources.length).toBeGreaterThan(100);
    expect(sources.some((s) => s.endsWith('migration.sql'))).toBe(true);
    expect(sources.some((s) => s.endsWith('session.service.ts'))).toBe(true);
  });

  it('uses no XML function or type on any input', () => {
    const hits = sources.filter((s) => FORBIDDEN.test(readFileSync(s, 'utf8')));
    expect(hits).toEqual([]);
  });

  it('would catch each forbidden form', () => {
    for (const sample of [
      "SELECT xpath('/a', $1)",
      'SELECT xmlparse(document $1)',
      'FROM xmltable(',
      'SELECT $1::xml',
      'SELECT CAST($1 AS xml)',
      'SELECT query_to_xml(',
    ]) {
      expect(FORBIDDEN.test(sample)).toBe(true);
    }
    expect(FORBIDDEN.test('SELECT 1 FROM app.orders')).toBe(false);
  });
});
