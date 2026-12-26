import { BridgeError, request, status, type BridgeKind } from './agentBridge';
import { AgentOpError } from '$lib/utils/agentOps';
import type { PlanPicture } from '$lib/works/viewPlan';

/** MCP server (streamable HTTP, stateless) for the local agent bridge: read and edit the project open in the editor. */
export const BRIDGE_MCP_SERVER_INFO = { name: 'openplan3d-local', version: '0.1.0' };
export const BRIDGE_MCP_INSTRUCTIONS =
  'Edits the floor plan open in a local OpenPlan3D editor tab, live. Lengths are CENTIMETRES in plan coordinates (x right, ' +
  'y down), angles degrees clockwise. Elements are addressed by id (list_elements / get_project). Each edit_project call is ' +
  'one Undo step in the editor and is validated like an import; if anything is invalid nothing changes. Prefer small ' +
  'targeted ops over replace_project. Renovation: a wall, door, window, pipe, stair or column without `work` is existing; work:"demolish" goes, ' +
  'work:"new" is to be built. For a renovation change never remove or move an existing element: mark it with set_work and ' +
  'add the new one with work:"new". An opening in a marked wall follows its wall. The plan does not know which walls carry ' +
  'load: say so when demolition is discussed. Pipes are a layout only: no pressure, flow or code check. Two vertical points share x and y. Pipes connect where points of the same fluid meet in x, y and z.';

const opSchema = {
  type: 'object',
  description: 'One of: {op:"update", id, set:{field: value|null}} (null removes an optional field); ' +
    '{op:"add", floorId, collection, item:{id, ...}} (wall: start:{x,y}, end:{x,y}, thickness, height, work?; ' +
    'door: wallId, position 0-1 along the wall to its centre, width, height, type, work?; window: the same and sillHeight; pipes: fluid cold|hot|waste, diameter in mm, points:[{x,y,z}, …] in plan cm with z the height above the floor, work?); {op:"remove", id}; {op:"updateFloor", floorId, set:{name|level|elevation|slabThickness|roof}}. A roof belongs to the highest floor: {shape gable|hip|shed|flat|halfHip|mansard|pyramid, pitch in degrees, overhang in cm, ridge x|y}, or null for none',
  properties: { op: { type: 'string', enum: ['update', 'add', 'remove', 'updateFloor'] } }, required: ['op'],
};
const projectId = { type: 'string', description: 'Optional: only act if this project is the one open' };

export function bridgeTools() {
  return [
    { name: 'status', annotations: { readOnlyHint: true }, description: 'Which editor tabs are connected and which project each has open.', inputSchema: { type: 'object', properties: {} } },
    { name: 'get_project', annotations: { readOnlyHint: true }, description: 'The open project: a summary (floors, rooms, element counts) by default, or the full JSON without large images/attachments with full=true.',
      inputSchema: { type: 'object', properties: { full: { type: 'boolean' }, projectId } } },
    { name: 'list_elements', annotations: { readOnlyHint: true }, description: 'Elements of the open project, compact. Filter by floorId, collection (walls, doors, windows, furniture, stairs, columns, rooms, guides, measurements, annotations, textAnnotations, entourage, pipes) and query (matches id, catalogId, name, label).',
      inputSchema: { type: 'object', properties: { floorId: { type: 'string' }, collection: { type: 'string' }, query: { type: 'string' }, limit: { type: 'number' }, projectId } } },
    { name: 'edit_project', description: 'Apply operations to the open project as ONE Undo step (all or nothing). Returns the changed ids.',
      inputSchema: { type: 'object', properties: { ops: { type: 'array', items: opSchema }, description: { type: 'string', description: 'Undo history label' }, projectId }, required: ['ops'] } },
    { name: 'get_works', annotations: { readOnlyHint: true }, description: 'Renovation works of the open project: every wall, door, window, pipe, stair and column marked demolish or new, and the quantities per floor and in total in metres, m² and m³ (walls down and up, openings to wall up and to cut, floor area before and after, metres of pipe by fluid and diameter). Use these figures; do not work out your own. pipeAlerts lists the pipes to look at in the finished house: in front of a door or a window, a drain that falls less than 1 cm per metre (flat) or the wrong way (back).',
      inputSchema: { type: 'object', properties: { projectId } } },
    { name: 'view_plan', annotations: { readOnlyHint: true }, description: 'A picture of one floor: the imported plan sheet, if any, with the drawn walls (blue; amber to demolish, red to build), doors (green), windows (cyan) and pipes (thin lines: blue cold water, red hot water, brown drain; a ring is a vertical part) over it. The answer says how pixels map to plan centimetres. Give region (centimetres) to zoom in, for example to read dimensions. Needs an open tab.',
      inputSchema: { type: 'object', properties: { floorId: { type: 'string' }, region: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' } }, required: ['x', 'y', 'width', 'height'] }, projectId } } },
    { name: 'set_work', description: 'Mark walls, doors, windows, pipes, stairs and columns as "demolish", "new" (to be built) or "existing" (no works), as ONE Undo step (all or nothing).',
      inputSchema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' } }, status: { type: 'string', enum: ['existing', 'demolish', 'new'] }, projectId }, required: ['ids', 'status'] } },
    { name: 'replace_project', description: 'Replace the open project with a full project JSON (same id), as one Undo step. With open=true a project with another id is opened instead, after the current plan is saved; an id the library already holds opens as a copy with a new id (see "opened"). Use for regenerated plans; prefer edit_project for changes.',
      inputSchema: { type: 'object', properties: { project: { type: 'object' }, open: { type: 'boolean' }, description: { type: 'string' }, projectId: { type: 'string', description: 'Optional: the project id open in the tab that should do this' } }, required: ['project'] } },
    { name: 'list_library', annotations: { readOnlyHint: true }, description: 'Projects in the browser library of the connected editor tab (id, name, last change). Needs an open tab.', inputSchema: { type: 'object', properties: {} } },
    { name: 'delete_projects', annotations: { destructiveHint: true }, description: 'Delete projects from the browser library by id (never the one open in the tab). Needs an open tab. Irreversible: list first and only delete what the user asked for.',
      inputSchema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' } } }, required: ['ids'] } },
  ];
}

class ToolError extends Error {}
async function callTool(name: string, args: Record<string, any>) {
  const relay = async (kind: BridgeKind, a: Record<string, unknown>) => {
    try { return await request(kind, a, kind === 'replace' ? 60_000 : 15_000); }
    catch (error) { if (error instanceof BridgeError || error instanceof AgentOpError) throw new ToolError(error.message); throw error; }
  };
  switch (name) {
    case 'status': return status();
    case 'list_library': return relay('library', {});
    case 'delete_projects':
      if (!Array.isArray(args.ids) || !args.ids.length) throw new ToolError('"ids" must be a non-empty array.');
      return relay('delete', { ids: args.ids });
    case 'get_project': return relay(args.full ? 'get' : 'summary', { projectId: args.projectId });
    case 'list_elements': return relay('list', args);
    case 'edit_project':
      if (!Array.isArray(args.ops)) throw new ToolError('"ops" must be an array.');
      return relay('apply', args);
    case 'get_works': return relay('works', { projectId: args.projectId });
    case 'view_plan': return relay('view', { projectId: args.projectId, floorId: args.floorId, region: args.region });
    case 'set_work': {
      if (!Array.isArray(args.ids) || !args.ids.length) throw new ToolError('"ids" must be a non-empty array.');
      if (!['existing', 'demolish', 'new'].includes(args.status)) throw new ToolError('"status" must be existing, demolish or new.');
      const work = args.status === 'existing' ? null : args.status;
      return relay('apply', { ops: args.ids.map(id => ({ op: 'update', id, set: { work } })), description: 'Changed works status', projectId: args.projectId });
    }
    case 'replace_project':
      if (!args.project || typeof args.project !== 'object') throw new ToolError('"project" must be a project object.');
      return relay('replace', args);
    default: throw new ToolError(`Unknown tool: ${name}`);
  }
}

export async function handleBridgeMcpMessage(message: any): Promise<Record<string, any> | null> {
  if (!message || typeof message !== 'object' || Array.isArray(message) || typeof message.method !== 'string') {
    return { jsonrpc: '2.0', id: message?.id ?? null, error: { code: -32600, message: 'Invalid request' } };
  }
  const { method, id } = message, params = message.params ?? {};
  if (method.startsWith('notifications/') || id === undefined || id === null) return null;
  let result: any;
  if (method === 'initialize') {
    result = { protocolVersion: typeof params.protocolVersion === 'string' && params.protocolVersion ? params.protocolVersion : '2025-06-18',
      capabilities: { tools: { listChanged: false } }, serverInfo: BRIDGE_MCP_SERVER_INFO, instructions: BRIDGE_MCP_INSTRUCTIONS };
  } else if (method === 'ping') result = {};
  else if (method === 'tools/list') result = { tools: bridgeTools() };
  else if (method === 'resources/list') result = { resources: [] };
  else if (method === 'prompts/list') result = { prompts: [] };
  else if (method === 'tools/call') {
    try {
      const value = await callTool(String(params.name), params.arguments && typeof params.arguments === 'object' ? params.arguments : {});
      if (params.name === 'view_plan') {
        const { data, mediaType, ...mapping } = value as PlanPicture;
        const text = JSON.stringify({ ...mapping, toPlan: 'x = originX + pixelX * cmPerPixel, y = originY + pixelY * cmPerPixel' });
        return { jsonrpc: '2.0', id, result: { content: [{ type: 'image', data, mimeType: mediaType }, { type: 'text', text }], isError: false } };
      }
      const structured = Array.isArray(value) ? { items: value } : value; // structuredContent must be an object
      result = { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }], structuredContent: structured, isError: false };
    } catch (error) {
      if (error instanceof ToolError) result = { content: [{ type: 'text', text: error.message }], isError: true };
      else return { jsonrpc: '2.0', id, error: { code: -32603, message: error instanceof Error ? error.message : 'Internal error' } };
    }
  } else return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
  return { jsonrpc: '2.0', id, result };
}
