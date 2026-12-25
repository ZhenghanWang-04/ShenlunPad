import test from 'node:test'
import assert from 'node:assert/strict'
import { tokenize, cellCount, breakParagraph, layout, normalizePunct, stats } from '../src/lib/grid.js'

const cellsOf = (line) => line.tokens.reduce((s, t) => s + t.width, 0)
const textsOf = (line) => line.tokens.map((t) => t.text)

test('一个汉字一格', () => {
  assert.equal(cellCount('你好'), 2)
})

test('全角标点各占一格', () => {
  assert.equal(cellCount('他说：“好。”'), 7) // 他 说 ： “ 好 。 ”
})

test('破折号与省略号各占两格', () => {
  assert.equal(cellCount('——'), 2)
  assert.equal(cellCount('……'), 2)
  assert.equal(cellCount('我想——不对……'), 8) // 我 想 ——(2) 不 对 ……(2)
})

test('破折号作为不可拆 token', () => {
  const tokens = tokenize('甲——乙')
  assert.equal(tokens.length, 3)
  assert.equal(tokens[1].text, '——')
  assert.equal(tokens[1].width, 2)
})

test('半角字母数字各占一格', () => {
  assert.equal(cellCount('2026'), 4)
  assert.equal(cellCount('PDCA'), 4)
})

test('每行 25 格，自动切行', () => {
  const text = '一'.repeat(60)
  const r = layout(text, { cols: 25 })
  assert.equal(r.lines.length, 3)
  assert.equal(cellsOf(r.lines[0]), 25)
  assert.equal(cellsOf(r.lines[1]), 25)
  assert.equal(cellsOf(r.lines[2]), 10)
})

test('行首禁则：句号被带到下一行（捆绑下沉）', () => {
  // 25 个字占满第一行，句号若单独起行即为违规 → 前一个字一起下沉
  const text = '字'.repeat(25) + '。'
  const r = layout(text, { cols: 25 })
  assert.equal(r.lines.length, 2)
  assert.equal(cellsOf(r.lines[0]), 24)
  assert.equal(cellsOf(r.lines[1]), 2)
  assert.equal(r.lines[1].tokens[0].text, '字')
  assert.equal(r.lines[1].tokens[1].text, '。')
})

test('行末禁则：左引号不留在行末', () => {
  // 24 字 + 左引号恰好填满 25 格，但后面还有内容 → 左引号整格下沉
  const text = '字'.repeat(24) + '“' + '甲'
  const r = layout(text, { cols: 25 })
  assert.equal(cellsOf(r.lines[0]), 24)
  assert.equal(r.lines[1].tokens[0].text, '“')
  assert.equal(r.lines[1].tokens[1].text, '甲')
})

test('破折号不拆行：行内只剩 1 格时整体下沉', () => {
  const text = '字'.repeat(24) + '——'
  const r = layout(text, { cols: 25 })
  // 第 1 行 23 格（连同前一个字下沉）
  assert.equal(cellsOf(r.lines[0]), 23)
  assert.equal(cellsOf(r.lines[1]), 3) // 字 + ——
})

test('分段：换行产生新行，空行保留', () => {
  const r = layout('甲乙\n\n丙丁', { cols: 25 })
  assert.equal(r.lines.length, 3)
  assert.equal(cellsOf(r.lines[0]), 2)
  assert.equal(cellsOf(r.lines[1]), 0)
  assert.equal(cellsOf(r.lines[2]), 2)
})

test('半角标点转全角', () => {
  assert.equal(normalizePunct('你好,世界.'), '你好，世界。')
  assert.equal(normalizePunct('真的吗?'), '真的吗？')
  assert.equal(normalizePunct('等等...'), '等等……')
})

test('字数统计口径：破折号算 2 字', () => {
  const s = '我想说——算了'
  assert.equal(cellCount(s), 7)
})

test('每行带正确的字符偏移', () => {
  const r = layout('甲乙丙\n丁戊', { cols: 25 })
  assert.equal(r.lines[0].start, 0)
  assert.equal(r.lines[0].end, 3)
  assert.equal(r.lines[1].start, 4)
  assert.equal(r.lines[1].end, 6)
})

test('stats 返回行数与格数', () => {
  const s = stats('一'.repeat(30), 25)
  assert.equal(s.cells, 30)
  assert.equal(s.rows, 2)
  assert.equal(s.lastLineCells, 5)
})
