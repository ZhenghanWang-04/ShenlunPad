import fs from 'node:fs'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import {
  extractPages,
  parseToc,
  locateEntries,
  sliceRanges,
  structureChunk,
  capacityOf,
} from '../electron/importer.mjs'
import { questionsToBlocks, serializeDoc, parseDoc } from '../src/lib/doc.js'

// 假模型：按解析规则编一个合理返回，用来验证整条流水线（不消耗 API 额度）
const fakeFetch = async (url, init) => {
  const body = JSON.parse(init.body)
  const text = body.messages[1].content
  const m = text.match(/不超过\s*(\d+)\s*字/) || text.match(/(\d+)\s*[～~]\s*(\d+)\s*字/)
  const limit = m ? Number(m[2] || m[1]) : 0
  const title = (text.split('\n').find((l) => /^\d+\./.test(l)) || '示例题').trim()
  return {
    ok: true,
    status: 200,
    json: async () => ({
      choices: [
        {
          message: {
            content: JSON.stringify({
              questions: [
                {
                  title,
                  question: '请根据给定资料1，概括主要举措。（15分）',
                  requirements: ['全面准确', '分条列出', `不超过${limit || 200}字`],
                  materials: [{ label: '材料1', text: text.slice(0, 300) }],
                  charLimit: limit,
                },
              ],
            }),
          },
        },
      ],
    }),
  }
}

const path = process.argv[2]
const pages = await extractPages(pdfjs, path, fs)
const { tocPages, entries } = parseToc(pages)
const located = locateEntries(pages, entries, tocPages)
const ranges = sliceRanges(pages, located)

console.log(`目录 ${entries.length} 条 / 切出 ${ranges.length} 题 / 页码偏移 ${located[0].offset}`)
console.log(
  '各题字数要求:',
  ranges
    .map((r) => {
      const m = r.text.match(/不超过\s*(\d+)\s*字/)
      return `${r.title}=${m ? m[1] : '?'}`
    })
    .slice(0, 8)
    .join('  '),
)

const questions = []
for (const r of ranges.slice(0, 3)) {
  const qs = await structureChunk(fakeFetch, 'fake-key', r.text)
  for (const q of qs) {
    questions.push({ ...q, capacity: capacityOf(q.charLimit), section: r.section })
  }
}

console.log('解析出题数:', questions.length)
console.log(
  '字数→格数:',
  questions.map((q) => `${q.charLimit}→${q.capacity}`).join('  '),
)

const blocks = questionsToBlocks({ questions })
console.log('生成块数:', blocks.length, blocks.map((b) => b.type).join(','))

const text = serializeDoc(blocks)
const back = parseDoc(text)
console.log('存盘往返后块数:', back.length)
console.log('--- 片段 ---')
console.log(text.slice(0, 320))
