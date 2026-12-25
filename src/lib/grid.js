/**
 * 申论格纸排版引擎 —— 纯函数，无 DOM 依赖，可单独测试。
 *
 * 核心概念：
 *   token  = 一个「排版单位」，width 为它占的格数（1 或 2）
 *   line   = 一行格子（token 序列 + 已用格数）
 *   cols   = 每行格数（申论默认 25）
 *
 * 规则来源：
 *   - 一个汉字 / 一个全角标点 = 1 格
 *   - 破折号「——」、省略号「……」= 2 格，且不可拆行
 *   - 行首禁则：逗号句号等收尾类标点不能出现在行首
 *   - 行末禁则：左引号/左书名号/左括号不能出现在行末
 */

// 不能出现在行首（收尾类）
const NO_START = new Set([
  '、', '。', '，', '．', '：', '；', '！', '？', '）', '】', '》', '」', '』',
  '”', '’', '％', '‰', '℃', '·', '～', '%', ',', '.', ';', ':', '!', '?', ')',
])

// 不能出现在行末（开头类）
const NO_END = new Set(['（', '【', '《', '「', '『', '“', '‘', '(', '“'])

/** 双格标点：字符 -> 成对字符 */
const DOUBLE = { '—': '—', '…': '…' }

const segmenter =
  typeof Intl !== 'undefined' && Intl.Segmenter
    ? new Intl.Segmenter('zh', { granularity: 'grapheme' })
    : null

/** 把文本切成字素簇（emoji、组合字符不会被劈开） */
export function graphemes(text) {
  if (segmenter) return [...segmenter.segment(text)].map((s) => s.segment)
  return Array.from(text)
}

/**
 * 文本 → token 序列
 * @returns {{type:'char'|'break', text:string, width:number, noStart:boolean, noEnd:boolean, start:number, end:number}[]}
 */
export function tokenize(text) {
  const gs = graphemes(text)
  const tokens = []
  let offset = 0
  let i = 0
  while (i < gs.length) {
    const g = gs[i]

    if (g === '\n') {
      tokens.push({ type: 'break', text: '\n', width: 0, noStart: false, noEnd: false, start: offset, end: offset + 1 })
      offset += 1
      i += 1
      continue
    }

    // 双格标点：连续两个相同字符合成一个不可拆单位
    if (DOUBLE[g] && gs[i + 1] === DOUBLE[g]) {
      tokens.push({
        type: 'char',
        text: g + g,
        width: 2,
        noStart: true,
        noEnd: false,
        start: offset,
        end: offset + 2,
      })
      offset += 2
      i += 2
      continue
    }

    tokens.push({
      type: 'char',
      text: g,
      width: 1,
      noStart: NO_START.has(g),
      noEnd: NO_END.has(g),
      start: offset,
      end: offset + g.length,
    })
    offset += g.length
    i += 1
  }
  return tokens
}

/** 字数 = 所有字符 token 的格数之和（标点算字，破折号省略号算 2） */
export function cellCount(text) {
  return tokenize(text).reduce((sum, t) => sum + t.width, 0)
}

/**
 * 单个段落的断行 —— 带避头尾（禁则）处理。
 * 策略：捆绑下沉 —— 标点不能落行首时，把前一个字一起带到下一行。
 */
export function breakParagraph(tokens, cols) {
  const lines = []
  let cur = []
  let width = 0
  let i = 0

  const pushLine = () => {
    lines.push(cur)
    cur = []
    width = 0
  }

  while (i < tokens.length) {
    const t = tokens[i]

    if (width + t.width <= cols) {
      cur.push(t)
      width += t.width
      i += 1

      // 行末禁则：左引号/左括号恰好落在最后一格 → 让它整格下沉，行末留空
      if (width === cols && t.noEnd && i < tokens.length) {
        cur.pop()
        lines.push(cur)
        cur = [t]
        width = t.width
      }
      continue
    }

    // 放不下，需要换行
    const carry = []

    if (t.noStart && cur.length > 0) {
      // 行首禁则：把前一个字一起带下去
      while (cur.length > 0) {
        const moved = cur.pop()
        width -= moved.width
        carry.unshift(moved)
        if (!moved.noEnd) break // 如果带下来的本身也是"不能行末"，继续往前带
      }
    } else if (cur.length > 0 && cur[cur.length - 1].noEnd) {
      // 行末禁则：左括号/左引号不能留在行末
      const moved = cur.pop()
      width -= moved.width
      carry.unshift(moved)
    }

    pushLine()
    cur = carry
    width = carry.reduce((s, x) => s + x.width, 0)

    if (cur.length === 0) {
      // 极端情况（cols 小于 token 宽度），强行放入避免死循环
      cur.push(t)
      width += t.width
      i += 1
    }
  }

  if (cur.length > 0) pushLine()
  return lines
}

/**
 * 整篇文本 → 行数组
 * 每行附带：tokens（带绝对字符偏移）、start/end（该行覆盖的字符区间）
 * @param {string} text 纯文本，\n 表示分段
 * @param {{cols?:number}} opts
 */
export function layout(text, opts = {}) {
  const cols = opts.cols || 25
  const all = tokenize(String(text ?? ''))
  const lines = []

  // 按 break token 切段，保留绝对偏移
  let para = []
  let paraStart = 0
  const flush = (paraEnd) => {
    if (para.length === 0) {
      // 空段：仍占一行，位置钉在该段的起止偏移上
      lines.push({ tokens: [], start: paraStart, end: paraStart, empty: true })
      para = []
      return
    }
    for (const line of breakParagraph(para, cols)) {
      lines.push({
        tokens: line,
        start: line[0].start,
        end: line[line.length - 1].end,
      })
    }
    para = []
  }

  for (const t of all) {
    if (t.type === 'break') {
      flush(t.start)
      paraStart = t.end
    } else {
      para.push(t)
    }
  }
  flush(String(text ?? '').length)

  return {
    cols,
    lines,
    totalCells: lines.reduce((s, l) => s + l.tokens.reduce((a, t) => a + t.width, 0), 0),
    rows: lines.length,
  }
}

/* ------------------------------------------------------------------ */
/* 标点规范化：半角 → 全角，方便在格子里输入                               */
/* ------------------------------------------------------------------ */

const HALF_TO_FULL = {
  ',': '，',
  '.': '。',
  ';': '；',
  ':': '：',
  '?': '？',
  '!': '！',
  '(': '（',
  ')': '）',
  '...': '……',
  '--': '——',
}

/**
 * 半角标点转全角（只处理中文语境，不影响纯英文内容）
 * @param {string} text
 * @param {{enabled?:boolean}} opts
 */
export function normalizePunct(text, opts = {}) {
  if (opts.enabled === false) return text
  return text
    .replace(/\.\.\./g, '……')
    .replace(/(?<![\x00-\x7F])--(?![-\x00-\x7F])/g, '——')
    .replace(/([\u4e00-\u9fa5])\s*,\s*/g, '$1，')
    .replace(/([\u4e00-\u9fa5])\s*;\s*/g, '$1；')
    .replace(/([\u4e00-\u9fa5])\s*:\s*/g, '$1：')
    .replace(/([\u4e00-\u9fa5])\s*\?\s*/g, '$1？')
    .replace(/([\u4e00-\u9fa5])\s*!\s*/g, '$1！')
    .replace(/([\u4e00-\u9fa5])\s*\.\s*/g, '$1。')
}

/**
 * 行内统计信息，给状态栏用
 */
export function stats(text, cols = 25) {
  const { totalCells, rows, lines } = layout(text, { cols })
  return {
    cells: totalCells, // 已用格数（= 字数口径）
    rows,
    lines,
    lastLineCells: lines.length
      ? lines[lines.length - 1].tokens.reduce((a, t) => a + t.width, 0)
      : 0,
  }
}

export default { tokenize, layout, cellCount, breakParagraph, normalizePunct, stats, graphemes }
