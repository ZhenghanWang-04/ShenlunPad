import fs from 'node:fs'
import { extractPages, parseToc, locateEntries, sliceRanges } from '../electron/importer.mjs'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
const pages = await extractPages(pdfjs, process.argv[2], fs)
const { tocPages, entries } = parseToc(pages)
const located = locateEntries(pages, entries, tocPages)
const ranges = sliceRanges(pages, located)
const clean = (raw) => raw.split('\n').map(l=>l.trim()).filter(l => l && !/^\d{1,4}$/.test(l) && !/初心小助手/.test(l) && !/申论领跑营/.test(l)).join('\n')

// 对于 PDF2：每题范围内，找「材料」之后的正文里重复出现的页眉题库名行数；也看每个题是否出现“要求”
let stats = { total: 0, withYaoqiu: 0, noYaoqiu: [] }
ranges.forEach((r, i) => {
  stats.total++
  const t = r.text
  if (/要求/.test(t)) stats.withYaoqiu++
  else stats.noYaoqiu.push(r.title)
})
console.log('PDF2', JSON.stringify(stats))
// 看第 22 题从 94 页开始到底包含多少页范文数据
const r22 = ranges[21]
console.log('22 title:', r22.title, 'pages', r22.startPage, r22.endPage, 'len', r22.text.length)
