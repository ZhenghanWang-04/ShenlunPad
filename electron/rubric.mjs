/**
 * 评分细则（rubric）：用标准答案一次性拆成固定的采分点清单并缓存。
 * 目的：每次批改都复用同一份细则，模型只做「逐条判命中」，分值由代码求和，
 * 避免每次批改重新拆点、分配分值导致同一份作答分数漂移。
 */

import { chatJson } from './llm.mjs'

export const RUBRIC_MODEL = 'deepseek-chat'

export const RUBRIC_SYSTEM = `你是申论阅卷组的评分细则制定人。请把【标准答案】拆成一份固定的评分细则（per-item 采分点清单），供之后每次批改逐条判分使用。

【制定规则】
1. 每个采分点只放一个得分要素（一个核心对象 + 动作，可带其限定词），不要把两个独立要素合并成一条（不要用「并体现」「并说明」「同时」连接两个不同的对象/做法/结果）；标准答案里并列的独立要素就拆成多条。每条只判断这一个要素有没有写到。
2. 采分点 5~14 条，每条 0.5~4 分（0.5 的倍数），所有采分点分值合计必须严格等于【分值】。
3. 每条字段：
   - requirement：评分要求，写清「达到完全命中必须体现什么」：核心对象、核心动作、限定词。只写要求，不要写扣分档说明（部分分由阅卷规则统一按半分处理）；
   - keyword：核心关键词（3~10 字，体现核心对象+动作）；
   - source：从【标准答案】原样摘抄的对应句（≤40 字，不得改写）。
4. 【解析与材料逻辑】只帮助你理解要点来源，不得把解析里有、标准答案里没有的内容列成采分点。
5. 如果题干要求写「一篇文章 / 议论文 / 大作文」（通常 800 字以上），则 kind 填 "essay"、points 填 []；其余题型（含讲话稿、简报、短评、调研报告、编者按等应用文）一律填 "sub" 并给出 points。

【输出 JSON，只输出 JSON】
{"kind":"sub","points":[{"score":2,"requirement":"","keyword":"","source":""}]}
大作文示例：{"kind":"essay","points":[]}`

function num(v, d = 0) {
  const n = Number(v)
  return Number.isFinite(n) ? n : d
}
function half(v) {
  return Math.round(v * 2) / 2
}

/** 拼发给模型的用户消息 */
export function buildRubricUser(payload) {
  const parts = []
  parts.push(`【题目】${payload.title || ''}`)
  parts.push(`【分值】${payload.fullScore || 0} 分`)
  if (payload.type) parts.push(`【题型】${payload.type}`)
  const prompt = String(payload.prompt || '').trim()
  if (prompt) parts.push(`【题干与要求】\n${prompt.slice(0, 3000)}`)
  parts.push(`【标准答案】\n${String(payload.standardAnswer || '').slice(0, 4000)}`)
  const analysis = String(payload.analysis || '').trim()
  if (analysis) parts.push(`【解析与材料逻辑（辅助理解）】\n${analysis.slice(0, 4000)}`)
  parts.push('请制定评分细则，只输出 JSON。')
  return parts.join('\n\n')
}

/** 规整评分细则：字段清洗 + 把分值调整到合计严格等于满分（0.5 分为一档，最大余数法） */
export function normalizeRubric(raw, fullScore) {
  const fs = num(fullScore, 0)
  if (raw?.kind === 'essay') return { kind: 'essay', fullScore: fs, points: [] }

  let pts = (Array.isArray(raw?.points) ? raw.points : [])
    .map((p) => ({
      score: Math.max(0.5, Math.min(10, half(num(p?.score, 0.5) || 0.5))),
      requirement: String(p?.requirement || p?.criteria || p?.desc || '').trim(),
      keyword: String(p?.keyword || '').trim(),
      source: String(p?.source || '').trim(),
    }))
    .filter((p) => p.requirement || p.keyword)
  if (!pts.length) throw new Error('评分细则为空')

  if (fs > 0) {
    const target = Math.round(fs * 2)
    while (pts.length > target) pts.pop()
    let units = pts.map((p) => Math.max(1, Math.round(p.score * 2)))
    const sum = units.reduce((a, b) => a + b, 0)
    if (sum !== target) {
      const ideal = units.map((u) => (u * target) / sum)
      units = ideal.map((v) => Math.max(1, Math.floor(v)))
      const frac = ideal.map((v, i) => ({ i, f: v - Math.floor(v) })).sort((a, b) => b.f - a.f)
      let diff = target - units.reduce((a, b) => a + b, 0)
      let k = 0
      while (diff > 0) {
        units[frac[k % frac.length].i] += 1
        diff--
        k++
      }
      while (diff < 0) {
        let idx = -1
        let best = 1
        units.forEach((u, i) => {
          if (u > best) {
            best = u
            idx = i
          }
        })
        if (idx < 0) break
        units[idx] -= 1
        diff++
      }
    }
    pts = pts.map((p, i) => ({ ...p, score: units[i] / 2 }))
  }

  const points = pts.map((p, i) => ({ id: 'R' + (i + 1), ...p }))
  return { kind: 'sub', fullScore: fs, points }
}

export async function makeRubric(fetchImpl, apiKey, payload, opts = {}) {
  const raw = await chatJson(fetchImpl, apiKey, {
    model: opts.model || RUBRIC_MODEL,
    system: RUBRIC_SYSTEM,
    user: buildRubricUser(payload),
    temperature: 0,
    maxTokens: 8000,
    timeoutMs: 120000,
  })
  const rubric = normalizeRubric(raw, payload.fullScore)
  return { ...rubric, model: opts.model || RUBRIC_MODEL, createdAt: Date.now() }
}

export default { RUBRIC_MODEL, RUBRIC_SYSTEM, buildRubricUser, normalizeRubric, makeRubric }
