/**
 * The events of the tasks module: the same sources as the public /events page, the Luma calendar (luma.ts) plus
 * the hand-listed events of externalEvents.ts, with Luma cached for a few minutes, and on top what only members see: the
 * club dates and the Weekly (eventSeries.ts) without the days it is called off (clubCalendarStore.ts). No event is copied into the database except the snapshot a planning project
 * keeps of its event (tasksStore.syncEvents).
 */
import { getCopy } from '../data/copy'
import { weekly } from '../data/eventSeries'
import { cancelledWeeklys, loadClubEvents } from './clubCalendarStore'
import { seriesDates } from './eventSeries'
import type { Locale } from './i18n'
import { loadEvents } from './luma'
import { berlinDay, similarTitles } from './tasks'

export interface TaskEvent {
  id: string
  title: string
  startAt: Date
  endAt: Date
  location: string | null
  url: string
  coverUrl: string | null
  source: 'luma' | 'external' | 'series' | 'club'
}

/**
 * Upcoming and past events, soonest first. `complete` is false when Luma could not be reached, so the caller knows a
 * missing event may just be missing from this response.
 */
export async function loadTaskEvents(locale: Locale): Promise<{ events: TaskEvent[]; complete: boolean }> {
  const [future, past, clubEvents, cancelled] = await Promise.all([
    loadEvents(locale, 'future'),
    loadEvents(locale, 'past'),
    loadClubEvents(),
    cancelledWeeklys(),
  ])
  const luma = [...(future ?? []), ...(past ?? [])].map(
    (event): TaskEvent => ({
      id: event.id,
      title: event.name,
      startAt: event.startAt,
      endAt: event.endAt,
      location: event.location,
      url: event.url,
      coverUrl: event.coverUrl,
      source: 'luma',
    }),
  )
  const external = getCopy(locale).externalEvents.map(
    (event): TaskEvent => ({
      id: event.id,
      title: event.name,
      startAt: event.startAt,
      endAt: event.endAt,
      location: event.location,
      url: event.registerUrl,
      coverUrl: event.coverUrl,
      source: 'external',
    }),
  )
  const published = [...luma, ...external]
  // Once Luma lists a club date too, its entry has the real page, so the club date gives way.
  const club = clubEvents.filter(
    (event) =>
      !published.some(
        ({ title, startAt }) => berlinDay(startAt.getTime()) === berlinDay(event.startAt.getTime()) && similarTitles(title, event.title),
      ),
  )
  const listed = [...published, ...club]
  const byId = new Map([...listed, ...seriesDates(weekly, berlinDay(Date.now()), listed, cancelled)].map((event) => [event.id, event]))
  return {
    events: [...byId.values()].sort((a, b) => a.startAt.getTime() - b.startAt.getTime()),
    complete: future !== null && past !== null,
  }
}
