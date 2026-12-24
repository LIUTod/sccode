/** Something that is being waited for shows only once it has taken 150ms: what is ready sooner never flashes a mark. */

import { useEffect, useState } from 'react';

const SOON = 150;

export function useLate(waiting: boolean): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setLate(true), SOON);
    return () => {
      clearTimeout(timer);
      setLate(false);
    };
  }, [waiting]);
  return waiting && late;
}
