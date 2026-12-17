import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useAppT } from '../i18n/useAppT';
import {
  getCachedListSummaries,
  mergeCachedListSummaries,
  replaceCachedListSummaries,
} from '../services/listSummaryCache';
import {
  getAllListSummaries,
  getRecentListSummaries,
} from '../services/listsRepository';
import type { ListSummary } from '../types/list';

interface UseListSummariesResult {
  summaries: ListSummary[];
  isLoading: boolean;
  error: string | null;
  reload: () => Promise<void>;
}

export function useListSummaries(limit?: number): UseListSummariesResult {
  const t = useAppT();

  const [initialSummaries] = useState<ListSummary[]>(() => {
    const cachedSummaries = getCachedListSummaries();

    return limit == null ? cachedSummaries : cachedSummaries.slice(0, limit);
  });

  const [summaries, setSummaries] = useState<ListSummary[]>(initialSummaries);
  const [isLoading, setIsLoading] = useState(initialSummaries.length === 0);
  const [errorKey, setErrorKey] = useState<'errors.loadLists' | null>(null);

  const loadSummaries = useCallback(async (): Promise<ListSummary[]> => {
    if (limit == null) {
      return getAllListSummaries();
    }

    return getRecentListSummaries(limit);
  }, [limit]);

  const applySummaries = useCallback(
    (fresh: ListSummary[]) => {
      setSummaries(limit == null ? fresh : fresh.slice(0, limit));

      if (limit == null) {
        replaceCachedListSummaries(fresh);
      } else {
        mergeCachedListSummaries(fresh);
      }
    },
    [limit],
  );

  const reload = useCallback(async () => {
    setErrorKey(null);

    try {
      const result = await loadSummaries();
      applySummaries(result);
    } catch (loadError) {
      console.warn('[lists] falha ao carregar listas', loadError);
      setErrorKey('errors.loadLists');
    } finally {
      setIsLoading(false);
    }
  }, [applySummaries, loadSummaries]);

  useFocusEffect(
    useCallback(() => {
      let active = true;

      void (async () => {
        try {
          const result = await loadSummaries();

          if (active) {
            applySummaries(result);
            setErrorKey(null);
          }
        } catch (loadError) {
          console.warn('[lists] falha ao carregar listas', loadError);

          if (active) {
            setErrorKey('errors.loadLists');
          }
        } finally {
          if (active) {
            setIsLoading(false);
          }
        }
      })();

      return () => {
        active = false;
      };
    }, [applySummaries, loadSummaries]),
  );

  return {
    summaries,
    isLoading,
    error: errorKey ? t(errorKey) : null,
    reload,
  };
}
