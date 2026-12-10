import { test } from 'node:test'
import assert from 'node:assert/strict'
import { birthdayOn, monthDayOf } from './birthdays.ts'

test('monthDayOf keeps month and day and drops the year', () => {
  assert.equal(monthDayOf('2001-03-24'), '03-24')
  assert.equal(monthDayOf('2000-02-29'), '02-29')
  assert.equal(monthDayOf(''), '')
  assert.equal(monthDayOf('24.03.2001'), '')
  assert.equal(monthDayOf('2001-13-01'), '')
})

test('a birthday falls on its day in every year', () => {
  assert.equal(birthdayOn('03-24', '2026-03-24'), true)
  assert.equal(birthdayOn('03-24', '2027-03-24'), true)
  assert.equal(birthdayOn('03-24', '2026-03-25'), false)
  assert.equal(birthdayOn('12-31', '2026-12-31'), true)
})

test('29 February counts on 28 February outside leap years', () => {
  assert.equal(birthdayOn('02-29', '2028-02-29'), true)
  assert.equal(birthdayOn('02-29', '2028-02-28'), false)
  assert.equal(birthdayOn('02-29', '2027-02-28'), true)
  assert.equal(birthdayOn('02-29', '2100-02-28'), true)
  assert.equal(birthdayOn('02-29', '2000-02-28'), false)
  assert.equal(birthdayOn('02-28', '2027-02-28'), true)
})
