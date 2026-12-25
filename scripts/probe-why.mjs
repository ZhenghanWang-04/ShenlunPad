import fs from 'node:fs'
import { extractPages, parseToc, locateEntries, sliceRanges, ruleSplit } from '../electron/importer.mjs'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
const pages = await extractPages(pdfjs, process.argv[2], fs)
const { tocPages, entries } = parseToc(pages)
const located = locateEntries(pages, entries, tocPages)
const ranges = sliceRanges(pages, located)
const r = ranges[0]
const lines = r.text.split('\n').map(l=>l.trim()).filter(Boolean)
console.log('first 6 lines:', JSON.stringify(lines.slice(0,5)))
console.log('reqIdx:', lines.findIndex(l=>/^要求\s*[:：]?/.test(l)))
console.log('matIdx:', lines.findIndex(l=>/^(材料|给定资料)\s*\d*\s*$/.test(l)))
console.log('ruleSplit:', JSON.stringify(ruleSplit(r.text)).slice(0,300))
// 23
const r23 = ranges[22]
console.log('--- 23 head:', JSON.stringify(r23.text.split('\n').slice(0,10)))
console.log('23 有没有 要求:', r23.text.includes('要求'), '| 不超过:', (r23.text.match(/不超过[^\n]{0,12}/g)||[]).slice(0,3), '| 字数:', (r23.text.match(/字数[^\n]{0,16}/g)||[]).slice(0,3))
