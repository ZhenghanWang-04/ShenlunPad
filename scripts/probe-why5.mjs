import fs from 'node:fs'
import { extractPages, parseToc, locateEntries, sliceRanges } from '../electron/importer.mjs'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
const pages = await extractPages(pdfjs, process.argv[2], fs)
const { tocPages, entries } = parseToc(pages)
const located = locateEntries(pages, entries, tocPages)
const ranges = sliceRanges(pages, located)
// 看 locateEntries 用了哪些页：第 23 题对应 PDF 哪些页，页眉/正文
const r = ranges[22]
console.log('23 pages:', r.startPage, '-', r.endPage)
for (const p of pages.slice(r.startPage-1, r.endPage).map(x => typeof x === "string" ? x : (x.text || ""))) {
  const lines = p.split('\n').filter(Boolean)
  console.log('--- page lines', lines.length, '| first:', lines.slice(0,3).join(' | ').slice(0,80), '| last:', lines.slice(-2).join(' | ').slice(0,60))
}
