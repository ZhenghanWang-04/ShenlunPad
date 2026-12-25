import fs from 'node:fs'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { extractPages, parseToc, locateEntries, sliceRanges } from '../electron/importer.mjs'

const path = process.argv[2]
const pages = await extractPages(pdfjs, path, fs)
console.log('pages:', pages.length)

const { tocPages, entries } = parseToc(pages)
console.log('目录页:', tocPages, '目录条目:', entries.length)
console.log(entries.slice(0, 8))

const located = locateEntries(pages, entries, tocPages)
const missing = located.filter((x) => !(x.startPage > 0))
console.log('定位成功:', located.length - missing.length, '失败:', missing.map((m) => m.title))
console.log('页码偏移:', located[0]?.offset, '佐证页数:', located[0]?.offsetScore)
console.log('前5条起始页:', located.slice(0, 5).map((x) => `${x.title}→PDF${x.startPage}`).join(' | '))

const ranges = sliceRanges(pages, located)
console.log('ranges=', ranges.length)
for (const r of ranges.slice(0, 3)) {
  console.log('---', r.title, `${r.startPage}-${r.endPage}`, 'chars=', r.text.length)
  console.log(r.text.slice(0, 220).replace(/\n/g, ' / '))
}
