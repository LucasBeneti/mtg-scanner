import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useAppT } from '../i18n/useAppT';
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
  const [summaries, setSummaries] = useState<ListSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSummaries = useCallback(async (): Promise<ListSummary[]> => {
    if (limit == null) {
      return getAllListSummaries();
    }

    return getRecentListSummaries(limit);
  }, [limit]);

  const reload = useCallback(async () => {
    setError(null);

    try {
      const result = await loadSummaries();
      setSummaries(result);
    } catch (loadError) {
      console.warn('[lists] falha ao carregar listas', loadError);
      setError(t('errors.loadLists'));
    } finally {
      setIsLoading(false);
    }
  }, [loadSummaries, t]);

  useFocusEffect(
    useCallback(() => {
      let active = true;

      void (async () => {
        try {
          const result = await loadSummaries();

          if (active) {
            setSummaries(result);
            setError(null);
          }
        } catch (loadError) {
          console.warn('[lists] falha ao carregar listas', loadError);

          if (active) {
            setError(t('errors.loadLists'));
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
    }, [loadSummaries, t]),
  );

  return { summaries, isLoading, error, reload };
}
