import fs from 'node:fs'
import { extractPages, parseToc, locateEntries, sliceRanges, ruleSplit, capacityOf } from '../electron/importer.mjs'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'

const file = process.argv[2]
const pages = await extractPages(pdfjs, file, fs)
const { tocPages, entries } = parseToc(pages)
const located = locateEntries(pages, entries, tocPages)
const ranges = sliceRanges(pages, located)
console.log('pages=%d tocPages=%s tocEntries=%d located=%d ranges=%d', pages.length, JSON.stringify(tocPages), entries.length, located.length, ranges.length)
for (const r of ranges.slice(0, 30)) {
  const g = ruleSplit(r.text)
  console.log('-', r.title, '| 字数', g.charLimit, '| 要求', g.requirements.length, '| 材料', g.materials.length, (g.materials[0]?.text||'').length+'字', '| 题目', g.question.slice(0, 40).replace(/\n/g,' '))
}
