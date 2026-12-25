import { readFileSync } from 'node:fs'
import path from 'node:path'
import pg from 'pg'
import { createApp } from './app.ts'
import { payfastFromEnv } from './payfast.ts'
import { saveMissingResults } from './stats.ts'

const url = process.env.DATABASE_URL
if (!url) throw new Error('DATABASE_URL is not set')

const payfast = payfastFromEnv(process.env)

const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url)
const db = new pg.Pool({
  connectionString: url,
  max: 8,
  // Supabase signs with its own authority, so check the server against that.
  ssl: local ? undefined : { ca: readFileSync(path.join(import.meta.dirname, '../db/supabase-ca.crt'), 'utf8') },
})
db.on('error', (err) => console.error('database connection lost', err.message))

await saveMissingResults(db).catch((err) => console.error('could not save old results', err))

const { app, closeStreams } = createApp(db, path.join(import.meta.dirname, '../client/dist'), payfast)
const port = Number(process.env.PORT ?? 3000)
const server = app.listen(port, () =>
  console.log(`Battle Darts on port ${port}, ${payfast ? `charging with ${payfast.origin}` : 'charging nobody'}`),
)

process.on('SIGTERM', () => {
  server.close(() => void db.end())
  closeStreams()
})
