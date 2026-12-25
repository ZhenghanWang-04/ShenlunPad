import fs from 'node:fs'
import { extractPages, parseToc, locateEntries, sliceRanges, detectCharLimit } from '../electron/importer.mjs'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
const pages = await extractPages(pdfjs, process.argv[2], fs)
const { tocPages, entries } = parseToc(pages)
const located = locateEntries(pages, entries, tocPages)
const ranges = sliceRanges(pages, located)
ranges.forEach((r, i) => {
  const lines = r.text.split('\n').map(l => l.trim()).filter(Boolean)
  const head = lines.slice(0, 12)
  const hasYaoqiu = head.some(l => /^要求\s*[:：]?$/.test(l))
  const lim = detectCharLimit(head.join('\n'))
  console.log(i + 1, '|', r.title, '| 要求独占行:', hasYaoqiu, '| 字数:', lim, '| head3:', head.slice(0,3).map(x=>x.slice(0,22)).join(' / '))
})
