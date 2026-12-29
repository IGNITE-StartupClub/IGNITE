/**
 * MongoDB access for the members area. Collections:
 * - `members`: one document per member ({ email, role, addedAt, firstName?, lastName?, team?, position?, passwordHash?,
 *   lastLoginAt?, lastSeenAt?, failedLogins?, lockedUntil?, signature?, errorMails?, onboarding? }). Its `_id` is the member id the tasks
 *   module refers to.
 *   Admins maintain it on the admin page; the first admin comes from scripts/members.mjs.
 * - `member_codes`: one-time codes to set a password (first password or reset), stored as keyed hashes. Each stays an
 *   hour after it was sent, so it still counts for the rate limit; it is valid for CODE_TTL_SECONDS only.
 * - `member_sessions`: hashed session tokens behind the login cookie, removed by a TTL index once expired.
 * - `member_audit`: who changed which member when, kept for one year.
 * - `member_login_clients`: pseudonymised client addresses of failed logins, kept LOGIN_LOCK_SECONDS.
 * - `member_photos`: each member's current signature photo, a round PNG (square JPEG if uploaded before) served
 *   publicly by its random id and by the ids of the photos it replaced.
 */
import { Binary, MongoClient, ObjectId, type WithId } from 'mongodb'
import 'dotenv/config'
import {
  CODE_MAX_ATTEMPTS,
  CODE_TTL_SECONDS,
  codeKey,
  hashClientAddress,
  hashCode,
  hashToken,
  isListedAddress,
  LOGIN_LOCK_SECONDS,
  LOGIN_MAX_FAILURES,
  LOGIN_MAX_FAILURES_PER_CLIENT,
  type MemberPosition,
  type MemberRole,
  newCode,
  newToken,
  passwordKey,
  sameDigest,
  SESSION_TTL_SECONDS,
} from './memberAuth'
import { CONNECTION_HASHES, INITIAL_ADMIN_HASHES, OWNER_HASHES } from './initialAdmins'
import { SETTING_DEFAULTS } from './settings'
import { formerPhotoIds, photoPath, type SavedSignature } from './emailSignature'
import type { WelcomeStep } from './memberHome'
import { MARK_FIELDS, onboardingMarks, type OnboardingDates, type OnboardingMark, type OnboardingState } from './onboarding'
import { nameFromEmail, type TeamChoice, type TeamId } from './tasks'

export interface Member {
  email: string
  role: MemberRole
  addedAt: Date
  passwordHash?: string
  passwordSetAt?: Date
  /** Last successful password login, shown in the admin list. */
  lastLoginAt?: Date
  /** Last request with a session, written at most every ACTIVITY_INTERVAL_MS (recordActivity). */
  lastSeenAt?: Date
  failedLogins?: number
  lockedUntil?: Date
  /** Admins only: the signature under the invitations they send, stored when they copy it. */
  signature?: SavedSignature
  /** Admins only: true when they want the daily report of server errors (errorReportMail.ts). Off without the field. */
  errorMails?: boolean
  /** Entered by the member on the tasks page, so others can assign them by name. */
  firstName?: string
  lastName?: string
  /** Chosen by the member on the start or tasks page, or set by an admin; decides which tasks they see first. */
  team?: TeamId
  /** Set by an admin, 'member' without one. The board works across all teams and has no `team`. */
  position?: MemberPosition
  /** When the member first saw or did each step of the onboarding (onboarding.ts); a missing field has not happened. */
  completedSteps?: WelcomeStep[]
  onboarding?: OnboardingDates
}

interface PasswordCode {
  /** Address and minute of sending, so the unique _id allows one code per address and minute. */
  _id: string
  email: string
  codeHash: string
  createdAt: Date
  expiresAt: Date
  attempts: number
}

interface Session {
  tokenHash: string
  email: string
  expiresAt: Date
}

interface ClientAttempt {
  clientHash: string
  at: Date
}

interface MemberPhoto {
  /** newToken() value in the public URL (photoPath in emailSignature.ts). */
  _id: string
  email: string
  image: Binary
  createdAt: Date
  /** Ids of the photos this one replaced, missing on photos saved before they were kept. */
  formerIds?: string[]
}

interface AuditEntry {
  at: Date
  actor: string
  action: 'add' | 'remove' | 'role' | 'invite' | 'team' | 'position'
  email: string
  role?: MemberRole
  team?: TeamChoice
  position?: MemberPosition
}

const AUDIT_TTL_SECONDS = 365 * 24 * 3600
/** How long a sent code is kept for the rate limits in /api/members/code. */
export const CODE_RETENTION_SECONDS = 3600

/**
 * Vercel suspends an instance between requests, and the other side may close its connections meanwhile. A connection
 * idle for longer is replaced before the next query uses it.
 */
const MAX_IDLE_MS = 60_000

let connecting: Promise<MongoClient> | null = null

async function connect(): Promise<MongoClient> {
  const client = new MongoClient(process.env.MONGODB_URI!, { maxIdleTimeMS: MAX_IDLE_MS })
  await client.connect()
  const db = client.db(process.env.MONGODB_DB!)
  setUpInBackground('members', () => Promise.all([
    db.collection('members').createIndex({ email: 1 }, { unique: true }),
    db.collection('member_codes').createIndex({ email: 1, createdAt: -1 }),
    db.collection('member_codes').createIndex({ createdAt: 1 }, { expireAfterSeconds: CODE_RETENTION_SECONDS }),
    db.collection('member_sessions').createIndex({ tokenHash: 1 }, { unique: true }),
    db.collection('member_sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection('member_audit').createIndex({ at: 1 }, { expireAfterSeconds: AUDIT_TTL_SECONDS }),
    db.collection('member_login_clients').createIndex({ clientHash: 1, at: -1 }),
    db.collection('member_login_clients').createIndex({ at: 1 }, { expireAfterSeconds: LOGIN_LOCK_SECONDS }),
    db.collection('member_photos').createIndex({ email: 1 }),
    db.collection('member_photos').createIndex({ formerIds: 1 }),
  ]))
  return client
}

/**
 * Index and seed setup of a store. It repeats on every new instance and finds everything in place, so it must not hold
 * up a request: on a cold start it would queue some twenty operations before the first query. setImmediate lets the
 * request's own query reach the connection pool first. Only a database that was never set up runs briefly without
 * indexes; a failure shows in the log and the next instance tries again.
 */
export function setUpInBackground(store: string, setup: () => Promise<unknown>): void {
  setImmediate(() => setup().catch((err) => console.error(`Setting up ${store} failed:`, err)))
}

/** The members area database, shared with contactsStore.ts. */
export async function database() {
  connecting ??= connect().catch((err) => {
    // Let the next request try again instead of caching the failed connection forever.
    connecting = null
    throw err
  })
  return (await connecting).db(process.env.MONGODB_DB!)
}

async function collections() {
  const db = await database()
  return {
    members: db.collection<Member>('members'),
    codes: db.collection<PasswordCode>('member_codes'),
    sessions: db.collection<Session>('member_sessions'),
    audit: db.collection<AuditEntry>('member_audit'),
    clients: db.collection<ClientAttempt>('member_login_clients'),
    photos: db.collection<MemberPhoto>('member_photos'),
    privateTasks: db.collection<{ memberId: string }>('private_tasks'),
    taskTrash: db.collection<{ deletedBy: string }>('task_trash'),
    taskNotifications: db.collection<{ memberId: string }>('task_notifications'),
    taskDigests: db.collection<{ memberId: string }>('task_digests'),
    // Their documents and all other access live in connectionsStore.ts.
    connections: db.collection<{ email: string }>('member_connections'),
    feeds: db.collection<{ _id: string }>('member_calendar_feeds'),
    // Its documents and all other access live in feedbackStore.ts.
    feedback: db.collection<{ _id: string; memberId?: string }>('feedback'),
    // Its documents and all other access live in tasksStore.ts.
    taskProjects: db.collection<{ _id: string; leads: string[]; tasks: { assignees: string[] }[]; updatedAt: Date }>(
      'task_projects',
    ),
  }
}

/** Members created before roles existed have no `role`; they count as plain members. */
const withRole = <T extends Member>(member: T): T => ({ ...member, role: member.role ?? 'member' })

export async function findMember(email: string): Promise<WithId<Member> | null> {
  const { members } = await collections()
  const member = await members.findOne({ email })
  return member && withRole(member)
}

async function listMembers(): Promise<Member[]> {
  const { members } = await collections()
  return (await members.find({}, { sort: { email: 1 } }).toArray()).map(withRole)
}

/** Owners (OWNER_HASHES) are admins no other admin can demote or remove; only the code or the database changes them. */
export const isOwner = (email: string): boolean => isListedAddress(email, OWNER_HASHES)

/**
 * Whether the member may connect apps and subscribe to the calendar (connectionsStore.ts): everyone while the admin
 * switch `connections` (settings.ts) is on, else only the pilot addresses on CONNECTION_HASHES.
 */
export const mayConnect = (email: string, open: boolean): boolean => open || isListedAddress(email, CONNECTION_HASHES)

/** The name the member entered, else the one in their signature, else ''. */
export const enteredName = (member: Pick<Member, 'firstName' | 'lastName' | 'signature'>): string =>
  member.firstName && member.lastName ? `${member.firstName} ${member.lastName}` : (member.signature?.name ?? '')

/** How other members see someone: their entered name, else a name guessed from the address. */
export const displayName = (member: Pick<Member, 'email' | 'firstName' | 'lastName' | 'signature'>): string =>
  enteredName(member) || nameFromEmail(member.email)

/** What the admin page may see of a member: never the password hash. */
const memberSummary = (member: Member, photoId: string | undefined) => ({
  email: member.email,
  name: enteredName(member),
  role: member.role,
  team: member.team ?? '',
  position: member.position ?? 'member',
  /** Signature photo shown in the admin list, or ''. */
  photo: photoId ? photoPath(photoId) : '',
  addedAt: member.addedAt.toISOString(),
  lastLoginAt: member.lastLoginAt?.toISOString() ?? '',
  lastSeenAt: member.lastSeenAt?.toISOString() ?? '',
  hasPassword: !!member.passwordHash,
  locked: isLocked(member),
})
export type MemberSummary = ReturnType<typeof memberSummary>

/** All members for the admin list, each with their signature photo, in two queries. */
export async function memberSummaries(): Promise<MemberSummary[]> {
  const { photos } = await collections()
  const [members, photoList] = await Promise.all([
    listMembers(),
    photos.find({}, { projection: { _id: 1, email: 1 }, sort: { createdAt: 1 } }).toArray(),
  ])
  // Sorted oldest first, so the newest photo of an address wins, as in photoIdOf.
  const photoIds = new Map(photoList.map(({ _id, email }) => [email, _id]))
  return members.map((member) => memberSummary(member, photoIds.get(member.email)))
}

/** What the team tab needs of every member, each with their photo. The address only serves displayName on the server. */
export async function memberDirectory() {
  const { members, photos } = await collections()
  const [list, photoList] = await Promise.all([
    members.find({}, { projection: { email: 1, firstName: 1, lastName: 1, signature: 1, team: 1, position: 1 } }).toArray(),
    photos.find({}, { projection: { _id: 1, email: 1 }, sort: { createdAt: 1 } }).toArray(),
  ])
  // Sorted oldest first, so the newest photo of an address wins, as in photoIdOf.
  const photoIds = new Map(photoList.map(({ _id, email }) => [email, _id]))
  return list.map((member) => {
    const photoId = photoIds.get(member.email)
    return { ...member, team: member.team ?? '', position: member.position ?? 'member', photo: photoId ? photoPath(photoId) : '' }
  })
}

/** Adds a member; false when the address is already on the list. */
export async function addMember(email: string, role: MemberRole): Promise<boolean> {
  const { members } = await collections()
  const { upsertedCount } = await members.updateOne(
    { email },
    { $setOnInsert: { email, role, addedAt: new Date() } },
    { upsert: true },
  )
  return upsertedCount === 1
}

/**
 * Adds `email` as admin when it is on INITIAL_ADMIN_HASHES and the area has no admin yet; does nothing otherwise.
 * Two listed people asking at the same moment can both become admin, which the list allows anyway.
 */
export async function ensureInitialAdmin(email: string): Promise<void> {
  if (!isListedAddress(email, INITIAL_ADMIN_HASHES)) return
  const { members } = await collections()
  if (await members.findOne({ role: 'admin' }, { projection: { _id: 1 } })) return
  if (await addMember(email, 'admin')) {
    await logAdminAction({ actor: 'initial-admins', action: 'add', email, role: 'admin' })
  }
}

/**
 * Removes a member together with their sessions, connections, open codes and signature photo, so access ends at once,
 * and with their private tasks and digest data. Their named website feedback loses the name and stays like an
 * anonymous entry until it expires. Projects drop them as lead and as assignee of their tasks, so no card names someone
 * who left; `createdBy`, `doneBy` and the activity log keep the id as history. scripts/members.mjs does the same.
 */
export async function removeMember(email: string): Promise<boolean> {
  const {
    members,
    sessions,
    codes,
    photos,
    privateTasks,
    taskTrash,
    taskNotifications,
    taskDigests,
    connections,
    feeds,
    feedback,
    taskProjects,
  } = await collections()
  const member = await members.findOneAndDelete({ email })
  const memberId = member?._id.toHexString()
  await Promise.all([
    sessions.deleteMany({ email }),
    codes.deleteMany({ email }),
    photos.deleteMany({ email }),
    ...(memberId
      ? [
          privateTasks.deleteMany({ memberId }),
          taskTrash.deleteMany({ deletedBy: memberId }),
          taskNotifications.deleteMany({ memberId }),
          taskDigests.deleteMany({ memberId }),
          feedback.updateMany({ memberId }, { $unset: { memberId: '' } }),
          // updatedAt makes open task pages fetch the change with their next check. Two writes, because MongoDB refuses
          // the array filter on a project without `tasks`, which would stop the lead's removal too.
          taskProjects.updateMany({ leads: memberId }, { $pull: { leads: memberId }, $set: { updatedAt: new Date() } }),
          taskProjects.updateMany(
            { 'tasks.assignees': memberId },
            { $pull: { 'tasks.$[assigned].assignees': memberId }, $set: { updatedAt: new Date() } },
            { arrayFilters: [{ 'assigned.assignees': memberId }] },
          ),
        ]
      : []),
    connections.deleteMany({ email }),
    feeds.deleteOne({ _id: email }),
  ])
  return !!member
}

/**
 * A member became an alumnus: the login stays, but only for the Netzwerk (middleware.ts), so everything that ties them
 * to the current work goes, as on removal: they leave the leads and assignees of projects, their private tasks, undo
 * entries, pending digests, app connections and calendar link are deleted. Name, photo and profile stay.
 */
export async function retireToAlumni(email: string): Promise<string | null> {
  const { members, privateTasks, taskTrash, taskNotifications, taskDigests, connections, feeds, taskProjects } = await collections()
  const member = await members.findOneAndUpdate({ email }, { $set: { position: 'alumni' } }, { projection: { _id: 1 } })
  if (!member) return null
  const memberId = member._id.toHexString()
  const now = new Date()
  await Promise.all([
    privateTasks.deleteMany({ memberId }),
    taskTrash.deleteMany({ deletedBy: memberId }),
    taskNotifications.deleteMany({ memberId }),
    taskDigests.deleteMany({ memberId }),
    taskProjects.updateMany({ leads: memberId }, { $pull: { leads: memberId }, $set: { updatedAt: now } }),
    taskProjects.updateMany(
      { 'tasks.assignees': memberId },
      { $pull: { 'tasks.$[assigned].assignees': memberId }, $set: { updatedAt: now } },
      { arrayFilters: [{ 'assigned.assignees': memberId }] },
    ),
    connections.deleteMany({ email }),
    feeds.deleteOne({ _id: email }),
  ])
  return memberId
}

/**
 * Stores `image` as the member's signature photo and returns its id. Every upload gets a new id and the previous photo
 * is deleted, so a photo URL never changes its content and stops working once replaced.
 */
export async function savePhoto(email: string, image: Buffer): Promise<string> {
  const { photos } = await collections()
  const id = newToken()
  const earlier = await photos.find({ email }, { projection: { formerIds: 1 } }).toArray()
  await photos.insertOne({ _id: id, email, image: new Binary(image), createdAt: new Date(), formerIds: formerPhotoIds(earlier) })
  await photos.deleteMany({ email, _id: { $ne: id } })
  return id
}

export async function findPhoto(id: string): Promise<Buffer | null> {
  const { photos } = await collections()
  const photo = await photos.findOne({ $or: [{ _id: id }, { formerIds: id }] })
  return photo && Buffer.from(photo.image.buffer)
}

export async function photoIdOf(email: string): Promise<string | null> {
  const { photos } = await collections()
  const photo = await photos.findOne({ email }, { projection: { _id: 1 }, sort: { createdAt: -1 } })
  return photo?._id ?? null
}

export async function deletePhotos(email: string): Promise<void> {
  const { photos } = await collections()
  await photos.deleteMany({ email })
}

export async function saveName(email: string, firstName: string, lastName: string): Promise<void> {
  const { members } = await collections()
  await members.updateOne({ email }, { $set: { firstName, lastName } })
}

/** Sets the member's team; '' takes them out of their team. Board members belong to a team too (decided 2026-12-19). */
export async function saveTeam(email: string, team: TeamChoice): Promise<void> {
  const { members } = await collections()
  await members.updateOne({ email }, team ? { $set: { team } } : { $unset: { team: '' } })
}

/** Sets the position; the team stays, also when someone joins the board (decided 2026-12-19). */
export async function savePosition(email: string, position: MemberPosition): Promise<void> {
  const { members } = await collections()
  await members.updateOne({ email }, { $set: { position } })
}

export async function saveWelcomeStep(email: string, step: WelcomeStep, done: boolean): Promise<void> {
  const { members } = await collections()
  const result = await members.updateOne({ email }, done ? { $addToSet: { completedSteps: step } } : { $pull: { completedSteps: step } })
  if (!result.matchedCount) throw new Error('Member no longer exists')
}

/** Stores when an onboarding mark first happened; a later call keeps that first time. */
export async function saveOnboardingMark(email: string, mark: OnboardingMark): Promise<void> {
  const { members } = await collections()
  await members.updateOne({ email }, { $min: { [`onboarding.${MARK_FIELDS[mark]}`]: new Date() } })
}

export async function saveSignature(email: string, signature: SavedSignature): Promise<void> {
  const { members } = await collections()
  await members.updateOne({ email }, { $set: { signature } })
}

/**
 * Changes the role; a former admin's saved signature and error report switch go, because only admins send invitations
 * and get the report.
 */
export async function setRole(email: string, role: MemberRole): Promise<boolean> {
  const { members } = await collections()
  const update =
    role === 'admin' ? { $set: { role } } : { $set: { role }, $unset: { signature: '' as const, errorMails: '' as const } }
  const { matchedCount } = await members.updateOne({ email }, update)
  return matchedCount === 1
}

/** The admin's own switch for the daily error report; false when `email` is no admin. */
export async function saveErrorMails(email: string, enabled: boolean): Promise<boolean> {
  const { members } = await collections()
  const { matchedCount } = await members.updateOne({ email, role: 'admin' }, { $set: { errorMails: enabled } })
  return matchedCount === 1
}

/** Addresses of the admins who switched the error report on. */
export async function errorMailRecipients(): Promise<string[]> {
  const { members } = await collections()
  const admins = await members.find({ role: 'admin', errorMails: true }, { projection: { _id: 0, email: 1 } }).toArray()
  return admins.map((admin) => admin.email)
}

export async function logAdminAction(entry: Omit<AuditEntry, 'at'>): Promise<void> {
  const { audit } = await collections()
  await audit.insertOne({ at: new Date(), ...entry })
}

let key: Buffer | null = null
const secretKey = () => (key ??= codeKey(process.env.ENCRYPTION_SECRET!))

let pepper: Buffer | null = null
/** Pepper for hashPassword and verifyPassword (memberAuth.ts). */
export const passwordPepper = () => (pepper ??= passwordKey(process.env.ENCRYPTION_SECRET!))

/** Codes sent since `since`. Lets /api/members/code answer every address alike while the global limit is reached. */
export async function countCodes(since: Date): Promise<number> {
  const { codes } = await collections()
  return codes.countDocuments({ createdAt: { $gte: since } })
}

export type CodeReservation = { id: string; code: string } | 'limited'

/**
 * Stores a new code for `email` and returns it for the mail, or 'limited' when a rate limit forbids another one.
 * The insert is the reservation: the unique _id fails a second request in the same minute, and the hourly limits
 * are counted after the insert, so the k-th parallel request sees at least k codes and cannot slip under them.
 * Older codes of the address stop working.
 */
export async function createCode(email: string, maxPerHour: number, maxPerAddressPerHour: number): Promise<CodeReservation> {
  const { codes } = await collections()
  const code = newCode()
  const now = new Date()
  const id = `${email}:${Math.floor(now.getTime() / 60_000)}`
  try {
    await codes.insertOne({
      _id: id,
      email,
      codeHash: hashCode(code, email, secretKey()),
      createdAt: now,
      expiresAt: new Date(now.getTime() + CODE_TTL_SECONDS * 1000),
      attempts: 0,
    })
  } catch (err) {
    if ((err as { code?: number }).code === 11000) return 'limited'
    throw err
  }
  const hourAgo = new Date(now.getTime() - 3600 * 1000)
  if (
    (await codes.countDocuments({ createdAt: { $gte: hourAgo } })) > maxPerHour ||
    (await codes.countDocuments({ email, createdAt: { $gte: hourAgo } })) > maxPerAddressPerHour
  ) {
    await deleteCode(id)
    return 'limited'
  }
  // Spent codes stay for the rate limit, but only the newest one may be entered.
  await codes.updateMany({ email, _id: { $ne: id }, expiresAt: { $gt: now } }, { $set: { expiresAt: now } })
  return { id, code }
}

/** Withdraws a code that was refused or whose mail could not be sent, so it holds back neither a retry nor a limit. */
export async function deleteCode(id: string): Promise<void> {
  const { codes } = await collections()
  await codes.deleteOne({ _id: id })
}

/**
 * Checks a code for `email` and uses it up when it matches. Every entry first takes one of the code's
 * CODE_MAX_ATTEMPTS atomically, so parallel requests cannot try more than that. The TTL monitor runs only once a
 * minute and keeps codes for the rate limit anyway, hence the explicit expiry check.
 */
export async function redeemCode(email: string, code: string): Promise<boolean> {
  const { codes } = await collections()
  const entry = await codes.findOneAndUpdate(
    { email, expiresAt: { $gt: new Date() }, attempts: { $lt: CODE_MAX_ATTEMPTS } },
    { $inc: { attempts: 1 } },
    { sort: { createdAt: -1 }, returnDocument: 'after' },
  )
  if (!entry || !sameDigest(entry.codeHash, hashCode(code, email, secretKey()))) return false
  await codes.updateMany({ email, expiresAt: { $gt: new Date() } }, { $set: { expiresAt: new Date() } })
  return !!(await findMember(email))
}

/**
 * Stores a new password hash, lifts a lock and ends every session, connection and calendar link, so whatever someone
 * took or set up with the old password dies with it.
 */
export async function setPassword(email: string, passwordHash: string): Promise<void> {
  const { members, sessions, connections, feeds } = await collections()
  await members.updateOne(
    { email },
    { $set: { passwordHash, passwordSetAt: new Date() }, $unset: { failedLogins: '', lockedUntil: '' } },
  )
  await Promise.all([sessions.deleteMany({ email }), connections.deleteMany({ email }), feeds.deleteOne({ _id: email })])
}

export const isLocked = (member: Member): boolean => !!member.lockedUntil && member.lockedUntil > new Date()

/**
 * Takes one login attempt for `email` before the password is checked and returns the member, or null when the
 * address has no password or is locked. The counter goes up atomically, so parallel requests cannot run more than
 * LOGIN_MAX_FAILURES checks; a correct password resets it (recordLogin), a wrong one keeps it.
 */
export async function reserveLoginAttempt(email: string): Promise<Member | null> {
  const { members } = await collections()
  const now = new Date()
  const member = await members.findOneAndUpdate(
    { email, passwordHash: { $exists: true }, $or: [{ lockedUntil: { $exists: false } }, { lockedUntil: { $lte: now } }] },
    { $inc: { failedLogins: 1 } },
    { returnDocument: 'after' },
  )
  if (member && (member.failedLogins ?? 0) >= LOGIN_MAX_FAILURES) await lock(email)
  if (member && (member.failedLogins ?? 0) > LOGIN_MAX_FAILURES) return null
  return member && withRole(member)
}

/** Locks the account for LOGIN_LOCK_SECONDS. The attempt that reaches the limit still gets its check. */
async function lock(email: string): Promise<void> {
  const { members } = await collections()
  await members.updateOne(
    { email },
    { $set: { lockedUntil: new Date(Date.now() + LOGIN_LOCK_SECONDS * 1000) }, $unset: { failedLogins: '' } },
  )
}

/** After a correct password: resets the failure counter and notes the time for the admin list. */
export async function recordLogin(email: string): Promise<void> {
  const { members } = await collections()
  const now = new Date()
  await members.updateOne(
    { email },
    { $set: { lastLoginAt: now, lastSeenAt: now }, $unset: { failedLogins: '', lockedUntil: '' } },
  )
}

/** Notes that the member used the members area now; the middleware calls it when activityStale says so. */
export async function recordActivity(id: string): Promise<void> {
  const { members } = await collections()
  await members.updateOne({ _id: new ObjectId(id) }, { $set: { lastSeenAt: new Date() } })
}

/**
 * Takes one login attempt for a client address before the password is checked. Returns the attempt's id, or null when
 * the address already failed LOGIN_MAX_FAILURES_PER_CLIENT times within LOGIN_LOCK_SECONDS. Counting after the insert
 * keeps parallel requests from slipping under the limit; a successful login gives its attempt back.
 */
export async function reserveClientAttempt(address: string): Promise<ObjectId | null> {
  const { clients } = await collections()
  const clientHash = hashClientAddress(address, secretKey())
  const now = new Date()
  const { insertedId } = await clients.insertOne({ clientHash, at: now })
  const since = new Date(now.getTime() - LOGIN_LOCK_SECONDS * 1000)
  return (await clients.countDocuments({ clientHash, at: { $gte: since } })) > LOGIN_MAX_FAILURES_PER_CLIENT ? null : insertedId
}

export async function releaseClientAttempt(id: ObjectId): Promise<void> {
  const { clients } = await collections()
  await clients.deleteOne({ _id: id })
}

/** Starts a session for `email` and returns the token for the cookie. */
export async function createSession(email: string): Promise<string> {
  const { sessions } = await collections()
  const token = newToken()
  await sessions.insertOne({
    tokenHash: hashToken(token),
    email,
    expiresAt: new Date(Date.now() + SESSION_TTL_SECONDS * 1000),
  })
  return token
}

/** What every members area page knows of the signed-in member, from the one query of findSession. */
export interface SessionMember extends Pick<Member, 'email' | 'firstName' | 'lastName' | 'team' | 'signature' | 'completedSteps'> {
  /** Hex id of the `members` document. */
  id: string
  role: MemberRole
  position: MemberPosition
  photoId: string | null
  /** mayConnect, read with the session so the header and the middleware need no query of their own. */
  mayConnect: boolean
  /** The admin's own switch for the error report; false for everyone else. */
  errorMails: boolean
  /** Marks, calendar link and connected apps for the onboarding card, menu badge, dialog and search hint. */
  onboarding: OnboardingState
  /** For the middleware, which refreshes it through recordActivity. */
  lastSeenAt?: Date
}

/**
 * The member behind a session token, or null when the session is unknown, expired, or its member was removed.
 * Role and position are read fresh on every request, so a change applies at once. One aggregation also brings the
 * photo for the header, the `connections` switch and, for the onboarding, whether the member has a calendar link and
 * which apps are connected, because every sequential query costs a round trip on every page.
 */
export async function findSession(token: string): Promise<SessionMember | null> {
  const { sessions } = await collections()
  const [session] = await sessions
    .aggregate<{
      member: (Member & { _id: ObjectId })[]
      photo: { _id: string }[]
      connections: { enabled: boolean }[]
      calendar: boolean
      apps: string[]
    }>([
      { $match: { tokenHash: hashToken(token), expiresAt: { $gt: new Date() } } },
      { $limit: 1 },
      { $lookup: { from: 'members', localField: 'email', foreignField: 'email', as: 'member' } },
      {
        $lookup: {
          from: 'member_photos',
          let: { email: '$email' },
          pipeline: [
            { $match: { $expr: { $eq: ['$email', '$$email'] } } },
            { $sort: { createdAt: -1 } },
            { $limit: 1 },
            { $project: { _id: 1 } },
          ],
          as: 'photo',
        },
      },
      {
        $lookup: {
          from: 'settings',
          pipeline: [{ $match: { _id: 'connections' } }, { $project: { _id: 0, enabled: 1 } }],
          as: 'connections',
        },
      },
      // Both by index: the feed's _id is the address, connections have an index on email (connectionsStore.ts).
      { $lookup: { from: 'member_calendar_feeds', localField: 'email', foreignField: '_id', as: 'feed' } },
      { $lookup: { from: 'member_connections', localField: 'email', foreignField: 'email', as: 'connected' } },
      {
        $project: {
          photo: 1,
          connections: 1,
          // Only these two leave the database, never a token hash.
          calendar: { $gt: [{ $size: '$feed' }, 0] },
          apps: '$connected.app',
          member: {
            _id: 1,
            email: 1,
            role: 1,
            position: 1,
            firstName: 1,
            lastName: 1,
            team: 1,
            signature: 1,
            errorMails: 1,
            onboarding: 1,
            completedSteps: 1,
            lastSeenAt: 1,
          },
        },
      },
    ])
    .toArray()
  const member = session?.member[0]
  if (!member) return null
  // Alumni keep no connections: apps and the calendar feed show the initiative's tasks.
  const connects =
    member.position !== 'alumni' && mayConnect(member.email, session.connections[0]?.enabled ?? SETTING_DEFAULTS.connections)
  return {
    id: member._id.toHexString(),
    email: member.email,
    role: member.role ?? 'member',
    position: member.position ?? 'member',
    firstName: member.firstName,
    lastName: member.lastName,
    team: member.team,
    signature: member.signature,
    completedSteps: member.completedSteps,
    photoId: session.photo[0]?._id ?? null,
    mayConnect: connects,
    errorMails: member.role === 'admin' && member.errorMails === true,
    onboarding: {
      marks: onboardingMarks(member.onboarding),
      calendar: session.calendar,
      // The same app can be connected more than once, for example after adding the connector again.
      apps: [...new Set(session.apps)],
      mayConnect: connects,
    },
    lastSeenAt: member.lastSeenAt,
  }
}

export async function deleteSession(token: string): Promise<void> {
  const { sessions } = await collections()
  await sessions.deleteOne({ tokenHash: hashToken(token) })
}
