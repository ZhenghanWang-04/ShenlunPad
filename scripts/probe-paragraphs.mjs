import fs from 'node:fs'
import path from 'node:path'
import { extractPages, parseToc, locateEntries, sliceRanges, structureChunk } from '../electron/importer.mjs'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
const file = process.argv[2]
const settings = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'shenlun-pad', 'settings.json'), 'utf8'))
const pages = await extractPages(pdfjs, file, fs)
const { tocPages, entries } = parseToc(pages)
const located = locateEntries(pages, entries, tocPages)
const ranges = sliceRanges(pages, located)
const picks = [0, 3, 11, 17, 21]
const res = await Promise.all(picks.map(i => structureChunk(fetch, settings.apiKey, ranges[i].text, { model: settings.model }).catch(e => 'ERR ' + e.message)))
res.forEach((qs, k) => {
  const r = ranges[picks[k]]
  if (!Array.isArray(qs)) return console.log(r.title, qs)
  if (!qs.length) return console.log(r.title, '-> EMPTY')
  for (const q of qs) {
    for (const m of q.materials || []) {
      const paras = String(m.text || '').split('\n').filter(s => s.trim())
      console.log(`${r.title} | ${m.label} | 段落数=${paras.length} | 行长=${paras.map(p => p.length).join(',')}`)
      console.log('   首段:', paras[0].slice(0, 46))
      console.log('   次段:', (paras[1] || '(无)').slice(0, 46))
    }
  }
})
