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
const concurrency = 5
const out = new Array(ranges.length); let cursor = 0, ok = 0, empty=0, errs=0
async function worker(){
  while(true){
    const i = cursor++; if(i>=ranges.length) return
    const r = ranges[i]
    try {
      const qs = await structureChunk(fetch, settings.apiKey, r.text, { model: settings.model })
      out[i] = qs.length ? qs.map(q => ({ title: r.title, q: (q.question||'').slice(0,40), req:(q.requirements||[]).length, mats:(q.materials||[]).map(m=>m.label+':'+(m.text||'').length), chars: q.charLimit, cap: capacityOf(q.charLimit), mode:'ai' })) : 'empty'
      if (qs.length) ok++; else empty++
    } catch(e){ errs++; out[i] = 'ERR '+String(e.message).slice(0,50) }
  }
}
await Promise.all(Array.from({length:concurrency}, worker))
console.log('题库:', path.basename(file), '| 题数', ranges.length, '| AI 成功', ok, '| 空', empty, '| 错', errs, '| 耗时', Math.round((Date.now()-t0)/1000)+'s')
out.forEach((o,i)=>{
  if (Array.isArray(o)) o.forEach(q => console.log(`  ${String(i+1).padStart(2)} ${q.title} | ${q.req}条要求 | ${q.mats.join(',')} | 字数${q.chars}→${q.cap}格`))
  else console.log(`  ${String(i+1).padStart(2)} ${ranges[i].title} | ${o}`)
})
