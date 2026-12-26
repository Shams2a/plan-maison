/** What the editor's chat and the local server say to each other (one JSON object per line). */
export const CHAT_MODELS = [
  { id: 'claude-opus-5-6', name: 'Opus 5.6' },
  { id: 'claude-sonnet-5-6', name: 'Sonnet 5.6' },
] as const;
export type ChatModel = typeof CHAT_MODELS[number]['id'];

/** Why a turn stopped short; the page has the words for each. */
export type ChatFailure = 'noKey' | 'badKey' | 'noCredit' | 'busy' | 'offline' | 'refused' | 'tooLong' | 'tooManySteps' | 'failed';
export type ChatEvent =
  | { type: 'text'; text: string }
  | { type: 'tool'; name: string }
  | { type: 'cost'; dollars: number }
  | { type: 'error'; reason: ChatFailure; detail?: string }
  | { type: 'done' };

/** A room has no lasting id until it is saved, so its walls say which one it is. */
export interface SelectedRoom { id: string; name: string; wallIds: string[] }

export interface ChatRequest {
  conversation: string; projectId: string; text: string; model: ChatModel; language: string;
  /** What the user is looking at, so that "this wall" means something. */
  context: { floorId?: string; phase: string; selected: string[]; room?: SelectedRoom };
}
