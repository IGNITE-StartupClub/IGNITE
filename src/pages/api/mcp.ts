export const prerender = false

import type { APIRoute } from 'astro'
import { weekly } from '../../data/eventSeries'
import { addClubEvent, cancelledWeeklys, removeClubEvent, setWeeklys } from '../../lib/clubCalendarStore'
import { clubCalendarTools, type ClubCalendarStore } from '../../lib/clubCalendarTools'
import { bearerChallenge, mcpResource } from '../../lib/connections'
import { connectedMember } from '../../lib/connectionsStore'
import { handleMessage, isAllowedOrigin, isSupportedVersion } from '../../lib/mcp'
import { isJsonRequest } from '../../lib/memberAuth'
import type { Viewer } from '../../lib/network'
import {
  addEntry,
  completeNextStep,
  createPerson,
  createTag,
  linkEvent,
  networkState,
  saveEvent,
  saveOrg,
  savePerson,
} from '../../lib/networkStore'
import { networkTools, writesForOthers, type NetworkToolStore } from '../../lib/networkTools'
import { withOwnEvents } from '../../lib/ownEvents'
import { publishDraft, saveDraft, storedWeeks } from '../../lib/startupWeekStore'
import { startupWeekTools } from '../../lib/startupWeekTools'
import { loadTaskEvents } from '../../lib/taskEvents'
import {
  addTask,
  createProject,
  eventProjects,
  sessionActor,
  sharedWorkspace,
  updateTask,
  type TaskActor,
} from '../../lib/tasksStore'
import { taskTools, type TaskToolStore } from '../../lib/taskTools'
import { logError } from '../../lib/errorLog'

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })

const rpcError = (status: number, code: number, message: string, id: unknown = null) =>
  json(status, { jsonrpc: '2.0', id, error: { code, message } })

// Projects and directory only: no tool reads templates or private tasks, and decrypting those costs time on every call.
// Archived projects stay out, as in the tools' lists; the workspace sends some of them folded, without their tasks.
const toolStore = (actor: TaskActor, team: string): TaskToolStore => ({
  team,
  workspace: async () => {
    const { projects, members } = await sharedWorkspace(actor)
    return { projects: projects.filter((project) => !project.archived), members }
  },
  events: () => loadTaskEvents('de'),
  addTask: (id, fields) => addTask(actor, id, fields),
  updateTask: (id, taskId, patch) => updateTask(actor, id, taskId, patch),
  createSingleTask: async (fields, task) => {
    const created = await createProject(actor, { fields, status: 'planned', event: null, template: null, task })
    if (created === 'duplicate') throw new Error('A single task has no event, so it cannot be a duplicate')
    return created.id
  },
})

const calendarStore = (memberId: string): ClubCalendarStore => ({
  calendar: async () => {
    const [{ events, complete }, projects] = await Promise.all([loadTaskEvents('de'), eventProjects()])
    return { events: withOwnEvents(events, projects), complete }
  },
  cancelled: cancelledWeeklys,
  setWeeklys: (days, takesPlace) => setWeeklys(days, takesPlace, memberId),
  addEvent: (fields) => addClubEvent(fields, memberId),
  removeEvent: removeClubEvent,
})

// Every right is checked again in the store, with the same viewer as the Netzwerk tab.
const networkToolStore = (viewer: Viewer): NetworkToolStore => ({
  state: () => networkState(viewer),
  createPerson: (kind, fields) => createPerson(kind, fields, viewer),
  savePerson: (id, patch) => savePerson(id, patch, viewer),
  addEntry: (id, entry) => addEntry(id, entry, viewer),
  completeNextStep: (id, day) => completeNextStep(id, day, viewer),
  saveOrg: (id, fields) => saveOrg(id, fields, viewer),
  saveEvent: (id, fields) => saveEvent(id, fields, viewer),
  linkEvent: (link) => linkEvent(link, viewer),
  createTag: (category, label) => createTag(category, label, viewer),
})

/**
 * The MCP endpoint for AI assistants: Streamable HTTP without sessions, every POST is answered on its own with JSON.
 * The access token is checked first, so a client without one gets the 401 that starts the sign-in, whatever it sent.
 */
export const ALL: APIRoute = async ({ request, url }) => {
  let message: unknown = null
  try {
    const token = /^Bearer (\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]
    const member = token ? await connectedMember(token, mcpResource(url.origin)) : null
    if (!member) {
      return new Response(null, { status: 401, headers: { 'WWW-Authenticate': bearerChallenge(url.origin, !!token) } })
    }
    const actor = sessionActor(member)
    if (!isAllowedOrigin(request.headers.get('origin'), url.origin)) return rpcError(403, -32000, 'Origin not allowed')
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } })
    if (!isSupportedVersion(request.headers.get('mcp-protocol-version'))) {
      return rpcError(400, -32000, 'Unsupported protocol version')
    }
    if (!isJsonRequest(request.headers.get('content-type'))) return rpcError(415, -32000, 'Expected JSON')
    try {
      message = await request.json()
    } catch {
      return rpcError(400, -32700, 'Parse error')
    }
    const viewer: Viewer = { id: member.id, role: member.role, position: member.position, team: member.team }
    const tools = [
      ...taskTools(actor.id, toolStore(actor, member.team ?? '')),
      ...networkTools(viewer, networkToolStore(viewer)),
      ...clubCalendarTools(weekly, writesForOthers(viewer), calendarStore(viewer.id)),
      ...(writesForOthers(viewer)
        ? startupWeekTools({
            weeks: storedWeeks,
            saveDraft: (start, events) => saveDraft(start, events, viewer.id),
            publish: (start, version) => publishDraft(start, version, viewer.id),
          })
        : []),
    ]
    const answer = await handleMessage(message, tools)
    return answer ? json(200, answer) : new Response(null, { status: 202 })
  } catch (err) {
    await logError('MCP request failed', err)
    return rpcError(500, -32603, 'Internal error', (message as { id?: unknown } | null)?.id ?? null)
  }
}
