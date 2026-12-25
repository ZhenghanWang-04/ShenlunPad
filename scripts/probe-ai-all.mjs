import fs from 'node:fs'
import path from 'node:path'
import { extractPages, parseToc, locateEntries, sliceRanges, structureChunk, capacityOf } from '../electron/importer.mjs'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'

const file = process.argv[2]
const settings = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'shenlun-pad', 'settings.json'), 'utf8'))
const apiKey = settings.apiKey
const pages = await extractPages(pdfjs, file, fs)
const { tocPages, entries } = parseToc(pages)
const located = locateEntries(pages, entries, tocPages)
const ranges = sliceRanges(pages, located)
const t0 = Date.now()
let ok = 0, empty = 0, err = 0, multi = 0
const out = []
for (let i = 0; i < ranges.length; i++) {
  const r = ranges[i]
  try {
    const qs = await structureChunk(fetch, apiKey, r.text, { model: settings.model })
    if (!qs.length) { empty++; out.push({ i: i + 1, title: r.title, skipped: true + ' (AI 返回空)' }) }
    else {
      if (qs.length > 1) multi++
      for (const q of qs) {
        ok++
        out.push({ i: i + 1, src: r.title, title: q.title, q: (q.question || '').slice(0, 50), req: (q.requirements || []).length, mats: (q.materials || []).map(m => `${m.label}:${(m.text || '').length}`), chars: q.charLimit, cap: capacityOf(q.charLimit) })
      }
    }
  } catch (e) {
    err++
    out.push({ i: i + 1, title: r.title, error: String(e.message || e).slice(0, 80) })
  }
}
console.log('total ranges', ranges.length, '| ok', ok, '| empty', empty, '| err', err, '| multi', multi, '| took', Math.round((Date.now() - t0) / 1000) + 's')
for (const o of out) console.log(JSON.stringify(o))
fs.writeFileSync(path.join(process.env.TEMP || '/tmp', 'ai-all-' + path.basename(file) + '.json'), JSON.stringify(out, null, 2))
