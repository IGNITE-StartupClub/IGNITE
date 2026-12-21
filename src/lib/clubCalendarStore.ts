/**
 * What members change in the calendar through the MCP tools (clubCalendarTools.ts): Weeklys that do not take place
 * (`weekly_cancellations`, `_id` the day) and club dates that stand in no other calendar (`club_events`). Both are read
 * with every load of the calendar (taskEvents.ts), so a change shows with the next page load.
 */
import { randomUUID } from 'node:crypto'
import { clubEvent, type ClubEventFields } from './clubCalendarTools'
import { database } from './members'
import type { TaskEvent } from './taskEvents'

interface ClubEventDoc extends ClubEventFields {
  _id: string
  createdAt: Date
  createdBy: string
}

interface CancellationDoc {
  _id: string
  at: Date
  by: string
}

const clubEvents = async () => (await database()).collection<ClubEventDoc>('club_events')
const cancellations = async () => (await database()).collection<CancellationDoc>('weekly_cancellations')

export async function loadClubEvents(): Promise<TaskEvent[]> {
  const docs = await (await clubEvents()).find({}, { projection: { createdAt: 0, createdBy: 0 } }).toArray()
  return docs.map(({ _id, ...fields }) => clubEvent(_id, fields))
}

export async function cancelledWeeklys(): Promise<string[]> {
  const docs = await (await cancellations()).find({}, { projection: { _id: 1 } }).sort({ _id: 1 }).toArray()
  return docs.map(({ _id }) => _id)
}

/** Calls Weeklys off or, with `takesPlace`, puts them back. Repeating a call changes nothing. */
export async function setWeeklys(days: string[], takesPlace: boolean, memberId: string): Promise<void> {
  const collection = await cancellations()
  if (takesPlace) {
    await collection.deleteMany({ _id: { $in: days } })
    return
  }
  await collection.bulkWrite(
    days.map((day) => ({
      updateOne: { filter: { _id: day }, update: { $setOnInsert: { at: new Date(), by: memberId } }, upsert: true },
    })),
  )
}

export async function addClubEvent(fields: ClubEventFields, memberId: string): Promise<string> {
  const _id = `club-${randomUUID()}`
  await (await clubEvents()).insertOne({ _id, ...fields, createdAt: new Date(), createdBy: memberId })
  return _id
}

/** The title of the removed date, null when there is none under this id. */
export async function removeClubEvent(id: string): Promise<string | null> {
  const removed = await (await clubEvents()).findOneAndDelete({ _id: id })
  return removed?.title ?? null
}
