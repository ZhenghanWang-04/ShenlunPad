/**
 * 答案本（机构参考答案 PDF）导入
 *
 * 结构：答案本的每个部分以【题型】页开头，接着是题干 + 材料，然后「解析：」给出标准答案要点，
 * 「参考答案：」页之后是授课复盘笔记（不要）。
 * 这里做两件事：
 *   1. 按【…】分节，把「解析：」到「参考答案：」之间的原文抽出来（本地规则，确定性）
 *   2. 每题交给大模型把 PDF 硬断行拼回整段、按要点分行（只准修排版，不准改内容），失败/缺失回落本地清理
 */

import { chatJson } from './llm.mjs'

const HEADER_HINT = /申论领跑营|刷题班/
const TITLE_LINE = /^【([^】]{2,30})】$/
const NOISE = [/^\d{1,4}$/, /申论领跑营/, /刷题班/, /^第\s*\d+\s*页$/]

/** 标题归一化：去空白/括号/前导序号，用来在题本目录里找对应题 */
export function normalizeTitle(s) {
  return String(s || '')
    .replace(/[\s【】\[\]「」『』《》]/g, '')
    .replace(/^\d+[.、．]/, '')
    .toLowerCase()
}

function cleanLine(l) {
  const t = String(l || '').trim()
  if (!t) return ''
  if (NOISE.some((re) => re.test(t))) return ''
  // OCR 每页都会带题型页眉（【概括对策1】），去掉
  if (TITLE_LINE.test(t)) return ''
  return t
}

/** 从解析原稿拼出标准答案：遇到分条（1. / 一、 / ①）就另起一段，其余断行拼回同一句 */
export function cleanAnswerLines(lines) {
  // 先清噪声；有的 PDF 同一页把答案排了两遍（整段重复），这里去掉第二遍
  let items = []
  for (const raw of lines) {
    const l = cleanLine(raw)
    if (!l) continue
    if (l === '解析：' || l === '解析:' || l === '参考答案：' || l === '参考答案:') continue
    items.push(l)
  }
  if (items.length > 6) {
    const norm = (arr) => arr.join('').replace(/\s+/g, '')
    for (let m = 1; m < items.length - 1; m++) {
      const a = norm(items.slice(0, m))
      if (a.length < 40) continue
      const b = norm(items.slice(m))
      if (b.length >= a.length * 0.9 && Math.abs(a.length - b.length) <= 30 && b.slice(0, 40) === a.slice(0, 40)) {
        items = items.slice(0, m)
        break
      }
    }
  }

  const paras = []
  let cur = ''
  let first = true
  for (const l of items) {
    if (first) {
      // 开头的标题行（「关于……的工作简报」「……的治理之道」）单独成段
      if (l.length <= 30 && !/[，。；：、！？,.;:!?]/.test(l)) {
        paras.push(l)
        first = false
        continue
      }
      first = false
    }
    const isNew = /^(\d{1,2})[.、．]/.test(l) || /^[一二三四五六七八九十]{1,3}[、.．]/.test(l) || /^[①②③④⑤⑥⑦⑧⑨⑩]/.test(l)
    if (isNew && cur) {
      paras.push(cur)
      cur = l
    } else {
      cur = cur ? cur + l : l
    }
  }
  if (cur) paras.push(cur)
  return paras.join('\n')
}

/** 「材料逻辑 / 复盘」讲解的清理：去掉页码/页眉，按段落标题折行（只做上下文，不做展示） */
export function cleanAnalysisLines(lines) {
  const out = []
  let cur = ''
  const NEW = /^(?:[一二三四五六七八九十]{1,3}[、.．]|（[一二三四五六七八九十]+）|\d{1,2}[.、．]|第\s*\d+\s*段|板块|材料\s*\d|答案|本节课复盘|一，|二，|三，)/
  for (const raw of lines) {
    const l = cleanLine(raw)
    if (!l) continue
    if (/^(解析|参考答案)[：:]?$/.test(l)) continue
    if (NEW.test(l) && cur) {
      out.push(cur)
      cur = l
    } else {
      cur = cur ? cur + l : l
    }
  }
  if (cur) out.push(cur)
  return out.join('\n')
}

export function extractFullScore(text) {
  const m = String(text || '').match(/[（(]\s*(\d{1,3})\s*分\s*[)）]/)
  if (!m) return 0
  const n = Number(m[1])
  return n > 0 && n <= 100 ? n : 0
}

export function ruleType(title, questionText) {
  const t = String(title || '') + ' ' + String(questionText || '')
  if (/文章写作|议论文|大作文/.test(title || '')) return '文章写作'
  if (/复合对策|问题.*建议|建议.*问题/.test(t)) return '复合对策'
  if (/对策|建议|举措|启示/.test(title || '')) return '提出对策'
  if (/词句理解|变化分析|启示分析|综合分析/.test(title || '')) return '综合分析'
  if (/概括|归纳/.test(title || '')) return '归纳概括'
  if (/简报|提纲|编者按|发言|调研报告|公开信|宣传|邀请函|讲解|讲话|工作方案|指导意见|短评/.test(title || '')) return '贯彻执行'
  return '归纳概括'
}

/**
 * 把答案本 PDF 的页拆成「一节」数组
 * @returns {{title:string,startPage:number,endPage:number,fullScore:number,type:string,rawAnswer:string,cleanAnswer:string,questionText:string,sectionsCount:number}[]}
 */
export function parseAnswerSections(pages) {
  const starts = []
  for (const p of pages) {
    // 先去掉空行：OCR 输出段落之间是空行
    const lines = p.text.split('\n').map((l) => l.trim()).filter(Boolean)
    const idx = lines.slice(0, 4).findIndex((l) => TITLE_LINE.test(l))
    if (idx < 0) continue
    // 真正的分节首页：整页只有「页码 / 机构页眉 / 题型标题」，没有正文
    // （OCR 每页都可能带题型页眉，不能只看有没有【…】行）
    const others = lines.filter((_, i) => i !== idx)
    const okHead = others.length <= 3 && others.every((l) => /^\d{1,4}$/.test(l) || HEADER_HINT.test(l))
    if (!okHead) continue
    starts.push({ page: p.index, title: lines[idx].match(TITLE_LINE)[1] })
  }

  const out = []
  for (let k = 0; k < starts.length; k++) {
    const cur = starts[k]
    const endPage = k + 1 < starts.length ? starts[k + 1].page - 1 : pages[pages.length - 1].index
    const secPages = pages.filter((p) => p.index >= cur.page && p.index <= endPage)

    // 找「解析：」页与「参考答案：」页
    let jiexiPage = -1
    let refPage = -1
    for (const p of secPages) {
      const lines = p.text.split('\n').map((l) => l.trim())
      if (jiexiPage < 0 && lines.some((l) => /^解析[：:]?$/.test(l))) jiexiPage = p.index
      else if (jiexiPage > 0 && refPage < 0 && p.index > jiexiPage && lines.some((l) => /^参考答案[：:]?$/.test(l))) {
        refPage = p.index
        break
      }
    }
    if (jiexiPage < 0) continue // 这节没有解析（不是试题或只有目录）

    // 题干区（标题页之后到「解析」页之前）
    const preLines = []
    for (const p of secPages) {
      if (p.index >= jiexiPage) break
      for (const raw of p.text.split('\n')) {
        const l = cleanLine(raw)
        if (!l) continue
        if (TITLE_LINE.test(l)) continue
        preLines.push(l)
      }
    }
    const matAt = preLines.findIndex((l) => /^(材料|给定资料|给定材料)\s*\d*\s*$/.test(l) || /^(材料|给定资料|给定材料)\s*\d+/.test(l))
    const qLines = matAt >= 0 ? preLines.slice(0, matAt) : preLines
    const questionText = qLines.join('\n')
    const fullScore = extractFullScore(preLines.join('\n'))

    // 解析原文：解析页里「解析：」之后 → 遇到「参考答案：」/「本节课复盘」为止（有的在同一页）；
    // 之后的「材料逻辑 / 复盘」章节收进 analysis，作为批改时的阅卷参考上下文
    const rawLines = []
    const noteLines = []
    let phase = 'answer'
    for (const p of secPages) {
      if (p.index < jiexiPage) continue
      const lines = p.text.split('\n').map((l) => l.trim())
      let start = 0
      if (p.index === jiexiPage) {
        const at = lines.findIndex((l) => /^解析[：:]?$/.test(l))
        start = at >= 0 ? at + 1 : 0
      }
      for (let i = start; i < lines.length; i++) {
        const t = lines[i].trim()
        if (phase === 'answer' && (/^参考答案[：:]?$/.test(t) || /^(\d+[.、．]?\s*)?本节课复盘/.test(t))) {
          phase = 'note'
          if (!/^参考答案[：:]?$/.test(t)) noteLines.push(t)
          continue
        }
        if (phase === 'answer') rawLines.push(lines[i])
        else noteLines.push(lines[i])
      }
    }
    const rawAnswer = cleanAnswerLines(rawLines)
    if (!rawAnswer) continue
    const analysis = cleanAnalysisLines(noteLines)

    out.push({
      title: cur.title,
      startPage: cur.page,
      endPage,
      fullScore,
      type: ruleType(cur.title, questionText),
      rawAnswer,
      cleanAnswer: rawAnswer,
      analysis,
      questionText,
    })
  }
  return out
}

/* ---------------- 大模型整理（只修排版，不改内容） ---------------- */

export const ANSWER_SYSTEM = `你是申论答案本整理助手。用户给你一道题的题干和从 PDF 抽取的「解析/参考答案」原稿（可能有断行、页码、空格噪声）。
请整理成干净的示范作答，只输出 JSON：
{"fullScore": 20, "type": "归纳概括", "standardAnswer": "整理后的标准答案"}

要求：
1. standardAnswer 必须保留原稿内容与措辞：不得改写、不得自己补内容、不得漏掉要点。
   你只做两件事：把 PDF 硬断行拼回原句；按原稿本来的分条（1. 2. 3. / 一、二、三、 / ①②③）分段，每条要点单独一行（用 \\n 分隔）。
   如果原稿里同一道题排了多套答案（开头同一句话反复出现，或「一、……」整套出现两遍），只保留一套最完整、最规范的，删掉重复的那套。
2. 去掉「解析：」「参考答案：」、页码、页眉等噪声。空行不要。
3. 段内不要插入换行；原稿里的标点、引号、数字（如「2.0 模式」「100%」）原样保留。
4. fullScore 从题干里取（如「（20分）」→ 20），找不到填 0。
5. type 从这些里选：归纳概括 / 综合分析 / 提出对策 / 复合对策 / 贯彻执行 / 文章写作。`

export async function structureAnswer(fetchImpl, apiKey, sec, opts = {}) {
  const model = opts.model || 'deepseek-chat'
  const user = `【题干】\n${String(sec.questionText || sec.title || '').slice(0, 2000)}\n\n【解析原稿】\n${sec.rawAnswer}`
  const raw = await chatJson(fetchImpl, apiKey, { model, system: ANSWER_SYSTEM, user, temperature: 0, maxTokens: 3000 })
  const text = String(raw.standardAnswer || '').trim()
  // 内容保真自检：长度偏离过大或为空时退回本地清理结果
  const strip = (s) => s.replace(/\s/g, '')
  const a = strip(text).length
  const b = strip(sec.cleanAnswer).length
  // 原稿里若有多套重复版本（同一段开头反复出现），模型删掉重复后长度会短很多，放宽下限
  const flatRaw = strip(sec.cleanAnswer)
  const paras = sec.cleanAnswer.split('\n').map(strip)
  let multi = false
  // 信号 1：段落编号重复（1. 2. 3. 又出现 1. 2. 3.）
  const nums = paras.map((p) => (p.match(/^(\d{1,2})[.、．]/) || [])[1]).filter(Boolean)
  if (nums.length >= 4 && new Set(nums).size < nums.length) multi = true
  // 信号 2：同一段落的开头在全文出现两次以上（去掉编号后再比）
  if (!multi) {
    for (const p of paras.slice(1)) {
      const k = p.replace(/^(\d{1,2}[.、．]|[一二三四五六七八九十]{1,3}[、.．]|[①②③④⑤⑥⑦⑧⑨⑩])/, '').slice(0, 8)
      if (k.length >= 6 && flatRaw.split(k).length - 1 >= 2) {
        multi = true
        break
      }
    }
  }
  const lo = multi ? 0.3 : 0.75
  const ok = text && b > 0 && a >= b * lo && a <= b * 1.3
  return {
    standardAnswer: ok ? text : sec.cleanAnswer,
    fullScore: Number(raw.fullScore) || sec.fullScore || 0,
    type: String(raw.type || sec.type || '归纳概括'),
    ai: Boolean(ok),
  }
}

/**
 * 把答案本的各节匹配到题本目录（按标题归一化；同名的按顺序取下一个没被占用的）
 */
export function matchAnswers(sections, outline) {
  const used = new Set()
  const items = {}
  const unmatched = []
  const list = Array.isArray(outline) ? outline : []

  for (const s of sections) {
    const key = normalizeTitle(s.title)
    let cands = list.filter((o) => !used.has(o.i) && normalizeTitle(o.title) === key)
    if (!cands.length) {
      cands = list.filter((o) => {
        if (used.has(o.i)) return false
        const k = normalizeTitle(o.title)
        return k && (k.endsWith(key) || k.includes(key) || key.includes(k))
      })
    }
    if (!cands.length) {
      unmatched.push(s.title)
      continue
    }
    const hit = cands[0]
    used.add(hit.i)
    items[hit.i] = {
      i: hit.i,
      qTitle: hit.title,
      title: s.title,
      fullScore: s.fullScore || 0,
      type: s.type || '归纳概括',
      standardAnswer: s.standardAnswer || s.cleanAnswer || '',
      analysis: s.analysis || '',
      page: s.startPage,
    }
  }
  return { items, unmatched }
}

export default { normalizeTitle, cleanAnswerLines, extractFullScore, parseAnswerSections, structureAnswer, matchAnswers }
