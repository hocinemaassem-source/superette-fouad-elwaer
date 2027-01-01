import { useEffect, useState, useCallback } from 'react';
import { collection, onSnapshot, query, limit, orderBy } from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../firebase/config';

/**
 * Real-time Firestore collection listener returning all 4 data states
 * (loading, error with retry, empty, populated) without mock data.
 */
export function useFirestoreCollection(
  collectionName,
  { maxItems = 50, orderField = 'createdAt', orderDirection = 'desc', enabled = true } = {}
) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(Boolean(enabled));
  const [error, setError] = useState('');
  const [retryTick, setRetryTick] = useState(0);

  const retry = useCallback(() => {
    setError('');
    setLoading(true);
    setRetryTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return undefined;
    }

    if (!isFirebaseConfigured || !db) {
      setLoading(false);
      setError('اتصال Firebase غير مهيأ. يرجى إعداد متغيرات البيئة.');
      return undefined;
    }

    setLoading(true);
    setError('');

    const colRef = collection(db, collectionName);
    const q = orderField
      ? query(colRef, orderBy(orderField, orderDirection), limit(maxItems))
      : query(colRef, limit(maxItems));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((docSnap) => {
          const data = docSnap.data({ serverTimestamps: 'estimate' });
          const createdAt =
            data.createdAt ??
            ('createdAt' in data && docSnap.metadata?.hasPendingWrites ? new Date() : null);
          return {
            id: docSnap.id,
            ...data,
            ...(createdAt !== null ? { createdAt } : {}),
          };
        });
        setItems(docs);
        setLoading(false);
        setError('');
      },
      (err) => {
        setError(
          err?.code === 'permission-denied'
            ? 'ليس لديك صلاحية عرض هذه البيانات.'
            : 'تعذّر تحميل البيانات من قاعدة البيانات. حاول مرة أخرى.'
        );
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [collectionName, maxItems, orderField, orderDirection, enabled, retryTick]);

  return { items, loading, error, retry };
}
