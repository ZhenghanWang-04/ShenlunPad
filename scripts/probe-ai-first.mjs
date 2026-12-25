import fs from 'node:fs'
import path from 'node:path'
import { extractPages, parseToc, locateEntries, sliceRanges, structureChunk, capacityOf } from '../electron/importer.mjs'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
const file = process.argv[2]
const settings = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'shenlun-pad', 'settings.json'), 'utf8'))
const pages = await extractPages(pdfjs, file, fs)
const { tocPages, entries } = parseToc(pages)
const located = locateEntries(pages, entries, tocPages)
const ranges = sliceRanges(pages, located)
const t0 = Date.now(); let ok = 0, empty = 0, err = 0
for (let i = 0; i < ranges.length; i++) {
  const r = ranges[i]
  try {
    const qs = await structureChunk(fetch, settings.apiKey, r.text, { model: settings.model })
    if (!qs.length) { empty++; console.log(i+1, r.title, '-> EMPTY') }
    else { ok++; for (const q of qs) console.log(i+1, r.title, '->', q.title, '| req', (q.requirements||[]).length, '| mats', (q.materials||[]).length, '| chars', q.charLimit) }
  } catch (e) { err++; console.log(i+1, r.title, 'ERR', String(e.message).slice(0,80)) }
}
console.log('total', ranges.length, 'ok', ok, 'empty', empty, 'err', err, 'took', Math.round((Date.now()-t0)/1000)+'s')
