import fs from 'node:fs'
import { extractPages, parseToc, locateEntries, sliceRanges } from '../electron/importer.mjs'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
const pages = await extractPages(pdfjs, process.argv[2], fs)
const { tocPages, entries } = parseToc(pages)
const located = locateEntries(pages, entries, tocPages)
const ranges = sliceRanges(pages, located)
// 看第 22 题（热点高分范文）附近页到底有什么、以及从哪开始变成范文/金句
for (const p of pages.slice(93, 100)) {
  const t = clean(p.text)
  console.log('=== page', p.index, 'len', t.length)
  console.log(t.slice(0, 500).replace(/\n/g, ' / '))
}
function clean(raw){ return raw.split('\n').map(l=>l.trim()).filter(l=>l && !/^\d{1,4}$/.test(l) && !/初心小助手/.test(l) && !/申论领跑营/.test(l)).join('\n') }
