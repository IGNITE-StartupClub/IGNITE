import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { columnName, excelDay, xlsxFile, zip } from './xlsx.ts'

test('column names run A to Z, then AA', () => {
  assert.deepEqual([0, 25, 26, 27, 51, 52].map(columnName), ['A', 'Z', 'AA', 'AB', 'AZ', 'BA'])
})

test('days become Excel day numbers', () => {
  assert.equal(excelDay('1900-03-01'), 61)
  assert.equal(excelDay('2026-12-09'), 46365)
  assert.equal(excelDay('09.12.2026'), null)
})

test('the zip lists every file with its name', () => {
  const data = zip([
    { name: 'a.txt', data: new TextEncoder().encode('hallo') },
    { name: 'ordner/ü.txt', data: new Uint8Array() },
  ])
  const view = new DataView(data.buffer)
  assert.equal(view.getUint32(0, true), 0x04034b50)
  assert.equal(view.getUint32(data.length - 22, true), 0x06054b50)
  assert.equal(view.getUint16(data.length - 22 + 10, true), 2)
})

test('an xlsx file carries text as inline strings, escaped, and days as dates', () => {
  const file = xlsxFile('Personen', [
    ['Name', 'Geburtstag', 'Zahl'],
    ['=HYPERLINK("x") & <b>', { day: '2001-03-24' }, 3],
  ])
  const text = new TextDecoder().decode(file)
  assert.match(text, /<t xml:space="preserve">=HYPERLINK\(&quot;x&quot;\) &amp; &lt;b&gt;<\/t>/)
  assert.match(text, /<c r="B2" s="2"><v>36974<\/v><\/c>/)
  assert.match(text, /<c r="C2"><v>3<\/v><\/c>/)
  assert.match(text, /<autoFilter ref="A1:C2"\/>/)
  assert.match(text, /<sheet name="Personen"/)
})

test('unzip reads the archive back when it is installed', (t) => {
  try {
    execFileSync('unzip', ['-v'], { stdio: 'ignore' })
  } catch {
    return t.skip('unzip is not installed')
  }
  const dir = mkdtempSync(join(tmpdir(), 'xlsx-'))
  const path = join(dir, 'test.xlsx')
  writeFileSync(path, xlsxFile('Test', [['A'], ['B']]))
  const listing = execFileSync('unzip', ['-t', path]).toString()
  assert.match(listing, /No errors detected/)
})
