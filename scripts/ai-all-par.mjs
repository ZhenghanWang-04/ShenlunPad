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
const t0 = Date.now()
const out = new Array(ranges.length)
let cursor = 0, ok = 0
async function worker() {
  while (true) {
    const i = cursor++; if (i >= ranges.length) return
    const r = ranges[i]
    try {
      const qs = await structureChunk(fetch, settings.apiKey, r.text, { model: settings.model })
      out[i] = qs.length ? qs.map(q => ({ title: q.title, req: (q.requirements||[]).length, mats: (q.materials||[]).map(m=>m.label+':'+(m.text||'').length), chars: q.charLimit })) : { skipped: true }
      if (qs.length) ok++
    } catch (e) { out[i] = { error: String(e.message).slice(0,60) } }
  }
}
await Promise.all(Array.from({length:5}, worker))
console.log('ranges', ranges.length, '| 有题', ok, '| 用时', Math.round((Date.now()-t0)/1000)+'s')
out.forEach((o,i) => console.log(i+1, ranges[i].title, '->', JSON.stringify(o).slice(0,140)))
