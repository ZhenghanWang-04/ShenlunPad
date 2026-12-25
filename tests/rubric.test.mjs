import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeRubric } from '../electron/rubric.mjs'
import { normalizeRubricGrade, buildGradeUser, hasRubric } from '../electron/grade.mjs'

const sum = (pts) => pts.reduce((s, p) => s + p.score, 0)

test('评分细则：分值缩放后合计严格等于满分（0.5 分一档）', () => {
  const r = normalizeRubric(
    { kind: 'sub', points: [{ score: 2.5, requirement: 'A' }, { score: 2.5, requirement: 'B' }, { score: 2, requirement: 'C' }] },
    20,
  )
  assert.equal(r.kind, 'sub')
  assert.equal(sum(r.points), 20)
  assert.ok(r.points.every((p) => Number.isInteger(p.score * 2)))
  assert.deepEqual(r.points.map((p) => p.id), ['R1', 'R2', 'R3'])
})

test('评分细则：15 分题分值也不跑偏、每条最多 10 分', () => {
  const r = normalizeRubric(
    { points: [{ score: 4, requirement: 'a' }, { score: 4, requirement: 'b' }, { score: 4, requirement: 'c' }, { score: 4, requirement: 'd' }] },
    15,
  )
  assert.equal(sum(r.points), 15)
})

test('评分细则：大作文返回 essay、不放采分点', () => {
  const r = normalizeRubric({ kind: 'essay', points: [{ score: 20, requirement: 'x' }] }, 40)
  assert.equal(r.kind, 'essay')
  assert.deepEqual(r.points, [])
})

test('评分细则：空采分点会报错（不写入缓存）', () => {
  assert.throws(() => normalizeRubric({ points: [] }, 20), /评分细则为空/)
})

test('细则批改：越界分数被截到上限、重复条目只取一次、未知编号忽略、总分代码求和', () => {
  const payload = {
    fullScore: 6.5,
    rubric: {
      kind: 'sub',
      points: [
        { id: 'R1', score: 2, keyword: 'k1', requirement: 'r1' },
        { id: 'R2', score: 3, keyword: 'k2', requirement: 'r2' },
        { id: 'R3', score: 1.5, keyword: 'k3', requirement: 'r3' },
      ],
    },
  }
  const raw = {
    items: [
      { id: 'R1', score: 2.5, quote: 'q1', keyword: 'k1', comment: 'c1' }, // 超上限 → 2
      { id: 'R1', score: 0, quote: '', keyword: '', comment: 'dup' }, // 重复忽略
      { id: 'R2', score: 1.5, quote: 'q2', keyword: 'k2', comment: 'c2' },
      { id: 'R3', score: 0, quote: '', keyword: '', comment: '未命中原因' },
      { id: 'R9', score: 5, quote: 'qx', keyword: 'kx', comment: 'cx' }, // 未知编号
    ],
    losses: [{ advice: 'a', material: '材料1', paragraph: 2, quote: 'q' }],
    summary: 's',
  }
  const g = normalizeRubricGrade(raw, payload)
  assert.equal(g.mode, 'rubric')
  assert.equal(g.points.length, 2)
  assert.deepEqual(g.points.map((p) => [p.id, p.score]), [
    ['R1', 2],
    ['R2', 1.5],
  ])
  assert.equal(g.total, 3.5)
  assert.equal(g.tier, null)
  assert.equal(g.losses.length, 1)
})

test('0.5 分条目：部分命中的 0.3 分不被吸附成满档；其它分值部分分仍是一半', () => {
  const payload = {
    fullScore: 3.5,
    rubric: {
      kind: 'sub',
      points: [
        { id: 'R1', score: 0.5, keyword: '约定分期', requirement: '约定分期缴纳罚款' },
        { id: 'R2', score: 0.5, keyword: '公开听证', requirement: '举行公开听证会' },
        { id: 'R3', score: 2, keyword: '白名单', requirement: '建立白名单' },
        { id: 'R4', score: 0.5, keyword: '安静期', requirement: '落实企业安静期' },
      ],
    },
  }
  const raw = {
    items: [
      { id: 'R1', score: 0.3, quote: '分期缴纳罚款', keyword: '分期缴纳罚款', comment: '缺“约定”给部分分' },
      { id: 'R2', score: 0.5, quote: '公开听证', keyword: '公开听证', comment: '完整' },
      { id: 'R3', score: 1, quote: '白名单', keyword: '白名单', comment: '缺限定词' },
      { id: 'R4', score: 0, quote: '', keyword: '', comment: '未写' },
    ],
    losses: [],
    summary: '',
  }
  const g = normalizeRubricGrade(raw, payload)
  assert.deepEqual(g.points.map((p) => [p.id, p.score]), [
    ['R1', 0.3],
    ['R2', 0.5],
    ['R3', 1],
  ])
  assert.equal(g.total, 1.8) // 0.3 + 0.5 + 1，保留 0.1 分精度
  // 模型给 0.3 但旧逻辑四舍五入到 0.5 时会变成满档，这里必须保持 0.3
  const g2 = normalizeRubricGrade({ items: [{ id: 'R4', score: 0.3 }] }, payload)
  assert.equal(g2.points[0].score, 0.3)
  assert.equal(g2.total, 0.3)
})

test('细则批改：作答全没写 → 0 分而不是漏判异常', () => {
  const payload = { fullScore: 10, rubric: { kind: 'sub', points: [{ id: 'R1', score: 5, requirement: 'a' }, { id: 'R2', score: 5, requirement: 'b' }] } }
  const g = normalizeRubricGrade({ items: [{ id: 'R1', score: 0 }, { id: 'R2', score: 0 }], losses: [], summary: '' }, payload)
  assert.equal(g.points.length, 0)
  assert.equal(g.total, 0)
})

test('有细则时 prompt 带评分细则块并切到细则判分指令；无细则走旧原则', () => {
  const base = { title: 'T', fullScore: 20, prompt: 'p', standardAnswer: 's', answer: 'a', materials: [] }
  assert.equal(hasRubric(base), false)
  const withRub = { ...base, rubric: { kind: 'sub', points: [{ id: 'R1', score: 2, keyword: '白名单', requirement: '建立涉企白名单', source: '建立白名单' }] } }
  assert.equal(hasRubric(withRub), true)
  const u1 = buildGradeUser(withRub)
  assert.match(u1, /【评分细则（本题固定，打分唯一依据）】/)
  assert.match(u1, /R1（2分）：建立涉企白名单；关键词「白名单」/)
  assert.match(u1, /请按评分细则逐条判分/)
  const u2 = buildGradeUser(base)
  assert.doesNotMatch(u2, /评分细则/)
  assert.match(u2, /请按评分原则评阅/)
})
