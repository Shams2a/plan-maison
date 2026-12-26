import { writable } from 'svelte/store';
import { localStore } from '$lib/services/datastore';
import { loadProject } from '$lib/stores/project';
import { showOpenedPlan } from './freshView';
import { markClean } from '$lib/stores/saveStatus';

/** The chat beside the plan (local editor only). A view choice: not saved. */
export const chatOpen = writable(false);

/** The editor opened without a plan in its address goes on with the last one instead of starting another. */
export async function openLatestPlan(): Promise<boolean> {
  const latest = (await localStore.list()).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0];
  const project = latest && await localStore.load(latest.id);
  if (!project) return false;
  loadProject(project);
  showOpenedPlan(project);
  markClean();
  return true;
}
