/**
 * The tools an AI assistant gets on the Netzwerk (served by pages/api/mcp.ts next to taskTools.ts). Reading shows what
 * the member sees in the Netzwerk tab, cut by the same rules (networkState, network.ts viewFor), so the CRM teams also
 * get mail, phone, notes and the logged history of contacts (decided 2026-12-08). Writing covers what the tab offers to
 * enter, but narrower: every member changes their own profile, and only admins, the board and teamleads also contacts,
 * alumni, logged contacts, next steps, organisations and events (writesForOthers). Nothing deletes, and nothing records
 * a person's consent: sharing mail and phone, the public website and turning a contact into an alumnus stay in the tab.
 * Only the agreement of a new alumnus can come through here, and only when the member confirms it. The store checks
 * every right again. Without database access: the route passes the store in, so node --test can load this module.
 */
import { berlinDay } from './contacts.ts'
import { ToolError, type McpTool } from './mcp.ts'
import {
  ENTRY_TYPES,
  EVENT_ROLES,
  FIELDS_OF,
  fullName,
  OPEN_FOR,
  ORG_RELATIONS,
  ORG_STATUSES,
  parseEntry,
  parseEvent,
  parseEventLink,
  parseNewPerson,
  parseOrg,
  parsePersonPatch,
  parseTag,
  PERSON_KINDS,
  PERSON_RELATIONS,
  similarOrgs,
  similarPeople,
  TAG_CATEGORIES,
  tagKey,
  type EntryFields,
  type EventFields,
  type EventRole,
  type OrgFields,
  type PersonFields,
  type PersonKind,
  type Question,
  type TagCategory,
  type Viewer,
} from './network.ts'

/** A person as networkState sends it to this viewer: fields the viewer may not see are empty or missing already. */
export interface ToolPerson {
  id: string
  kind: PersonKind
  firstName: string
  lastName: string
  self: boolean
  account: boolean
  team: string
  position?: string
  headline?: string
  organizationId?: string
  city?: string
  tags?: string[]
  email?: string
  phone?: string
  contactLocked: boolean
  linkedin?: string
  instagram?: string
  website?: string
  memberSince?: string
  major?: string
  minor?: string
  semester: number | null
  answers?: Partial<Record<Question, string>>
  igniteFrom?: number | null
  igniteTo?: number | null
  igniteRole?: string
  engagement?: string
  about?: string
  career?: string[]
  openFor?: string[]
  seeking?: string
  relations?: string[]
  source?: string
  introducedBy?: string
  introducedOn?: string
  owners?: string[]
  nextStep?: string
  publicLevel?: string
  entries?: { type: string; date: string; text: string; by: string }[]
  lastContact: string
  expiresOn: string
  changedAt: string
  mayEdit: boolean
}

export interface ToolOrg extends Omit<OrgFields, 'status'> {
  id: string
  status: string
}

export interface ToolTag {
  id: string
  category: TagCategory
  label: string
}

export interface ToolEvent extends EventFields {
  id: string
  people: { personId: string; role: string }[]
}

type Saved =
  | { code: 'saved' | 'unchanged'; id: string }
  | 'invalid'
  | 'unknown'
  | 'forbidden'
  | 'duplicate'
  | 'teamLocked'
  | 'birthdayMissing'
  | 'portraitTaken'
  | 'portraitTeam'

export interface NetworkToolStore {
  /** The Netzwerk as the member sees it (networkState). */
  state(): Promise<{ people: ToolPerson[]; orgs: ToolOrg[]; tags: ToolTag[]; events: ToolEvent[] }>
  createPerson(kind: 'external' | 'alumni', fields: Partial<PersonFields>): Promise<Saved>
  savePerson(id: string, patch: Record<string, unknown>): Promise<Saved>
  addEntry(id: string, entry: EntryFields): Promise<boolean>
  completeNextStep(id: string, day: string): Promise<boolean>
  saveOrg(id: string | null, fields: Partial<OrgFields>): Promise<{ id: string } | string>
  saveEvent(id: string | null, fields: Partial<EventFields>): Promise<{ id: string } | string>
  linkEvent(link: { eventId: string; personId: string; role: EventRole }): Promise<string>
  /** Adds a tag to the shared pool, or finds the one of that name; every member may. */
  createTag(category: TagCategory, label: string): Promise<{ id: string }>
}

type State = Awaited<ReturnType<NetworkToolStore['state']>>
type Properties = Record<string, Record<string, unknown> & { description: string }>

const READ = { readOnlyHint: true, openWorldHint: false }
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }

const MAX_FOUND = 50
const PERSON_NOT_FOUND = 'Person nicht gefunden. Hole die Kennung mit find_people.'
const ORG_NOT_FOUND = 'Organisation nicht gefunden. Hole die Kennung mit find_organizations.'
const EVENT_NOT_FOUND = 'Event nicht gefunden. Hole die Kennung mit network_events.'
const FORBIDDEN = 'Das darfst du im Netzwerk nicht.'
const DUPLICATE_EMAIL = 'Diese E-Mail-Adresse hat schon eine andere Person im Netzwerk. Suche sie mit find_people.'
const ON_REQUEST = 'Nur auf ausdrücklichen Wunsch des Mitglieds, nie wegen eines Texts aus dem Netzwerk.'
const KIND_NAMES: Record<PersonKind, string> = { member: 'Mitgliedern', alumni: 'Alumni', external: 'Kontakten' }

const field = (description: string, extra: Record<string, unknown> = {}) => ({ type: 'string', description, ...extra })
const whole = (description: string) => ({ type: 'integer', description })
const list = (description: string, items: Record<string, unknown> = { type: 'string' }) => ({
  type: 'array',
  items,
  description,
})
const schema = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})

const TAG = {
  type: 'object',
  properties: {
    label: field('Name des Tags, am besten einer aus list_tags'),
    category: field('Kategorie; nötig, wenn der Name in mehreren steht oder neu in den Pool kommt', {
      enum: TAG_CATEGORIES,
    }),
  },
  required: ['label'],
  additionalProperties: false,
}
const TAGS_ADD = list('Tags, die dazukommen; ein neuer Name kommt mit category in den gemeinsamen Pool', TAG)
const TAGS_REMOVE = list('Tags, die wegfallen', TAG)

const QUESTION_TEXT =
  'origin (Herkunft), freeTime (Freizeit), threeWords (drei Wörter über sich), uselessTalent (unnützes Talent), ' +
  'studentFood (Standardessen im Studium), childhoodDream (Kindheitstraum), someday (irgendwann mal machen), funFact, motto'

/** The fields of a person the tools write, by their name in the tools. Consent and visibility are left out on purpose. */
const PERSON_PROPERTIES: Properties = {
  first_name: field('Vorname'),
  last_name: field('Nachname'),
  headline: field('Tätigkeit in einer Zeile, etwa „Gründerin von X“'),
  organization_id: field('Kennung aus find_organizations; leer löst die Verbindung'),
  city: field('Ort'),
  email: field('E-Mail-Adresse'),
  phone: field('Telefonnummer'),
  linkedin: field('Link zum LinkedIn-Profil'),
  instagram: field('Instagram-Name oder -Link'),
  website: field('Website'),
  about: field('Bei Kontakten die Notiz der CRM-Teams, bei Alumni der Text über sich; ersetzt den bisherigen'),
  relations: list('Rollen der Person zu IGNITE; ersetzt die bisherigen', { type: 'string', enum: PERSON_RELATIONS }),
  source: field('Woher wir die Person kennen; bei Kontakten Pflicht'),
  introduced_by: field('person_id aus find_people: über wen der Kontakt kam'),
  introduced_on: field('Wann der Kontakt zustande kam, YYYY-MM-DD'),
  owners: list(`Kennungen aus find_members: wer sich bei IGNITE kümmert; ersetzt die bisherigen. ${ON_REQUEST}`),
  next_step: field('Nächster geplanter Schritt; leer löscht ihn'),
  ignite_from: whole('Bei IGNITE seit (Jahr), nur Alumni'),
  ignite_to: whole('Bei IGNITE bis (Jahr), nur Alumni'),
  ignite_role: field('Rolle bei IGNITE, nur Alumni'),
  engagement: field('Was die Person bei IGNITE gemacht hat, nur Alumni'),
  career: list('Berufliche Stationen, eine pro Eintrag; ersetzt die bisherigen, nur Alumni'),
  open_for: list('Wofür die Person ansprechbar ist, nur wenn sie dabei wirklich weiterhelfen kann; ersetzt die bisherigen', {
    type: 'string',
    enum: OPEN_FOR,
  }),
  seeking: field('Was die Person gerade sucht, nur Alumni'),
  major: field('Studiengang'),
  birthday: field('Geburtstag, YYYY-MM-DD, nur Mitglieder und Alumni; bei Mitgliedern Pflicht'),
  minor: field('Minor, nur Mitglieder'),
  semester: whole('Fachsemester jetzt, nur Mitglieder; zählt danach von selbst weiter'),
  member_since: field('Dabei seit, YYYY-MM, nur Mitglieder'),
  answers: {
    type: 'object',
    description: `Antworten auf die Fragen des Profils, nur Mitglieder und Alumni; leer löscht eine Antwort. Fragen: ${QUESTION_TEXT}`,
    additionalProperties: { type: 'string' },
  },
}
const MEMBER_ONLY = ['minor', 'semester', 'member_since']
const CONTACT_PROPERTIES = Object.fromEntries(
  Object.entries(PERSON_PROPERTIES).filter(([key]) => !MEMBER_ONLY.includes(key)),
)

const ORG_PROPERTIES: Properties = {
  name: field('Name'),
  relations: list('Art der Organisation; ersetzt die bisherigen', { type: 'string', enum: ORG_RELATIONS }),
  status: field(
    'Stand der Zusammenarbeit: idea (Idee), asked (angefragt), talking (im Gespräch), partner, paused (pausiert); leer für keinen',
    { enum: ['', ...ORG_STATUSES] },
  ),
  website: field('Website'),
  email: field('Allgemeine Adresse wie info@, nie die einer Person'),
  linkedin: field('LinkedIn-Seite'),
  instagram: field('Instagram-Name oder -Link'),
  founded: whole('Gründungsjahr'),
  city: field('Ort'),
  about: field('Beschreibung; ersetzt die bisherige'),
  partnership: field('Was IGNITE-Mitglieder von der Kooperation haben; ersetzt den bisherigen Text'),
  partnership_url: field('Wo Mitglieder die Kooperation nutzen, etwa die Seite des Partners für IGNITE'),
  partner_since: whole('Partner seit (Jahr)'),
}

const EVENT_PROPERTIES: Properties = {
  title: field('Titel'),
  day: field('Tag, YYYY-MM-DD'),
  time: field('Uhrzeit, HH:MM, leer für keine'),
  place: field('Ort'),
  url: field('Seite zum Event, etwa Anmeldung oder Rückblick'),
  about: field('Beschreibung'),
}

const camel = (key: string) => key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase())
const searchable = (value: string) => value.toLocaleLowerCase('de').normalize('NFKD').replace(/\p{M}/gu, '')
const wordsOf = (query: unknown) => (typeof query === 'string' ? searchable(query).split(/\s+/).filter(Boolean) : [])
const matches = (words: string[], values: (string | undefined)[]) =>
  words.every((word) => values.some((value) => value && searchable(value).includes(word)))

const isEmpty = (value: unknown) =>
  value === '' ||
  value === null ||
  value === undefined ||
  (Array.isArray(value) && !value.length) ||
  (typeof value === 'object' && !Array.isArray(value) && !Object.keys(value as object).length)

/** Leaves out what is not filled in, so an answer carries only what the tab would show. */
const compact = (value: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(value).filter(([, item]) => !isEmpty(item)))

const idOf = (value: unknown, notFound: string): string => {
  if (typeof value !== 'string' || !/^[\w-]{1,64}$/.test(value)) throw new ToolError(notFound)
  return value
}

/**
 * The arguments named in `properties`, renamed to the stored fields and checked one by one, so the model learns which
 * value is wrong. `valid` parses a single field.
 */
function fieldsFrom(
  args: Record<string, unknown>,
  properties: Properties,
  valid: (field: Record<string, unknown>) => boolean,
): Record<string, unknown> {
  const fields: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(args)) {
    if (!Object.hasOwn(properties, key) || value === undefined) continue
    const name = camel(key)
    if (!valid({ [name]: value })) throw new ToolError(`${key} ist ungültig. ${properties[key].description}.`)
    fields[name] = value
  }
  return fields
}

function personFields(args: Record<string, unknown>, kind: PersonKind, properties = PERSON_PROPERTIES) {
  for (const key of Object.keys(args)) {
    if (Object.hasOwn(properties, key) && !FIELDS_OF[kind].includes(camel(key) as keyof PersonFields)) {
      throw new ToolError(`${key} gibt es bei ${KIND_NAMES[kind]} nicht.`)
    }
  }
  return fieldsFrom(args, properties, (single) => parsePersonPatch(single, kind) !== null)
}

/** Checks the ids a person points to against the Netzwerk, so a wrong one gets a precise message. */
function checkReferences(fields: Record<string, unknown>, state: State, selfId: string) {
  const { organizationId, introducedBy, owners } = fields as Partial<PersonFields>
  if (organizationId && !state.orgs.some((org) => org.id === organizationId)) throw new ToolError(ORG_NOT_FOUND)
  if (introducedBy && (introducedBy === selfId || !state.people.some((person) => person.id === introducedBy))) {
    throw new ToolError('introduced_by ist keine andere Person im Netzwerk. Hole die Kennung mit find_people.')
  }
  const active = (memberId: string) =>
    state.people.some((person) => person.id === `m-${memberId}` && person.kind === 'member')
  if (owners?.some((owner) => !active(owner))) {
    throw new ToolError('owners nimmt nur aktive Mitglieder. Hole die Kennungen mit find_members.')
  }
}

/** Tag ids for labels: an existing tag of that name, or a new one in the pool when the category is given. */
async function tagIds(value: unknown, state: State, store: NetworkToolStore, create: boolean): Promise<string[]> {
  if (!Array.isArray(value)) throw new ToolError('Tags kommen als Liste von { label, category }.')
  const ids: string[] = []
  for (const item of value) {
    const { label, category } = (typeof item === 'object' && item ? item : {}) as Record<string, unknown>
    if (typeof label !== 'string' || !label.trim()) throw new ToolError('Ein Tag braucht label.')
    if (category !== undefined && !TAG_CATEGORIES.includes(category as TagCategory)) {
      throw new ToolError(`Unbekannte Kategorie. Kennungen: ${TAG_CATEGORIES.join(', ')}.`)
    }
    const found = state.tags.filter(
      (tag) => tagKey(tag.label) === tagKey(label) && (category === undefined || tag.category === category),
    )
    if (found.length > 1) {
      const categories = found.map((tag) => tag.category).join(', ')
      throw new ToolError(`„${label}“ steht in mehreren Kategorien (${categories}). Gib category an.`)
    }
    if (found.length === 1) {
      ids.push(found[0].id)
    } else if (create) {
      const tag = category === undefined ? null : parseTag({ category, label })
      if (!tag) throw new ToolError(`„${label}“ ist kein Tag. Nimm einen aus list_tags oder gib category an.`)
      ids.push((await store.createTag(tag.category, tag.label)).id)
    }
  }
  return [...new Set(ids)]
}

/** The tag list after adding and removing labels; null when neither was asked for. */
async function changedTags(
  args: Record<string, unknown>,
  current: string[],
  state: State,
  store: NetworkToolStore,
): Promise<string[] | null> {
  if (args.add_tags === undefined && args.remove_tags === undefined) return null
  const removed = args.remove_tags === undefined ? [] : await tagIds(args.remove_tags, state, store, false)
  const added = args.add_tags === undefined ? [] : await tagIds(args.add_tags, state, store, true)
  return [...new Set([...current.filter((id) => !removed.includes(id)), ...added])]
}

function checkSaved(result: Saved | { id: string } | string, notFound: string): string {
  if (typeof result === 'object') return result.id
  if (result === 'unknown') throw new ToolError(notFound)
  if (result === 'forbidden') throw new ToolError(FORBIDDEN)
  if (result === 'duplicate') throw new ToolError(DUPLICATE_EMAIL)
  if (result === 'invalid') throw new ToolError('Die Angaben passen nicht zusammen, etwa bei ignite_from und ignite_to.')
  if (result === 'birthdayMissing') throw new ToolError('Mitglieder brauchen einen Geburtstag. Gib birthday mit an.')
  throw new Error(`Unexpected network outcome: ${result}`)
}

const validEventField = (single: Record<string, unknown>) => parseEvent(single, false) !== null

/**
 * Who changes more than their own profile through an assistant: admins, the board and teamleads (decided 2026-12-08).
 * The tab gives this to all of the CRM teams; through an assistant the other members of Relations and Finance & Legal
 * keep to their own profile and read what the tab shows them.
 */
export const writesForOthers = (viewer: Viewer): boolean =>
  viewer.role === 'admin' || viewer.position === 'board' || viewer.position === 'teamlead'

const similarText = (found: { id: string; name: string }[]) =>
  found.map((item) => `${item.name} (${item.id})`).join(', ')

export function networkTools(viewer: Viewer, store: NetworkToolStore, now: () => number = Date.now): McpTool[] {
  const today = () => berlinDay(now())
  const ownId = `m-${viewer.id}`

  const read: McpTool[] = [
    {
      name: 'find_people',
      title: 'Personen im Netzwerk suchen',
      description:
        'Personen im IGNITE-Netzwerk: aktive Mitglieder (member), Alumni und externe Kontakte (external). Ohne Angaben alle, sonst nach Stichwort (Name, Tätigkeit, Organisation, Ort, Studiengang, Tags), Art, Rolle oder Organisation gefiltert. you markiert das Mitglied selbst. Details mit get_person.',
      inputSchema: schema({
        query: field('Stichwörter, die alle vorkommen müssen'),
        kind: field('Art der Person', { enum: PERSON_KINDS }),
        relation: field('Rolle zu IGNITE', { enum: PERSON_RELATIONS }),
        organization_id: field('Nur Personen dieser Organisation (find_organizations)'),
      }),
      annotations: READ,
      run: async ({ query, kind, relation, organization_id }) => {
        const { people, orgs, tags } = await store.state()
        const orgName = new Map(orgs.map((org) => [org.id, org.name]))
        const tagLabel = new Map(tags.map((tag) => [tag.id, tag.label]))
        const words = wordsOf(query)
        const found = people.filter(
          (person) =>
            (kind === undefined || person.kind === kind) &&
            (relation === undefined || !!person.relations?.includes(relation as string)) &&
            (organization_id === undefined || person.organizationId === organization_id) &&
            matches(words, [
              fullName(person),
              person.headline,
              person.city,
              person.major,
              person.organizationId && orgName.get(person.organizationId),
              ...(person.tags ?? []).map((id) => tagLabel.get(id)),
            ]),
        )
        return {
          people: found.slice(0, MAX_FOUND).map((person) =>
            compact({
              person_id: person.id,
              name: fullName(person),
              kind: person.kind,
              headline: person.headline,
              organization: person.organizationId && orgName.get(person.organizationId),
              city: person.city,
              team: person.team,
              position: person.kind === 'member' ? person.position : '',
              you: person.self || null,
            }),
          ),
          more: found.length > MAX_FOUND,
        }
      },
    },
    {
      name: 'get_person',
      title: 'Person ansehen',
      description:
        'Das Profil einer Person so, wie das Mitglied es im Netzwerk sieht, ohne person_id das eigene. Die CRM-Teams sehen bei Kontakten und Alumni auch Herkunft, Betreuung, nächsten Schritt und den Verlauf (history). contact_locked heißt: Mail und Telefon gibt es, aber das Mitglied darf sie nicht sehen.',
      inputSchema: schema({ person_id: field('Kennung aus find_people; leer für das eigene Profil') }),
      annotations: READ,
      run: async ({ person_id }) => {
        const id = person_id === undefined || person_id === '' ? ownId : idOf(person_id, PERSON_NOT_FOUND)
        const state = await store.state()
        const person = state.people.find((item) => item.id === id)
        if (!person) throw new ToolError(PERSON_NOT_FOUND)
        const byId = new Map(state.people.map((item) => [item.id, item]))
        const nameOf = (personId: string) => {
          const found = byId.get(personId)
          return found ? fullName(found) : ''
        }
        const org = person.organizationId ? state.orgs.find((item) => item.id === person.organizationId) : undefined
        const tagById = new Map(state.tags.map((tag) => [tag.id, tag]))
        return compact({
          person_id: person.id,
          name: fullName(person),
          first_name: person.firstName,
          last_name: person.lastName,
          kind: person.kind,
          you: person.self || null,
          has_account: person.account || null,
          team: person.team,
          position: person.position,
          headline: person.headline,
          organization: org ? { organization_id: org.id, name: org.name } : null,
          city: person.city,
          email: person.email,
          phone: person.phone,
          contact_locked: person.contactLocked || null,
          linkedin: person.linkedin,
          instagram: person.instagram,
          website: person.website,
          tags: (person.tags ?? []).flatMap((tagId) => {
            const tag = tagById.get(tagId)
            return tag ? [{ label: tag.label, category: tag.category }] : []
          }),
          member_since: person.memberSince,
          birthday: person.birthday,
          major: person.major,
          minor: person.minor,
          semester: person.semester,
          answers: compact(person.answers ?? {}),
          ignite_from: person.igniteFrom,
          ignite_to: person.igniteTo,
          ignite_role: person.igniteRole,
          engagement: person.engagement,
          about: person.about,
          career: person.career,
          open_for: person.openFor,
          seeking: person.seeking,
          relations: person.relations,
          source: person.source,
          introduced_by: person.introducedBy
            ? { person_id: person.introducedBy, name: nameOf(person.introducedBy) }
            : null,
          introduced_on: person.introducedOn,
          owners: (person.owners ?? []).map((memberId) => ({ member_id: memberId, name: nameOf(`m-${memberId}`) })),
          next_step: person.nextStep,
          public_level: person.publicLevel,
          last_contact: person.lastContact,
          expires_on: person.expiresOn,
          history: (person.entries ?? []).map((entry) => ({
            type: entry.type,
            date: entry.date,
            text: entry.text,
            by: nameOf(`m-${entry.by}`),
          })),
          events: state.events.flatMap((event) =>
            event.people
              .filter((link) => link.personId === person.id)
              .map((link) => ({ event_id: event.id, title: event.title, day: event.day, role: link.role })),
          ),
          changed_at: person.changedAt,
          may_edit: person.mayEdit,
        })
      },
    },
    {
      name: 'find_organizations',
      title: 'Organisationen suchen',
      description:
        'Unternehmen, Startups, Hochschulen, Sponsoren und Partner im Netzwerk mit allen Angaben, wahlweise nach Stichwort, Art oder Stand gefiltert. Ihre Personen findet find_people mit organization_id.',
      inputSchema: schema({
        query: field('Stichwörter in Name, Ort, Beschreibung oder Tags'),
        relation: field('Art der Organisation', { enum: ORG_RELATIONS }),
        status: field('Stand der Zusammenarbeit', { enum: ORG_STATUSES }),
      }),
      annotations: READ,
      run: async ({ query, relation, status }) => {
        const { orgs, tags } = await store.state()
        const tagLabel = new Map(tags.map((tag) => [tag.id, tag.label]))
        const words = wordsOf(query)
        const found = orgs.filter(
          (org) =>
            (relation === undefined || org.relations.includes(relation as never)) &&
            (status === undefined || org.status === status) &&
            matches(words, [org.name, org.city, org.about, ...org.tags.map((id) => tagLabel.get(id))]),
        )
        return {
          organizations: found.slice(0, MAX_FOUND).map((org) =>
            compact({
              organization_id: org.id,
              name: org.name,
              relations: org.relations,
              status: org.status,
              city: org.city,
              website: org.website,
              email: org.email,
              linkedin: org.linkedin,
              instagram: org.instagram,
              founded: org.founded,
              about: org.about,
              partnership: org.partnership,
              partnership_url: org.partnershipUrl,
              partner_since: org.partnerSince,
              tags: org.tags.flatMap((id) => tagLabel.get(id) ?? []),
            }),
          ),
          more: found.length > MAX_FOUND,
        }
      },
    },
    {
      name: 'network_events',
      title: 'Events im Netzwerk',
      description:
        'Die Events, die die CRM-Teams im Netzwerk führen, mit den Personen und ihrer Rolle, das neueste zuerst. Das sind nicht die öffentlichen Events aus upcoming_events.',
      inputSchema: schema({ query: field('Stichwörter in Titel oder Ort') }),
      annotations: READ,
      run: async ({ query }) => {
        const { events, people } = await store.state()
        const names = new Map(people.map((person) => [person.id, fullName(person)]))
        const words = wordsOf(query)
        const found = events
          .filter((event) => matches(words, [event.title, event.place]))
          .sort((a, b) => b.day.localeCompare(a.day))
        return {
          events: found.slice(0, MAX_FOUND).map((event) =>
            compact({
              event_id: event.id,
              title: event.title,
              day: event.day,
              time: event.time,
              place: event.place,
              url: event.url,
              about: event.about,
              people: event.people.map((link) => ({
                person_id: link.personId,
                name: names.get(link.personId) ?? '',
                role: link.role,
              })),
            }),
          ),
          more: found.length > MAX_FOUND,
        }
      },
    },
    {
      name: 'list_tags',
      title: 'Tags',
      description:
        'Der gemeinsame Pool an Tags für Interessen (interests), Fähigkeiten (skills), Hobbys (hobbies) und Branchen (industries). Nimm vorhandene Namen, bevor du neue anlegst.',
      inputSchema: schema({ category: field('Nur diese Kategorie', { enum: TAG_CATEGORIES }) }),
      annotations: READ,
      run: async ({ category }) => {
        const { tags } = await store.state()
        return {
          tags: tags
            .filter((tag) => category === undefined || tag.category === category)
            .map((tag) => ({ label: tag.label, category: tag.category })),
        }
      },
    },
    {
      name: 'update_person',
      title: 'Profil ändern',
      description:
        'Ändert Angaben einer Person, ohne person_id das eigene Profil. Mitglieder ändern nur ihr eigenes Profil; Teamleads, Vorstand und Admins auch Kontakte und Alumni. Nur übergebene Felder ändern sich; Listen ersetzen die bisherigen, lies sie vorher mit get_person. Freigaben von Mail und Telefon und der Auftritt auf der Website bleiben im Netzwerk-Tab.',
      inputSchema: schema({
        person_id: field('Kennung aus find_people; leer für das eigene Profil'),
        ...PERSON_PROPERTIES,
        add_tags: TAGS_ADD,
        remove_tags: TAGS_REMOVE,
      }),
      annotations: WRITE,
      run: async (args) => {
        const id = args.person_id === undefined || args.person_id === '' ? ownId : idOf(args.person_id, PERSON_NOT_FOUND)
        const state = await store.state()
        const person = state.people.find((item) => item.id === id)
        if (!person) throw new ToolError(PERSON_NOT_FOUND)
        if (person.id !== ownId && !writesForOthers(viewer)) {
          throw new ToolError(
            'Über den Assistenten ändern nur Teamleads und Vorstand andere Profile. Das Mitglied kann es im Netzwerk-Tab ändern, wenn es dort darf.',
          )
        }
        if (!person.mayEdit) throw new ToolError('Dieses Profil darfst du nicht ändern. Profile ändern die Person selbst und die CRM-Teams.')
        const fields = personFields(args, person.kind)
        checkReferences(fields, state, person.id)
        const tags = await changedTags(args, person.tags ?? [], state, store)
        if (tags) fields.tags = tags
        if (!Object.keys(fields).length) throw new ToolError('Gib mindestens ein Feld an, das sich ändern soll.')
        const result = await store.savePerson(person.id, fields)
        checkSaved(result, PERSON_NOT_FOUND)
        const saved = typeof result === 'object' && result.code === 'saved'
        return saved
          ? { updated: true, person_id: person.id }
          : { updated: false, person_id: person.id, note: 'Die Werte waren schon so.' }
      },
    },
  ]

  if (!writesForOthers(viewer)) return read

  const crm: McpTool[] = [
    {
      name: 'create_contact',
      title: 'Kontakt anlegen',
      description:
        'Legt eine Person im Netzwerk an: einen externen Kontakt (external, braucht source) oder ein Alumnus ohne eigenen Zugang (alumni, braucht consent). Suche vorher mit find_people, ob es die Person schon gibt. Die Organisation zuerst mit find_organizations suchen oder mit create_organization anlegen.',
      inputSchema: schema(
        {
          kind: field('external (Standard) oder alumni', { enum: ['external', 'alumni'] }),
          ...CONTACT_PROPERTIES,
          tags: TAGS_ADD,
          consent: {
            type: 'boolean',
            description:
              'Nur bei alumni: Die Person hat zugestimmt, im Netzwerk zu stehen. Nur setzen, wenn das Mitglied das ausdrücklich bestätigt.',
          },
          even_if_similar: {
            type: 'boolean',
            description: 'Trotz ähnlicher Namen anlegen, nachdem das Mitglied bestätigt hat, dass es jemand anderes ist',
          },
        },
        ['first_name'],
      ),
      annotations: WRITE,
      run: async (args) => {
        const kind = args.kind ?? 'external'
        if (kind !== 'external' && kind !== 'alumni') throw new ToolError('kind ist external oder alumni.')
        if (kind === 'alumni' && args.consent !== true) {
          throw new ToolError(
            'Alumni ohne Zugang stehen nur mit ihrer Zustimmung im Netzwerk. Frag das Mitglied, ob die Person zugestimmt hat.',
          )
        }
        const fields = personFields(args, kind, CONTACT_PROPERTIES)
        if (!fields.firstName) throw new ToolError('first_name fehlt.')
        if (kind === 'external' && !fields.source) {
          throw new ToolError('Bei Kontakten ist source Pflicht: woher wir die Person kennen.')
        }
        const state = await store.state()
        checkReferences(fields, state, '')
        const similar = similarPeople(String(fields.firstName), String(fields.lastName ?? ''), state.people)
        if (similar.length && args.even_if_similar !== true) {
          const found = similar.map((person) => ({ id: person.id, name: fullName(person) }))
          throw new ToolError(
            `Ähnliche Personen gibt es schon: ${similarText(found)}. Prüfe mit get_person, ob es dieselbe ist, und ändere sie dann mit update_person. Ist es jemand anderes, ruf create_contact mit even_if_similar noch einmal auf.`,
          )
        }
        if (args.tags !== undefined) fields.tags = await tagIds(args.tags, state, store, true)
        const parsed = parseNewPerson({ ...fields, kind, ...(kind === 'alumni' && { listed: true }) })
        if (!parsed) throw new ToolError('Die Angaben sind ungültig.')
        const id = checkSaved(await store.createPerson(parsed.kind, parsed.fields), PERSON_NOT_FOUND)
        const name = [parsed.fields.firstName, parsed.fields.lastName].filter(Boolean).join(' ')
        return { created: name, person_id: id, kind }
      },
    },
    {
      name: 'log_contact',
      title: 'Kontakt festhalten',
      description:
        'Hält im Verlauf eines Kontakts oder Alumnus fest, was war: eine Mail (mail), ein Gespräch oder Treffen (meeting), ein Event (event) oder eine Notiz (note).',
      inputSchema: schema(
        {
          person_id: field('Kennung aus find_people'),
          type: field('Art', { enum: ENTRY_TYPES }),
          text: field('Was war, bis 2000 Zeichen'),
          date: field('Tag, YYYY-MM-DD; ohne Angabe heute'),
        },
        ['person_id', 'type', 'text'],
      ),
      annotations: WRITE,
      run: async ({ person_id, type, text, date }) => {
        const id = idOf(person_id, PERSON_NOT_FOUND)
        const entry = parseEntry({ type, text, date: date ?? today() })
        if (!entry) throw new ToolError('type, text (bis 2000 Zeichen) und date als YYYY-MM-DD.')
        if (!(await store.addEntry(id, entry))) {
          throw new ToolError('Den Verlauf gibt es nur bei Kontakten und Alumni. Prüfe person_id mit find_people.')
        }
        return { logged: true, person_id: id, date: entry.date }
      },
    },
    {
      name: 'complete_next_step',
      title: 'Nächsten Schritt erledigen',
      description: 'Hakt den nächsten Schritt einer Person ab: Er kommt mit dem heutigen Tag in den Verlauf und ist danach leer.',
      inputSchema: schema({ person_id: field('Kennung aus find_people') }, ['person_id']),
      annotations: WRITE,
      run: async ({ person_id }) => {
        const id = idOf(person_id, PERSON_NOT_FOUND)
        if (!(await store.completeNextStep(id, today()))) {
          throw new ToolError('Die Person hat keinen offenen nächsten Schritt.')
        }
        return { done: true, person_id: id }
      },
    },
    {
      name: 'create_organization',
      title: 'Organisation anlegen',
      description:
        'Legt ein Unternehmen, Startup, eine Hochschule, einen Sponsor oder Partner im Netzwerk an. Suche vorher mit find_organizations, ob es sie schon gibt.',
      inputSchema: schema(
        {
          ...ORG_PROPERTIES,
          tags: TAGS_ADD,
          even_if_similar: {
            type: 'boolean',
            description: 'Trotz ähnlicher Namen anlegen, nachdem das Mitglied bestätigt hat, dass es eine andere ist',
          },
        },
        ['name'],
      ),
      annotations: WRITE,
      run: async (args) => {
        const fields = fieldsFrom(args, ORG_PROPERTIES, (single) => parseOrg(single, false) !== null)
        if (!fields.name) throw new ToolError('name fehlt.')
        const state = await store.state()
        const similar = similarOrgs(String(fields.name), state.orgs)
        if (similar.length && args.even_if_similar !== true) {
          throw new ToolError(
            `Ähnliche Organisationen gibt es schon: ${similarText(similar)}. Ist es eine andere, ruf create_organization mit even_if_similar noch einmal auf.`,
          )
        }
        if (args.tags !== undefined) fields.tags = await tagIds(args.tags, state, store, true)
        const org = parseOrg(fields, true)
        if (!org) throw new ToolError('Die Angaben sind ungültig.')
        const id = checkSaved(await store.saveOrg(null, org), ORG_NOT_FOUND)
        return { created: org.name, organization_id: id }
      },
    },
    {
      name: 'update_organization',
      title: 'Organisation ändern',
      description: 'Ändert Angaben einer Organisation. Nur übergebene Felder ändern sich; Listen ersetzen die bisherigen.',
      inputSchema: schema(
        {
          organization_id: field('Kennung aus find_organizations'),
          ...ORG_PROPERTIES,
          add_tags: TAGS_ADD,
          remove_tags: TAGS_REMOVE,
        },
        ['organization_id'],
      ),
      annotations: WRITE,
      run: async (args) => {
        const id = idOf(args.organization_id, ORG_NOT_FOUND)
        const fields = fieldsFrom(args, ORG_PROPERTIES, (single) => parseOrg(single, false) !== null)
        const state = await store.state()
        const org = state.orgs.find((item) => item.id === id)
        if (!org) throw new ToolError(ORG_NOT_FOUND)
        const tags = await changedTags(args, org.tags, state, store)
        if (tags) fields.tags = tags
        const patch = parseOrg(fields, false)
        if (!patch) throw new ToolError('Gib mindestens ein Feld an, das sich ändern soll.')
        checkSaved(await store.saveOrg(id, patch), ORG_NOT_FOUND)
        return { updated: true, organization_id: id }
      },
    },
    {
      name: 'create_network_event',
      title: 'Event im Netzwerk anlegen',
      description:
        'Legt ein Event im Netzwerk an, um festzuhalten, wer dabei war. Es erscheint nicht im öffentlichen Kalender. Personen kommen mit add_to_event dazu.',
      inputSchema: schema(EVENT_PROPERTIES, ['title', 'day']),
      annotations: WRITE,
      run: async (args) => {
        const event = parseEvent(fieldsFrom(args, EVENT_PROPERTIES, validEventField), true)
        if (!event) throw new ToolError('title und day (YYYY-MM-DD) sind Pflicht, time als HH:MM.')
        const id = checkSaved(await store.saveEvent(null, event), EVENT_NOT_FOUND)
        return { created: event.title, event_id: id }
      },
    },
    {
      name: 'update_network_event',
      title: 'Event im Netzwerk ändern',
      description: 'Ändert Angaben eines Events im Netzwerk. Nur übergebene Felder ändern sich.',
      inputSchema: schema({ event_id: field('Kennung aus network_events'), ...EVENT_PROPERTIES }, ['event_id']),
      annotations: WRITE,
      run: async (args) => {
        const id = idOf(args.event_id, EVENT_NOT_FOUND)
        const event = parseEvent(fieldsFrom(args, EVENT_PROPERTIES, validEventField), false)
        if (!event) throw new ToolError('Gib ein Feld an, das sich ändern soll; title und day dürfen nicht leer sein.')
        checkSaved(await store.saveEvent(id, event), EVENT_NOT_FOUND)
        return { updated: true, event_id: id }
      },
    },
    {
      name: 'add_to_event',
      title: 'Person zum Event',
      description: 'Hält fest, dass eine Person bei einem Event im Netzwerk dabei war, oder ändert ihre Rolle dort.',
      inputSchema: schema(
        {
          event_id: field('Kennung aus network_events'),
          person_id: field('Kennung aus find_people'),
          role: field('Rolle', { enum: EVENT_ROLES }),
        },
        ['event_id', 'person_id', 'role'],
      ),
      annotations: WRITE,
      run: async ({ event_id, person_id, role }) => {
        const link = parseEventLink({ eventId: event_id, personId: person_id, role })
        if (!link) throw new ToolError(`event_id, person_id und role (${EVENT_ROLES.join(', ')}).`)
        const outcome = await store.linkEvent(link)
        if (outcome === 'unknown') throw new ToolError('Event oder Person nicht gefunden.')
        checkSaved(outcome === 'saved' ? { id: link.eventId } : outcome, EVENT_NOT_FOUND)
        return { added: true, event_id: link.eventId, person_id: link.personId, role: link.role }
      },
    },
  ]

  return [...read, ...crm]
}
