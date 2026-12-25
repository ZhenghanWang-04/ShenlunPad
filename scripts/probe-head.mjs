import fs from 'node:fs'
import { extractPages, parseToc, locateEntries, sliceRanges } from '../electron/importer.mjs'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
const file = process.argv[2]
const pages = await extractPages(pdfjs, file, fs)
const { tocPages, entries } = parseToc(pages)
const located = locateEntries(pages, entries, tocPages)
const ranges = sliceRanges(pages, located)
for (const i of [0, 1, 4, 13, 17, 19, 22, 28]) {
  const r = ranges[i]
  const head = r.text.split('\n').slice(0, 14).join(' ⏎ ')
  console.log('###', r.title, '::', head.slice(0, 420))
}
