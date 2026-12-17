import type { CardListItem } from '../types/list';
import type { ListModal } from '../components/list/ListModals';

export type ListModalReducerAction =
  | { type: 'open_rename' }
  | { type: 'open_delete' }
  | { type: 'close_modal' }
  | { type: 'open_detail'; itemId: number }
  | { type: 'edit_price'; item: CardListItem }
  | { type: 'clear_override'; item: CardListItem }
  | { type: 'remove_item'; item: CardListItem };

export function listModalReducer(
  modalState: ListModal,
  action: ListModalReducerAction,
): ListModal {
  switch (action.type) {
    case 'open_rename': {
      return { kind: 'rename' };
    }

    case 'open_delete': {
      return { kind: 'delete' };
    }

    case 'open_detail':
      return {
        kind: 'detail',
        itemId: action.itemId,
      };

    case 'close_modal': {
      return null;
    }

    case 'edit_price': {
      return {
        kind: 'editPrice',
        item: action.item,
      };
    }

    case 'clear_override': {
      return {
        kind: 'clearOverride',
        item: action.item,
      };
    }

    case 'remove_item': {
      return {
        kind: 'removeItem',
        item: action.item,
      };
    }

    default: {
      return modalState;
    }
  }
}
