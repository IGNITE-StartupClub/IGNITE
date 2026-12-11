import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { memberArea as de } from './staticContent.ts'
import { memberArea as en } from './staticContent.en.ts'

// A text passed to `fill()` that is missing in the copy throws in the browser and
// leaves the whole task island empty, so every such text must exist in both languages.
const dir = new URL('../components/forms/tasks/', import.meta.url)
const files = [...readdirSync(dir).map((name) => new URL(name, dir)), new URL('../TaskWorkspace.jsx', dir)]

function filledTexts(): string[] {
  const paths = new Set<string>()
  for (const file of files) {
    const source = readFileSync(file, 'utf8')
    for (const [, path] of source.matchAll(/\bfill\(copy((?:\.\w+){2,})\b(?!\s*[[(])/g)) paths.add(path.slice(1))
    // `const text = copy.<section>` followed by `fill(text.<key>`, the key belongs to one of these sections.
    const sections = [...source.matchAll(/const text = copy\.(\w+)\b/g)].map(([, section]) => section)
    for (const [, path] of source.matchAll(/\bfill\(text((?:\.\w+)+)\b(?!\s*[[(])/g)) {
      const key = path.slice(1)
      const section = sections.find((name) => typeof resolve(de.tasks.workspace, `${name}.${key}`) === 'string') ?? sections[0]
      paths.add(`${section}.${key}`)
    }
  }
  return [...paths]
}

function resolve(copy: object, path: string): unknown {
  return path.split('.').reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], copy)
}

test('every text the task islands fill exists in German and English', () => {
  const paths = filledTexts()
  assert.ok(paths.includes('taskBoard.overdue'))
  for (const [locale, copy] of [['de', de.tasks.workspace], ['en', en.tasks.workspace]] as const) {
    const missing = paths.filter((path) => typeof resolve(copy, path) !== 'string')
    assert.deepEqual(missing, [], `${locale} copy misses texts used with fill()`)
  }
})
