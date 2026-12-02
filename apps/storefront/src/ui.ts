export const LABEL = 'block text-sm font-semibold';

const FIELD_BASE =
  'h-12 rounded-sm border border-field bg-surface text-base text-ink focus:outline-2 focus:outline-reef aria-[invalid=true]:border-coral';

export const FIELD = `${FIELD_BASE} w-full px-3`;

export const SELECT = `${FIELD_BASE} w-full px-2 sm:w-60`;

export const PRIMARY =
  'flex h-12 items-center justify-center gap-2 rounded-md bg-reef px-6 font-semibold text-surface transition-colors duration-150 enabled:hover:bg-reef-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-reef enabled:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40';

export const SECONDARY =
  'inline-flex min-h-11 items-center justify-center rounded-md border border-reef bg-surface px-4 text-reef focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-reef disabled:cursor-not-allowed disabled:opacity-40';

export const CHOICE =
  'flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-field px-3 has-[:checked]:border-reef has-[:checked]:bg-lagoon-50 has-[:checked]:font-semibold has-[:checked]:text-reef has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-reef';
