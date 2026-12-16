/**
 * The startup weeks in the `startup_weeks` collection, `_id` the Monday. A draft sits beside the published events, so
 * preparing a correction never takes the week off the website. Entered through the MCP tools (startupWeekTools.ts).
 * The JSON files in src/content/startupWeek/ stay valid and are what shows when the database fails.
 */
import { randomUUID } from 'node:crypto'
import { getCollection } from 'astro:content'
import { logError } from './errorLog'
import { database } from './members'
import { mergeEditions, type Edition, type WeekEvent } from './startupWeek'
import type { StoredWeek } from './startupWeekTools'

/** At most ten minutes old: five fresh, five more while the edge fetches the page again. */
export const WEEK_CACHE = 'public, max-age=0, s-maxage=300, stale-while-revalidate=300'

interface WeekDoc {
  _id: string
  published?: WeekEvent[]
  publishedAt?: Date
  publishedBy?: string
  draft?: WeekEvent[]
  /** New with every save, so publishing takes exactly the draft someone looked at. */
  draftVersion?: string
  updatedAt: Date
  updatedBy: string
}

const weeks = async () => (await database()).collection<WeekDoc>('startup_weeks')

const fileEditions = async (): Promise<Edition<WeekEvent>[]> =>
  (await getCollection('startupWeek')).map((entry) => entry.data)

const publishedWeeks = async (): Promise<Edition<WeekEvent>[]> => {
  const docs = await (await weeks()).find({ published: { $exists: true } }, { projection: { published: 1 } }).toArray()
  return docs.map((doc) => ({ start: doc._id, events: doc.published ?? [] }))
}

/** The driver waits 30 seconds for an unreachable database, far too long for a public page. */
const DATABASE_WAIT_MS = 3_000

function withinWait<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`No answer within ${DATABASE_WAIT_MS} ms`)), DATABASE_WAIT_MS)
  })
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer))
}

/** The published weeks for the public pages. `complete` is false when the database failed and only the files came. */
export async function loadStartupWeeks(): Promise<{ editions: Edition<WeekEvent>[]; complete: boolean }> {
  const files = await fileEditions()
  try {
    return { editions: mergeEditions(files, await withinWait(publishedWeeks())), complete: true }
  } catch (err) {
    // Not awaited: storing the entry would wait for the same database. The runtime log gets it at once.
    void logError('Startup weeks failed', err)
    return { editions: files, complete: false }
  }
}

/** Every week with its draft, newest first, for the MCP tools. */
export async function storedWeeks(): Promise<StoredWeek[]> {
  const [files, docs] = await Promise.all([fileEditions(), (await weeks()).find().toArray()])
  const found = new Map<string, StoredWeek>(
    files.map(({ start, events }) => [start, { start, published: events, draft: null }]),
  )
  for (const doc of docs) {
    found.set(doc._id, {
      start: doc._id,
      published: doc.published ?? found.get(doc._id)?.published ?? null,
      draft: doc.draft && doc.draftVersion ? { events: doc.draft, version: doc.draftVersion } : null,
    })
  }
  return [...found.values()].sort((a, b) => b.start.localeCompare(a.start))
}

/** Replaces the draft of a week and returns its version. */
export async function saveDraft(start: string, events: WeekEvent[], memberId: string): Promise<string> {
  const draftVersion = randomUUID()
  await (await weeks()).updateOne(
    { _id: start },
    { $set: { draft: events, draftVersion, updatedAt: new Date(), updatedBy: memberId } },
    { upsert: true },
  )
  return draftVersion
}

/** Puts the draft on the website; false when it is gone or someone saved another one since. */
export async function publishDraft(start: string, version: string, memberId: string): Promise<boolean> {
  const now = new Date()
  const { matchedCount } = await (await weeks()).updateOne({ _id: start, draftVersion: version }, [
    { $set: { published: '$draft', publishedAt: now, publishedBy: memberId, updatedAt: now, updatedBy: memberId } },
    { $unset: ['draft', 'draftVersion'] },
  ])
  return matchedCount === 1
}
