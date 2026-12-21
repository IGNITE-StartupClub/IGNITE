import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clubCalendarTools, clubEvent, parseClubEvent, type ClubCalendarStore, type ClubEventFields } from './clubCalendarTools.ts'
import { seriesDates, type EventSeries } from './eventSeries.ts'
import { ToolError } from './mcp.ts'
import { withOwnEvents } from './ownEvents.ts'
import { berlinDay } from './tasks.ts'

const series: EventSeries = { id: 'weekly', title: 'Weekly', firstDay: '2026-11-10', time: '16:00', minutes: 60, location: 'C.40.254' }
const NOW = Date.parse('2026-12-21T12:00:00Z')
const party = { title: 'Weihnachtsfeier', day: '2026-12-23', time: '19:00' }

function setup(mayWrite = true) {
  const cancelled = new Set<string>()
  const added = new Map<string, ClubEventFields>()
  const store: ClubCalendarStore = {
    calendar: async () => {
      const club = [...added].map(([id, fields]) => clubEvent(id, fields))
      return { events: withOwnEvents([...club, ...seriesDates(series, berlinDay(NOW), club, [...cancelled])], []), complete: true }
    },
    cancelled: async () => [...cancelled].sort(),
    setWeeklys: async (days, takesPlace) => days.forEach((day) => (takesPlace ? cancelled.delete(day) : cancelled.add(day))),
    addEvent: async (fields) => {
      const id = `club-${added.size + 1}`
      added.set(id, fields)
      return id
    },
    removeEvent: async (id) => {
      const title = added.get(id)?.title ?? null
      added.delete(id)
      return title
    },
  }
  const tools = clubCalendarTools(series, mayWrite, store, () => NOW)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the answers are plain JSON
  const run = (name: string, args: Record<string, unknown> = {}): Promise<any> => tools.find((tool) => tool.name === name)!.run(args) as Promise<any>
  const titles = async () => (await run('club_calendar')).entries.map((entry: { title: string; start: string }) => `${entry.start.slice(0, 10)} ${entry.title}`)
  return { tools, run, titles }
}

test('members without writing rights only read the calendar', () => {
  assert.deepEqual(setup(false).tools.map(({ name }) => name), ['club_calendar'])
})

test('a cancelled Weekly leaves the calendar and comes back', async () => {
  const { run, titles } = setup()
  await run('set_weekly', { days: ['2026-12-29', '2026-12-22', '2026-12-29'], takes_place: false })
  assert.equal((await titles())[0], '2027-01-05 Weekly')
  assert.deepEqual((await run('club_calendar')).cancelled_weeklys, ['2026-12-22', '2026-12-29'])
  await run('set_weekly', { days: ['2026-12-22'], takes_place: true })
  assert.equal((await titles())[0], '2026-12-22 Weekly')
})

test('set_weekly refuses every day without a coming Weekly and changes nothing then', async () => {
  const { run } = setup()
  for (const day of ['2026-12-23', '2026-12-15', '2030-01-01', 'Dienstag', 5]) {
    await assert.rejects(run('set_weekly', { days: ['2026-12-22', day], takes_place: false }), ToolError)
  }
  await assert.rejects(run('set_weekly', { days: ['2026-12-22'] }), ToolError)
  assert.deepEqual((await run('club_calendar')).cancelled_weeklys, [])
})

test('a club date shows with its id, is refused twice and can be removed', async () => {
  const { run, titles } = setup()
  const { event_id } = await run('add_calendar_event', party)
  const { entries } = await run('club_calendar')
  assert.deepEqual(entries[1], {
    title: 'Weihnachtsfeier',
    start: '2026-12-23T18:00:00.000Z',
    end: '2026-12-23T20:00:00.000Z',
    location: null,
    url: '',
    kind: 'club',
    event_id,
  })
  await assert.rejects(run('add_calendar_event', party), ToolError)
  assert.equal((await run('remove_calendar_event', { event_id })).removed, 'Weihnachtsfeier')
  assert.ok(!(await titles()).includes('2026-12-23 Weihnachtsfeier'))
  await assert.rejects(run('remove_calendar_event', { event_id }), ToolError)
})

test('a special Weekly takes the place of the usual one', async () => {
  const { run, titles } = setup()
  await run('add_calendar_event', { title: 'Weihnachts-Weekly', day: '2026-12-22', time: '18:00' })
  assert.deepEqual((await titles()).slice(0, 2), ['2026-12-22 Weihnachts-Weekly', '2026-12-29 Weekly'])
})

test('parseClubEvent names every problem at once', () => {
  const parsed = parseClubEvent({ day: '2026-12-20', time: '7 Uhr', end_time: '25:00', url: 'http://example.com' }, '2026-12-21')
  assert.ok('problems' in parsed)
  assert.equal(parsed.problems.length, 5)
})

test('an end before the start is on the next day', () => {
  const late = parseClubEvent({ ...party, time: '23:00' }, '2026-12-21')
  assert.ok(!('problems' in late))
  assert.equal(late.endTime, '01:00')
  assert.equal(clubEvent('club-1', late).endAt.toISOString(), '2026-12-24T00:00:00.000Z')
})
