import { Logger } from '@nestjs/common';

export function stepUpSkipEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const value = env.DEV_SKIP_STEP_UP;
  if (value === undefined || value === '') {
    return false;
  }
  if (env.NODE_ENV === 'production') {
    throw new Error(
      'DEV_SKIP_STEP_UP is set while NODE_ENV=production; remove DEV_SKIP_STEP_UP',
    );
  }
  if (value !== '1') {
    throw new Error('DEV_SKIP_STEP_UP must be 1');
  }
  return true;
}

export function warnStepUpSkip(
  env: NodeJS.ProcessEnv = process.env,
  logger: Pick<Logger, 'warn'> = new Logger('StepUp'),
): void {
  if (stepUpSkipEnabled(env)) {
    logger.warn(
      'DEV_SKIP_STEP_UP is set: no step-up code is asked for. Local testing only.',
    );
  }
}
