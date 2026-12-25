/**
 * AI 批改（只做「有标准答案」的批改，不让 AI 自己出参考答案）
 *
 * 输入：题干 + 要求、满分、标准答案（来自答案本）、材料原文（带材料名 + 段号）、考生作答
 * 输出：结构化 JSON
 *   points:  得分点分析（作答原句 / 得分关键词 / 批改结果 / 得分）
 *   losses:  丢分点分析（改进意见 / 关联材料【材料X第N段】+ 原句）
 *   summary: 整体评价
 *   total:   总分（= 得分点之和；大作文 = 档次分）
 *   tier:    大作文分档 { level, score, reasons }，非大作文为 null
 */

import { chatJson } from './llm.mjs'

export const GRADE_SYSTEM = `你是一名严格、专业的申论阅卷老师。请依据【标准答案】和【材料原文】给考生作答打分，结果用于教学反馈。

【评分原则】
1. 得分点必须来自【标准答案】：标准答案的每条要点对应 1 个得分点（该要点里明显并列的多个对象/动作最多拆成 2 个），每个得分点 0.5~2 分，所有得分点分值合计 = 本题满分；得分点总数不超过 10 条，不要把一个要点拆碎成很多小条。
2. 逐条对照考生作答按意思匹配：同义、近义、换词表达命中同样给分；但核心对象、核心动作、限定词缺失（如只写「白名单」不写「建立」「涉企执法检查」，或漏掉「严格」「依法」等限定）要扣分或只给部分分（0.5 的倍数）。
3. points（得分点分析）只列考生作答中命中的得分点，按这些句子在考生作答中出现的先后顺序排列，每项字段：
   - quote：作答原句，必须从【考生作答】里原样摘抄的连续片段（≤40 字，不得改字、不得拼接两处）；
   - keyword：得分关键词，必须是 quote 里的连续片段（体现命中的核心对象+动作）；
   - comment：一句批改说明（30~50 字：先肯定准确在哪，再指出缺什么、怎样更规范，不要重复写分值）；
   - score：该条得分（0.5 的倍数，如 0.5、1、1.5、2）。
4. losses（丢分点分析）列未命中的标准答案要点以及作答缺陷（漏要点、表述不准、缺限定词、缺总起句/层次混乱等），每项字段：
   - advice：改进意见，写清缺什么、建议怎样写，尽量给出可直接采用的规范表述；
   - material：关联材料名，只能是【材料原文】里给出的材料名（如「材料1」「材料3」）；
   - paragraph：关联段落号（整数，如 2 表示该材料第 2 段）；
   - quote：从该段原文原样摘抄的连续句子（≤60 字，不得改写、不得跨段拼接）。
   losses 至少 2 条、最多 8 条，按重要性排序。
5. summary（整体评价）2~3 句：先肯定已覆盖的要点和表述准确处；再概括覆盖不全缺了哪些；指出语言/结构问题（如部分句子缺核心动词或限定词）；最后给一条结构建议（如按材料层次先总后分、补齐前置概括）。
6. 【解析与材料逻辑】是机构老师对这道题「材料怎么读、要点从哪来、为什么这么答」的讲解。请把它当作阅卷参考：用它判断要点来源与材料对应关系（让 losses 的关联材料更准）、写更到位的改进意见；但打分与得分点仍以【标准答案】为准，不要因为解析里提到了而标准答案里没有就加分，也绝不能把解析里的原话当成考生写的作答原句。
7. 如果本题是文章写作大作文（题干要求写一篇文章/议论文，通常 800 字以上）：不要用 points 逐点给分；改用 tier 字段：
   {"level":"一类文/二类文/三类文/四类文","score":分数,"reasons":"按内容（立意）、结构、语言三方面说明理由"}；
   losses 与 summary 照常给出。非大作文时 tier 填 null。
8. total 必须严格等于 points 各条 score 之和（大作文时等于 tier.score），且不得超过本题满分。不要取整凑分。

【输出 JSON，只输出 JSON】
{"points":[{"score":0.5,"quote":"","keyword":"","comment":""}],"losses":[{"advice":"","material":"材料1","paragraph":2,"quote":""}],"summary":"","total":0,"tier":null}`

export const GRADE_RUBRIC_SYSTEM = `你是一名严格、专业的申论阅卷老师。本题已预先制定固定的【评分细则】（R1..Rn，每条有分值上限和评分要求），请逐条判定考生作答的命中情况并判分，结果用于教学反馈。

【判分规则】
1. 【评分细则】是本题打分的唯一依据：只能逐条判 R1..Rn，不得新增、删除、合并条目，也不得改动每条的分值上限。
2. 每条只能给三档分数（不得给其他分值）：
   - 完全命中：核心对象 + 核心动作 + 限定词齐全，给该条满分上限；
   - 部分命中：缺限定词、对象不全、核心动作缺失或表述模糊，给该条分值的一半（该条满分为 0.5 分时给 0.3 分；其他分值给一半，不在 0.5 分档上就向下取到 0.5 分档）；
   - 未命中：作答里没有写到，给 0。
   自检：只要你在 comment 里指出作答「缺 / 漏 / 未写 / 不完整 / 笼统 / 不准确」，这一条就不能给满分，最多给部分分（0.5 分条目给 0.3）。
3. items 列出全部细则条目（含 0 分的），每条只出现一次，字段：
   - id：细则编号（如 "R1"）；
   - score：该条得分；
   - quote：作答原句，必须从【考生作答】原样摘抄的连续片段（≤40 字，不得改字、不得拼接两处）；0 分时留空字符串；
   - keyword：得分关键词，必须是 quote 里的连续片段（体现命中的核心对象+动作）；0 分时留空字符串；
   - comment：一句批改说明（30~50 字：先肯定准确在哪，再指出缺什么、怎样更规范；0 分时写未命中的原因与建议表述，不要重复写分值）。
4. losses（丢分点分析）：针对未得满分或未命中的细则以及作答缺陷（漏要点、表述不准、缺限定词、缺总起句/层次混乱等），至少 2 条、最多 8 条，按重要性排序。每条字段：
   - advice：改进意见，写清缺什么、建议怎样写，尽量给可直接采用的规范表述；
   - material：关联材料名，只能是【材料原文】里给出的材料名（如「材料1」）；
   - paragraph：关联段落号（整数，如 2 表示该材料第 2 段）；
   - quote：从该段原文原样摘抄的连续句子（≤60 字，不得改写、不得跨段拼接）。
5. summary（整体评价）2~3 句：先肯定命中的要点与表述准确处；再概括未得分/只给部分分的细则；指出语言/结构问题（如部分句子缺核心动词或限定词）；最后给一条结构建议。
6. 【解析与材料逻辑】只作阅卷参考：用来判断要点来源与材料对应关系、写更到位的改进意见；不得据此加分，也绝不能把解析里的原话当成考生写的作答原句。
7. 不要输出 total（总分由程序把 items 各条 score 相加）；不要取整凑分。tier 填 null。

【输出 JSON，只输出 JSON】
{"items":[{"id":"R1","score":1.5,"quote":"","keyword":"","comment":""}],"losses":[{"advice":"","material":"材料1","paragraph":2,"quote":""}],"summary":"","tier":null}`

/** 拼发给模型的用户消息：题干 / 分值 /（评分细则）/ 标准答案 / 解析与材料逻辑 / 带段号的材料原文 / 考生作答 */
export function buildGradeUser(payload) {
  const parts = []
  parts.push(`【题目】${payload.title || ''}`)
  parts.push(`【分值】${payload.fullScore || 0} 分`)
  const rub = hasRubric(payload) ? payload.rubric.points : null
  if (rub) {
    const lines = ['【评分细则（本题固定，打分唯一依据）】']
    for (const p of rub) {
      let s = `${p.id}（${fmtNum(p.score)}分）：${p.requirement || ''}`
      if (p.keyword) s += `；关键词「${p.keyword}」`
      if (p.source) s += `；对应标准答案：「${String(p.source).slice(0, 60)}」`
      lines.push(s)
    }
    parts.push(lines.join('\n'))
  }
  parts.push(`【题干与要求】\n${String(payload.prompt || '').slice(0, 3000)}`)
  parts.push(`【标准答案】\n${String(payload.standardAnswer || '').slice(0, 4000)}`)
  const analysis = String(payload.analysis || '').trim()
  if (analysis) parts.push(`【解析与材料逻辑（阅卷参考）】\n${analysis.slice(0, 7000)}`)

  const mats = Array.isArray(payload.materials) ? payload.materials : []
  const lines = ['【材料原文】']
  for (const m of mats) {
    lines.push(`《${m.label || '材料'}》`)
    const paras = Array.isArray(m.paragraphs) ? m.paragraphs : []
    paras.forEach((p, i) => lines.push(`第${i + 1}段：${p}`))
  }
  parts.push(lines.join('\n').slice(0, 26000))
  parts.push(`【考生作答】\n${String(payload.answer || '').slice(0, 4000)}`)
  parts.push(rub ? '请按评分细则逐条判分，只输出 JSON。' : '请按评分原则评阅，只输出 JSON。')
  return parts.join('\n\n')
}

function num(v, d = 0) {
  const n = Number(v)
  return Number.isFinite(n) ? n : d
}
function half(v) {
  return Math.round(v * 2) / 2
}
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v))
}
function fmtNum(v) {
  const n = Number(v)
  return Number.isInteger(n) ? String(n) : n.toFixed(1)
}
/** 保留 1 位小数（0.1 分精度，用于 0.5 分条目部分分 0.3） */
function round1(v) {
  return Math.round(v * 10) / 10
}

function normalizeLosses(raw) {
  return (Array.isArray(raw?.losses) ? raw.losses : [])
    .map((l) => ({
      advice: String(l?.advice || '').trim(),
      material: String(l?.material || '').trim(),
      paragraph: Math.max(0, Math.round(num(l?.paragraph, 0))),
      quote: String(l?.quote || '').trim(),
    }))
    .filter((l) => l.advice)
}

/** 校验 + 规整模型返回（通用路径：自由拆点 / 大作文分档） */
export function normalizeGrade(raw, payload) {
  const fullScore = num(payload.fullScore, 0)
  const points = (Array.isArray(raw?.points) ? raw.points : [])
    .map((p) => ({
      score: clamp(half(num(p?.score, 0)), 0, 50),
      quote: String(p?.quote || '').trim(),
      keyword: String(p?.keyword || '').trim(),
      comment: String(p?.comment || '').trim(),
    }))
    .filter((p) => p.quote || p.comment)

  const losses = normalizeLosses(raw)

  let tier = null
  const t = raw?.tier
  if (t && typeof t === 'object' && (t.level || t.score != null)) {
    tier = {
      level: String(t.level || '').trim(),
      score: clamp(half(num(t.score, 0)), 0, fullScore || 100),
      reasons: String(t.reasons || t.reason || '').trim(),
    }
  }

  let total = tier ? tier.score : points.reduce((s, p) => s + p.score, 0)
  total = clamp(half(total), 0, fullScore || 100)
  if (tier) tier.score = total

  return {
    points,
    losses,
    summary: String(raw?.summary || '').trim(),
    tier,
    total,
    fullScore,
  }
}

/**
 * 校验 + 规整模型返回（评分细则路径）：
 * 每条细则最多判一次、得分不超过该条上限；总分 = 命中的细则得分之和（代码求和）。
 */
export function normalizeRubricGrade(raw, payload) {
  const fullScore = num(payload.fullScore, 0)
  const rub = Array.isArray(payload?.rubric?.points) ? payload.rubric.points : []

  const byId = new Map()
  for (const it of Array.isArray(raw?.items) ? raw.items : []) {
    const id = String(it?.id || '').trim().toUpperCase()
    if (!id || byId.has(id)) continue // 同一细则条目只采信第一次判定
    byId.set(id, it)
  }

  // 每条只允许三档：满分 / 部分分 / 0（模型即使给了别的分值也折算回这三档，保证口径统一）
  // 部分分：满分为 0.5 分的条目给 0.3（关键词对、缺限定词/环节时只扣一点点），其它分值给一半
  const partialOf = (max) => (max <= 0.5 ? 0.3 : Math.max(0.5, Math.floor((max / 2) * 2) / 2))
  const snap = (raw, max) => {
    if (max <= 0) return 0
    if (raw >= max * 0.75) return max
    if (raw >= max * 0.3) return partialOf(max)
    return 0
  }

  const points = []
  for (const rp of rub) {
    const r = byId.get(String(rp.id).trim().toUpperCase())
    if (!r) continue
    const maxS = num(rp.score, 0)
    const raw = clamp(round1(num(r.score, 0)), 0, maxS)
    const sc = snap(raw, maxS)
    if (sc <= 0) continue
    points.push({
      id: rp.id,
      score: sc,
      quote: String(r.quote || '').trim(),
      keyword: String(r.keyword || rp.keyword || '').trim(),
      comment: String(r.comment || '').trim(),
    })
  }

  const total = clamp(round1(points.reduce((s, p) => s + p.score, 0)), 0, fullScore || 100)

  return {
    points,
    losses: normalizeLosses(raw),
    summary: String(raw?.summary || '').trim(),
    tier: null,
    total,
    fullScore,
    mode: 'rubric',
  }
}

/* 批改固定用 deepseek-flash：思考模式默认开，强度用 high（官方映射 medium/high/xhigh 都归到这一档，写 high 更直白，判得严）
   注：思考模式下 temperature 不生效，保留字段只为关思考时的兑底 */
export const GRADE_MODEL = 'deepseek-flash'
export const GRADE_EFFORT = 'high'
export const GRADE_TEMPERATURE = 0.1

export function hasRubric(payload) {
  return Boolean(payload?.rubric && payload.rubric.kind === 'sub' && Array.isArray(payload.rubric.points) && payload.rubric.points.length)
}

export async function gradeAnswer(fetchImpl, apiKey, payload, opts = {}) {
  const useRubric = hasRubric(payload)
  const raw = await chatJson(fetchImpl, apiKey, {
    model: opts.model || GRADE_MODEL,
    system: useRubric ? GRADE_RUBRIC_SYSTEM : GRADE_SYSTEM,
    user: buildGradeUser(payload),
    temperature: opts.temperature ?? GRADE_TEMPERATURE,
    reasoningEffort: opts.reasoningEffort ?? GRADE_EFFORT,
    thinking: opts.thinking,
    maxTokens: 16000,
    timeoutMs: 240000,
  })
  return useRubric ? normalizeRubricGrade(raw, payload) : normalizeGrade(raw, payload)
}

export default {
  GRADE_SYSTEM,
  GRADE_RUBRIC_SYSTEM,
  GRADE_MODEL,
  GRADE_EFFORT,
  GRADE_TEMPERATURE,
  buildGradeUser,
  normalizeGrade,
  normalizeRubricGrade,
  hasRubric,
  gradeAnswer,
}
