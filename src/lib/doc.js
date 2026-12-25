/**
 * 文档模型 —— 纯文本 + 两种块，没有 Markdown 语法负担。
 *
 *   { type:'material', title, lines: string[] }   材料 / 题目（只读呈现，可标注）
 *   { type:'grid',     title, attrs, lines }      答题格纸
 *
 * 存盘格式（.shenlun.md，肉眼可读，任何编辑器能打开）：
 *
 *   :::material 材料一
 *   材料正文……
 *   :::
 *
 *   :::grid cols=25 chars=200 第一题
 *   答案正文
 *   :::
 *
 * 高亮 / 文字颜色 / 批注 不写进正文，存在同名 .anno.json 里。
 * 正文永远是干净文字：复制出去、打印出来都不带任何标记。
 */

const BLOCK_OPEN = /^:::\s*(material|grid|text|prompt|section)\b(.*)$/i
const BLOCK_CLOSE = /^:::\s*$/

/** 解析 `:::grid cols=25 chars=200 第一题` → { kind, attrs, title } */
export function parseOpenLine(line) {
  const m = String(line).match(BLOCK_OPEN)
  if (!m) return { kind: null, attrs: {}, title: '' }
  const kind = m[1].toLowerCase()
  const attrs = { cols: 25, chars: 1000, indent: 2 }
  const words = []
  for (const part of m[2].trim().split(/\s+/).filter(Boolean)) {
    const eq = part.indexOf('=')
    if (eq > 0) {
      const k = part.slice(0, eq)
      const n = Number(part.slice(eq + 1))
      if (Number.isFinite(n)) attrs[k] = n
    } else {
      words.push(part)
    }
  }
  return { kind, attrs, title: words.join(' ') }
}

export function openLineOf(kind, { attrs = {}, title = '' } = {}) {
  if (kind === 'grid') {
    const head = `:::grid cols=${attrs.cols ?? 25} chars=${attrs.chars ?? 1000}`
    return title ? `${head} ${title}` : head
  }
  const kw =
    kind === 'material' ? 'material' : kind === 'prompt' ? 'prompt' : kind === 'section' ? 'section' : 'text'
  return title ? `:::${kw} ${title}` : `:::${kw}`
}

export function parseDoc(src) {
  const lines = String(src ?? '').split('\n')
  const blocks = []
  let buf = []
  let i = 0

  const flushText = () => {
    let s = 0
    let e = buf.length
    while (s < e && buf[s].trim() === '') s += 1
    while (e > s && buf[e - 1].trim() === '') e -= 1
    if (e > s) blocks.push({ type: 'material', title: '', lines: buf.slice(s, e) })
    buf = []
  }

  while (i < lines.length) {
    if (BLOCK_OPEN.test(lines[i])) {
      flushText()
      const open = parseOpenLine(lines[i])
      const body = []
      i += 1
      while (i < lines.length && !BLOCK_CLOSE.test(lines[i])) {
        body.push(lines[i])
        i += 1
      }
      i += 1 // 跳过收尾 :::
      const type =
        open.kind === 'grid'
          ? 'grid'
          : open.kind === 'prompt'
            ? 'prompt'
            : open.kind === 'section'
              ? 'section'
              : 'material'
      blocks.push({
        type,
        title: open.title,
        attrs: open.attrs,
        lines: body,
      })
    } else {
      buf.push(lines[i])
      i += 1
    }
  }
  flushText()
  return blocks
}

export function serializeDoc(blocks) {
  return blocks
    .map((b) =>
      [
        openLineOf(b.type, { attrs: b.attrs, title: b.title }),
        ...b.lines,
        ':::',
      ].join('\n'),
    )
    .join('\n\n')
}

/** 粘贴进来的 Markdown 清洗成纯文本 */
export function toPlain(md) {
  return String(md ?? '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '· ')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/==([^=]+)==/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export default { parseDoc, serializeDoc, parseOpenLine, openLineOf, toPlain }

/**
 * AI 解析结果 → 文档块
 * @param {{questions: Array}} res
 * @param {{cols?:number}} opts
 */
export function questionsToBlocks(res, opts = {}) {
  const cols = opts.cols || 25
  const next = []
  let section = ''

  for (const q of res.questions || []) {
    // 章节变化时插入一个 section 块，它会被存进文件，目录树才留得住
    if (q.section && q.section !== section) {
      section = q.section
      next.push({ type: 'section', title: section, attrs: {}, lines: [] })
    }
    const title = q.title || '未命名题目'

    for (const m of q.materials || []) {
      next.push({
        type: 'material',
        title: m.label || '材料',
        attrs: {},
        lines: String(m.text || '').split('\n'),
      })
    }

    const promptLines = []
    if (q.question) promptLines.push(q.question)
    ;(q.requirements || []).forEach((r, i) => promptLines.push(`（${i + 1}）${r}`))
    if (q.error) promptLines.push(`［解析失败：${q.error}］`)

    const chars = Math.max(cols, Number(q.capacity) || 200)
    next.push({
      type: 'prompt',
      title,
      attrs: { cols, chars, indent: 2 },
      lines: promptLines.length ? promptLines : [''],
    })
    next.push({ type: 'grid', title, attrs: { cols, chars, indent: 2 }, lines: [] })
  }

  return next
}
