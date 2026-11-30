import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useAppT } from '../i18n/useAppT';
import { getListDetail, touchListAccess } from '../services/listsRepository';
import type { ListDetail } from '../types/list';

interface UseListDetailResult {
  detail: ListDetail | null;
  isLoading: boolean;
  error: string | null;
  reload: () => Promise<void>;
}

export function useListDetail(listId: number | null): UseListDetailResult {
  const t = useAppT();
  const [detail, setDetail] = useState<ListDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDetail = useCallback(async (): Promise<ListDetail | null> => {
    if (listId == null) {
      return null;
    }

    await touchListAccess(listId);
    return getListDetail(listId);
  }, [listId]);

  const reload = useCallback(async () => {
    setError(null);

    try {
      const result = await loadDetail();
      setDetail(result);
    } catch (loadError) {
      console.warn('[lists] falha ao carregar lista', loadError);
      setError(t('errors.loadList'));
    } finally {
      setIsLoading(false);
    }
  }, [loadDetail, t]);

  useFocusEffect(
    useCallback(() => {
      let active = true;

      void (async () => {
        try {
          const result = await loadDetail();

          if (active) {
            setDetail(result);
            setError(null);
          }
        } catch (loadError) {
          console.warn('[lists] falha ao carregar lista', loadError);

          if (active) {
            setError(t('errors.loadList'));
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
    }, [loadDetail, t]),
  );

  return { detail, isLoading, error, reload };
}
