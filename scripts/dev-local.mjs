/**
 * Runs the website with a local test database and test logins, without installing MongoDB:
 *
 *   npm run dev:local
 *
 * Starts a MongoDB through mongodb-memory-server from node_modules (the first start fetches the MongoDB program once
 * into its cache, like in the earlier dev:local), on the port of MONGODB_URI with its data in `.dev-db/data`, then runs
 * scripts/dev-setup.mjs (writes `.env` if missing, adds the three test accounts) and `astro dev`. Ctrl+C stops both.
 * Undo: delete `.dev-db/` and `.env`. mongodb-memory-server is not in package.json; when it is missing, this says so.
 */

import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { config } from 'dotenv'

const run = (args, options = {}) =>
  new Promise((done) => spawn(process.execPath, args, { stdio: 'inherit', ...options }).on('exit', (code) => done(code ?? 0)))

let MongoMemoryServer
try {
  ;({ MongoMemoryServer } = await import('mongodb-memory-server'))
} catch {
  console.error('mongodb-memory-server is missing in node_modules. Use npm run dev:setup with a MongoDB ZIP in .dev-db/ instead.')
  process.exit(1)
}

// dev-setup writes .env on its first run; read the port from it when it exists already.
config()
const port = Number(new URL(process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017').port || 27017)
const dbPath = resolve('.dev-db', 'data')
mkdirSync(dbPath, { recursive: true })

console.log('starting the local test database (the very first start fetches MongoDB once, that can take a minute) ...')
const server = await MongoMemoryServer.create({ instance: { port, ip: '127.0.0.1', dbPath, storageEngine: 'wiredTiger' } })

let stopping = false
const stop = async (code) => {
  if (stopping) return
  stopping = true
  await server.stop({ doCleanup: false }).catch(() => {})
  process.exit(code)
}

const setup = await run(['scripts/dev-setup.mjs', ...process.argv.slice(2)])
if (setup !== 0) await stop(setup)

const astro = spawn(process.execPath, [join('node_modules', 'astro', 'astro.js'), 'dev'], { stdio: 'inherit' })
astro.on('exit', (code) => stop(code ?? 0))
process.on('SIGINT', () => astro.kill('SIGINT'))
process.on('SIGTERM', () => astro.kill('SIGTERM'))
