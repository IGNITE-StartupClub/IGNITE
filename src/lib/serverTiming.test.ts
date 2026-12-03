import assert from 'node:assert/strict'
import test from 'node:test'
import { serverTimer } from './serverTiming.ts'

test('serverTimer records each part in the order it finished', async () => {
  let clock = 0
  const timing = serverTimer(() => clock)
  let finishSlow!: (value: string) => void
  const slow = timing.time('workspace', new Promise<string>((resolve) => (finishSlow = resolve)))
  const fast = timing.time('events', Promise.resolve(1))
  clock = 3.14
  assert.equal(await fast, 1)
  clock = 84
  finishSlow('state')
  assert.equal(await slow, 'state')
  assert.equal(timing.header(), 'events;dur=3.1, workspace;dur=84.0')
})

test('serverTimer records a failed part and passes the failure on', async () => {
  let clock = 10
  const timing = serverTimer(() => clock)
  const failing = timing.time('events', Promise.reject(new Error('Luma down')))
  clock = 15
  await assert.rejects(failing, /Luma down/)
  assert.equal(timing.header(), 'events;dur=5.0')
})

test('serverTimer without parts gives an empty header value', () => {
  assert.equal(serverTimer().header(), '')
})
