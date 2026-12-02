import type { ReactNode } from 'react';

export function FieldError({
  id,
  role,
  children,
}: {
  id?: string;
  role?: 'alert';
  children: ReactNode;
}) {
  return (
    <p
      id={id}
      role={role}
      data-testid="field-error"
      className="mt-1 flex items-center gap-1 text-caption text-coral"
    >
      <span aria-hidden="true">⚠</span>
      {children}
    </p>
  );
}
