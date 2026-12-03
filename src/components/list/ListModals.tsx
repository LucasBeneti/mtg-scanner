import React from 'react';
import { useAppT } from '../../i18n/useAppT';
import { ConfirmDialog } from './ConfirmDialog';
import { ListItemDetailModal } from './ListItemDetailModal';
import { ListNameModal } from './ListNameModal';
import { PriceOverrideModal } from './PriceOverrideModal';
import type { CardListItem, ListDetail } from '../../types/list';

/**
 * Um único modal aberto por vez — os hand-offs entre modais (detalhe →
 * editar preço → remover override) são uma troca de estado, não duas
 * flags que precisam ficar em sincronia.
 */
export type ListModal =
  | { kind: 'rename' }
  | { kind: 'delete' }
  | { kind: 'removeItem'; item: CardListItem }
  | { kind: 'editPrice'; item: CardListItem }
  | { kind: 'clearOverride'; item: CardListItem }
  | { kind: 'detail'; itemId: number }
  | null;

interface ListModalsProps {
  modal: NonNullable<ListModal>;
  detail: ListDetail;
  onClose: () => void;
  onRenameSubmit: (name: string) => Promise<void>;
  onDeleteConfirm: () => Promise<void>;
  onRemoveConfirm: (item: CardListItem) => Promise<void>;
  onEditPriceRequest: (item: CardListItem) => void;
  onEditPriceSubmit: (
    item: CardListItem,
    priceUsdCents: number,
    note: string | null,
  ) => Promise<void>;
  onRequestClearOverride: (item: CardListItem) => void;
  onClearOverrideConfirm: (item: CardListItem) => Promise<void>;
}

/** Host dos modais da tela de detalhe; não guarda estado próprio. */
export function ListModals({
  modal,
  detail,
  onClose,
  onRenameSubmit,
  onDeleteConfirm,
  onRemoveConfirm,
  onEditPriceRequest,
  onEditPriceSubmit,
  onRequestClearOverride,
  onClearOverrideConfirm,
}: ListModalsProps) {
  const t = useAppT();

  // O modal de detalhe deriva o item do `detail` atual por id: após um
  // reload (refresh de preços, por exemplo), ele continua fresco.
  const detailItem =
    modal.kind === 'detail'
      ? (detail.items.find((item) => item.id === modal.itemId) ?? null)
      : null;

  switch (modal.kind) {
    case 'rename':
      return (
        <ListNameModal
          title={t('lists.renameList')}
          confirmLabel={t('common.save')}
          initialValue={detail.name}
          onClose={onClose}
          onSubmit={onRenameSubmit}
        />
      );

    case 'delete':
      return (
        <ConfirmDialog
          title={t('lists.deleteList')}
          message={t('lists.deleteConfirm', {
            name: detail.name,
            count: detail.cardCount,
          })}
          confirmLabel={t('common.delete')}
          destructive
          onCancel={onClose}
          onConfirm={onDeleteConfirm}
        />
      );

    case 'removeItem': {
      const { item } = modal;

      return (
        <ConfirmDialog
          title={t('lists.removeCardTitle')}
          message={t('lists.removeCardConfirm', {
            count: item.quantity,
            copies: t('lists.copies', { count: item.quantity }),
            name: item.snapshot.printedName ?? item.snapshot.name,
          })}
          confirmLabel={t('common.remove')}
          destructive
          onCancel={onClose}
          onConfirm={() => onRemoveConfirm(item)}
        />
      );
    }

    case 'editPrice': {
      const { item } = modal;

      return (
        <PriceOverrideModal
          item={item}
          onClose={onClose}
          onRequestRemove={() => onRequestClearOverride(item)}
          onSubmit={(priceUsdCents, note) =>
            onEditPriceSubmit(item, priceUsdCents, note)
          }
        />
      );
    }

    case 'clearOverride': {
      const { item } = modal;

      return (
        <ConfirmDialog
          title={t('priceOverride.removeTitle')}
          message={t('priceOverride.removeConfirm', {
            count: item.quantity,
            copies: t('lists.copies', { count: item.quantity }),
            name: item.snapshot.printedName ?? item.snapshot.name,
          })}
          confirmLabel={t('common.remove')}
          destructive
          onCancel={onClose}
          onConfirm={() => onClearOverrideConfirm(item)}
        />
      );
    }

    case 'detail':
      return detailItem ? (
        <ListItemDetailModal
          key={detailItem.id}
          item={detailItem}
          onClose={onClose}
          onEditPrice={() => onEditPriceRequest(detailItem)}
        />
      ) : null;
  }
}
