import { writable } from 'svelte/store';
import type { WorkPhase } from './status';

/** Which state of the house the plan, the 3D view and the exports show. A view choice: not saved, not undone.
 *  Kept free of the project store so the store itself can ask. */
export const workPhase = writable<WorkPhase>('works');
