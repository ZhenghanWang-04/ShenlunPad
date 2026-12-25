import fs from 'node:fs'
import { extractPages, parseToc, locateEntries, sliceRanges, detectCharLimit } from '../electron/importer.mjs'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
const pages = await extractPages(pdfjs, process.argv[2], fs)
const { tocPages, entries } = parseToc(pages)
const located = locateEntries(pages, entries, tocPages)
const ranges = sliceRanges(pages, located)
console.log('tocPages', tocPages, 'entries', entries.length, 'ranges', ranges.length)
ranges.forEach((r, i) => {
  const lines = r.text.split('\n').map(l=>l.trim()).filter(Boolean)
  const lim = detectCharLimit(lines.slice(0, 12).join('\n'))
  const hasYaoqiu = lines.slice(0,12).some(l => /^要求/.test(l))
  const len = r.text.length
  const tail = lines.slice(-3).join(' / ').slice(0, 70)
  console.log(String(i+1).padStart(2), '|', r.title, '| p', r.startPage + '-' + r.endPage, '| 字数', lim, '| 要求行', hasYaoqiu, '| 长度', len, '| 尾:', tail)
})
