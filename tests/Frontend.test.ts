import test from 'node:test'
import assert from 'node:assert/strict'
import notes from '../src/course/notes/A.json'
import { plan } from '../src/course/outline'
import { scan } from '../src/compiler/lexer'
import { compile, execute, replay } from '../src/compiler/ir'
import { children, walkAST } from '../src/compiler/inspect'
import { appendixDemos, execution } from '../src/lab/appendix'
import { defaults } from '../src/lab/model'

test('附录 A 九节的印刷页、练习和演示与源程序一致', () => {
  const titles = plan.find(([id]) => id === 'A')![5].split('|')
  assert.deepEqual(notes.map(n => n.title), titles)
  assert.deepEqual(notes.map(n => n.page), [611,612,612,614,616,618,621,624,628])
  const seen = new Set<string>()
  for (const [i, note] of notes.entries()) {
    assert.equal(note.id, 'A.' + (i + 1))
    assert.ok(note.quiz.length >= 3 && note.topics.length > 0)
    for (const [title, choices, reason] of note.quiz) {
      assert.ok(title && Array.isArray(choices) && reason)
      assert.ok(choices.length >= 3 && new Set(choices).size === choices.length)
    }
    for (const [key, heading, page, text, example] of note.topics) {
      assert.ok(!seen.has(String(key)) && heading && text && example)
      assert.ok(Number(page) >= note.page && Number(page) <= (notes[i + 1]?.page ?? 629))
      seen.add(String(key))
    }
    const demo = appendixDemos[note.id]
    assert.equal(defaults(demo).source, note.example.code)
    const result = execute(compile(note.example.code))
    assert.equal(result.error, undefined)
    assert.deepEqual(replay(result.events, result.events.length), result.memory)
  }
})

test('词法单元、嵌套环境事件和后序结点各自对应一帧', () => {
  const source = '{ int x; { int[2] x; x[0] = 3; } x = 2; }'
  const tokens = scan(source)
  const { root, symbols } = compile(source)
  const lex = appendixDemos['A.3'].build({source})
  const env = appendixDemos['A.4'].build({source})
  const tree = appendixDemos['A.8'].build({source})
  assert.equal(lex.length, tokens.length)
  assert.equal(tokens.at(-1)!.kind, '结束')
  assert.equal(env.length, tokens.filter(t => t.kind === '标识符' || ['{','}'].includes(t.word)).length)
  assert.deepEqual(symbols.map(s => [s.key, s.offset, s.width]), [['x',0,4],['x#2',4,8]])
  const nodes = walkAST(root)
  assert.equal(tree.length, nodes.length)
  assert.equal(nodes.at(-1), root)
  nodes.forEach((node, i) => children(node).forEach(child => assert.ok(nodes.indexOf(child) < i)))
})

test('执行动画可以从任一步撤回并重放，转移目标与下一帧吻合', () => {
  for (const id of ['A.5', 'A.6', 'A.7', 'A.9']) {
    const demo = appendixDemos[id]
    for (const preset of demo.presets!) {
      const frames = demo.build(preset.params)
      const reference = execute(compile(preset.params.source))
      assert.equal(frames.length, reference.events.length)
      for (let i = frames.length - 1; i >= 0; i--) {
        const vm = execution(frames[i].fig)!
        assert.equal(vm.end, i + 1)
        const event = vm.run.events[i]
        assert.equal(event.failure, undefined)
        assert.equal(event.next, reference.events[i+1]?.pc ?? vm.program.code.length)
        const before = replay(vm.run.events, i)
        const after = replay(vm.run.events, i+1)
        for (const name of event.read) assert.ok(before.has(name))
        if (event.write) {
          assert.equal(before.get(event.write.key), event.write.before)
          assert.equal(after.get(event.write.key), event.write.value)
        }
        assert.deepEqual(after, replay(reference.events, i+1))
      }
    }
  }
})

test('演算结果与讲义一致，短路确实跳过除法', () => {
  const values = notes.map(n => execute(compile(n.example.code)).memory)
  assert.equal(values[0].get('data[1]'), 14)
  assert.equal(values[1].get('n'), 9)
  assert.equal(values[2].get('i2'), 5)
  assert.equal(values[3].get('sum'), 11)
  assert.equal(values[3].has('x#2'), false)
  assert.equal(values[4].get('out'), 32)
  assert.equal(values[6].get('i'), 12)
  assert.equal(values[7].get('out'), 3)
  assert.deepEqual([values[8].get('a[0]'),values[8].get('a[1]')], [7.5,2.5])
  for (const d of [0,3,6]) {
    const program = compile(notes[5].example.code.replace('d = 0;', 'd = ' + d + ';'))
    const { events, memory, error } = execute(program)
    assert.equal(error, undefined)
    const division = program.code.findIndex(o => o.op === 'binary' && o.operator === '/')
    assert.ok(division >= 0)
    assert.equal(events.some(e => e.pc === division), d !== 0)
    assert.equal(memory.get('keep'), d === 3)
  }
})
