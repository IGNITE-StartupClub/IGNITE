export const prerender = false

import type { APIRoute } from 'astro'
import { berlinDay } from '../../../lib/contacts'
import { isJsonRequest } from '../../../lib/memberAuth'
import { reply } from '../../../lib/memberSession'
import {
  parseEntry,
  parseEvent,
  parseEventLink,
  parseNewPerson,
  parseOrg,
  parseTag,
  type EventFields,
  type OrgFields,
  type Viewer,
} from '../../../lib/network'
import {
  addEntry,
  completeNextStep,
  createPerson,
  createTag,
  deleteOrg,
  deletePerson,
  deleteEvent,
  deleteTag,
  linkEvent,
  mergeTag,
  networkRevision,
  networkState,
  reinstatePerson,
  removeEntry,
  retirePerson,
  renameTag,
  saveOrg,
  saveEvent,
  savePerson,
  unlinkEvent,
} from '../../../lib/networkStore'
import { logError } from '../../../lib/errorLog'
import { logAdminAction } from '../../../lib/members'

const viewerOf = (member: App.Locals['member']): Viewer => ({
  id: member!.id,
  role: member!.role,
  position: member!.position,
  team: member!.team,
})

/** The island's regular check: the same revision comes back while nothing changed, otherwise the whole state. */
export const GET: APIRoute = async ({ url, locals }) => {
  try {
    const revision = await networkRevision()
    if (url.searchParams.get('revision') === revision) return reply(200, { revision })
    return reply(200, await networkState(viewerOf(locals.member)))
  } catch (err) {
    await logError('Network read failed', err)
    return reply(500, { code: 'error', message: 'Fehler im Netzwerk' })
  }
}

const STATUS: Record<string, number> = {
  invalid: 400,
  birthdayMissing: 400,
  portraitTaken: 409,
  portraitTeam: 403,
  forbidden: 403,
  teamLocked: 403,
  adminAlumni: 409,
  unknown: 404,
  duplicate: 409,
}

/**
 * The Netzwerk of the members area (NetworkDirectory island). Body: { action, ... }:
 * - 'create' { person }: an external contact or an alumnus without a login (parseNewPerson); CRM teams only
 * - 'save' { id, person }: the changed fields of a person; the store checks them against the person's kind and rights
 * - 'retire' { id }: an active member becomes an alumnus; 'reinstate' { id }: back to an active member; CRM teams
 *   only, logged like the admin page's position change
 * - 'delete' { id }, 'entry' { id, entry }, 'removeEntry' { id, entryId }, 'done' { id }: as the CRM had them
 * - 'saveOrg' { id?, org }, 'deleteOrg' { id }
 * - 'tag' { tag: { category, label } }: adds to the pool (or finds the tag of that name) and answers its id
 * - 'renameTag' { id, label }, 'mergeTag' { id, into }, 'deleteTag' { id }: admins only
 * - 'saveEvent' { id?, event }, 'deleteEvent' { id }: the Netzwerk's own events (never Luma); CRM teams only
 * - 'eventLink' { link: { eventId, personId, role } }: adds a person to an event or changes the role;
 *   'eventUnlink' { link: { eventId, personId } }; CRM teams only
 * Answers with { code, id?, ...networkState } so the island shows the current state. What a viewer may not see never
 * leaves the server (network.ts viewFor).
 */
export const POST: APIRoute = async ({ request, locals }) => {
  if (!isJsonRequest(request.headers.get('content-type'))) {
    return reply(415, { message: 'Erwartet JSON.' })
  }
  try {
    const viewer = viewerOf(locals.member)
    let body: Record<string, unknown> = {}
    try {
      body = await request.json()
    } catch {
      // Unparsable JSON ends as the invalid request below.
    }
    const { action } = body
    const id = typeof body.id === 'string' && body.id ? body.id : null

    let code: string
    let savedId: string | null = null
    const take = (result: string | { id: string; code?: string }, fallback: string) => {
      if (typeof result === 'string') return result
      savedId = result.id
      return result.code ?? fallback
    }
    if (action === 'create') {
      const parsed = parseNewPerson(body.person)
      if (!parsed) return invalid()
      code = take(await createPerson(parsed.kind, parsed.fields, viewer), 'saved')
    } else if (action === 'save' && id) {
      code = take(await savePerson(id, body.person, viewer), 'saved')
    } else if ((action === 'retire' || action === 'reinstate') && id) {
      const result = action === 'retire' ? await retirePerson(id, viewer) : await reinstatePerson(id, viewer)
      if (typeof result === 'string') code = result
      else {
        code = result.code
        await logAdminAction({
          actor: locals.member!.email,
          action: 'position',
          email: result.email,
          position: action === 'retire' ? 'alumni' : 'member',
        })
      }
    } else if (action === 'delete' && id) {
      code = await deletePerson(id, viewer)
    } else if (action === 'entry' && id) {
      const entry = parseEntry(body.entry)
      if (!entry) return invalid()
      code = (await addEntry(id, entry, viewer)) ? 'entryAdded' : 'unknown'
    } else if (action === 'done' && id) {
      code = (await completeNextStep(id, berlinDay(Date.now()), viewer)) ? 'done' : 'unknown'
    } else if (action === 'removeEntry' && id && typeof body.entryId === 'string') {
      code = await removeEntry(id, body.entryId, viewer)
    } else if (action === 'saveOrg') {
      const org = parseOrg(body.org, !id)
      if (!org) return invalid()
      code = take(await saveOrg(id, org as Partial<OrgFields>, viewer), 'orgSaved')
    } else if (action === 'deleteOrg' && id) {
      code = await deleteOrg(id, viewer)
      if (code === 'deleted') code = 'orgDeleted'
    } else if (action === 'tag') {
      const tag = parseTag(body.tag)
      if (!tag) return invalid()
      code = take(await createTag(tag.category, tag.label, viewer), 'tagAdded')
    } else if (action === 'renameTag' && id) {
      const tag = parseTag({ category: 'skills', label: body.label })
      if (!tag) return invalid()
      code = await renameTag(id, tag.label, viewer)
      if (code === 'saved') code = 'tagRenamed'
    } else if (action === 'mergeTag' && id && typeof body.into === 'string') {
      code = await mergeTag(id, body.into, viewer)
    } else if (action === 'deleteTag' && id) {
      code = await deleteTag(id, viewer)
      if (code === 'deleted') code = 'tagDeleted'
    } else if (action === 'saveEvent') {
      const event = parseEvent(body.event, !id)
      if (!event) return invalid()
      code = take(await saveEvent(id, event as Partial<EventFields>, viewer), 'eventSaved')
    } else if (action === 'deleteEvent' && id) {
      code = await deleteEvent(id, viewer)
      if (code === 'deleted') code = 'eventDeleted'
    } else if (action === 'eventLink') {
      const link = parseEventLink(body.link)
      if (!link) return invalid()
      code = await linkEvent(link, viewer)
      if (code === 'saved') code = 'eventSaved'
    } else if (action === 'eventUnlink') {
      const link = parseEventLink({ ...(body.link as object), role: 'guest' })
      if (!link) return invalid()
      code = await unlinkEvent(link.eventId, link.personId, viewer)
      if (code === 'saved') code = 'eventSaved'
    } else {
      return invalid()
    }
    return reply(STATUS[code] ?? 200, { code, id: savedId, ...(await networkState(viewer)) })
  } catch (err) {
    await logError('Network action failed', err)
    return reply(500, { code: 'error', message: 'Fehler im Netzwerk' })
  }
}

const invalid = () => reply(400, { code: 'invalid', message: 'Ungültige Anfrage.' })
