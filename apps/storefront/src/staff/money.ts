const KWD = /^(\d{1,6})(?:\.(\d{1,3}))?$/;

export function parseKwd(text: string): number | null {
  const match = KWD.exec(text.trim());
  if (match === null) {
    return null;
  }
  const fils =
    Number(match[1]) * 1000 + Number((match[2] ?? '').padEnd(3, '0'));
  return fils > 0 ? fils : null;
}

export function showKwd(fils: number): string {
  const sign = fils < 0 ? '-' : '';
  const size = Math.abs(fils);
  const whole = Math.trunc(size / 1000);
  const rest = String(size % 1000).padStart(3, '0');
  return `${sign}${whole}.${rest} KWD`;
}
