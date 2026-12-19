/**
 * MongoDB access for the Netzwerk of the members area (rules in network.ts). Collections:
 * - `network_people`: one document per person. Members and alumni with a login have the id `m-<member id>` and keep
 *   only their profile here; name, team, position and photo stay in their account (`members`, `member_photos`), so a
 *   member who never opened their profile still shows. People added by hand (external contacts, alumni without a
 *   login) have a UUID. An external contact carries `expiresAt`, three years after its last change, and a TTL index
 *   deletes it then, as the privacy policy says; nobody else expires.
 * - `network_orgs`: companies, startups, sponsors and partners, with the cooperation text of a partner.
 * - `network_tags`: the shared tag pool. The concept's first pool is seeded once by its own ids; members add to it,
 *   admins rename, merge and delete.
 * Every free-text field about a person is stored sealed (fieldCrypto.ts, bound to collection, record and field); ids,
 * choices, dates and visibility levels stay plain for queries and rights. Members are referenced by the hex id of their
 * `members` document, never by address, so no account address reaches the browser.
 */
import { randomUUID } from 'node:crypto'
import { ObjectId } from 'mongodb'
import { monthDayOf } from './birthdays'
import { berlinDay } from './contacts'
import { emailFingerprint, fieldKeys, open, seal, type FieldKeys } from './fieldCrypto'
import { listRevision, revisionOf } from './liveUpdates'
import { portraitTeams } from '../data/teamPortraits'
import { database, displayName, retireToAlumni, savePosition, setUpInBackground } from './members'
import { photoPath } from './emailSignature'
import { parseTeam } from './tasks'
import {
  allowedPatch,
  byName,
  currentSemester,
  CRM_TEAMS,
  isCrm,
  mayCreate,
  mayDecide,
  mayDelete,
  mayDeleteRecord,
  mayEdit,
  mayReinstate,
  mayRetire,
  parsePersonSave,
  QUESTIONS,
  SEED_TAGS,
  seedTagId,
  tagKey,
  TAG_CATEGORIES,
  validIgniteTime,
  viewFor,
  type EntryFields,
  type EntryType,
  type OrgFields,
  type PersonFields,
  type PersonKind,
  type Position,
  type Question,
  type TagCategory,
  type Viewer,
  type PublicLevel,
  personRelations,
  type EventFields,
  type EventRole,
  mayPickPortrait,
  portraitCaption,
  storedPublicLevel,
  type PortraitCaption,
} from './network'

const EXTERNAL_TTL_MS = 3 * 365 * 24 * 3600 * 1000
const PEOPLE = 'network_people'

/** An event the CRM teams keep in the Netzwerk, with the people who were part of it (never read from Luma). */
interface EventDoc extends EventFields {
  _id: string
  people: { personId: string; role: EventRole; by: string; at: Date }[]
  createdBy: string
  createdAt: Date
  updatedBy: string
  updatedAt: Date
}

interface Entry {
  id: string
  type: EntryType
  date: string
  text: string
  /** Member id. */
  by: string
  at: Date
}

/** Everything but the names is optional: a member's profile starts empty. Sealed fields hold `v1:` strings. */
interface PersonDoc {
  _id: string
  kind: PersonKind
  memberId: string | null
  firstName?: string
  lastName?: string
  headline?: string
  organizationId?: string
  city?: string
  tags?: string[]
  memberSince?: string
  major?: string
  minor?: string
  semester?: number | null
  /** The Berlin day the semester was entered, so it counts on by itself. */
  semesterOn?: string
  answers?: Partial<Record<Question, string>>
  birthday?: string
  email?: string
  emailHash?: string | null
  phone?: string
  linkedin?: string
  instagram?: string
  website?: string
  igniteFrom?: number | null
  igniteTo?: number | null
  igniteRole?: string
  engagement?: string
  about?: string
  /** Sealed JSON list of the career steps. */
  career?: string
  openFor?: string[]
  seeking?: string
  relations?: string[]
  source?: string
  introducedBy?: string
  introducedOn?: string
  owners?: string[]
  nextStep?: string
  entries?: Entry[]
  /** Mail and phone visible to every member (network.ts seesContact). */
  contactShared?: boolean
  /** How the person may appear on the public website (network.ts PUBLIC_LEVELS); missing reads as hidden. */
  publicLevel?: PublicLevel
  /** Members on the level `first`: still show the teamlead line (network.ts portraitCaption). */
  publicTeamlead?: boolean
  /** Number of the member's portrait on the Community page; each belongs to one member (unique index). */
  portrait?: string
  publicText?: string
  /** When the level left `hidden`, by which member, and how the consent was given (sealed note). */
  publicConsent?: { at: Date; by: string; note: string } | null
  /** When an alumnus without a login agreed to stand in the network (from the alumni tab). */
  listedAt?: Date
  createdBy: string
  createdAt: Date
  updatedBy: string
  updatedAt: Date
  /** The last saved change to the profile itself ("Zuletzt aktualisiert"); entries and logins leave it alone. */
  changedAt: Date
  expiresAt?: Date
}

interface OrgDoc extends Partial<OrgFields> {
  _id: string
  name: string
  createdBy: string
  createdAt: Date
  updatedBy: string
  updatedAt: Date
  changedAt: Date
}

interface TagDoc {
  _id: string
  category: TagCategory
  label: string
  key: string
  createdBy: string
  createdAt: Date
  updatedAt: Date
}

interface MemberDoc {
  _id: ObjectId
  email: string
  firstName?: string
  lastName?: string
  signature?: import('./emailSignature').SavedSignature
  team?: string
  position?: Position
  role?: 'member' | 'admin'
  addedAt: Date
}

let indexed = false

async function collections() {
  const db = await database()
  if (!indexed) {
    indexed = true
    setUpInBackground('network', async () => {
      await Promise.all([
        db.collection(PEOPLE).createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        db.collection(PEOPLE).createIndex({ updatedAt: -1 }),
        db.collection(PEOPLE).createIndex({ emailHash: 1 }),
        db
          .collection(PEOPLE)
          .createIndex({ portrait: 1 }, { unique: true, partialFilterExpression: { portrait: { $gt: '' } } }),
        db.collection('network_orgs').createIndex({ updatedAt: -1 }),
        db.collection('network_tags').createIndex({ updatedAt: -1 }),
        db.collection('network_tags').createIndex({ category: 1, key: 1 }),
        db.collection('network_events').createIndex({ updatedAt: -1 }),
        db.collection('network_events').createIndex({ 'people.personId': 1 }),
      ])
      await seedTags(db)
    })
  }
  return {
    people: db.collection<PersonDoc>(PEOPLE),
    orgs: db.collection<OrgDoc>('network_orgs'),
    tags: db.collection<TagDoc>('network_tags'),
    members: db.collection<MemberDoc>('members'),
    photos: db.collection<{ _id: string; email: string; createdAt: Date }>('member_photos'),
    events: db.collection<EventDoc>('network_events'),
  }
}

/**
 * Seeds the concept's first pool once per database. A marker in `network_meta` records it, so a seed tag that admins
 * deleted or merged away does not come back with the next server instance.
 */
async function seedTags(db: import('mongodb').Db) {
  const { upsertedCount } = await db
    .collection<{ _id: string; at: Date }>('network_meta')
    .updateOne({ _id: 'tagsSeeded' }, { $setOnInsert: { at: new Date() } }, { upsert: true })
  if (!upsertedCount) return
  const epoch = new Date(0)
  await db.collection<TagDoc>('network_tags').bulkWrite(
    TAG_CATEGORIES.flatMap((category) =>
      SEED_TAGS[category].map((label) => ({
        updateOne: {
          filter: { _id: seedTagId(category, label) },
          update: {
            $setOnInsert: {
              category,
              label,
              key: tagKey(label),
              createdBy: 'seed',
              createdAt: epoch,
              updatedAt: epoch,
            },
          },
          upsert: true,
        },
      })),
    ),
  )
}

// The fields that describe a person, sealed one by one. `answers` and `career` are handled below.
const SEALED = [
  'firstName',
  'lastName',
  'headline',
  'city',
  'major',
  'minor',
  'birthday',
  'email',
  'phone',
  'linkedin',
  'instagram',
  'website',
  'igniteRole',
  'engagement',
  'about',
  'seeking',
  'source',
  'nextStep',
  'publicText',
] as const
type SealedField = (typeof SEALED)[number]

let keys: FieldKeys | null = null
const cryptoKeys = () => (keys ??= fieldKeys(process.env.ENCRYPTION_SECRET))
const lock = (value: string, id: string, field: string) => seal(cryptoKeys(), value, PEOPLE, id, field)
const unlock = (value: string | undefined, id: string, field: string) =>
  value ? open(cryptoKeys(), value, PEOPLE, id, field) : ''
const entryField = (entryId: string) => `entries.${entryId}.text`

/** The stored form of the given plain fields as one $set, each sealed field bound to this person. */
function sealedSet(id: string, fields: Partial<PersonFields>): Record<string, unknown> {
  const set: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(fields)) {
    if ((SEALED as readonly string[]).includes(key)) set[key] = lock(String(value), id, key)
    else if (key === 'answers') {
      for (const [question, answer] of Object.entries(value as object))
        set[`answers.${question}`] = lock(String(answer), id, `answers.${question}`)
    } else if (key === 'career') set.career = lock(JSON.stringify(value), id, 'career')
    else if (key !== 'publicNote' && key !== 'team') set[key] = value
  }
  return set
}

/** The same fields as nested objects, for an insert: dotted keys only mean paths in an update. */
function nested(set: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(set)) {
    const [head, ...rest] = key.split('.')
    if (!rest.length) result[head] = value
    else result[head] = { ...((result[head] as object) ?? {}), [rest.join('.')]: value }
  }
  return result
}

/** The plain profile of a stored person. */
function openDoc(doc: PersonDoc, kind: PersonKind = doc.kind): Partial<PersonFields> {
  const plain: Record<string, unknown> = {}
  for (const field of SEALED) plain[field] = unlock(doc[field], doc._id, field)
  plain.answers = Object.fromEntries(
    QUESTIONS.flatMap((question) => {
      const answer = unlock(doc.answers?.[question], doc._id, `answers.${question}`)
      return answer ? [[question, answer]] : []
    }),
  )
  plain.career = doc.career ? (JSON.parse(unlock(doc.career, doc._id, 'career')) as string[]) : []
  for (const key of ['organizationId', 'memberSince', 'introducedBy', 'introducedOn'] as const)
    plain[key] = doc[key] ?? ''
  for (const key of ['tags', 'openFor', 'owners'] as const) plain[key] = doc[key] ?? []
  // Older records may still name organisation types (company, startup …); a person shows only person roles.
  plain.relations = personRelations(doc.relations)
  for (const key of ['semester', 'igniteFrom', 'igniteTo'] as const) plain[key] = doc[key] ?? null
  plain.contactShared = doc.contactShared === true
  // Members without a stored level have the default `full` (storedPublicLevel).
  plain.publicLevel = storedPublicLevel(doc.publicLevel, kind)
  plain.publicTeamlead = doc.publicTeamlead === true
  plain.portrait = doc.portrait ?? ''
  plain.publicNote = unlock(doc.publicConsent?.note, doc._id, 'publicConsent.note')
  return plain as Partial<PersonFields>
}

const memberPersonId = (memberId: string) => `m-${memberId}`
const memberIdOf = (personId: string) => (/^m-[0-9a-f]{24}$/.test(personId) ? personId.slice(2) : null)

/** Name of an account as other members see it; the address only serves the fallback. */
function accountNames(member: MemberDoc): { firstName: string; lastName: string } {
  if (member.firstName || member.lastName) return { firstName: member.firstName ?? '', lastName: member.lastName ?? '' }
  const [firstName = '', ...rest] = displayName(member).split(' ')
  return { firstName, lastName: rest.join(' ') }
}

/** A login's stored profile, or the empty one it has before its first save. */
function accountDoc(member: MemberDoc, doc: PersonDoc | undefined): PersonDoc {
  const memberId = member._id.toHexString()
  return (
    doc ?? {
      _id: memberPersonId(memberId),
      kind: 'member',
      memberId,
      createdBy: memberId,
      createdAt: member.addedAt,
      updatedBy: memberId,
      updatedAt: member.addedAt,
      changedAt: member.addedAt,
    }
  )
}

const kindOfAccount = (member: MemberDoc): PersonKind => (member.position === 'alumni' ? 'alumni' : 'member')

/** The viewer's level written as rights for the island: which actions to offer. The server checks again. */
function personSummary(
  doc: PersonDoc,
  viewer: Viewer,
  account: MemberDoc | null,
  photoId: string | undefined,
  today: string,
) {
  const kind = account ? kindOfAccount(account) : doc.kind
  const plain = openDoc(doc, kind)
  const rights = { kind, memberId: doc.memberId, createdBy: doc.createdBy }
  const names = account ? accountNames(account) : { firstName: plain.firstName ?? '', lastName: plain.lastName ?? '' }
  const own = doc.memberId === viewer.id
  const decides = mayDecide(rights, viewer)
  // The care notes (network.ts careOf) are for the CRM teams: the last logged contact, else the day the person was added,
  // and the day of the automatic deletion of an external contact.
  const cared = isCrm(viewer) && kind !== 'member'
  const lastEntry = (doc.entries ?? []).reduce((latest, entry) => (entry.date > latest ? entry.date : latest), '')
  const { publicNote, ...visible } = plain
  const seen = viewFor(
    {
      ...visible,
      ...names,
      ...rights,
      entries: (doc.entries ?? [])
        .map(({ at, ...entry }) => ({
          ...entry,
          text: unlock(entry.text, doc._id, entryField(entry.id)),
          at: at.toISOString(),
          mayDelete: mayDeleteRecord(entry.by, viewer),
        }))
        .sort((a, b) => b.date.localeCompare(a.date) || b.at.localeCompare(a.at)),
    },
    viewer,
  )
  return {
    ...seen,
    id: doc._id,
    account: !!account,
    self: own,
    team: account?.team ?? '',
    position: account ? (account.position ?? 'member') : undefined,
    photo: account && photoId ? photoPath(photoId) : '',
    // Shown as "Dabei seit": the month the member entered, else the month they were added to the members area.
    memberSince: plain.memberSince || (account && kind === 'member' ? account.addedAt.toISOString().slice(0, 7) : ''),
    semester: currentSemester(plain.semester ?? null, doc.semesterOn ?? today, today),
    // When and by whom the website consent was recorded; how it was given only for whoever decides.
    publicConsent: doc.publicConsent ? { at: doc.publicConsent.at.toISOString(), by: doc.publicConsent.by } : null,
    publicNote: decides ? publicNote : '',
    createdBy: doc.createdBy,
    createdAt: doc.createdAt.toISOString(),
    changedAt: doc.changedAt.toISOString(),
    mayEdit: mayEdit(rights, viewer),
    mayDelete: mayDelete(rights, viewer),
    // Admins cannot be alumni (admin page), so they are never offered for the switch.
    mayRetire: mayRetire(rights, viewer) && account?.role !== 'admin',
    mayReinstate: mayReinstate(rights, viewer),
    mayDecide: decides,
    lastContact: cared ? lastEntry || berlinDay(doc.createdAt.getTime()) : '',
    expiresOn: cared && doc.expiresAt ? berlinDay(doc.expiresAt.getTime()) : '',
  }
}
export type PersonSummary = ReturnType<typeof personSummary>

const orgSummary = (doc: OrgDoc, viewer: Viewer) => ({
  id: doc._id,
  name: doc.name,
  relations: doc.relations ?? [],
  status: doc.status ?? '',
  website: doc.website ?? '',
  email: doc.email ?? '',
  linkedin: doc.linkedin ?? '',
  instagram: doc.instagram ?? '',
  founded: doc.founded ?? null,
  city: doc.city ?? '',
  about: doc.about ?? '',
  partnership: doc.partnership ?? '',
  partnershipUrl: doc.partnershipUrl ?? '',
  partnerSince: doc.partnerSince ?? null,
  tags: doc.tags ?? [],
  createdBy: doc.createdBy,
  changedAt: doc.changedAt.toISOString(),
  mayEdit: isCrm(viewer),
  mayDelete: mayDeleteRecord(doc.createdBy, viewer),
})
export type OrgSummary = ReturnType<typeof orgSummary>

/** The revision of the whole Netzwerk: people, organisations and tags, one part each. */
const joinRevisions = (...parts: string[]) => parts.join('|')

export async function networkRevision(): Promise<string> {
  const { people, orgs, tags, members, events } = await collections()
  const part = async (collection: import('mongodb').Collection<any>) => {
    const [count, [latest]] = await Promise.all([
      collection.estimatedDocumentCount(),
      collection.find({}, { sort: { updatedAt: -1 }, limit: 1, projection: { _id: 0, updatedAt: 1 } }).toArray(),
    ])
    return revisionOf(count, latest?.updatedAt)
  }
  // Members come and go on the admin page; their count is enough to show a new or removed account.
  return joinRevisions(
    await part(people),
    await part(orgs),
    await part(tags),
    String(await members.estimatedDocumentCount()),
    await part(events),
  )
}

/**
 * Month and day (MM-DD) of every birthday on the profile of a login, for the calendars of the tasks module
 * (MemberTasksPage keeps the active members of its directory). The year never leaves the Netzwerk. Every signed-in
 * member sees birthdays anyway (decided 2026-12-09).
 */
export async function accountBirthdays(): Promise<{ memberId: string; monthDay: string }[]> {
  const { people } = await collections()
  const docs = await people
    .find({ _id: { $regex: /^m-/ }, birthday: { $exists: true } }, { projection: { _id: 1, birthday: 1 } })
    .toArray()
  return docs.flatMap((doc) => {
    const memberId = memberIdOf(doc._id)
    const monthDay = monthDayOf(unlock(doc.birthday, doc._id, 'birthday'))
    return memberId && monthDay ? [{ memberId, monthDay }] : []
  })
}

/**
 * The captions of the portraits on the public Community page, by portrait number: every active member whose portrait
 * is assigned (portraitCaption). Only the fields a caption may show are read.
 */
export async function portraitCaptions(): Promise<Record<string, PortraitCaption>> {
  const { people, members } = await collections()
  const docs = await people
    .find({ portrait: { $gt: '' } }, { projection: { portrait: 1, major: 1, linkedin: 1, publicLevel: 1, publicTeamlead: 1 } })
    .toArray()
  const ids = docs.flatMap((doc) => memberIdOf(doc._id) ?? [])
  const accounts = await members
    .find({ _id: { $in: ids.map((id) => new ObjectId(id)) }, position: { $ne: 'alumni' } })
    .project<MemberDoc>({ email: 1, firstName: 1, lastName: 1 })
    .toArray()
  const byId = new Map(accounts.map((account) => [account._id.toHexString(), account]))
  return Object.fromEntries(
    docs.flatMap((doc) => {
      const account = byId.get(memberIdOf(doc._id) ?? '')
      // The name the Netzwerk and the portrait dialog show, so whoever assigned the portrait saw this very name.
      const caption =
        account &&
        portraitCaption({
          ...accountNames(account),
          major: unlock(doc.major, doc._id, 'major'),
          linkedin: unlock(doc.linkedin, doc._id, 'linkedin'),
          publicLevel: doc.publicLevel,
          publicTeamlead: doc.publicTeamlead === true,
        })
      return caption ? [[doc.portrait!, caption]] : []
    }),
  )
}

/** Everything the Netzwerk page shows, cut to what this viewer may see, and its revision. */
export async function networkState(viewer: Viewer) {
  const { people, orgs, tags, members, photos, events } = await collections()
  const [docs, orgDocs, tagDocs, accounts, photoList, eventDocs] = await Promise.all([
    people.find().toArray(),
    orgs.find().toArray(),
    tags.find().toArray(),
    members
      .find(
        {},
        {
          projection: { email: 1, firstName: 1, lastName: 1, signature: 1, team: 1, position: 1, role: 1, addedAt: 1 },
        },
      )
      .toArray(),
    photos.find({}, { projection: { _id: 1, email: 1 }, sort: { createdAt: 1 } }).toArray(),
    events.find().toArray(),
  ])
  const today = berlinDay(Date.now())
  // Sorted oldest first, so the newest photo of an address wins, as in photoIdOf.
  const photoIds = new Map(photoList.map(({ _id, email }) => [email, _id]))
  const byId = new Map(docs.map((doc) => [doc._id, doc]))
  const accountIds = new Set(accounts.map((member) => memberPersonId(member._id.toHexString())))
  const list = [
    ...accounts.map((member) =>
      personSummary(
        accountDoc(member, byId.get(memberPersonId(member._id.toHexString()))),
        viewer,
        member,
        photoIds.get(member.email),
        today,
      ),
    ),
    // Profiles of removed accounts stay out; people added by hand come as they are.
    ...docs
      .filter((doc) => !doc.memberId && !accountIds.has(doc._id))
      .map((doc) => personSummary(doc, viewer, null, undefined, today)),
  ].sort(byName)
  return {
    revision: joinRevisions(
      listRevision(docs),
      listRevision(orgDocs),
      listRevision(tagDocs),
      String(accounts.length),
      listRevision(eventDocs),
    ),
    people: list,
    orgs: orgDocs.map((doc) => orgSummary(doc, viewer)).sort((a, b) => a.name.localeCompare(b.name, 'de')),
    tags: tagDocs
      .map(({ _id, category, label }) => ({ id: _id, category, label }))
      .sort((a, b) => a.label.localeCompare(b.label, 'de')),
    // Who was part of which event; people that are gone (a removed account) drop out.
    events: eventDocs.map((doc) => ({
      id: doc._id,
      title: doc.title,
      day: doc.day,
      time: doc.time ?? '',
      place: doc.place ?? '',
      url: doc.url ?? '',
      about: doc.about ?? '',
      createdBy: doc.createdBy,
      mayEdit: isCrm(viewer),
      mayDelete: mayDeleteRecord(doc.createdBy, viewer),
      people: doc.people
        .filter((link) => list.some((person) => person.id === link.personId))
        .map(({ personId, role }) => ({ personId, role })),
    })),
  }
}
export type NetworkState = Awaited<ReturnType<typeof networkState>>

/** The stored person behind an id, the empty profile of an account without one, or null. */
async function findPerson(id: string): Promise<{ doc: PersonDoc; account: MemberDoc | null } | null> {
  const { people, members } = await collections()
  const memberId = memberIdOf(id)
  const [doc, account] = await Promise.all([
    people.findOne({ _id: id }),
    memberId ? members.findOne({ _id: new ObjectId(memberId) }) : null,
  ])
  if (memberId) return account ? { doc: accountDoc(account, doc ?? undefined), account } : null
  return doc ? { doc, account: null } : null
}

const emailTaken = async (emailHash: string, id: string) => {
  const { people } = await collections()
  return !!(await people.findOne({ emailHash, _id: { $ne: id } }, { projection: { _id: 1 } }))
}

/** Checks that the ids in a change point to something that exists, so no profile links into nowhere. */
async function knownReferences(fields: Partial<PersonFields>, selfId: string): Promise<boolean> {
  const { tags, orgs, members, people } = await collections()
  const checks: Promise<boolean>[] = []
  if (fields.tags?.length)
    checks.push(tags.countDocuments({ _id: { $in: fields.tags } }).then((n) => n === fields.tags!.length))
  if (fields.organizationId) checks.push(orgs.countDocuments({ _id: fields.organizationId }).then((n) => n === 1))
  if (fields.owners?.length) {
    const ids = fields.owners.filter((owner) => /^[0-9a-f]{24}$/.test(owner))
    if (ids.length !== fields.owners.length) return false
    checks.push(
      members
        .countDocuments({ _id: { $in: ids.map((owner) => new ObjectId(owner)) }, position: { $ne: 'alumni' } })
        .then((n) => n === ids.length),
    )
  }
  if (fields.introducedBy) {
    if (fields.introducedBy === selfId) return false
    const memberId = memberIdOf(fields.introducedBy)
    checks.push(
      memberId
        ? members.countDocuments({ _id: new ObjectId(memberId) }).then((n) => n === 1)
        : people.countDocuments({ _id: fields.introducedBy }).then((n) => n === 1),
    )
  }
  return (await Promise.all(checks)).every(Boolean)
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

type SaveResult =
  | { code: 'saved' | 'unchanged'; id: string }
  | 'invalid'
  | 'unknown'
  | 'forbidden'
  | 'duplicate'
  | 'teamLocked'
  | 'birthdayMissing'
  | 'portraitTaken'
  | 'portraitTeam'

/**
 * Changes the given fields of a person. `raw` is checked against the person's kind here, because only the store
 * knows it. Fields the viewer may not see or write drop out (allowedPatch); of the rest only real changes are written,
 * so saving without a change leaves "Zuletzt aktualisiert" alone. A member's names and team go to their account.
 */
export async function savePerson(id: string, raw: unknown, viewer: Viewer): Promise<SaveResult> {
  const found = await findPerson(id)
  if (!found) return 'unknown'
  const { doc, account } = found
  const kind = account ? kindOfAccount(account) : doc.kind
  const rights = { kind, memberId: doc.memberId, createdBy: doc.createdBy }
  if (!mayEdit(rights, viewer)) return 'forbidden'
  // A person added by hand who becomes an alumnus (or a contact) brings the fields of the new kind along.
  const save = parsePersonSave(raw, kind, !account)
  if (!save) return 'invalid'
  const patch = allowedPatch(save.patch, { ...rights, contactShared: doc.contactShared === true }, viewer)
  // allowedPatch keeps `kind` only for whoever may change it, so the consent below follows a real switch.
  const becomesAlumni = save.becomesAlumni && patch.kind === 'alumni'
  if (!(await knownReferences(patch, doc._id))) return 'invalid'
  if (
    patch.team !== undefined &&
    (!account || account.position === 'alumni' || parseTeam(patch.team) === null)
  )
    return 'invalid'
  // The CRM teams carry rights, so only admins move someone into them; leaving is free.
  if (
    patch.team !== undefined &&
    patch.team !== account?.team &&
    (CRM_TEAMS as readonly string[]).includes(patch.team) &&
    viewer.role !== 'admin'
  )
    return 'teamLocked'

  // Only what differs from the stored profile.
  const stored = { ...openDoc(doc, kind), ...(account ? accountNames(account) : {}), team: account?.team ?? '' }
  const changes: Partial<PersonFields> = {}
  for (const [key, value] of Object.entries(patch) as [keyof PersonFields, unknown][]) {
    if (key === 'answers') {
      const answers = Object.fromEntries(
        Object.entries(value as object).filter(
          ([question, answer]) => !same(stored.answers?.[question as Question] ?? '', answer),
        ),
      )
      if (Object.keys(answers).length) changes.answers = answers
    } else if (!same(stored[key], value)) {
      ;(changes as Record<string, unknown>)[key] = value
    }
  }
  if (
    !validIgniteTime({
      igniteFrom: changes.igniteFrom ?? stored.igniteFrom,
      igniteTo: changes.igniteTo ?? stored.igniteTo,
    })
  )
    return 'invalid'
  // Members enter their birthday on their own profile (decided 2026-12-09); the CRM teams may keep a profile without it.
  if (kind === 'member' && doc.memberId === viewer.id && !(changes.birthday ?? stored.birthday))
    return 'birthdayMissing'
  if (!Object.keys(changes).length) return { code: 'unchanged', id: doc._id }

  const emailHash = changes.email ? emailFingerprint(cryptoKeys(), changes.email) : null
  if (emailHash && (await emailTaken(emailHash, doc._id))) return 'duplicate'

  const { people, members } = await collections()
  if (changes.portrait) {
    const groups = Object.keys(portraitTeams).filter((group) => portraitTeams[group].includes(changes.portrait!))
    if (!groups.length) return 'invalid'
    const person = { team: changes.team ?? account?.team, position: account?.position }
    if (!mayPickPortrait(groups, person, viewer)) return 'portraitTeam'
    const owner = await people.findOne({ portrait: changes.portrait, _id: { $ne: doc._id } }, { projection: { _id: 1 } })
    if (owner) return 'portraitTaken'
  }
  const now = new Date()
  const { firstName, lastName, team, publicNote, ...profile } = changes
  const nextKind = profile.kind ?? kind
  const level = profile.publicLevel ?? stored.publicLevel ?? 'hidden'
  // A member's default level is no recorded consent; only a choice (by them, or a CRM team with the note) is.
  const recordsConsent = kind !== 'member' || profile.publicLevel !== undefined || publicNote !== undefined
  if (account) {
    const names = { ...(firstName !== undefined && { firstName }), ...(lastName !== undefined && { lastName }) }
    if (Object.keys(names).length) await members.updateOne({ _id: account._id }, { $set: names })
    if (team !== undefined)
      await members.updateOne(
        { _id: account._id, position: { $ne: 'alumni' } },
        team ? { $set: { team } } : { $unset: { team: '' } },
      )
  } else {
    Object.assign(profile, {
      ...(firstName !== undefined && { firstName }),
      ...(lastName !== undefined && { lastName }),
    })
  }
  const set: Record<string, unknown> = {
    ...sealedSet(doc._id, profile),
    ...(profile.email !== undefined && { emailHash }),
    ...(profile.semester !== undefined && { semesterOn: berlinDay(now.getTime()) }),
    // The consent is recorded when the level leaves `hidden`, and goes with it.
    ...(level === 'hidden'
      ? doc.publicConsent && { publicConsent: null }
      : recordsConsent &&
        (!doc.publicConsent || publicNote !== undefined) && {
          publicConsent: {
            at: doc.publicConsent?.at ?? now,
            by: doc.publicConsent?.by ?? viewer.id,
            note: lock(publicNote ?? stored.publicNote ?? '', doc._id, 'publicConsent.note'),
          },
        }),
    ...(nextKind === 'external' && { expiresAt: new Date(now.getTime() + EXTERNAL_TTL_MS) }),
    ...(becomesAlumni && { listedAt: now }),
    updatedBy: viewer.id,
    updatedAt: now,
    changedAt: now,
  }
  await people.updateOne(
    { _id: doc._id },
    {
      $set: set,
      // A contact that became an alumnus (with consent, parsePersonSave) no longer expires (only contacts do, privacy
      // policy); an alumnus who became a contact has no consent to stand in the network any more.
      ...(nextKind !== 'external' && doc.expiresAt && { $unset: { expiresAt: '' } }),
      ...(nextKind === 'external' && doc.listedAt && { $unset: { listedAt: '' } }),
      ...(account && {
        $setOnInsert: { kind, memberId: doc.memberId, createdBy: doc.createdBy, createdAt: doc.createdAt },
      }),
    },
    { upsert: !!account },
  )
  return { code: 'saved', id: doc._id }
}

/** Adds an external contact or an alumnus without a login; parseNewPerson checked the fields. CRM teams only. */
export async function createPerson(
  kind: 'external' | 'alumni',
  fields: Partial<PersonFields>,
  viewer: Viewer,
): Promise<SaveResult> {
  if (!mayCreate(viewer)) return 'forbidden'
  const _id = randomUUID()
  const { publicNote, ...rest } = fields
  if (!(await knownReferences(rest, _id))) return 'invalid'
  const emailHash = rest.email ? emailFingerprint(cryptoKeys(), rest.email) : null
  if (emailHash && (await emailTaken(emailHash, ''))) return 'duplicate'
  const { people } = await collections()
  const now = new Date()
  await people.insertOne({
    _id,
    kind,
    memberId: null,
    ...nested(sealedSet(_id, rest)),
    emailHash,
    ...(rest.semester != null && { semesterOn: berlinDay(now.getTime()) }),
    publicConsent:
      rest.publicLevel && rest.publicLevel !== 'hidden'
        ? { at: now, by: viewer.id, note: lock(publicNote ?? '', _id, 'publicConsent.note') }
        : null,
    ...(kind === 'alumni' && { listedAt: now }),
    entries: [],
    createdBy: viewer.id,
    createdAt: now,
    updatedBy: viewer.id,
    updatedAt: now,
    changedAt: now,
    ...(kind === 'external' && { expiresAt: new Date(now.getTime() + EXTERNAL_TTL_MS) }),
  } as PersonDoc)
  return { code: 'saved', id: _id }
}

/** 'deleted', 'unknown' or 'forbidden': only people added by hand, by admins and whoever added them. */
export async function deletePerson(id: string, viewer: Viewer) {
  const { people } = await collections()
  const doc = await people.findOne({ _id: id }, { projection: { kind: 1, memberId: 1, createdBy: 1 } })
  if (!doc) return 'unknown'
  if (!mayDelete(doc, viewer)) return 'forbidden'
  await people.deleteOne({ _id: id })
  // Nobody keeps pointing at them as the one who brought someone in, and they leave every event.
  await Promise.all([
    people.updateMany({ introducedBy: id }, { $set: { introducedBy: '', updatedAt: new Date() } }),
    leaveEvents(id),
  ])
  return 'deleted'
}

/** Logs a contact (mail, meeting, event, note) on an external contact or an alumnus; CRM teams only. */
async function pushEntry(id: string, entry: Omit<Entry, 'id' | 'by' | 'at'>, viewer: Viewer, completing?: string) {
  if (!isCrm(viewer)) return false
  const { people } = await collections()
  // Contacts and alumni get entries, active members do not. An alumnus with a login may have no profile document yet.
  if (memberIdOf(id)) {
    const found = await findPerson(id)
    if (!found?.account || kindOfAccount(found.account) !== 'alumni') return false
    const { doc } = found
    await people.updateOne(
      { _id: id },
      {
        $setOnInsert: {
          kind: 'alumni',
          memberId: doc.memberId,
          createdBy: doc.createdBy,
          createdAt: doc.createdAt,
          changedAt: doc.changedAt,
        },
      },
      { upsert: true },
    )
  }
  const now = new Date()
  const entryId = randomUUID()
  const { matchedCount } = await people.updateOne(
    { _id: id, ...(completing !== undefined && { nextStep: completing }) },
    {
      $push: {
        entries: { ...entry, text: lock(entry.text, id, entryField(entryId)), id: entryId, by: viewer.id, at: now },
      },
      $set: {
        updatedBy: viewer.id,
        updatedAt: now,
        ...(completing !== undefined && { nextStep: lock('', id, 'nextStep') }),
      },
    },
  )
  // A logged contact keeps an external contact as long as a change would (privacy policy: three years after the last).
  if (matchedCount)
    await people.updateOne(
      { _id: id, kind: 'external' },
      { $set: { expiresAt: new Date(now.getTime() + EXTERNAL_TTL_MS) } },
    )
  return matchedCount === 1
}

export const addEntry = (id: string, entry: EntryFields, viewer: Viewer) => pushEntry(id, entry, viewer)

/** Logs the next step as done on `day` and clears it; false when it was done or changed in the meantime. */
export async function completeNextStep(id: string, day: string, viewer: Viewer): Promise<boolean> {
  const { people } = await collections()
  const doc = await people.findOne({ _id: id }, { projection: { nextStep: 1 } })
  const nextStep = doc && unlock(doc.nextStep, id, 'nextStep')
  if (!nextStep) return false
  return pushEntry(id, { type: 'done', date: day, text: nextStep }, viewer, doc.nextStep)
}

/** 'removed', 'unknown' or 'forbidden' (only admins and the author remove an entry). */
export async function removeEntry(id: string, entryId: string, viewer: Viewer) {
  const { people } = await collections()
  const doc = await people.findOne({ _id: id, 'entries.id': entryId }, { projection: { 'entries.$': 1 } })
  if (!doc?.entries?.[0]) return 'unknown'
  if (!mayDeleteRecord(doc.entries[0].by, viewer)) return 'forbidden'
  await people.updateOne(
    { _id: id },
    { $pull: { entries: { id: entryId } }, $set: { updatedBy: viewer.id, updatedAt: new Date() } },
  )
  return 'removed'
}

// ---------------------------------------------------------------------------------------------------------------
// Organisations

export async function saveOrg(id: string | null, fields: Partial<OrgFields>, viewer: Viewer) {
  if (!isCrm(viewer)) return 'forbidden'
  const { orgs, tags } = await collections()
  if (fields.tags?.length && (await tags.countDocuments({ _id: { $in: fields.tags } })) !== fields.tags.length)
    return 'invalid'
  const now = new Date()
  if (!id) {
    const _id = randomUUID()
    await orgs.insertOne({
      _id,
      ...(fields as OrgFields),
      createdBy: viewer.id,
      createdAt: now,
      updatedBy: viewer.id,
      updatedAt: now,
      changedAt: now,
    })
    return { id: _id }
  }
  const { matchedCount } = await orgs.updateOne(
    { _id: id },
    { $set: { ...fields, updatedBy: viewer.id, updatedAt: now, changedAt: now } },
  )
  return matchedCount ? { id } : 'unknown'
}

/** Admins and whoever added it; its people stay and lose the link. */
export async function deleteOrg(id: string, viewer: Viewer) {
  const { orgs, people } = await collections()
  const org = await orgs.findOne({ _id: id }, { projection: { createdBy: 1 } })
  if (!org) return 'unknown'
  if (!mayDeleteRecord(org.createdBy, viewer)) return 'forbidden'
  await orgs.deleteOne({ _id: id })
  await people.updateMany({ organizationId: id }, { $set: { organizationId: '', updatedAt: new Date() } })
  return 'deleted'
}

// ---------------------------------------------------------------------------------------------------------------
// Tags

/** Adds a tag to the pool, or returns the one with the same name in that category. Every signed-in person may. */
export async function createTag(category: TagCategory, label: string, viewer: Viewer): Promise<{ id: string }> {
  const { tags } = await collections()
  const key = tagKey(label)
  const now = new Date()
  const _id = randomUUID()
  const found = await tags.findOneAndUpdate(
    { category, key },
    { $setOnInsert: { _id, category, label, key, createdBy: viewer.id, createdAt: now, updatedAt: now } },
    { upsert: true, returnDocument: 'after', projection: { _id: 1 } },
  )
  return { id: found!._id }
}

/** Admins only: renames a tag; 'duplicate' when its category has that name already (merge them instead). */
export async function renameTag(id: string, label: string, viewer: Viewer) {
  if (viewer.role !== 'admin') return 'forbidden'
  const { tags } = await collections()
  const tag = await tags.findOne({ _id: id })
  if (!tag) return 'unknown'
  if (await tags.findOne({ category: tag.category, key: tagKey(label), _id: { $ne: id } })) return 'duplicate'
  await tags.updateOne({ _id: id }, { $set: { label, key: tagKey(label), updatedAt: new Date() } })
  return 'saved'
}

/**
 * Admins only: moves everyone from `from` to `into` and deletes `from`, for doubles like "KI" and "AI". Two updates,
 * because MongoDB refuses $addToSet and $pull on one field in one update.
 */
export async function mergeTag(from: string, into: string, viewer: Viewer) {
  if (viewer.role !== 'admin') return 'forbidden'
  if (from === into) return 'invalid'
  const { tags, people, orgs } = await collections()
  if ((await tags.countDocuments({ _id: { $in: [from, into] } })) !== 2) return 'unknown'
  const now = new Date()
  for (const collection of [people, orgs] as unknown as import('mongodb').Collection<{
    tags?: string[]
    updatedAt: Date
  }>[]) {
    await collection.updateMany({ tags: from }, { $addToSet: { tags: into }, $set: { updatedAt: now } })
    await collection.updateMany({ tags: from }, { $pull: { tags: from } })
  }
  await tags.deleteOne({ _id: from })
  await tags.updateOne({ _id: into }, { $set: { updatedAt: now } })
  return 'merged'
}

/** Admins only: removes a tag from the pool and from everyone who had it. */
export async function deleteTag(id: string, viewer: Viewer) {
  if (viewer.role !== 'admin') return 'forbidden'
  const { tags, people, orgs } = await collections()
  const { deletedCount } = await tags.deleteOne({ _id: id })
  if (!deletedCount) return 'unknown'
  const now = new Date()
  await people.updateMany({ tags: id }, { $pull: { tags: id }, $set: { updatedAt: now } })
  await orgs.updateMany({ tags: id }, { $pull: { tags: id }, $set: { updatedAt: now } })
  return 'deleted'
}

// ---------------------------------------------------------------------------------------------------------------
// Accounts

/**
 * A member became an alumnus (admin page): their profile keeps everything and gets the IGNITE years where they are
 * still empty, the start from "Dabei seit", the end this year. Names, photo and login stay in the account.
 */
export async function becameAlumni(memberId: string, actorId: string): Promise<void> {
  const { people, members } = await collections()
  const account = await members.findOne({ _id: new ObjectId(memberId) }, { projection: { addedAt: 1 } })
  if (!account) return
  const id = memberPersonId(memberId)
  const doc = await people.findOne({ _id: id }, { projection: { memberSince: 1, igniteFrom: 1, igniteTo: 1 } })
  const now = new Date()
  const since = doc?.memberSince || account.addedAt.toISOString().slice(0, 7)
  await people.updateOne(
    { _id: id },
    {
      $set: {
        kind: 'alumni',
        ...(doc?.igniteFrom == null && { igniteFrom: Number(since.slice(0, 4)) }),
        ...(doc?.igniteTo == null && { igniteTo: Number(berlinDay(now.getTime()).slice(0, 4)) }),
        updatedBy: actorId,
        updatedAt: now,
      },
      $setOnInsert: { memberId, createdBy: memberId, createdAt: account.addedAt, changedAt: now },
    },
    { upsert: true },
  )
}

/**
 * A CRM team moves an active member to the alumni from the profile window (decided 2026-12-09): the same as on the
 * admin page (members.ts retireToAlumni: open tasks are freed, calendar feed and AI connections end, the login is
 * limited to the Netzwerk), then becameAlumni. Answers the address for the admin log, or why not.
 */
export async function retirePerson(
  id: string,
  viewer: Viewer,
): Promise<{ code: 'becameAlumni'; email: string } | 'unknown' | 'forbidden' | 'adminAlumni'> {
  const found = await findPerson(id)
  if (!found?.account) return 'unknown'
  const { doc, account } = found
  if (!mayRetire({ kind: kindOfAccount(account), memberId: doc.memberId, createdBy: doc.createdBy }, viewer))
    return 'forbidden'
  if (account.role === 'admin') return 'adminAlumni'
  const memberId = await retireToAlumni(account.email)
  if (!memberId) return 'unknown'
  await becameAlumni(memberId, viewer.id)
  return { code: 'becameAlumni', email: account.email }
}

/**
 * Undoes the switch: the alumnus is an active member again, with the login of a member (CRM teams, decided
 * 2026-12-09). Freed tasks and ended connections stay gone; the IGNITE years stay in the profile.
 */
export async function reinstatePerson(
  id: string,
  viewer: Viewer,
): Promise<{ code: 'becameMember'; email: string } | 'unknown' | 'forbidden'> {
  const found = await findPerson(id)
  if (!found?.account) return 'unknown'
  const { doc, account } = found
  if (!mayReinstate({ kind: kindOfAccount(account), memberId: doc.memberId, createdBy: doc.createdBy }, viewer))
    return 'forbidden'
  await savePosition(account.email, 'member')
  const { people } = await collections()
  const now = new Date()
  await people.updateOne(
    { _id: doc._id },
    {
      $set: { kind: 'member', updatedBy: viewer.id, updatedAt: now },
      $setOnInsert: { memberId: doc.memberId, createdBy: doc.createdBy, createdAt: doc.createdAt, changedAt: now },
    },
    { upsert: true },
  )
  return { code: 'becameMember', email: account.email }
}

/** A member was removed: their profile goes with the account, and nobody points at it any more. */
export async function forgetAccount(memberId: string): Promise<void> {
  const { people } = await collections()
  const id = memberPersonId(memberId)
  const now = new Date()
  await Promise.all([
    people.deleteOne({ _id: id }),
    people.updateMany({ introducedBy: id }, { $set: { introducedBy: '', updatedAt: now } }),
    people.updateMany({ owners: memberId }, { $pull: { owners: memberId }, $set: { updatedAt: now } }),
    leaveEvents(id),
  ])
}

// ---------------------------------------------------------------------------------------------------------------
// Events

async function leaveEvents(personId: string) {
  const { events } = await collections()
  await events.updateMany(
    { 'people.personId': personId },
    { $pull: { people: { personId } }, $set: { updatedAt: new Date() } },
  )
}

/** Adds or changes an event; CRM teams only. */
export async function saveEvent(id: string | null, fields: Partial<EventFields>, viewer: Viewer) {
  if (!isCrm(viewer)) return 'forbidden'
  const { events } = await collections()
  const now = new Date()
  if (!id) {
    const _id = randomUUID()
    await events.insertOne({
      _id,
      ...({ time: '', place: '', url: '', about: '' } as Partial<EventFields>),
      ...(fields as EventFields),
      people: [],
      createdBy: viewer.id,
      createdAt: now,
      updatedBy: viewer.id,
      updatedAt: now,
    })
    return { id: _id }
  }
  const { matchedCount } = await events.updateOne(
    { _id: id },
    { $set: { ...fields, updatedBy: viewer.id, updatedAt: now } },
  )
  return matchedCount ? { id } : 'unknown'
}

/** Admins and whoever added it; the people stay in the Netzwerk. */
export async function deleteEvent(id: string, viewer: Viewer) {
  if (!isCrm(viewer)) return 'forbidden'
  const { events } = await collections()
  const doc = await events.findOne({ _id: id }, { projection: { createdBy: 1 } })
  if (!doc) return 'unknown'
  if (!mayDeleteRecord(doc.createdBy, viewer)) return 'forbidden'
  await events.deleteOne({ _id: id })
  return 'deleted'
}

/** Adds a person to an event with a role, or changes their role; CRM teams only, like every change to contacts. */
export async function linkEvent(
  link: { eventId: string; personId: string; role: EventRole },
  viewer: Viewer,
): Promise<'saved' | 'forbidden' | 'unknown'> {
  if (!isCrm(viewer)) return 'forbidden'
  const { events } = await collections()
  if (!(await findPerson(link.personId))) return 'unknown'
  if (!(await events.findOne({ _id: link.eventId }, { projection: { _id: 1 } }))) return 'unknown'
  const now = new Date()
  const changed = await events.updateOne(
    { _id: link.eventId, 'people.personId': link.personId },
    { $set: { 'people.$.role': link.role, updatedAt: now } },
  )
  if (!changed.matchedCount)
    await events.updateOne(
      { _id: link.eventId, 'people.personId': { $ne: link.personId } },
      {
        $push: { people: { personId: link.personId, role: link.role, by: viewer.id, at: now } },
        $set: { updatedAt: now },
      },
    )
  return 'saved'
}

/** Takes a person off an event; CRM teams only. */
export async function unlinkEvent(eventId: string, personId: string, viewer: Viewer): Promise<'saved' | 'forbidden'> {
  if (!isCrm(viewer)) return 'forbidden'
  const { events } = await collections()
  await events.updateOne({ _id: eventId }, { $pull: { people: { personId } }, $set: { updatedAt: new Date() } })
  return 'saved'
}

/** For the header search: name and a short line per person and organisation, nothing else. */
export async function networkSearchSources(viewer: Viewer) {
  const { people, orgs } = await networkState(viewer)
  const orgNames = new Map(orgs.map((org) => [org.id, org.name]))
  return {
    people: people.map((person) => ({
      id: person.id,
      kind: person.kind,
      name: [person.firstName, person.lastName].filter(Boolean).join(' '),
      line: [person.headline, person.organizationId ? orgNames.get(person.organizationId) : '', person.city]
        .filter(Boolean)
        .join(' · '),
      team: person.team,
      photo: person.photo,
    })),
    orgs: orgs.map((org) => ({ id: org.id, name: org.name, city: org.city })),
  }
}
