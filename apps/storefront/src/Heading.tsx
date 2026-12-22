import { useEffect, useRef, type ReactNode } from 'react';
import { useRouter } from './router';

export function PageHeading({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  const { navigated } = useRouter();
  const first = useRef(navigated);
  useEffect(() => {
    if (first.current) {
      ref.current?.focus();
    }
  }, []);
  return (
    <h1
      ref={ref}
      tabIndex={-1}
      className="font-serif text-xl/7 font-bold focus:outline-none md:text-display"
    >
      {children}
    </h1>
  );
}
