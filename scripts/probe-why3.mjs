import fs from 'node:fs'
import { extractPages, parseToc, locateEntries, sliceRanges } from '../electron/importer.mjs'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
const pages = await extractPages(pdfjs, process.argv[2], fs)
const { tocPages, entries } = parseToc(pages)
const located = locateEntries(pages, entries, tocPages)
const ranges = sliceRanges(pages, located)
for (const i of [22, 23, 25, 27, 28]) {
  const t = ranges[i].text
  const m = t.match(/[^\n]{0,60}字[^\n]{0,30}/g) || []
  console.log('###', ranges[i].title, '| 字-snippets:', JSON.stringify(m.slice(0, 4)))
  console.log('   head:', JSON.stringify(t.split('\n').slice(0, 8)))
}
