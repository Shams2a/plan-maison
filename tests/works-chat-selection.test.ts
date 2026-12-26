import { expect, it } from 'vitest';
import type { Room } from '$lib/models/types';
import { chatSelection } from '$lib/works/chatSelection';
import { roomProject } from './fixtures/project';

const floor = roomProject().floors[0], wall = floor.walls[0].id;

it('names one selected wall, once', () => {
  expect(chatSelection(floor, [], wall, new Set([wall]), null)).toEqual({ ids: [wall], kind: 'walls', room: undefined });
});

it('sends a room that is only detected with the walls that identify it', () => {
  const room = { id: 'room-1-99', name: 'Salon', walls: floor.walls.map(w => w.id) } as Room;
  expect(chatSelection(floor, [room], null, [], room.id)).toEqual({ ids: [], kind: undefined, room: { id: room.id, name: 'Salon', wallIds: room.walls } });
  expect(chatSelection(floor, [], null, [], room.id).room).toBeUndefined();
});

it('counts several elements without naming one kind', () => {
  const ids = floor.walls.slice(0, 2).map(w => w.id);
  expect(chatSelection(floor, [], ids[0], ids, null)).toEqual({ ids, kind: undefined, room: undefined });
});
