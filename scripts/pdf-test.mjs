import fs from 'node:fs'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'

const path = process.argv[2] || 'D:/Download/2027版理论刷题班(1).pdf'
const data = new Uint8Array(fs.readFileSync(path))
const doc = await pdfjs.getDocument({ data, useWorkerFetch: false, isEvalSupported: false, useSystemFonts: true }).promise
console.log('pages:', doc.numPages)

const p = await doc.getPage(6)
const tc = await p.getTextContent()
const text = tc.items.map((i) => i.str).join('')
console.log('page6 chars:', text.length)
console.log(text.slice(0, 260))
