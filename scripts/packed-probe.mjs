import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
const base = 'E:/PycharmProjects/ShenlunPad/release/win-unpacked/resources/app'
const pdfjs = await import(pathToFileURL(base + '/node_modules/pdfjs-dist/legacy/build/pdf.mjs').href)
const imp = await import(pathToFileURL(base + '/electron/importer.mjs').href)
const pages = await imp.extractPages(pdfjs, 'D:/Download/2027版理论刷题班(1).pdf', fs)
const { tocPages, entries } = imp.parseToc(pages)
const located = imp.locateEntries(pages, entries, tocPages)
const ranges = imp.sliceRanges(pages, located)
console.log('打包版可用: pages=%d 目录=%d 切出=%d 偏移=%d', pages.length, entries.length, ranges.length, located[0].offset)
const g = imp.ruleSplit(ranges[0].text)
console.log('规则切分第1题: 字数=%d 要求%d条 材料%d字', g.charLimit, g.requirements.length, (g.materials[0]?.text||'').length)
console.log('题目:', g.question.slice(0, 60))
console.log('要求:', g.requirements.join(' / ').slice(0, 80))
