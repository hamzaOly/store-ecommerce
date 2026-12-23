export const LABEL = 'block text-sm font-semibold';

const FIELD_BASE =
  'h-12 rounded-sm border border-field bg-surface text-base text-ink focus:outline-2 focus:outline-ink aria-[invalid=true]:border-coral';

export const FIELD = `${FIELD_BASE} w-full px-3`;

export const SELECT = `${FIELD_BASE} w-full px-2 sm:w-60`;

export const PRIMARY =
  'flex h-12 items-center justify-center gap-2 rounded-full bg-ink px-6 font-semibold text-surface transition-colors duration-150 not-disabled:hover:bg-gold-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink not-disabled:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40';

export const SECONDARY =
  'inline-flex min-h-11 items-center justify-center rounded-full border border-ink bg-surface px-5 font-semibold text-ink transition-colors duration-150 hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-40';

export const CHOICE =
  'flex min-h-11 cursor-pointer items-center gap-2 rounded-full [&>input]:accent-gold-700 border border-field px-4 has-[:checked]:border-gold-700 has-[:checked]:bg-gold-50 has-[:checked]:font-semibold has-[:checked]:text-ink has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink';

export const ALERT = 'rounded-lg border border-line bg-muted p-4';

export const PANEL = 'rounded-lg border border-line p-4 sm:p-6';
