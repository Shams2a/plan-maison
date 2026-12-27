import type { Floor, Room } from '$lib/models/types';
import type { SelectedRoom } from './chatTypes';

const KINDS = ['walls', 'doors', 'windows', 'furniture', 'stairs', 'columns', 'pipes', 'slabs', 'roofs'] as const;
export type SelectionKind = (typeof KINDS)[number] | 'other';
export interface ChatSelection { ids: string[]; kind?: SelectionKind; room?: SelectedRoom }

/** What is selected in the editor, as the chat names it to the user and to Claude. */
export function chatSelection(floor: Floor | null | undefined, detected: Room[], one: string | null, many: Iterable<string>, roomId: string | null): ChatSelection {
  const found = roomId ? [...(floor?.rooms ?? []), ...detected].find(room => room.id === roomId) : undefined;
  const ids = [...new Set([...many, ...(one ? [one] : [])])].filter(id => id !== found?.id);
  return {
    ids,
    kind: ids.length === 1 ? KINDS.find(kind => floor?.[kind]?.some(item => item.id === ids[0])) ?? 'other' : undefined,
    room: found && { id: found.id, name: found.name, wallIds: found.walls },
  };
}
