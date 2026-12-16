import { test } from 'node:test'
import assert from 'node:assert/strict'
import { groupPortraits } from './teamPortraits.ts'

const files = { '../team/portrait-01.jpg': 'a', '../team/portrait-02.jpg': 'b', '../team/portrait-03.jpg': 'c' }
const order = ['board', 'ignite-relations', 'ignite-marketing']

test('groups portraits in team order and keeps the listed order inside a team', () => {
  const groups = groupPortraits(files, { 'ignite-relations': ['03', '01'], board: ['02'] }, order)
  assert.deepEqual(groups, [
    { id: 'board', portraits: [{ number: '02', file: 'b' }] },
    { id: 'ignite-relations', portraits: [{ number: '03', file: 'c' }, { number: '01', file: 'a' }] },
  ])
})

test('refuses a portrait without a team', () => {
  assert.throws(() => groupPortraits(files, { board: ['01', '02'] }, order), /without a team: 03/)
})

test('refuses a portrait in two teams', () => {
  assert.throws(() => groupPortraits(files, { 'ignite-relations': ['01', '02', '03'], 'ignite-marketing': ['01'] }, order), /01 is in two teams/)
  assert.throws(() => groupPortraits(files, { board: ['01', '01', '02', '03'] }, order), /01 is in two teams/)
})

test('shows a board portrait in one team as well, but not in two', () => {
  const groups = groupPortraits(files, { board: ['01'], 'ignite-relations': ['01', '02', '03'] }, order)
  assert.deepEqual(groups, [
    { id: 'board', portraits: [{ number: '01', file: 'a' }] },
    { id: 'ignite-relations', portraits: [{ number: '01', file: 'a' }, { number: '02', file: 'b' }, { number: '03', file: 'c' }] },
  ])
  const twice = { board: ['01'], 'ignite-relations': ['01', '02', '03'], 'ignite-marketing': ['01'] }
  assert.throws(() => groupPortraits(files, twice, order), /01 is in two teams/)
})

test('refuses a number without a file and an unknown team', () => {
  assert.throws(() => groupPortraits(files, { board: ['01', '02', '03', '04'] }, order), /No file for portrait 04/)
  assert.throws(() => groupPortraits(files, { podcast: ['01', '02', '03'] }, order), /Unknown team/)
})
