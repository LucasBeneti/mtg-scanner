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

  // Hidratação síncrona do cache em memória: reabrir uma lista já vista
  // nesta sessão pinta no primeiro frame; o efeito de foco valida contra
  // o banco logo em seguida (stale-while-revalidate).
  const initialDetail = listId == null ? null : getCachedListDetail(listId);
  const [detail, setDetail] = useState<ListDetail | null>(initialDetail);
  const [isLoading, setIsLoading] = useState(initialDetail == null);
  const [error, setError] = useState<string | null>(null);

  // Espelho do estado: handlers otimistas leem daqui sem depender de `detail`
  // nas closures (mantém as identidades dos callbacks estáveis).
  const detailRef = useRef<ListDetail | null>(initialDetail);

  // Ponto único de escrita: toda transição de estado também renova o cache.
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
    setError(null);

    try {
      const result = await fetchDetail();

      if (!result || !detailRef.current || !listDetailsEqual(detailRef.current, result)) {
        applyDetail(result);
      }
    } catch (loadError) {
      console.warn('[lists] falha ao carregar lista', loadError);
      setError(t('errors.loadList'));
    } finally {
      setIsLoading(false);
    }
  }, [applyDetail, fetchDetail, t]);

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
    }, [applyDetail, fetchDetail, listId, t]),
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

  return { detail, isLoading, error, reload, patchItemQuantity };
}
