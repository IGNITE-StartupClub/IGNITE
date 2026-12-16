import assert from 'node:assert/strict'
import { test } from 'node:test'
import { handleMessage, ToolError } from './mcp.ts'
import type { WeekEvent } from './startupWeek.ts'
import { parseWeek, startupWeekTools, type StartupWeekStore, type StoredWeek } from './startupWeekTools.ts'

const event = (overrides: Partial<WeekEvent> = {}): WeekEvent => ({
  date: '2026-12-22',
  time: '19:00',
  host: 'Beispiel e. V.',
  url: 'https://example.com/event',
  de: { title: 'Treffen', text: 'Wir treffen uns.', place: 'Lüneburg' },
  en: { title: 'Meetup', text: 'We meet.', place: 'Lüneburg' },
  ...overrides,
})
const START = '2026-12-21'
const now = () => new Date('2026-12-16T12:00:00Z')

function memoryStore(weeks: StoredWeek[] = []) {
  let version = 0
  const store: StartupWeekStore = {
    weeks: async () => weeks,
    saveDraft: async (start, events) => {
      const week = weeks.find((item) => item.start === start) ?? { start, published: null, draft: null }
      if (!weeks.includes(week)) weeks.push(week)
      week.draft = { events, version: `v${++version}` }
      return week.draft.version
    },
    publish: async (start, wanted) => {
      const week = weeks.find((item) => item.start === start)
      if (!week?.draft || week.draft.version !== wanted) return false
      Object.assign(week, { published: week.draft.events, draft: null })
      return true
    },
  }
  const tools = startupWeekTools(store, now)
  return { weeks, run: (name: string, args: Record<string, unknown>) => tools.find((tool) => tool.name === name)!.run(args) }
}

test('a draft stays off the website until exactly that version is published', async () => {
  const { weeks, run } = memoryStore()
  const first = await run('save_startup_week', { start: START, events: [event()] })
  const second = await run('save_startup_week', { start: START, events: [event({ time: '20:00' })] })
  assert.equal(weeks[0].published, null)
  await assert.rejects(run('publish_startup_week', { start: START, draft_version: first.draft_version }), ToolError)
  assert.equal(weeks[0].published, null)
  const done = await run('publish_startup_week', { start: START, draft_version: second.draft_version })
  assert.equal(done.visible_from, '2026-12-20')
  assert.equal(weeks[0].published?.[0].time, '20:00')
  assert.equal(weeks[0].draft, null)
})

test('a correction leaves the published week in place', async () => {
  const { weeks, run } = memoryStore([{ start: START, published: [event()], draft: null }])
  await run('save_startup_week', { start: START, events: [event({ time: '18:00' })] })
  assert.equal(weeks[0].published?.[0].time, '19:00')
  const seen = await run('startup_week', { start: START })
  assert.match(String(seen.whatsapp_text), /18:00/)
})

test('weeks that are over cannot be saved', async () => {
  const { weeks, run } = memoryStore()
  await assert.rejects(run('save_startup_week', { start: '2026-12-07', events: [event({ date: '2026-12-08' })] }), ToolError)
  assert.equal(weeks.length, 0)
})

test('parseWeek names every problem at once', () => {
  const broken = { ...event(), date: '2026-12-29', time: '7 pm', url: 'javascript:alert(1)', en: undefined }
  const result = parseWeek('2026-12-22', [broken])
  assert.ok('problems' in result)
  const all = result.problems.join('\n')
  for (const part of ['no Monday', 'outside the week', 'time', 'https', 'en.title', 'en.text', 'en.place']) assert.ok(all.includes(part), part)
})

test('parseWeek refuses foreign link schemes, logins in links, empty and oversized lists', () => {
  for (const url of ['http://example.com', 'data:text/html,x', 'https://user:pw@example.com', 'example.com']) {
    assert.ok('problems' in parseWeek(START, [event({ url })]), url)
  }
  for (const events of [undefined, [], Array(21).fill(event()), [null]]) assert.ok('problems' in parseWeek(START, events))
})

test('parseWeek sorts, trims and drops unknown fields', () => {
  const result = parseWeek(START, [
    { ...event({ date: '2026-12-23' }), extra: 1 },
    event({ host: '  Verein\n Eins ', de: { title: 'A', text: 'B', place: 'C', note: ' ' } }),
  ])
  assert.ok('events' in result)
  assert.deepEqual(result.events.map(({ date }) => date), ['2026-12-22', '2026-12-23'])
  assert.equal(result.events[0].host, 'Verein Eins')
  assert.deepEqual(result.events[0].de, { title: 'A', text: 'B', place: 'C' })
  assert.ok(!('extra' in result.events[1]))
})

test('the tools answer through the MCP handler', async () => {
  const { run: _run, weeks } = memoryStore([{ start: START, published: [event()], draft: null }])
  const tools = startupWeekTools({ weeks: async () => weeks, saveDraft: async () => 'v', publish: async () => true }, now)
  const call = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'startup_week', arguments: {} } }
  const answer = (await handleMessage(call, tools)) as { result: { structuredContent: unknown } }
  assert.deepEqual(answer.result.structuredContent, {
    today: '2026-12-16',
    weeks: [{ start: START, published_events: 1, draft_events: 0 }],
  })
})
