import fs from 'node:fs'
import { extractPages, parseToc, locateEntries, sliceRanges } from '../electron/importer.mjs'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
const file = process.argv[2]
const idx = Number(process.argv[3] || 0)
const pages = await extractPages(pdfjs, file, fs)
const { tocPages, entries } = parseToc(pages)
const located = locateEntries(pages, entries, tocPages)
const ranges = sliceRanges(pages, located)
const r = ranges[idx]
console.log('TITLE:', r.title, 'pages', r.startPage, '->', r.endPage)
console.log(r.text.slice(0, 1600))
