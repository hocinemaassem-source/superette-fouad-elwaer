import { useCallback, useRef, useState } from 'react';

/**
 * Provides synchronous ref-based double-submit protection paired with React
 * `isSubmitting` UI state so rapid taps within the same render frame cannot fire twice.
 */
export function useSubmitLock() {
  const lockRef = useRef(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const runWithLock = useCallback(async (action) => {
    if (lockRef.current) {
      return { executed: false, result: undefined };
    }
    lockRef.current = true;
    setIsSubmitting(true);
    try {
      const result = await action();
      return { executed: true, result };
    } finally {
      lockRef.current = false;
      setIsSubmitting(false);
    }
  }, []);

  return { isSubmitting, runWithLock };
}
