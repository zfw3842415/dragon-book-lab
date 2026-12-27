import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Choice, SpeedChoice } from '../src/components/Choice'
import { defaults, registry } from '../src/lab'
import { Timeline } from '../src/components/Timeline'

const noop = () => {}

test('下拉框显示选中项的文字，保留标签和禁用状态', () => {
  const html = renderToStaticMarkup(createElement(Choice, {
    id: 'mode', label: '测试模式', value: '2',
    options: ['1', { value: '2', label: '第二种' }],
    disabled: true, onChange: noop,
  }))
  assert.match(html, /<button [^>]*role="combobox"/)
  assert.match(html, /aria-label="测试模式"/)
  assert.match(html, /id="mode"/)
  assert.match(html, /disabled=""/)
  assert.match(html, />第二种<\/span>/)
})

test('非整数倍速在列表关闭时仍显示正确的单位', () => {
  const html = renderToStaticMarkup(createElement(SpeedChoice, {
    label: '播放速度', speed: 1.5, speeds: [0.5, 1, 1.5, 2], change: noop,
  }))
  assert.match(html, /aria-label="播放速度"/)
  assert.match(html, />1\.5×<\/span>/)
})

test('每个实验的下拉值唯一且非空，并含有初始选项', () => {
  for (const [id, demo] of Object.entries(registry)) {
    for (const c of demo.controls ?? []) {
      if (!c.values) continue
      const name = id + ' ' + c.label
      assert.equal(new Set(c.values).size, c.values.length, name)
      assert.ok(c.values.every(value => value.trim()), name)
      assert.ok(c.values.includes(c.initial), name)
    }
  }
})

test('步骤菜单触发器向读屏软件报告当前进度', () => {
  const frames = Object.values(registry).slice(0, 3).map(demo => demo.build(defaults(demo))[0])
  const html = renderToStaticMarkup(createElement(Timeline, {
    frames, index: 1, move: noop, stop: noop, reduced: true,
  }))
  assert.match(html, /aria-haspopup="menu"/)
  assert.match(html, /aria-label="查看全部步骤，当前第 2 步，共 3 步"/)
})
