/**
 * Pure rules of the Netzwerk, the people database of the members area: everyone around IGNITE in one list (active
 * members, alumni, contacts from companies, startups, sponsors and partners) plus the organisations they belong to.
 * Holds the allowed values, the parsing of what /api/members/network receives, the visibility levels and who may see
 * or change which field, the filters of the NetworkDirectory island and the automatic semester count.
 * No imports, so node --test can load it directly, and it runs in the browser as well.
 */

/** Where someone stands to IGNITE. Members and alumni with a login take it from their account (position). */
export const PERSON_KINDS = ['member', 'alumni', 'external'] as const
export type PersonKind = (typeof PERSON_KINDS)[number]

/** What an external contact or an organisation is to IGNITE; several can apply. */
export const RELATIONS = [
  'company',
  'startup',
  'sponsor',
  'partner',
  'investor',
  'speaker',
  'university',
  'mentor',
  'press',
  'professor',
  'founder',
  'supporter',
  'initiative',
  'association',
  'other',
] as const
export type Relation = (typeof RELATIONS)[number]

/**
 * The roles a person can have (besides "Alumni"); company, startup, university and the like describe organisations
 * only, a person belongs to one through `organizationId` (decided 2026-12-02).
 */
export const PERSON_RELATIONS: readonly Relation[] = [
  'professor',
  'founder',
  'investor',
  'mentor',
  'speaker',
  'supporter',
  'press',
  'other',
]
/** A person's stored roles without the organisation types that older records may still carry. */
export const personRelations = (relations: readonly string[] | undefined): Relation[] =>
  PERSON_RELATIONS.filter((relation) => relations?.includes(relation))
/** The types of an organisation: companies, startups, initiatives, associations and groups, universities … */
export const ORG_RELATIONS: readonly Relation[] = [
  'company',
  'startup',
  'initiative',
  'association',
  'university',
  'sponsor',
  'partner',
  'investor',
  'other',
]

/** The tag categories. Members choose from the shared pool and may add to it (decided 2026-11-24). */
export const TAG_CATEGORIES = ['interests', 'skills', 'hobbies', 'industries'] as const
export type TagCategory = (typeof TAG_CATEGORIES)[number]

/** The first pool from the concept (29 tags) plus industries. Seeded once; the team adds and merges from there. */
export const SEED_TAGS: Record<TagCategory, string[]> = {
  interests: [
    'Gründung',
    'Nachhaltigkeit',
    'Künstliche Intelligenz',
    'Marketing & Marken',
    'Finanzen & Investment',
    'Wirtschaftspsychologie',
    'Social Entrepreneurship',
    'Technologie & Innovation',
    'Unternehmensberatung',
    'Produktentwicklung',
  ],
  skills: [
    'Social Media',
    'Grafikdesign',
    'Fotografie & Video',
    'Texte schreiben',
    'Präsentieren & Pitchen',
    'Eventorganisation',
    'Projektmanagement',
    'Programmieren',
    'Datenanalyse',
  ],
  hobbies: [
    'Reisen',
    'Kochen & Backen',
    'Sport & Fitness',
    'Wandern & Natur',
    'Musik',
    'Lesen',
    'Kunst & Kultur',
    'Gaming',
    'Brettspiele',
    'Sprachen lernen',
  ],
  industries: [
    'Nachhaltigkeit',
    'Fintech',
    'Software & SaaS',
    'Health',
    'Hardware',
    'Consulting',
    'Handel & Konsum',
    'Bildung',
    'Medien',
  ],
}

/** A stable id for a seeded tag, so seeding twice finds it again: "seed-interests-grundung". */
export const seedTagId = (category: TagCategory, label: string): string =>
  `seed-${category}-${label
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')}`

/** The questions of the personal profile ("Freundebuch"), all optional, always offered. */
export const QUESTIONS = [
  'origin',
  'freeTime',
  'threeWords',
  'uselessTalent',
  'studentFood',
  'childhoodDream',
  'someday',
  'funFact',
  'motto',
] as const
export type Question = (typeof QUESTIONS)[number]

/**
 * What a person can be asked for ("Ansprechbar für"), offered on every profile and filled only by those who can help with
 * the topic (decided 2026-12-09); also a filter.
 */
export const OPEN_FOR = ['mentoring', 'pitch', 'funding', 'investors', 'tech', 'marketing', 'legal', 'jobs'] as const

/** What members log on a contact. `done` is added when a next step is marked as done. */
export const ENTRY_TYPES = ['mail', 'meeting', 'event', 'note'] as const
export type EntryType = (typeof ENTRY_TYPES)[number] | 'done'

/** The two areas of the teams (concept: Ressort). Team ids from openTeams.ts. */
export const DIVISIONS: Record<string, 'external' | 'internal'> = {
  'ignite-relations': 'external',
  'ignite-marketing': 'external',
  'ignite-hr': 'internal',
  'ignite-finance-legal': 'internal',
  'ignite-infrastructure': 'internal',
}

// ---------------------------------------------------------------------------------------------------------------
// Rights and visibility

/**
 * The teams that keep the contacts (decided 2026-12-02). Their members, the board, every teamlead and the admins add
 * contacts, keep them current, see every contact detail and the CRM side of a contact (where we know them from, who
 * looks after them, next steps, history). Only admins move someone into these teams (profile.ts, networkStore.ts).
 */
export const CRM_TEAMS = ['ignite-finance-legal', 'ignite-relations'] as const
export const isCrmTeam = (team: string | undefined): boolean => (CRM_TEAMS as readonly string[]).includes(team ?? '')

/** The positions of the members area; `alumni` is a former member with a login limited to the Netzwerk. */
export type Position = 'member' | 'teamlead' | 'board' | 'alumni'

export interface Viewer {
  /** Hex id of the `members` document. */
  id: string
  role: 'member' | 'admin'
  position: Position
  team?: string
}

/** Active members work in the initiative; alumni with a login only see the Netzwerk and keep their own profile. */
export const isActive = (viewer: Pick<Viewer, 'position'>): boolean => viewer.position !== 'alumni'

/** Whether the viewer keeps the contacts (CRM_TEAMS). The position and team decide, never a free text of the profile. */
export const isCrm = (viewer: Pick<Viewer, 'role' | 'position' | 'team'>): boolean =>
  viewer.role === 'admin' ||
  (isActive(viewer) && (viewer.position === 'board' || viewer.position === 'teamlead' || isCrmTeam(viewer.team)))

/**
 * Mail and phone. Other members only see them when the profile shares them (`contactShared`, set by the person or
 * whoever added them); a member's own profile always does, as the concept says. LinkedIn, Instagram and the website
 * are visible to every signed-in member.
 */
export const PRIVATE_CONTACT = ['email', 'phone'] as const

/**
 * How someone may appear on the public website later: not at all, with the name, with the name and a short text of
 * their own, or with everything meant for it (name, photo, position, organisation, text, time at IGNITE, LinkedIn).
 * Mail and phone are never public.
 */
export const PUBLIC_LEVELS = ['hidden', 'name', 'profile', 'text', 'full'] as const
/**
 * Active members choose from their own levels (decided with Siri on 2026-12-19), which set what stands below their
 * portrait on the Community page: `full` is the default and shows the full name, study programme, LinkedIn (when
 * entered) and the teamlead line; `first` only the first name, the teamlead line only with `publicTeamlead`; `hidden`
 * nothing, not even the teamlead line. Members who disagree with the default change it in their profile.
 */
export const MEMBER_PUBLIC_LEVELS = ['full', 'first', 'hidden'] as const
export type PublicLevel = (typeof PUBLIC_LEVELS)[number] | 'first'

/**
 * The level of a person as stored, read for their kind. A member without a stored level has the default `full`;
 * earlier member choices map to the nearest new level that shows no more than they chose: `name` (name only) becomes
 * `first`, `profile`, `text` and `full` become `full`, `hidden` stays. Everyone else keeps PUBLIC_LEVELS, `hidden` by
 * default.
 */
export function storedPublicLevel(level: string | undefined | null, kind: PersonKind | undefined): PublicLevel {
  if (kind === 'member') {
    if (level === 'hidden' || level === 'first') return level
    if (level === 'name') return 'first'
    return 'full'
  }
  return (PUBLIC_LEVELS as readonly string[]).includes(level ?? '') ? (level as PublicLevel) : 'hidden'
}

// ---------------------------------------------------------------------------------------------------------------
// Parsing

// Marks an invalid field inside the parsers; never leaves this module.
const INVALID = Symbol('invalid')
type Parsed<T> = T | typeof INVALID

function text(value: unknown, max: number, required = false): Parsed<string> {
  if (value === undefined || value === null) return required ? INVALID : ''
  if (typeof value !== 'string') return INVALID
  const trimmed = value.trim()
  return trimmed.length > max || (required && !trimmed) ? INVALID : trimmed
}

function email(value: unknown): Parsed<string> {
  const address = text(value, 254)
  if (address === INVALID || !address) return address
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) ? address.toLowerCase() : INVALID
}

function phone(value: unknown): Parsed<string> {
  const number = text(value, 40)
  return number === INVALID || /^[\d\s+()/.-]*$/.test(number) ? number : INVALID
}

/** An https URL on one of `hosts` (or any host without), without credentials; "example.com" gets its scheme. */
function url(value: unknown, hosts: string[] | null): Parsed<string> {
  const raw = text(value, 300)
  if (raw === INVALID || !raw) return raw
  try {
    const parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
    const host = parsed.hostname.toLowerCase()
    const allowed = !hosts || hosts.some((name) => host === name || host.endsWith(`.${name}`))
    const plain = !parsed.username && !parsed.password && host.includes('.')
    if (!allowed || !plain) return INVALID
    parsed.protocol = 'https:'
    return parsed.href
  } catch {
    return INVALID
  }
}

/** A LinkedIn profile or company page; "linkedin.com/in/x" without the scheme is accepted too. */
const linkedin = (value: unknown) => url(value, ['linkedin.com'])

/** "@name", "name" or an Instagram link, stored as the profile link. */
function instagram(value: unknown): Parsed<string> {
  const raw = text(value, 300)
  if (raw === INVALID || !raw) return raw
  const handle = raw.replace(/^@/, '')
  if (/^[A-Za-z0-9._]{1,30}$/.test(handle)) return `https://www.instagram.com/${handle}/`
  return url(raw, ['instagram.com'])
}

const website = (value: unknown) => url(value, null)

/** A birthday: a real day from 1900 to today, or ''. */
function birthday(value: unknown): Parsed<string> {
  const parsed = day(value)
  if (parsed === INVALID || !parsed) return parsed
  return parsed >= '1900-01-01' && parsed <= new Date().toISOString().slice(0, 10) ? parsed : INVALID
}

/** YYYY-MM-DD or ''. */
function day(value: unknown): Parsed<string> {
  const raw = text(value, 10)
  if (raw === INVALID || !raw) return raw
  const date = new Date(`${raw}T00:00:00Z`)
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) && !isNaN(date.getTime()) && date.toISOString().startsWith(raw) ? raw : INVALID
}

/** YYYY-MM or '' ("Dabei seit"). */
function month(value: unknown): Parsed<string> {
  const raw = text(value, 7)
  if (raw === INVALID || !raw) return raw
  return /^(20\d\d)-(0[1-9]|1[0-2])$/.test(raw) ? raw : INVALID
}

function year(value: unknown): Parsed<number | null> {
  if (value === undefined || value === null || value === '') return null
  const number = typeof value === 'string' ? Number(value) : value
  return Number.isInteger(number) && (number as number) >= 2000 && (number as number) <= 2100
    ? (number as number)
    : INVALID
}

function semester(value: unknown): Parsed<number | null> {
  if (value === undefined || value === null || value === '') return null
  const number = typeof value === 'string' ? Number(value) : value
  return Number.isInteger(number) && (number as number) >= 1 && (number as number) <= 30 ? (number as number) : INVALID
}

function subset<T extends string>(value: unknown, allowed: readonly T[]): Parsed<T[]> {
  if (value === undefined) return []
  if (!Array.isArray(value) || !value.every((item) => allowed.includes(item))) return INVALID
  return allowed.filter((item) => value.includes(item))
}

/** Ids of tags, people, organisations or members: short, without spaces, at most `max`, no duplicates. */
function ids(value: unknown, max: number): Parsed<string[]> {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > max) return INVALID
  if (!value.every((item) => typeof item === 'string' && /^[\w-]{1,64}$/.test(item))) return INVALID
  return [...new Set(value as string[])]
}

function id(value: unknown): Parsed<string> {
  if (value === undefined || value === null || value === '') return ''
  return typeof value === 'string' && /^[\w-]{1,64}$/.test(value) ? value : INVALID
}

function lines(value: unknown, max: number, each: number): Parsed<string[]> {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > max) return INVALID
  const cleaned: string[] = []
  for (const item of value) {
    const line = text(item, each)
    if (line === INVALID) return INVALID
    if (line) cleaned.push(line)
  }
  return cleaned
}

function answers(value: unknown): Parsed<Partial<Record<Question, string>>> {
  if (value === undefined) return {}
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return INVALID
  const result: Partial<Record<Question, string>> = {}
  for (const [key, raw] of Object.entries(value)) {
    if (!QUESTIONS.includes(key as Question)) return INVALID
    const answer = text(raw, 300)
    if (answer === INVALID) return INVALID
    result[key as Question] = answer
  }
  return result
}

function choice<T extends string>(value: unknown, allowed: readonly T[]): Parsed<T> {
  return allowed.includes(value as T) ? (value as T) : INVALID
}

const flag = (value: unknown): Parsed<boolean> => (typeof value === 'boolean' ? value : INVALID)

/** Everything a person can carry. Which of it a form offers depends on the kind. */
export interface PersonFields {
  firstName: string
  lastName: string
  headline: string
  organizationId: string
  city: string
  tags: string[]
  // Member profile
  team: string
  memberSince: string
  major: string
  minor: string
  semester: number | null
  answers: Partial<Record<Question, string>>
  /** YYYY-MM-DD; members must enter it on their own profile, alumni may (decided 2026-12-09). */
  birthday: string
  // Contact
  email: string
  phone: string
  linkedin: string
  instagram: string
  website: string
  // Alumni
  igniteFrom: number | null
  igniteTo: number | null
  igniteRole: string
  engagement: string
  about: string
  career: string[]
  openFor: (typeof OPEN_FOR)[number][]
  seeking: string
  // Relationship to IGNITE
  relations: Relation[]
  source: string
  introducedBy: string
  introducedOn: string
  owners: string[]
  nextStep: string
  /** People added by hand switch between a contact and an alumnus without a login. */
  kind: 'external' | 'alumni'
  /** Mail and phone visible to every member, not only to the CRM teams. */
  contactShared: boolean
  // Public website
  publicLevel: PublicLevel
  /** Number of the member's portrait on the Community page (data/teamPortraits.ts), '' without one. */
  portrait: string
  /** The short text the public website shows from the level `text` on. */
  publicText: string
  /** Members on the level `first`: still show the teamlead line below their portrait. */
  publicTeamlead: boolean
  /** How the consent was given, for people added by hand ("per Mail am …"). */
  publicNote: string
}

type Parsers<T> = { [K in keyof T]: (value: unknown) => Parsed<T[K]> }

const PERSON_PARSERS: Parsers<PersonFields> = {
  firstName: (value) => text(value, 60, true),
  lastName: (value) => text(value, 60),
  headline: (value) => text(value, 120),
  organizationId: id,
  city: (value) => text(value, 80),
  tags: (value) => ids(value, 60),
  team: (value) => text(value, 40),
  memberSince: month,
  major: (value) => text(value, 100),
  minor: (value) => text(value, 100),
  semester,
  answers,
  birthday,
  email,
  phone,
  linkedin,
  instagram,
  website,
  igniteFrom: year,
  igniteTo: year,
  igniteRole: (value) => text(value, 120),
  engagement: (value) => text(value, 300),
  about: (value) => text(value, 1000),
  career: (value) => lines(value, 10, 160),
  openFor: (value) => subset(value, OPEN_FOR),
  seeking: (value) => text(value, 300),
  relations: (value) => subset(value, PERSON_RELATIONS),
  source: (value) => text(value, 500),
  introducedBy: id,
  introducedOn: day,
  owners: (value) => ids(value, 10),
  nextStep: (value) => text(value, 300),
  kind: (value) => choice(value, ['external', 'alumni'] as const),
  contactShared: flag,
  publicLevel: (value) => choice(value, [...PUBLIC_LEVELS, 'first'] as const),
  publicTeamlead: flag,
  portrait: (value) => (value === '' || (typeof value === 'string' && /^\d{2}$/.test(value)) ? value : INVALID),
  publicText: (value) => text(value, 500),
  publicNote: (value) => text(value, 300),
}

/**
 * The fields each kind of person has. Members keep their team in their account. People added by hand (contacts and
 * alumni without a login) carry where they come from, their relationship to IGNITE and the CRM side; allowedPatch
 * drops those for alumni with a login.
 */
const COMMON = [
  'firstName',
  'lastName',
  'headline',
  'organizationId',
  'city',
  'tags',
  'email',
  'phone',
  'linkedin',
  'instagram',
  'website',
  'openFor',
  'publicLevel',
  'publicText',
  'publicNote',
] as const
const MEMBER_ONLY = [
  'team',
  'memberSince',
  'major',
  'minor',
  'semester',
  'answers',
  'birthday',
  'portrait',
  'publicTeamlead',
] as const
const ALUMNI_ONLY = [
  'igniteFrom',
  'igniteTo',
  'igniteRole',
  'engagement',
  'about',
  'career',
  'seeking',
  'major',
  'answers',
  'birthday',
  'contactShared',
] as const
const BY_HAND = [
  'kind',
  'relations',
  'about',
  'source',
  'introducedBy',
  'introducedOn',
  'owners',
  'nextStep',
  'contactShared',
] as const

export const FIELDS_OF: Record<PersonKind, readonly (keyof PersonFields)[]> = {
  member: [...COMMON, ...MEMBER_ONLY],
  alumni: [...new Set<keyof PersonFields>([...COMMON, ...ALUMNI_ONLY, ...BY_HAND])],
  external: [...COMMON, ...BY_HAND],
}

/** The CRM side of a person: only the CRM teams see and change it (isCrm), the logged entries included. */
export const CRM_FIELDS: readonly (keyof PersonFields)[] = ['source', 'owners', 'nextStep']
/** Fields that only people added by hand and alumni have, not active members. */
export const BY_HAND_FIELDS: readonly (keyof PersonFields)[] = [
  'kind',
  'relations',
  'source',
  'introducedBy',
  'introducedOn',
  'owners',
  'nextStep',
]

const fieldsOf = (input: unknown): Record<string, unknown> | null =>
  typeof input === 'object' && input !== null && !Array.isArray(input) ? (input as Record<string, unknown>) : null

/** A change to some fields of a person of `kind`; null when it changes nothing or a field is unknown or invalid. */
export function parsePersonPatch(input: unknown, kind: PersonKind): Partial<PersonFields> | null {
  const raw = fieldsOf(input)
  if (!raw) return null
  const allowed = FIELDS_OF[kind]
  const patch: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (!allowed.includes(key as keyof PersonFields) || value === undefined) return null
    const parsed = PERSON_PARSERS[key as keyof PersonFields](value)
    if (parsed === INVALID) return null
    patch[key] = parsed
  }
  // Members have levels of their own (MEMBER_PUBLIC_LEVELS) and no infotext; the others keep PUBLIC_LEVELS.
  if (patch.publicLevel !== undefined) {
    const levels: readonly string[] = kind === 'member' ? MEMBER_PUBLIC_LEVELS : PUBLIC_LEVELS
    if (!levels.includes(patch.publicLevel as string)) return null
  }
  if (kind === 'member' && patch.publicText !== undefined) return null
  if (!Object.keys(patch).length || !validIgniteTime(patch)) return null
  return patch as Partial<PersonFields>
}

/**
 * A new person added by hand: an external contact or an alumnus without a login. Members and alumni with a login
 * come from their account. An external contact needs `source` ("Woher wir sie kennen"), which documents the
 * legitimate interest of keeping the data (privacy policy); an alumnus needs `listed: true`, the agreement to stand in
 * the network, as the alumni tab asked before.
 */
export function parseNewPerson(input: unknown): { kind: 'external' | 'alumni'; fields: Partial<PersonFields> } | null {
  const raw = fieldsOf(input)
  if (!raw || (raw.kind !== 'external' && raw.kind !== 'alumni')) return null
  const kind = raw.kind
  const { kind: _, listed, ...rest } = raw
  if (kind === 'alumni' && listed !== true) return null
  const fields = parsePersonPatch(rest, kind)
  if (fields) delete fields.kind
  if (!fields || !fields.firstName) return null
  if (kind === 'external' && !fields.source) return null
  return { kind, fields }
}

/**
 * A save of an existing person. People added by hand may switch between contact and alumnus with `kind`, and the
 * patch is parsed with the fields of the new kind. A contact becomes an alumnus only with `listed: true`, the same
 * agreement to stand in the network that adding an alumnus needs, so the contact's deletion date never goes without it.
 */
export function parsePersonSave(
  input: unknown,
  stored: PersonKind,
  byHand: boolean,
): { patch: Partial<PersonFields>; becomesAlumni: boolean } | null {
  const raw = fieldsOf(input)
  if (!raw) return null
  const { listed, ...rest } = raw
  const kind = byHand && (rest.kind === 'alumni' || rest.kind === 'external') ? rest.kind : stored
  const becomesAlumni = byHand && stored === 'external' && kind === 'alumni'
  if (becomesAlumni ? listed !== true : listed !== undefined) return null
  const patch = parsePersonPatch(rest, kind)
  return patch && { patch, becomesAlumni }
}

/** The store checks this again after a patch, since the other year may only be known there. */
export const validIgniteTime = ({
  igniteFrom,
  igniteTo,
}: Partial<Pick<PersonFields, 'igniteFrom' | 'igniteTo'>>): boolean =>
  igniteFrom == null || igniteTo == null || igniteTo >= igniteFrom

export interface EntryFields {
  type: (typeof ENTRY_TYPES)[number]
  date: string
  text: string
}

export function parseEntry(input: unknown): EntryFields | null {
  const raw = fieldsOf(input)
  if (!raw || !ENTRY_TYPES.includes(raw.type as EntryFields['type'])) return null
  const date = day(raw.date)
  const body = text(raw.text, 2000, true)
  if (date === INVALID || !date || body === INVALID) return null
  return { type: raw.type as EntryFields['type'], date, text: body }
}

/** Where the cooperation with an organisation stands (decided 2026-12-02); '' when nobody set it. */
export const ORG_STATUSES = ['idea', 'asked', 'talking', 'partner', 'paused'] as const
export type OrgStatus = (typeof ORG_STATUSES)[number]

export interface OrgFields {
  name: string
  relations: Relation[]
  status: OrgStatus | ''
  website: string
  /** The organisation's general address (info@…), not a person's; every member sees it. */
  email: string
  linkedin: string
  instagram: string
  founded: number | null
  city: string
  about: string
  /** The cooperation text of a partner: what IGNITE members get from it. */
  partnership: string
  /** Where members use the cooperation, e.g. the partner's page for the IGNITE community. */
  partnershipUrl: string
  partnerSince: number | null
  tags: string[]
}

const ORG_PARSERS: Parsers<OrgFields> = {
  name: (value) => text(value, 120, true),
  relations: (value) => subset(value, RELATIONS),
  status: (value) => (value === '' ? '' : choice(value, ORG_STATUSES)),
  website,
  email,
  linkedin,
  instagram,
  founded: year,
  city: (value) => text(value, 80),
  about: (value) => text(value, 1000),
  partnership: (value) => text(value, 2000),
  partnershipUrl: website,
  partnerSince: year,
  tags: (value) => ids(value, 30),
}

/** A whole organisation (`create`) or the changed fields; null when a field is unknown or invalid. */
export function parseOrg(input: unknown, create: boolean): Partial<OrgFields> | null {
  const raw = fieldsOf(input)
  if (!raw) return null
  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (!Object.hasOwn(ORG_PARSERS, key) || value === undefined) return null
    const parsed = ORG_PARSERS[key as keyof OrgFields](value)
    if (parsed === INVALID) return null
    result[key] = parsed
  }
  if (create ? !result.name : !Object.keys(result).length) return null
  return result as Partial<OrgFields>
}

// ---------------------------------------------------------------------------------------------------------------
// Events

/** What a person was at an event (decided 2026-12-02). */
export const EVENT_ROLES = ['speaker', 'jury', 'mentor', 'partner', 'guest', 'participant', 'orga'] as const
export type EventRole = (typeof EVENT_ROLES)[number]

/**
 * An event of the Netzwerk. The CRM teams keep these by hand, apart from the Luma calendar, which the Netzwerk never
 * reads (decided 2026-12-02): title and day are required, the rest is optional.
 */
export interface EventFields {
  title: string
  day: string
  /** HH:MM or ''. */
  time: string
  place: string
  /** A page about the event, e.g. its registration or a recap. */
  url: string
  about: string
}

const EVENT_PARSERS: Parsers<EventFields> = {
  title: (value) => text(value, 120, true),
  day,
  time: (value) => {
    const raw = text(value, 5)
    return raw === INVALID || !raw || /^([01]\d|2[0-3]):[0-5]\d$/.test(raw) ? raw : INVALID
  },
  place: (value) => text(value, 120),
  url: website,
  about: (value) => text(value, 1000),
}

/** A whole event (`create`) or its changed fields; null when a field is unknown or invalid, or a new one lacks a day. */
export function parseEvent(input: unknown, create: boolean): Partial<EventFields> | null {
  const raw = fieldsOf(input)
  if (!raw) return null
  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (!Object.hasOwn(EVENT_PARSERS, key) || value === undefined) return null
    const parsed = EVENT_PARSERS[key as keyof EventFields](value)
    if (parsed === INVALID) return null
    result[key] = parsed
  }
  if (create ? !result.title || !result.day : !Object.keys(result).length) return null
  if (!create && (('title' in result && !result.title) || ('day' in result && !result.day))) return null
  return result as Partial<EventFields>
}

/** A person at an event: { eventId, personId, role }; null when anything is missing or unknown. */
export function parseEventLink(input: unknown): { eventId: string; personId: string; role: EventRole } | null {
  const raw = fieldsOf(input)
  if (!raw) return null
  const eventId = id(raw.eventId)
  const personId = id(raw.personId)
  const role = choice(raw.role, EVENT_ROLES)
  if (eventId === INVALID || !eventId || personId === INVALID || !personId || role === INVALID) return null
  return { eventId, personId, role }
}

/** A new tag: its category and a label of 2 to 40 characters. */
export function parseTag(input: unknown): { category: TagCategory; label: string } | null {
  const raw = fieldsOf(input)
  if (!raw || !TAG_CATEGORIES.includes(raw.category as TagCategory)) return null
  const label = text(raw.label, 40)
  if (label === INVALID || label.length < 2) return null
  return { category: raw.category as TagCategory, label: label.replace(/\s+/g, ' ') }
}

/** Compares labels the way people mean them: "KI", "ki " and "Ki" are one tag. */
export const tagKey = (label: string): string => label.trim().replace(/\s+/g, ' ').toLocaleLowerCase('de')

// ---------------------------------------------------------------------------------------------------------------
// Who may do what

/** What the rules need to know of a stored person. */
export interface PersonRights {
  kind: PersonKind
  /** Hex member id of an account behind the profile, or null for people added by hand. */
  memberId: string | null
  createdBy: string
}

/**
 * Who changes a person: everyone their own profile, the CRM teams (admins included) every profile, so they can keep
 * the whole Netzwerk clean (decided 2026-12-09; before, active members kept their profile alone).
 */
export const mayEdit = (person: PersonRights, viewer: Viewer): boolean => person.memberId === viewer.id || isCrm(viewer)

/**
 * Who moves an active member to the alumni and back: the CRM teams, from the profile window (decided 2026-12-09), never
 * for their own account. Admins cannot become alumni; the store checks that against the account.
 */
export const mayRetire = (person: PersonRights, viewer: Viewer): boolean =>
  !!person.memberId && person.memberId !== viewer.id && person.kind === 'member' && isCrm(viewer)
export const mayReinstate = (person: PersonRights, viewer: Viewer): boolean =>
  !!person.memberId && person.memberId !== viewer.id && person.kind === 'alumni' && isCrm(viewer)

/** Only the CRM teams add people. */
export const mayCreate = (viewer: Viewer): boolean => isCrm(viewer)

/**
 * Deleting a record (person, organisation, event) or a logged entry: admins, the board and teamleads everything,
 * everyone else in a CRM team what they added (decided 2026-12-03). Leaving the CRM teams or becoming an alumnus ends
 * the right, because only the CRM teams keep the contacts.
 */
export const mayDeleteRecord = (createdBy: string, viewer: Viewer): boolean =>
  viewer.role === 'admin' ||
  (isCrm(viewer) && (createdBy === viewer.id || viewer.position === 'teamlead' || viewer.position === 'board'))

/** Only people added by hand can be deleted (mayDeleteRecord). Accounts end on the admin page. */
export const mayDelete = (person: PersonRights, viewer: Viewer): boolean =>
  !person.memberId && mayDeleteRecord(person.createdBy, viewer)

/**
 * Who decides whether mail and phone are shared with every member and how someone appears on the public website: the
 * person themselves and the CRM teams, who keep every profile and record how the person agreed (decided 2026-12-02 for
 * contacts and alumni, 2026-12-09 for active members too).
 */
export const mayDecide = (person: PersonRights, viewer: Viewer): boolean =>
  person.memberId === viewer.id || isCrm(viewer)

/** Mail and phone: the person, the CRM teams, and everyone when shared; a member's own profile always shares. */
export const seesContact = (person: PersonRights & { contactShared?: boolean }, viewer: Viewer): boolean =>
  person.memberId === viewer.id || isCrm(viewer) || person.kind === 'member' || person.contactShared === true

/** What the person or the CRM teams decide (mayDecide). */
const DECIDED: readonly (keyof PersonFields)[] = [
  'contactShared',
  'publicLevel',
  'portrait',
  'publicText',
  'publicNote',
  'publicTeamlead',
]

/**
 * The part of a patch the viewer may write. The CRM side is for the CRM teams; the kind only changes for people added
 * by hand, and active members' profiles carry no origin or CRM side; sharing and the public website only for whoever
 * decides (mayDecide). Mail and phone the viewer cannot see stay as they are, because the island was sent them empty.
 */
export function allowedPatch(
  patch: Partial<PersonFields>,
  stored: PersonRights & { contactShared?: boolean },
  viewer: Viewer,
): Partial<PersonFields> {
  const result: Partial<PersonFields> = {}
  for (const [key, value] of Object.entries(patch) as [keyof PersonFields, unknown][]) {
    if (CRM_FIELDS.includes(key) && !isCrm(viewer)) continue
    if (key === 'kind' && stored.memberId) continue
    if (BY_HAND_FIELDS.includes(key) && stored.kind === 'member') continue
    if ((PRIVATE_CONTACT as readonly string[]).includes(key) && !seesContact(stored, viewer)) continue
    if (DECIDED.includes(key) && !mayDecide(stored, viewer)) continue
    ;(result as Record<string, unknown>)[key] = value
  }
  return result
}

/**
 * Cuts a person down to what the viewer may see: mail and phone empty unless shared (`contactLocked` says there is
 * something to ask for), the CRM side and the history only for the CRM teams. Runs on the server, so hidden values
 * never reach the browser.
 */
export function viewFor<T extends Omit<Partial<PersonFields>, 'kind'> & PersonRights & { entries?: unknown[] }>(
  person: T,
  viewer: Viewer,
): T & { contactLocked: boolean } {
  const copy = { ...person } as Record<string, unknown>
  let contactLocked = false
  if (!seesContact(person, viewer)) {
    for (const key of PRIVATE_CONTACT) {
      if (copy[key]) contactLocked = true
      copy[key] = ''
    }
  }
  if (!isCrm(viewer)) {
    for (const key of [...CRM_FIELDS, 'entries']) delete copy[key]
    // On a contact `about` is the CRM teams' note; on an alumnus it is the text about themselves, which all see.
    if (person.kind === 'external') delete copy.about
  }
  return { ...(copy as T), contactLocked }
}

/**
 * What the public website may show of a person. Nothing while the level is `hidden`; `name` the name, `profile` also
 * the study programme and LinkedIn, `text` the name and the public text, `full` also photo, position, organisation, time and role at IGNITE
 * and LinkedIn. Mail and phone never leave.
 */
export function publicView(person: Partial<PersonFields> & { publicLevel?: PublicLevel }) {
  const level = person.publicLevel ?? 'hidden'
  // `first` is a member level, which only sets the portrait caption (portraitCaption).
  if (level === 'hidden' || level === 'first') return null
  const name = { firstName: person.firstName ?? '', lastName: person.lastName ?? '' }
  if (level === 'name') return { level, ...name }
  if (level === 'profile') return { level, ...name, study: person.major ?? '', linkedin: person.linkedin ?? '' }
  const text = { publicText: person.publicText ?? '' }
  if (level === 'text') return { level, ...name, ...text }
  return {
    level,
    ...name,
    ...text,
    photo: true,
    headline: person.headline ?? '',
    organizationId: person.organizationId ?? '',
    igniteFrom: person.igniteFrom ?? null,
    igniteTo: person.igniteTo ?? null,
    igniteRole: person.igniteRole ?? '',
    linkedin: person.linkedin ?? '',
  }
}

/**
 * Whether the viewer may put this member's name below a portrait. `groups` are the portrait's groups (team ids and
 * `board`). A member picks only among the portraits of their own team, and a board portrait only as a board member, so
 * nobody puts their name below just any face. The CRM teams may assign every portrait, also to correct a wrong one.
 */
export const mayPickPortrait = (
  groups: readonly string[],
  person: { team?: string; position?: string },
  viewer: Viewer,
): boolean =>
  groups.length > 0 &&
  (isCrm(viewer) ||
    (person.position === 'board'
      ? groups.includes('board')
      : !!person.team && groups.includes(person.team) && !groups.includes('board')))

export interface PortraitCaption {
  /** '' when the member chose `hidden`: the portrait then shows nothing below it. */
  name: string
  study: string
  linkedin: string
  /** Whether a teamlead portrait (leadPortraits) may show its teamlead line. */
  showLead: boolean
}

/**
 * What stands below a member's portrait on the Community page, by the member's level (MEMBER_PUBLIC_LEVELS, default
 * `full`, decided with Siri on 2026-12-19): `full` name, study programme and LinkedIn as far as the profile has them,
 * `first` only the first name, `hidden` nothing (an empty name, so the page also leaves out the teamlead line). Null
 * without a name to show. Mail and phone never leave.
 */
export function portraitCaption(
  person: Pick<Partial<PersonFields>, 'firstName' | 'lastName' | 'major' | 'linkedin' | 'publicTeamlead'> & {
    publicLevel?: string
  },
): PortraitCaption | null {
  const level = storedPublicLevel(person.publicLevel, 'member')
  if (level === 'hidden') return { name: '', study: '', linkedin: '', showLead: false }
  if (level === 'first') {
    const name = (person.firstName ?? '').trim()
    return name ? { name, study: '', linkedin: '', showLead: person.publicTeamlead === true } : null
  }
  const name = `${person.firstName ?? ''} ${person.lastName ?? ''}`.trim()
  if (!name) return null
  return { name, study: studyName(person.major ?? ''), linkedin: person.linkedin ?? '', showLead: true }
}

/** Study programmes members type in several ways, each with the one name the website shows. */
const STUDY_NAMES: Record<string, string> = {
  ibae: 'International Business Administration & Entrepreneurship',
  'international business administration and entrepreneurship': 'International Business Administration & Entrepreneurship',
  'international business administration & entrepreneurship': 'International Business Administration & Entrepreneurship',
}

/**
 * The study programme as the website shows it: known abbreviations and spellings get one name, and a
 * double degree typed with ";", "/" or "+" reads "A · B". Anything unknown stays as the member typed it.
 */
export function studyName(major: string): string {
  return major
    .split(/\s*[;/+]\s*/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => STUDY_NAMES[part.toLowerCase().replace(/\s+/g, ' ')] ?? part)
    .join(' · ')
}

// ---------------------------------------------------------------------------------------------------------------
// Semester and dates

/** Semesters start on 1 April (summer) and 1 October (winter). How many began after `from` up to `to` (YYYY-MM-DD). */
export function semesterStartsBetween(from: string, to: string): number {
  if (!from || to <= from) return 0
  const [fromYear] = from.split('-').map(Number)
  const [toYear] = to.split('-').map(Number)
  let count = 0
  for (let year = fromYear; year <= toYear; year += 1) {
    for (const start of [`${year}-04-01`, `${year}-10-01`]) if (start > from && start <= to) count += 1
  }
  return count
}

/** The semester today, counted on from the one entered on `setOn` (automatic progression, concept section 3). */
export const currentSemester = (entered: number | null, setOn: string, today: string): number | null =>
  entered === null ? null : entered + semesterStartsBetween(setOn, today)

/** "03/2025" for "2025-03". */
export const monthLabel = (value: string): string => (value ? `${value.slice(5, 7)}/${value.slice(0, 4)}` : '')

/** "24.11.2026" for an ISO date, in Berlin. */
export const dateLabel = (iso: string): string =>
  new Intl.DateTimeFormat('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Europe/Berlin',
  }).format(new Date(iso))

/** A Berlin day moved by whole months; the day of month is clamped (31 March minus one month is 28 or 29 February). */
export function addMonths(day: string, months: number): string {
  const [year, month, date] = day.split('-').map(Number)
  const target = new Date(Date.UTC(year, month - 1 + months, 1))
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(date, last))
  return target.toISOString().slice(0, 10)
}

export const addDays = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

/** Six months without a logged contact count as dormant (decided 2026-12-02). */
export const STALE_MONTHS = 6
/** The automatic deletion of an external contact shows two months ahead (decided 2026-12-02). */
export const EXPIRY_NOTICE_DAYS = 60

/**
 * The small care notes of a contact or alumnus for the CRM teams: `stale` when the last logged contact (or, without
 * one, the day the person was added) lies six months back or more, `expiresOn` the day of the automatic deletion when it
 * is at most two months away. Members get neither; the server sends `lastContact` and `expiresOn` only to the CRM
 * teams, so for everyone else both stay empty.
 */
export function careOf(
  person: { kind: PersonKind; lastContact?: string; expiresOn?: string },
  today: string,
): { stale: boolean; expiresOn: string } {
  if (person.kind === 'member') return { stale: false, expiresOn: '' }
  const stale = !!person.lastContact && person.lastContact <= addMonths(today, -STALE_MONTHS)
  const expiresOn = person.expiresOn && person.expiresOn <= addDays(today, EXPIRY_NOTICE_DAYS) ? person.expiresOn : ''
  return { stale, expiresOn }
}

export const needsCare = (person: Parameters<typeof careOf>[0], today: string): boolean => {
  const care = careOf(person, today)
  return care.stale || !!care.expiresOn
}

const simple = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('de')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/**
 * People who may be the one being entered: the same last name with a first name that matches or starts the same (Anna
 * / Anne, Max / Maximilian), or the same name the other way round. At most three, the closest first; `except` is the
 * person being edited.
 */
export function similarPeople<T extends { id: string; firstName: string; lastName: string }>(
  firstName: string,
  lastName: string,
  people: T[],
  except = '',
): T[] {
  const first = simple(firstName)
  const last = simple(lastName)
  if (first.length < 2 || last.length < 2) return []
  const near = (a: string, b: string) =>
    a === b || (Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a)))
  const score = (person: T) => {
    const f = simple(person.firstName)
    const l = simple(person.lastName)
    if (f === first && l === last) return 3
    if (l === last && near(f, first)) return 2
    if (f === last && l === first) return 1
    return 0
  }
  return people
    .filter((person) => person.id !== except)
    .map((person) => ({ person, score: score(person) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(({ person }) => person)
}

const LEGAL_FORMS = /\b(gmbh|ag|ug|mbh|kg|ohg|ev|e v|gbr|se|co|inc|ltd|llc|haftungsbeschrankt)\b/g

/** Organisations whose name matches without legal form and punctuation, or contains the other ("EMN e.V." / "EMN"). */
export function similarOrgs<T extends { id: string; name: string }>(name: string, orgs: T[], except = ''): T[] {
  const key = (value: string) => simple(value).replace(LEGAL_FORMS, ' ').replace(/\s+/g, ' ').trim()
  const wanted = key(name)
  if (wanted.length < 3) return []
  return orgs
    .filter((org) => {
      if (org.id === except) return false
      const other = key(org.name)
      return (
        other === wanted ||
        (Math.min(other.length, wanted.length) >= 4 && (other.includes(wanted) || wanted.includes(other)))
      )
    })
    .slice(0, 3)
}

// ---------------------------------------------------------------------------------------------------------------
// Listing

/** What the overview needs of a person to sort, filter and group. */
export interface ListedPerson {
  id: string
  kind: PersonKind
  firstName: string
  lastName: string
  headline?: string
  city?: string
  team?: string
  position?: Position
  major?: string
  organizationId?: string
  relations?: Relation[]
  tags?: string[]
  openFor?: string[]
  lastContact?: string
  expiresOn?: string
}

/** Alphabetical by first name, then last name (concept section 2); no ranking by team or function. */
export const byName = (
  a: Pick<ListedPerson, 'firstName' | 'lastName'>,
  b: Pick<ListedPerson, 'firstName' | 'lastName'>,
): number =>
  a.firstName.localeCompare(b.firstName, 'de', { sensitivity: 'base' }) ||
  a.lastName.localeCompare(b.lastName, 'de', { sensitivity: 'base' })

export const fullName = (person: Pick<ListedPerson, 'firstName' | 'lastName'>): string =>
  [person.firstName, person.lastName].filter(Boolean).join(' ')

export interface PersonFilters {
  query: string
  kinds: string[]
  relations: string[]
  teams: string[]
  positions: string[]
  majors: string[]
  organizations: string[]
  openFor: string[]
  /** Selected tag ids per category. */
  tags: Partial<Record<TagCategory, string[]>>
  /** Only contacts with a care note (careOf); offered to the CRM teams. */
  careOnly: boolean
}

export const NO_FILTERS: PersonFilters = {
  query: '',
  kinds: [],
  relations: [],
  teams: [],
  positions: [],
  majors: [],
  organizations: [],
  openFor: [],
  tags: {},
  careOnly: false,
}

/** True when any filter narrows the list (the search text included). */
export const filtersActive = (filters: PersonFilters): boolean =>
  !!filters.query.trim() ||
  filters.careOnly ||
  [
    filters.kinds,
    filters.relations,
    filters.teams,
    filters.positions,
    filters.majors,
    filters.organizations,
    filters.openFor,
  ].some((list) => list.length) ||
  Object.values(filters.tags).some((list) => list?.length)

const anyOf = (selected: string[], values: (string | undefined)[]) =>
  !selected.length || values.some((value) => value !== undefined && selected.includes(value))

/**
 * People matching every filter. Within one filter one match is enough (two teams show both, two tags of a category
 * show who has either, decided 2026-11-24); different filters all have to match. The search looks at name, headline,
 * city, study, organisation and tag names.
 */
export function filterPeople<T extends ListedPerson>(
  people: T[],
  filters: PersonFilters,
  context: { tagLabels: Record<string, string>; orgNames: Record<string, string>; today: string },
): T[] {
  const needle = filters.query.trim().toLocaleLowerCase('de')
  const categories = Object.entries(filters.tags).filter(([, selected]) => selected?.length) as [
    TagCategory,
    string[],
  ][]
  return people.filter((person) => {
    if (!anyOf(filters.kinds, [person.kind])) return false
    if (!anyOf(filters.relations, person.relations ?? [])) return false
    if (!anyOf(filters.teams, [person.team])) return false
    if (!anyOf(filters.positions, [person.position])) return false
    if (!anyOf(filters.majors, [person.major])) return false
    if (!anyOf(filters.organizations, [person.organizationId])) return false
    if (!anyOf(filters.openFor, person.openFor ?? [])) return false
    if (!categories.every(([, selected]) => anyOf(selected, person.tags ?? []))) return false
    if (filters.careOnly && !needsCare(person, context.today)) return false
    if (!needle) return true
    const haystack = [
      fullName(person),
      person.headline,
      person.city,
      person.major,
      person.organizationId ? context.orgNames[person.organizationId] : '',
      ...(person.tags ?? []).map((tag) => context.tagLabels[tag]),
    ]
    return haystack.some((value) => value?.toLocaleLowerCase('de').includes(needle))
  })
}

export const GROUPINGS = ['alpha', 'team', 'kind'] as const
export type Grouping = (typeof GROUPINGS)[number]

/**
 * Orders the matches into sections. Grouping only rearranges what the filters let through, it never drops anyone
 * (concept section 2): by team, the board comes first, then the teams in `teamOrder`, then alumni, contacts and
 * whoever has no team; by kind, members, alumni and contacts.
 */
export function groupPeople<T extends ListedPerson>(
  people: T[],
  grouping: Grouping,
  teamOrder: readonly string[],
): { key: string; people: T[] }[] {
  const sorted = [...people].sort(byName)
  if (grouping === 'alpha') return [{ key: 'all', people: sorted }]
  // Board members stand under the board and, when they have one, in their team too (decided 2026-12-19).
  const keysOf = (person: T): string[] => {
    if (grouping === 'kind') return [person.kind]
    if (person.kind !== 'member') return [person.kind]
    if (person.position === 'board') return person.team ? ['board', person.team] : ['board']
    return [person.team || 'noTeam']
  }
  const order = grouping === 'kind' ? [...PERSON_KINDS] : ['board', ...teamOrder, 'noTeam', 'alumni', 'external']
  const groups = new Map<string, T[]>()
  for (const person of sorted)
    for (const key of keysOf(person)) groups.set(key, [...(groups.get(key) ?? []), person])
  const rank = (key: string) => (order.includes(key) ? order.indexOf(key) : order.length)
  return [...groups.entries()].sort(([a], [b]) => rank(a) - rank(b)).map(([key, list]) => ({ key, people: list }))
}

/** The distinct values of a field across people, sorted, for the "Studiengang" filter. */
export const distinctValues = (people: ListedPerson[], pick: (person: ListedPerson) => string | undefined): string[] =>
  [...new Set(people.map(pick).filter((value): value is string => !!value))].sort((a, b) => a.localeCompare(b, 'de'))

// ---------------------------------------------------------------------------------------------------------------
// Excel export

/** The columns of the Excel export, in order (decided 2026-12-09: the master data, no history or notes). */
export const EXPORT_COLUMNS = [
  'firstName',
  'lastName',
  'kind',
  'relations',
  'team',
  'position',
  'memberSince',
  'organization',
  'headline',
  'city',
  'birthday',
  'email',
  'phone',
  'linkedin',
  'instagram',
  'website',
  'major',
  'minor',
  'semester',
  'interests',
  'skills',
  'hobbies',
  'industries',
  'openFor',
  'igniteTime',
  'igniteRole',
  'changedAt',
] as const
export type ExportColumn = (typeof EXPORT_COLUMNS)[number]

/** A person as the island has them: already cut to what the viewer may see (viewFor), so the export shows no more. */
export interface ExportedPerson extends ListedPerson {
  memberSince?: string
  birthday?: string
  email?: string
  phone?: string
  linkedin?: string
  instagram?: string
  website?: string
  minor?: string
  semester?: number | null
  igniteFrom?: number | null
  igniteTo?: number | null
  igniteRole?: string
  changedAt?: string
}

/**
 * The rows of the Excel export: the header, then one row per person. Labels come from the page's copy; days stay
 * `{ day }` so the sheet shows them as dates. Only the CRM teams export, and every value comes from what the server
 * sent this viewer, so mail and phone appear exactly where the viewer may see them.
 */
export function exportTable(
  people: ExportedPerson[],
  labels: {
    columns: Record<ExportColumn, string>
    kinds: Record<string, string>
    relations: Record<string, string>
    positions: Record<string, string>
    openFor: Record<string, string>
    teams: Record<string, string>
    orgs: Record<string, string>
    tags: Record<string, { label: string; category: string }>
  },
): (string | number | { day: string } | null)[][] {
  const list = (values: string[] | undefined, names: Record<string, string>) =>
    (values ?? [])
      .map((value) => names[value])
      .filter(Boolean)
      .join(', ')
  const tagsOf = (person: ExportedPerson, category: TagCategory) =>
    (person.tags ?? [])
      .map((id) => labels.tags[id])
      .filter((tag) => tag?.category === category)
      .map((tag) => tag.label)
      .join(', ')
  const cell = (person: ExportedPerson, column: ExportColumn) => {
    switch (column) {
      case 'kind':
        return labels.kinds[person.kind] ?? ''
      case 'relations':
        return list(person.relations, labels.relations)
      case 'team':
        return person.kind === 'member' ? (labels.teams[person.team ?? ''] ?? '') : ''
      case 'position':
        return person.kind === 'member' ? (labels.positions[person.position ?? ''] ?? '') : ''
      case 'memberSince':
        return person.kind === 'member' ? monthLabel(person.memberSince ?? '') : ''
      case 'organization':
        return person.organizationId ? (labels.orgs[person.organizationId] ?? '') : ''
      case 'birthday':
        return person.birthday ? { day: person.birthday } : ''
      case 'semester':
        return person.semester ?? ''
      case 'interests':
      case 'skills':
      case 'hobbies':
      case 'industries':
        return tagsOf(person, column)
      case 'openFor':
        return list(person.openFor, labels.openFor)
      case 'igniteTime':
        return person.igniteFrom || person.igniteTo
          ? [person.igniteFrom, person.igniteTo].filter(Boolean).join('–')
          : ''
      case 'changedAt':
        return person.changedAt ? { day: person.changedAt.slice(0, 10) } : ''
      default:
        return (person[column] as string | undefined) ?? ''
    }
  }
  return [
    EXPORT_COLUMNS.map((column) => labels.columns[column]),
    ...people.map((person) => EXPORT_COLUMNS.map((column) => cell(person, column))),
  ]
}
