/**
 * PDF 题本导入
 *
 * 流程：
 *   1. 逐页抽文字（pdfjs-dist，纯 JS，无原生依赖）
 *   2. 找目录页，解析「题目 …… 页码」
 *   3. 用目录标题在正文里定位，切出每道题的页范围
 *   4. 每一道题交给大模型整理成 { 题目 / 要求 / 材料 / 字数 }
 *
 * 目录解析失败时退回「按页块直接交给模型分段」，仍然能出题。
 */

const PAGE_NOISE = [/^\d{1,4}$/, /初心小助手/, /申论领跑营/, /刷题班/, /^第\s*\d+\s*页$/]

/** 每道题末尾的「鸡汤金句」页/段：不含题目要素，读起来像短文 */
const FILLER_LINE = /^(每个人|愿你|愿你|努力|人生|生活|时间|星光|总有一天|不要|别|当你|这世上|很多事情|有些|所谓|真正的|所有的|所有的|做|熬过去|请相信|你要|你要相信|我们|在这个|人间|愿你|所有的)/

/** 去掉页眉页脚噪声行 */
function cleanPage(raw) {
  return raw
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !PAGE_NOISE.some((re) => re.test(l)))
    .join('\n')
}

/** pdfjs 的 item 是按流给出的，没有换行信息：按 y 坐标重组成行 */
function itemsToLines(items) {
  const rows = new Map()
  for (const it of items) {
    if (!it.str) continue
    const y = Math.round(it.transform[5] / 3) * 3 // 3 像素容差，同一行的碎块归并
    if (!rows.has(y)) rows.set(y, [])
    rows.get(y).push({ x: it.transform[4], s: it.str })
  }
  return [...rows.entries()]
    .sort((a, b) => b[0] - a[0]) // y 从大到小 = 从上到下
    .map(([, arr]) => arr.sort((a, b) => a.x - b.x).map((o) => o.s).join('').trim())
    .filter(Boolean)
    .join('\n')
}

export async function extractPages(pdfjs, filePath, fs, onProgress) {
  // 兼容传入 node:fs 或 node:fs/promises
  const buf = typeof fs.readFileSync === 'function' ? fs.readFileSync(filePath) : await fs.readFile(filePath)
  const data = new Uint8Array(buf)
  const doc = await pdfjs.getDocument({
    data,
    useWorkerFetch: false,
    isEvalSupported: false,
    useSystemFonts: true,
  }).promise

  const pages = []
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i)
    const tc = await page.getTextContent()
    pages.push({ index: i, text: itemsToLines(tc.items) })
    if (onProgress && (i % 10 === 0 || i === doc.numPages)) {
      onProgress({ stage: 'extract', done: i, total: doc.numPages })
    }
  }
  return pages
}

/** 目录行：标题 …… 页码 */
const TOC_LINE = /^(.{2,60}?)[\s.．·…]+(\d{1,4})\s*$/
/** 模块标题：一、【概括题模块】 */
const SECTION_LINE = /^[一二三四五六七八九十]+[、.．]\s*【?.+?】?$/

export function parseToc(pages) {
  const tocPages = []
  const entries = []
  let section = ''

  for (const p of pages.slice(0, 12)) {
    const lines = p.text.split('\n').map((l) => l.trim())
    const hits = lines.filter((l) => TOC_LINE.test(l))
    if (hits.length < 3) continue
    tocPages.push(p.index)

    for (const l of lines) {
      if (SECTION_LINE.test(l)) {
        section = l.replace(/^[一二三四五六七八九十]+[、.．]\s*/, '').trim()
        continue
      }
      const m = l.match(TOC_LINE)
      if (!m) continue
      const title = m[1].replace(/[\s.．·…]+$/, '').trim()
      const printed = Number(m[2])
      if (!title || !printed) continue
      entries.push({ title, printedPage: printed, section })
    }
  }

  return { tocPages, entries }
}

/** 检测「印刷页码」与「PDF 页序」的偏移：找独立成行的页号码 */
export function detectOffset(pages) {
  let best = { offset: 0, score: -1 }
  for (let off = 0; off <= 25; off++) {
    let score = 0
    for (const p of pages) {
      const n = p.index - off
      if (n < 1) continue
      if (p.text.split('\n').some((l) => l.trim() === String(n))) score += 1
    }
    if (score > best.score) best = { offset: off, score }
  }
  return best
}

/** 目录标题 → 正文起始页。优先用页码偏移，再用标题兜底 */
export function locateEntries(pages, entries, tocPages) {
  const { offset, score } = detectOffset(pages)
  const body = pages.filter((p) => !tocPages.includes(p.index))
  const norm = (s) => s.replace(/\s/g, '')

  const coresOf = (title) => {
    const t = norm(title)
    const out = [t.replace(/^\d+[.、]/, '')] // 去掉「1.」
    out.push(t.replace(/^第[一二三四五六七八九十]+章/, '')) // 去掉「第一章」
    return [...new Set(out.filter((x) => x.length >= 2))]
  }

  return entries.map((e) => {
    const cores = coresOf(e.title)
    const guess = e.printedPage + offset
    let start = -1

    // 1) 页码映射（+ 两页内校验）
    if (guess >= 1 && guess <= pages.length) {
      for (let k = guess; k <= Math.min(pages.length, guess + 2); k++) {
        if (cores.some((c) => norm(pages[k - 1].text).includes(c))) {
          start = k
          break
        }
      }
      if (start < 0) start = guess
    }

    // 2) 兜底：全文找标题核心
    if (start < 0) {
      for (const p of body) {
        if (cores.some((c) => norm(p.text).includes(c))) {
          start = p.index
          break
        }
      }
    }

    return { ...e, startPage: start, offset, offsetScore: score }
  })
}

/** 把「第 N 条」的页范围切出来（到下一题起始页之前） */
export function sliceRanges(pages, located) {
  const valid = located.filter((x) => x.startPage > 0).sort((a, b) => a.startPage - b.startPage)
  const norm = (s) => s.replace(/\s/g, '')

  return valid.map((x, i) => {
    const end = i + 1 < valid.length ? valid[i + 1].startPage - 1 : pages[pages.length - 1].index
    const core = norm(x.title).replace(/^\d+[.、]/, '')

    const lines = []
    for (const p of pages) {
      if (p.index < x.startPage || p.index > end) continue
      for (const line of cleanPage(p.text).split('\n')) {
        const n = norm(line)
        // 丢掉正文里重复出现的章节名（跑动页眉）
        if (!n || n === core) continue
        lines.push(line)
      }
    }

    return { ...x, endPage: end, text: lines.join('\n') }
  })
}

/* ---------------- 大模型结构化 ---------------- */

const SYSTEM_PROMPT = `你是申论题本结构化助手。用户给你一段从 PDF 里抽出来的题本原文（可能带页眉噪声、断行、页码）。
请把它整理成 JSON，只输出 JSON，不要解释。

输出结构：
{
  "questions": [
    {
      "title": "题号或小标题，如「1.概括对策1」",
      "question": "题目原文（含分值）",
      "requirements": ["要求条目1", "要求条目2"],
      "materials": [{ "label": "材料1", "text": "材料正文" }],
      "charLimit": 250
    }
  ]
}

规则：
1. 一段文字只对应一道题时，questions 里就一条；一段里有多道题就拆多条。
2. question 保留原话，不要改写、不要总结。
3. requirements 拆成独立条目，去掉「（1）」「①」这类序号。
4. materials 按「材料1」「给定资料1」切分。每个材料的 text 必须保留原文的自然段：
   - 每个自然段单独一行，段与段之间用 \n 分隔（JSON 字符串里写 \n）；
   - 段内不要插入换行：PDF 抽出来的硬断行要拼回同一段；
   - 不要合并自然段，也不要把一段拆成多行；
   - 原文里「1.」「2.」这类分条，各占一行；
   - 只删页码、页眉、水印等噪声。
5. charLimit 是字数上限，取整数：
   - 「不超过250字」→250
   - 「100~150字」→150
   - 「总字数800～1000字」→1000
   - 「300字左右」→300
   - 找不到 → 0
6. 如果这段文字里没有完整的题目（比如只是范文、点评），questions 返回空数组 []。`

/** 调 DeepSeek（OpenAI 兼容接口） */
export async function structureChunk(fetchImpl, apiKey, text, opts = {}) {
  const model = opts.model || 'deepseek-chat'
  const body = {
    model,
    temperature: 0,
    max_tokens: 8000,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: text.slice(0, opts.maxChars || 14000) },
    ],
  }

  const res = await fetchImpl('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  })

  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    throw new Error(`DeepSeek ${res.status}: ${detail.slice(0, 300)}`)
  }
  const json = await res.json()
  const choice = json.choices?.[0]
  const content = String(choice?.message?.content || '').trim()
  // JSON Output 失败时官方会把内容替换成空格：content 为空要当失败（单题回落规则切分）
  if (!content) throw new Error('模型返回为空（JSON 输出未能生成）')
  let parsed
  try {
    parsed = JSON.parse(content)
  } catch {
    if (choice?.finish_reason === 'length') throw new Error('模型输出被截断')
    const m = content.match(/\{[\s\S]*\}/)
    parsed = m ? JSON.parse(m[0]) : { questions: [] }
  }
  return Array.isArray(parsed.questions) ? parsed.questions : []
}

/** 字数 → 格纸容量（按整行取整，25 列） */
export function capacityOf(charLimit, cols = 25) {
  const n = Number(charLimit) || 0
  if (!n) return 200
  return Math.max(cols, Math.ceil(n / cols) * cols)
}

/** 从题干里抓字数上限：「不超过250字」「100~150字」「800～1000字」「300字左右」 */
export function detectCharLimit(text) {
  const t = text.replace(/\s/g, '')
  const patterns = [
    /不超过(\d+)字/,
    /少于(\d+)字/,
    /字数(\d+)[～~—\-至到](\d+)字/,
    /(\d+)[～~—\-至到](\d+)字/,
    /(\d+)字左右/,
    /(\d+)字以内/,
    /(?:总字数|字数|篇幅)[:：]?(\d+)字/,
    /(\d+)字(?:左右|以内)?(?=[。；，,;.]|$)/,
  ]
  for (const re of patterns) {
    const m = t.match(re)
    if (!m) continue
    const nums = m.slice(1).filter(Boolean).map(Number).filter((n) => n > 0)
    if (nums.length) return Math.max(...nums)
  }
  return 0
}

/**
 * 不调 AI 时的规则切分：题目 / 要求 / 材料 / 字数
 * 排版规整的题本（材料N 起头）能切得挺准，切不准也不至于空着。
 */
export function ruleSplit(text) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)

  let matIdx = lines.findIndex((l) => /^(材料|给定资料)\s*\d*\s*$/.test(l))
  if (matIdx < 0) matIdx = lines.findIndex((l) => /^(材料|给定资料)\s*\d+/.test(l))
  const head = matIdx < 0 ? lines : lines.slice(0, matIdx)
  const body = matIdx < 0 ? [] : lines.slice(matIdx)

  const reqIdx = head.findIndex((l) => /^要求\s*[:：]?/.test(l))
  const question = (reqIdx < 0 ? head : head.slice(0, reqIdx)).join('\n').trim()

  const requirements = []
  if (reqIdx >= 0) {
    for (const l of head.slice(reqIdx + 1)) {
      const t = l
        .replace(/^[（(]\s*\d+\s*[)）]\s*/, '')
        .replace(/^[①②③④⑤⑥⑦⑧⑨⑩]\s*/, '')
        .replace(/[；;。]$/, '')
        .trim()
      if (t) requirements.push(t)
    }
  }

  const charLimit = detectCharLimit(head.join('\n'))
  const materials = body.length ? [{ label: body[0].replace(/[：:]$/, ''), text: body.slice(1).join('\n') }] : []

  return { question, requirements, materials, charLimit }
}
