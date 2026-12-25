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
 *   - 双格标点：破折号「——」、省略号「……」= 2 格；行末只剩 1 格时对半拆开跨行
 *   - 行首禁则：逗号句号等收尾类标点不能出现在行首 → 挤进上一行最后一格（不留空格）
 *   - 行末禁则不再下沉：前引号/左括号落在行末就留在行末（不留空格）
 *   - 序号「1、」「1.」「10、」合并占 1 格（squeeze token，文字不变）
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

    // 序号「1、」「1.」「10、」：1~2 位数字 + 顿号/点号，合并占 1 格。
    // 避免误伤：「3.5」这类小数点后还有数字的不合并；3 位以上数字（2023、）不合并。
    if (g >= '0' && g <= '9' && !(i > 0 && gs[i - 1] >= '0' && gs[i - 1] <= '9')) {
      let j = i
      while (j < gs.length && gs[j] >= '0' && gs[j] <= '9' && j - i < 2) j += 1
      const next = gs[j]
      const after = gs[j + 1]
      const runOk = j - i >= 1 && j - i <= 2 && !(next >= '0' && next <= '9')
      const isDun = next === '、'
      const isDot = (next === '.' || next === '．') && !(after >= '0' && after <= '9')
      if (runOk && (isDun || isDot)) {
        const text = gs.slice(i, j).join('') + next
        tokens.push({
          type: 'char',
          text,
          width: 1,
          squeeze: true,
          noStart: false,
          noEnd: false,
          start: offset,
          end: offset + text.length,
        })
        offset += text.length
        i = j + 1
        continue
      }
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
 * 单个段落的断行 —— 带避头尾（禁则）处理，且行末不留空格。
 *   - 收尾类标点放不下（不能落行首）→ 挤进上一行最后一格，文字并进那个格子；
 *   - 破折号/省略号只剩 1 格 → 拆成两半，前一半占满本行，后一半到下一行开头；
 *   - 前引号/前括号落在第 25 格 → 就留在行末，不再整格下沉。
 */
export function breakParagraph(tokens, cols) {
  const list = tokens.slice()
  const lines = []
  let cur = []
  let width = 0
  let i = 0

  const pushLine = () => {
    lines.push(cur)
    cur = []
    width = 0
  }

  while (i < list.length) {
    const t = list[i]

    if (width + t.width <= cols) {
      cur.push(t)
      width += t.width
      i += 1
      continue
    }

    // 1) 双格标点（—— / ……）：只剩 1 格时对半拆开跨行
    if (t.width === 2 && t.text.length === 2 && t.text[0] === t.text[1]) {
      if (cols - width === 1) {
        cur.push({ ...t, text: t.text[0], width: 1, start: t.start, end: t.start + 1, noStart: false })
        pushLine()
        list[i] = { ...t, text: t.text[1], width: 1, start: t.start + 1, end: t.end, noStart: false }
        continue
      }
      // 行已满：整个换行，行末仍是满的，不留空
      pushLine()
      cur.push(t)
      width = t.width
      i += 1
      continue
    }

    // 2) 行首禁则：收尾标点挤进本行最后一格（宽度不变，文字并入）
    if (t.noStart && t.width === 1 && cur.length > 0) {
      const last = cur[cur.length - 1]
      cur[cur.length - 1] = { ...last, text: last.text + t.text, squeeze: true, end: t.end }
      i += 1
      continue
    }

    // 3) 其它：正常换行（前引号/前括号留在行末，不再下沉留空）
    pushLine()
    cur.push(t)
    width = t.width
    i += 1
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
