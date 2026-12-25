import fs from 'node:fs'
import { extractPages, parseToc, locateEntries, sliceRanges } from '../electron/importer.mjs'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
const pages = await extractPages(pdfjs, process.argv[2], fs)
const { tocPages, entries } = parseToc(pages)
const located = locateEntries(pages, entries, tocPages)
const ranges = sliceRanges(pages, located)
for (const i of [22, 23, 25, 27, 28]) {
  const t = ranges[i].text
  const lines = t.split('\n')
  console.log('###', ranges[i].title, 'len', t.length, 'lines', lines.length)
  lines.forEach((l, k) => { if (/要求|字数|不超过|篇幅|字以内|左右/.test(l)) console.log('  line', k, ':', l.slice(0, 90)) })
  console.log('  tail:', JSON.stringify(lines.slice(-4).map(x=>x.slice(0,60))))
}
