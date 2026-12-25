import fs from 'node:fs'
import path from 'node:path'
import { extractPages, parseToc, locateEntries, sliceRanges, structureChunk } from '../electron/importer.mjs'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'

const file = process.argv[2]
const idx = Number(process.argv[3] || 0)
const settings = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'shenlun-pad', 'settings.json'), 'utf8'))
const apiKey = settings.apiKey
const pages = await extractPages(pdfjs, file, fs)
const { tocPages, entries } = parseToc(pages)
const located = locateEntries(pages, entries, tocPages)
const ranges = sliceRanges(pages, located)
const r = ranges[idx]
console.log('target:', r.title, '| page', r.startPage, '-', r.endPage, '| text len', r.text.length)
const t0 = Date.now()
const qs = await structureChunk(fetch, apiKey, r.text, { model: settings.model })
console.log('took', Date.now() - t0, 'ms, got', qs.length, 'questions')
for (const q of qs) {
  console.log(JSON.stringify({ title: q.title, question: q.question?.slice(0, 60), req: q.requirements, materials: (q.materials||[]).map(m => ({ label: m.label, len: (m.text||'').length, head: (m.text||'').slice(0, 30) })), chars: q.charLimit }, null, 0))
}
