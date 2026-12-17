import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { useAppT } from '../i18n/useAppT';
import {
  getCachedListDetail,
  setCachedListDetail,
} from '../services/listDetailCache';
import { getListDetail, touchListAccess } from '../services/listsRepository';
import type { ListDetail } from '../types/list';
import { calculateListTotals, listDetailsEqual } from '../utils/listPrice';

interface UseListDetailResult {
  detail: ListDetail | null;
  isLoading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  /** Substitui a quantidade de um item in-place, sem reler o banco. */
  patchItemQuantity: (itemId: number, nextQuantity: number) => void;
}

export function useListDetail(listId: number | null): UseListDetailResult {
  const t = useAppT();

  const [initialDetail] = useState<ListDetail | null>(() =>
    listId == null ? null : getCachedListDetail(listId),
  );
  const [detail, setDetail] = useState<ListDetail | null>(initialDetail);
  const [isLoading, setIsLoading] = useState(initialDetail == null);
  const [errorKey, setErrorKey] = useState<'errors.loadList' | null>(null);

  const detailRef = useRef<ListDetail | null>(initialDetail);

  const applyDetail = useCallback((next: ListDetail | null) => {
    detailRef.current = next;
    setDetail(next);

    if (next) {
      setCachedListDetail(next);
    }
  }, []);

  const fetchDetail = useCallback(async (): Promise<ListDetail | null> => {
    if (listId == null) {
      return null;
    }

    return getListDetail(listId);
  }, [listId]);

  /** Recarga somente leitura: só troca o estado se os dados mudaram. */
  const reload = useCallback(async () => {
    setErrorKey(null);

    try {
      const result = await fetchDetail();

      if (
        !result ||
        !detailRef.current ||
        !listDetailsEqual(detailRef.current, result)
      ) {
        applyDetail(result);
      }
    } catch (loadError) {
      console.warn('[lists] falha ao carregar lista', loadError);
      setErrorKey('errors.loadList');
    } finally {
      setIsLoading(false);
    }
  }, [applyDetail, fetchDetail]);

  useFocusEffect(
    useCallback(() => {
      let active = true;

      void (async () => {
        try {
          // A recência vale a abertura da lista: um único write por foco.
          if (listId != null) {
            await touchListAccess(listId);
          }

          const result = await fetchDetail();

          if (active) {
            if (
              !result ||
              !detailRef.current ||
              !listDetailsEqual(detailRef.current, result)
            ) {
              applyDetail(result);
            }
            setErrorKey(null);
          }
        } catch (loadError) {
          console.warn('[lists] falha ao carregar lista', loadError);

          if (active) {
            setErrorKey('errors.loadList');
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
    }, [applyDetail, fetchDetail, listId]),
  );

  const patchItemQuantity = useCallback(
    (itemId: number, nextQuantity: number) => {
      const current = detailRef.current;

      if (!current) {
        return;
      }

      const quantity = Math.max(1, nextQuantity);
      let changed = false;
      const items = current.items.map((item) => {
        if (item.id !== itemId || item.quantity === quantity) {
          return item;
        }

        changed = true;
        return { ...item, quantity };
      });

      // Nada mudou (ex.: quantidade já era a pedida): preserva identidades.
      if (!changed) {
        return;
      }

      applyDetail({ ...current, items, ...calculateListTotals(items) });
    },
    [applyDetail],
  );

  return {
    detail,
    isLoading,
    error: errorKey ? t(errorKey) : null,
    reload,
    patchItemQuantity,
  };
}
