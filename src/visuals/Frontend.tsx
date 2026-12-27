import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { animate, motion } from 'motion/react'
import { scan, type Token } from '@/compiler/lexer'
import { parse, typeName, type SymbolInfo } from '@/compiler/parser'
import { children, nodeInfo, nodeLabel, treeRows, walkAST, type TreeNode } from '@/compiler/inspect'
import { compile, replay, type Value, type Instruction } from '@/compiler/ir'
import { execution, type Execution } from '@/lab/appendix'
import type { VisualProps } from './types'
import './Frontend.css'

type Run = Pick<VisualProps, 'index' | 'previous' | 'jump' | 'reduced' | 'speed'>
const ease = [0.24, 0.77, 0.18, 1] as const
const time = (r: Run, seconds: number) => r.reduced ? 0 : seconds / Math.max(.5, r.speed)
const clip = (value: string, length = 18) => Array.from(value).length <= length
  ? value : Array.from(value).slice(0, length - 1).join('') + '…'
const at = (token: Token) => '第 ' + token.line + ' 行，第 ' + token.col + ' 列'

/** Keep the active object visible without moving the page or taking keyboard focus. */
function useFollow(r: Run, selector: string, axis: 'x' | 'y' | 'both' = 'x') {
  const ref = useRef<HTMLDivElement>(null)
  const duration = time(r, .48)
  useLayoutEffect(() => {
    const viewport = ref.current
    if (!viewport) return
    let stop = () => {}
    function follow(smooth: boolean) {
      stop()
      const item = viewport?.querySelector<HTMLElement>(selector)
      if (!viewport || !item) return
      const outer = viewport.getBoundingClientRect(), inner = item.getBoundingClientRect()
      const x = viewport.scrollLeft, y = viewport.scrollTop
      const dx = axis === 'y' ? 0 : inner.left + inner.width / 2 - outer.left - outer.width / 2
      const dy = axis === 'x' ? 0 : inner.top + inner.height / 2 - outer.top - outer.height / 2
      const toX = Math.max(0, Math.min(viewport.scrollWidth - viewport.clientWidth, x + dx))
      const toY = Math.max(0, Math.min(viewport.scrollHeight - viewport.clientHeight, y + dy))
      const move = (p: number) => {
        viewport.scrollLeft = x + (toX - x) * p
        viewport.scrollTop = y + (toY - y) * p
      }
      if (!smooth || !duration || (Math.abs(toX - x) < 1 && Math.abs(toY - y) < 1)) {
        move(1)
        return
      }
      const animation = animate(0, 1, { duration, ease, onUpdate: move })
      stop = () => animation.stop()
    }
    follow(r.previous !== r.index)
    let width = viewport.clientWidth, height = viewport.clientHeight
    const resize = new ResizeObserver(() => {
      if (width === viewport.clientWidth && height === viewport.clientHeight) return
      width = viewport.clientWidth
      height = viewport.clientHeight
      follow(false)
    })
    resize.observe(viewport)
    const cancel = () => stop()
    viewport.addEventListener('pointerdown', cancel)
    viewport.addEventListener('wheel', cancel, { passive: true })
    return () => {
      cancel()
      resize.disconnect()
      viewport.removeEventListener('pointerdown', cancel)
      viewport.removeEventListener('wheel', cancel)
    }
  }, [r.index, r.previous, duration, selector, axis])
  return ref
}

type Source = { source: string; tokens: Token[]; steps: Map<number, number>; phases?: Phase[] }
type Piece = { text: string; token?: Token }
function linesOf(source: string, tokens: Token[]) {
  const lines: Piece[][] = [[]]
  let offset = 0
  for (const token of tokens) {
    const gap = source.slice(offset, token.start).split('\n')
    gap.forEach((text, i) => {
      if (i) lines.push([])
      if (text) lines[lines.length - 1].push({text})
    })
    lines[lines.length - 1].push({text: token.word, token})
    offset = token.start + token.word.length
  }
  return lines
}

/** Each source occurrence has its own offset. Same-spelled names from separate
 * blocks, or operators repeated on one line, therefore remain distinguishable. */
function Editor({ run, model, active, linked, span, label = '源程序', includeEnd = false }: {
  run: Run; model: Source; active: Token; linked?: Set<number>; span?: [number, number]
  label?: string; includeEnd?: boolean
}) {
  const ref = useFollow(run, '[data-fe-here="' + active.start + '"]', 'both')
  const lines = useMemo(() => linesOf(model.source, model.tokens), [model.source, model.tokens])
  return <div className="fea-editor">
    <div className="fea-pane-title"><b>{label}</b><span>{at(active)}</span></div>
    <div className="fea-source fea-scroll" role="group" aria-label="源程序，选择词素定位相关步骤" data-pan="" ref={ref}>
      {lines.map((line, i) => <div key={i} className="fea-line" data-current={i+1 === active.line || undefined}>
        <span className="fea-ln" aria-hidden>{i + 1}</span><code>
          {line.map(({ token, text }, j) => {
            if (!token) return <span className="fea-comment" key={j}>{text.replace(/\r$/, '')}</span>
            if (token.kind === '结束' && !includeEnd) return null
            const step = model.steps.get(token.start)
            const here = active.start === token.start
            const included = span && token.start >= span[0] && token.start <= span[1]
            const props = {
              className: 'fea-word' + (here ? ' fea-current' : linked?.has(token.start) ? ' fea-linked' : included ? ' fea-included' : ''),
              'data-fe-here': here ? active.start : undefined, 'data-kind': token.kind,
              title: at(token) + ' · ' + token.word + (step === undefined ? '' : ' · 第 ' + (step + 1) + (model.phases ? ' 项' : ' 步'))
            }
            return step === undefined
              ? <span key={j} {...props}>{text}</span>
              : <button key={j} type="button" {...props} aria-current={here ? 'step' : undefined}
                  onClick={() => run.jump(step)}>{text}</button>
          })}
        </code>
      </div>)}
    </div>
  </div>
}

/** Compiler Explorer style source mapping. Pin both ends to real visible rows.
 * Scroll and resize events update the wire, without scrolling the host page. */
function SourceLink({run, anchor}: {run: Run; anchor: number}) {
  const ref = useRef<SVGSVGElement>(null)
  useLayoutEffect(() => {
    const svg = ref.current, parent = svg?.parentElement
    if (!svg || !parent) return
    const from = parent.querySelector<HTMLElement>('[data-fe-here]')
    const to = parent.querySelector<HTMLElement>('[data-fe-target]')
    if (!from || !to) return
    const update = () => {
      const s = svg.getBoundingClientRect()
      const a = from.getBoundingClientRect(), b = to.getBoundingClientRect()
      const y1 = a.top - s.top + a.height / 2, y2 = b.top - s.top + b.height / 2
      const w = s.width
      const inView = (target: HTMLElement, center: number) => {
        const box = target.closest('.fea-scroll')?.getBoundingClientRect()
        return !box || (center >= box.top && center <= box.bottom)
      }
      const visible = w > 0 && inView(from, y1 + s.top) && inView(to, y2 + s.top)
      const d = visible ? 'M0 ' + y1 + ' C' + w * .55 + ' ' + y1 + ' ' + w * .45 + ' ' + y2 + ' ' + w + ' ' + y2 : ''
      svg.querySelectorAll('path').forEach(p => p.setAttribute('d',d))
    }
    update()
    const observer = new ResizeObserver(update)
    for (const el of [svg,from,to]) observer.observe(el)
    parent.addEventListener('scroll',update,true)
    return () => {
      observer.disconnect()
      parent.removeEventListener('scroll',update,true)
    }
  }, [run.index, anchor])
  const reverse = run.index < run.previous
  return <svg className="fea-mapping" ref={ref} aria-hidden>
    <path fill="none" stroke="var(--blue)" strokeOpacity=".36" strokeWidth="1.3"/>
    {!run.reduced && run.index !== run.previous && <motion.path key={run.index + '-' + anchor}
      fill="none" stroke="var(--blue)" strokeWidth="2.1"
      initial={{ pathLength: 0, pathOffset: reverse ? 1 : 0 }}
      animate={{ pathLength: 1, pathOffset: 0, opacity: [1,1,0] }}
      transition={{ duration: time(run,.56), ease }}/>}
  </svg>
}

const pairs: Record<string, string> = { '&&': 'AND', '||': 'OR', '==': 'EQ', '!=': 'NE', '<=': 'LE', '>=': 'GE' }
const visible = (c?: string) => c === ' ' ? '␣' : c === '\n' ? '↵' : c === '\t' ? '⇥' : c === '\r' ? '␍' : c
function classify(token: Token, prior: Token[]) {
  const w = token.word
  switch (token.kind) {
    case '标识符': return ['ID', prior.some(t => t.kind === '标识符' && t.word === w)
      ? '再次读到同一拼写，复用名字' : '完整拼写未命中保留字，登记名字']
    case '基本类型': return ['BASIC', '查保留字表，取出对应的类型']
    case '关键字': return [w.toUpperCase(), '整段拼写命中保留字表']
    case '实数': return ['REAL', '读到小数点，继续收集小数位']
    case '整数': return ['NUM', '连续读取数字，按十进制累积']
    case '运算符': return pairs[w] ? [pairs[w], '第二个字符匹配，合成一个运算符']
      : [w, '!=<>'.includes(w) ? '后面没有等号，保留单字符运算符' : '返回单字符运算符']
    case '界符': return [w, '界符本身就能标明类别']
    case '结束': return ['EOF', '源字符已读完，发出结束标记']
  }
}
type CellGroup = { value: string; start: number; step?: number; eof?: boolean }
function scanModel(source: string, tokens: Token[]) {
  let last = 0
  const groups: CellGroup[] = []
  const steps = new Map<number, number>()
  tokens.forEach((token, step) => {
    if (last < token.start) groups.push({ start: last, value: source.slice(last, token.start) })
    groups.push({ value: token.word, start: token.start, step, eof: token.kind === '结束' })
    steps.set(token.start, step)
    last = token.start + token.word.length
  })
  return { kind: 'scan' as const, source, tokens, steps, groups, count: tokens.length }
}
function CharGroup({ group, run, boundary }: { group: CellGroup; run: Run; boundary: number }) {
  const isCurrent = group.step === run.index
  let offset = group.start
  const content = (group.eof ? ['EOF'] : Array.from(group.value)).map((c, i) => {
    const start = offset
    offset += c.length
    return <span key={i} data-offset={start}
      className={'fea-cell' + (i === 0 && group.start === boundary && !isCurrent ? ' fea-following' : '')}>
      {visible(c)}
    </span>
  })
  if (group.step === undefined) return <span className="fea-gap" title="跳过空白或注释">{content}</span>
  const forward = run.index > run.previous
  return <button type="button" className={'fea-lexeme' + (isCurrent ? ' fea-selected' : '')}
    aria-label={'第 ' + (group.step + 1) + ' 步，' + group.value}
    aria-current={isCurrent ? 'step' : undefined} title={group.value + ' · 定位到第 ' + (group.step + 1) + ' 步'}
    onClick={() => run.jump(group.step!)}>
    {content}
    {isCurrent && !run.reduced && !group.eof && run.index !== run.previous &&
      <motion.i className="fea-scan-head" aria-hidden initial={{ left: forward ? '0%' : '100%' }}
        animate={{ left: forward ? '100%' : '0%', opacity: [1, 1, 0] }} transition={{ duration: time(run, .5), delay: time(run, .14), ease }}/>}
  </button>
}
function Tokenizer({ model, run }: { model: ReturnType<typeof scanModel>; run: Run }) {
  const ref = useFollow(run, '.fea-selected')
  const stream = useFollow(run, '.fea-fresh')
  const token = model.tokens[run.index]
  const emitted = model.tokens.slice(0, run.index + 1)
  const [tag, decision] = classify(token, emitted.slice(0, -1))
  const end = token.kind === '结束' ? token.start : token.start + token.word.length
  const after = model.source.codePointAt(end)
  const next = after === undefined ? 'EOF' : visible(String.fromCodePoint(after))
  const moved = run.index !== run.previous && !run.reduced
  return <div className="fea-scanner">
    <div className="fea-lex-area">
      <Editor model={model} run={run} active={token} includeEnd/>
      <SourceLink run={run} anchor={token.start}/>
      <div className="fea-loupe">
        <div className="fea-pane-title"><b>字符偏移</b><code>[{token.start}, {end})</code></div>
        <div className="fea-tape fea-scroll" role="group" aria-label="源字符带，选择词素查看识别步骤" data-pan="" ref={ref}>
          <div className="fea-chars" data-fe-target="">
            {model.groups.map(g => <CharGroup group={g} key={g.start} run={run} boundary={end}/>)}
          </div>
        </div>
        <div className="fea-station">
          <div><span>词素</span><code title={token.word}>{token.kind === '结束' ? '∅' : clip(token.word, 14)}</code></div>
          <motion.div key={run.index} initial={moved ? { y: -6 } : false}
            animate={{ y: 0 }} transition={{ duration: time(run, .29), delay: time(run, .39), ease }}>
            <span>{token.kind}</span><b>{tag}</b>
          </motion.div>
          <div><span>后继字符</span><code>{token.kind === '结束' ? '—' : next}</code></div>
        </div>
        <div className="fea-rule">{decision}</div>
      </div>
    </div>
    <div className="fea-stream">
      <div className="fea-port">单元流 <small>→ Parser</small></div>
      <div className="fea-scroll" data-pan="" ref={stream} role="group" aria-label="已经识别的词法单元">
        <div className="fea-token-list">{emitted.map((t, i) => {
          const active = i === run.index
          return <motion.button key={t.start} type="button" className={active ? 'fea-fresh' : ''}
            initial={active && moved ? { x: 12, y: -7 } : false}
            animate={{ x: 0, y: 0 }}
            transition={{ duration: time(run, .32), delay: time(run, .6), ease }}
            onClick={() => run.jump(i)} title={at(t) + ' · ' + t.word + ' · ' + t.kind}
            aria-current={active ? 'step' : undefined}>
            <b>{clip(t.word, 14)}</b><span>{t.kind}</span>
          </motion.button>
        })}</div>
      </div>
    </div>
  </div>
}

type Environment = { id: number; open: number; entries: SymbolInfo[] }
type EnvAction = '进入块' | '退出块' | '登记声明' | '查找名字'
function scopeModel(source: string, tokens: Token[]) {
  const { symbols, size } = parse(tokens)
  const declaration = new Map(symbols.map(s => [s.at.start, s]))
  const steps = new Map<number, number>()
  const stack: Environment[] = []
  const events = tokens.filter(t => t.kind === '标识符' || t.word === '{' || t.word === '}')
  let serial = 0
  const snapshots = events.map((token, i) => {
    steps.set(token.start, i)
    let action: EnvAction, symbol = declaration.get(token.start)
    let subject: Environment | undefined
    if (token.word === '{') {
      action = '进入块'
      subject = { id: ++serial, open: i, entries: [] }
      stack.unshift(subject)
    } else if (token.word === '}') {
      action = '退出块'
      subject = stack.shift()
    } else if (symbol) {
      action = '登记声明'
      subject = stack[0]
      subject.entries.push(symbol)
    } else {
      action = '查找名字'
      for (const env of stack) {
        symbol = env.entries.find(entry => entry.name === token.word)
        if (symbol) { subject = env; break }
      }
    }
    return { token, action, symbol, subject, chain: [...stack] }
  })
  return { kind: 'scope' as const, source, tokens, steps, symbols, size, snapshots, count: snapshots.length }
}
type ScopeModel = ReturnType<typeof scopeModel>
function EnvRow({ run, model, env, level, hit, visible }: {
  run: Run; model: ScopeModel; env: Environment; level: number; hit: number; visible: Set<SymbolInfo>
}) {
  const ref = useFollow(run, '[data-fe-hit]')
  const { symbol, token, action } = model.snapshots[run.index]
  const entries = env.entries.filter(entry => entry.at.start <= token.start)
  const top = level === 0
  const target = level === hit
  const searching = action === '查找名字'
  const visited = level <= hit && searching
  const delay = time(run, Math.min(.52, level * .17))
  const isNew = top && action === '进入块' && run.previous !== run.index && !run.reduced
  return <motion.div className={'fea-env' + (target ? ' fea-target' : '') + (visited ? ' fea-visited' : '')}
    layout={run.reduced ? false : 'position'} initial={isNew ? { x: -7 } : false}
    animate={{ x: 0 }} transition={{ duration: time(run, .38), ease }}>
    <div className="fea-link" data-fe-target={top || undefined}>
      {!top && <span className="fea-prev">
        <span aria-hidden>↓</span>prev
        {visited && !run.reduced && run.index !== run.previous &&
          <motion.i key={run.index} initial={{ y: -19 }} animate={{ y: 11 }}
            transition={{ duration: time(run, .21), delay, ease }}/>}
      </span>}
      <button type="button" title={'定位到进入环境 E' + env.id + ' 的步骤'} onClick={() => run.jump(env.open)}>
        {top && <small>top</small>}E{env.id}
      </button>
    </div>
    <div className="fea-drawer">
      <div data-pan="" className="fea-bindings fea-scroll" ref={ref}>
        {!entries.length && <span className="fea-empty">{env.entries.length ? '尚未登记声明' : '本块无声明'}</span>}
        {entries.map(s => {
          const selected = symbol === s
          const shadowed = !visible.has(s)
          return <motion.button key={s.key} type="button"
            initial={selected && action === '登记声明' && !run.reduced && run.previous !== run.index ? { x: -16 } : false}
            animate={{ x: 0 }} transition={{ duration: time(run, .38), ease }}
            className={shadowed ? 'fea-shadowed' : ''} data-fe-hit={selected || undefined}
            onClick={() => run.jump(model.steps.get(s.at.start)!)}
            title={s.key + ' · ' + typeName(s) + ' · 偏移 ' + s.offset + ' 字节 · ' + at(s.at) + (shadowed ? ' · 已被遮蔽' : '')}>
            <b>{clip(s.key, 13)}</b>
            <code>{clip(typeName(s), 14)}</code>
            <span>{shadowed ? '遮蔽' : '+' + s.offset}</span>
          </motion.button>
        })}
      </div>
      {visited && <motion.span key={run.index} initial={!run.reduced && run.index !== run.previous ? { scale: .72 } : false}
        animate={{ scale: 1 }} transition={{ delay, duration: time(run, .3), ease }}
        className="fea-query">{target ? '命中' : '未找到'}</motion.span>}
    </div>
  </motion.div>
}
function Scope({ model, run }: { model: ScopeModel; run: Run }) {
  const { token, symbol, subject, action, chain } = model.snapshots[run.index]
  const hit = action === '退出块' ? 0 : chain.findIndex(e => e === subject)
  const stack = useFollow(run, '.fea-target', 'y')
  const memory = useFollow(run, '[data-fe-address]')
  const ids = new Map<string, SymbolInfo>()
  const alive = new Set<SymbolInfo>()
  for (const env of chain) for (const s of env.entries) {
    if (s.at.start > token.start) continue
    if (!ids.has(s.name)) ids.set(s.name, s)
    alive.add(s)
  }
  const visible = new Set(ids.values())
  const used = model.symbols.reduce((total, s) => s.at.start <= token.start ? total + s.width : total, 0)
  const links = new Set(symbol ? model.snapshots.filter(s => s.symbol === symbol).map(s => s.token.start) : [])
  const explanation = action === '退出块' ? '退出 E' + subject?.id + (chain.length ? '，恢复 E' + chain[0].id : '，环境链已清空')
    : action === '进入块' ? '建立 E' + subject?.id + (chain.length > 1 ? '，prev 指向 E' + chain[1].id : '，prev 为空')
    : (action === '登记声明' ? '写入 E' + subject?.id : hit ? '沿 prev 查找 ' + hit + ' 层，命中 E' + subject?.id : '本层命中 E' + subject?.id)
  return <div className="fea-scope">
    <div className="fea-scope-overview">
      <Editor model={model} run={run} active={token} linked={links}/>
      <SourceLink run={run} anchor={token.start}/>
      <div className="fea-environment">
        <div className="fea-pane-title"><b>环境链</b><span>{action}</span></div>
        <div className="fea-stack fea-scroll" data-pan="" ref={stack} role="group" aria-label="当前环境及其外层环境">
          {!chain.length && <div className="fea-closed">
            <b data-fe-target="">top = null</b><span>所有块都已退出</span>
          </div>}
          {chain.map((env, level) => <EnvRow key={env.id} {...{ run, model, env, level, hit, visible }}/>)}
        </div>
        <div className="fea-result">
          {symbol && <strong title={symbol.key}>{clip(symbol.key)}</strong>}
          <span>{explanation}</span>
          {symbol ? <p><button type="button" title="跳到声明处" onClick={() => run.jump(model.steps.get(symbol.at.start)!)}>
            {typeName(symbol)} · 声明于 {symbol.at.line}:{symbol.at.col}</button> · 偏移 {symbol.offset}，宽 {symbol.width} 字节</p>
            : <p>当前可见 {visible.size} 个名字</p>}
        </div>
      </div>
    </div>
    {model.symbols.length > 0 && <div className="fea-storage">
      <div className="fea-storage-label">
        <span>偏移量 · 字节</span>
        <span>已分配 <b>{used}</b> / {model.size}</span>
      </div>
      <div className="fea-scroll" data-pan="" ref={memory}>
        <div className="fea-bytes" role="group" aria-label="声明的存储位置，选择区段回到声明处">
          {model.symbols.map(s => {
            const current = symbol === s
            const state = s.at.start > token.start ? '待分配' : !alive.has(s) ? '已退出' : !visible.has(s) ? '已遮蔽' : '可见'
            const tip = s.key + ' · ' + state + ' · 字节 ' + s.offset + '–' + (s.offset + s.width - 1)
            return <button type="button" key={s.key} title={tip} aria-label={tip} data-state={state}
              data-fe-address={current || undefined} style={{ flexGrow: s.width }}
              onClick={() => run.jump(model.steps.get(s.at.start)!)}>
              {current && !run.reduced && run.index !== run.previous &&
                <motion.i key={run.index} initial={{ scaleX: 0 }} animate={{ scaleX: 1 }}
                  transition={{ duration: time(run, .46), delay: time(run, Math.min(.5, hit * .17)), ease }}/>}
              <b>{s.offset}</b><span>{clip(s.key, 9)}</span><small>{s.width} B</small>
            </button>
          })}
        </div>
      </div>
    </div>}
  </div>
}

type ASTPosition = {
  node: TreeNode; index: number; anchor: Token; start: number; end: number
  inputs: ASTPosition[]; label: string; width: number; subtree: number; x: number; y: number
}
function astModel(source: string, tokens: Token[]) {
  const { root } = parse(tokens)
  const nodes = walkAST(root)
  const locations = new Map<TreeNode, ASTPosition>()
  const steps = new Map<number, number>()
  const delimiters: number[] = []
  const close = new Map<number, number>()
  const tokenIndex = new Map<number, number>()
  tokens.forEach((t, i) => {
    tokenIndex.set(t.start, i)
    if (['[', '(', '{'].includes(t.word)) delimiters.push(i)
    if ([']', ')', '}'].includes(t.word)) close.set(delimiters.pop()!, i)
  })
  const gap = 16
  const positions = nodes.map((node, index) => {
    const inputs = children(node).map(child => locations.get(child)!)
    const atIndex = tokenIndex.get(node.at.start)!
    let anchor = node.at
    let last = atIndex
    if (node.kind === 'block') last = close.get(atIndex)!
    if (node.kind === 'access') {
      for (const _ of node.indices) last = close.get(last + 1)!
    }
    if (node.kind === 'assign') {
      // The parser stores the start of the statement on Assign. Aim at '=' so
      // selecting its destination still goes to the distinct access node.
      anchor = tokens[tokenIndex.get(inputs[0].end)! + 1]
    }
    const start = Math.min(node.at.start, ...inputs.map(p => p.start))
    const end = Math.max(tokens[last].start, ...inputs.map(p => p.end))
    const label = clip(nodeLabel(node).replaceAll('[ ]', '[]'), 10)
    const width = Math.max(38, Array.from(label).reduce((w, c) => w + (c.charCodeAt(0) > 255 ? 15 : 9), 20))
    const subtree = Math.max(width, inputs.reduce((sum, p) => sum + p.subtree + gap, -gap))
    const row: ASTPosition = { node, index, anchor, start, end, inputs, label, width, subtree, x: 0, y: 0 }
    locations.set(node, row)
    steps.set(anchor.start, index)
    return row
  })
  const top = positions[positions.length - 1]
  let levels = 0
  function place(p: ASTPosition, x: number, depth: number) {
    levels = Math.max(levels, depth)
    p.x = x + p.subtree / 2
    p.y = depth
    const group = p.inputs.reduce((sum, child) => sum + child.subtree + gap, -gap)
    let childX = x + (p.subtree - group) / 2
    for (const child of p.inputs) {
      place(child, childX, depth + 1)
      childX += child.subtree + gap
    }
  }
  place(top, 16, 0)
  const dy = Math.max(53, Math.min(79, 216 / Math.max(1, levels)))
  positions.forEach(p => { p.y = 28 + p.y * dy })
  return { kind: 'ast' as const, source, tokens, steps, positions, width: top.subtree + 32,
    height: levels * dy + 56, count: nodes.length }
}
function nodeKind(node: TreeNode) {
  switch (node.kind) {
    case 'assign': return '赋值'
    case 'literal': return '常量'
    case 'access': return node.indices.length ? '数组访问' : '标识符'
    case 'binary': return '二元运算'
    case 'unary': return '一元运算'
    case 'block': return '程序块'
    case 'if': return '条件语句'
    case 'do': case 'while': return '循环'
    case 'empty': return '空语句'
    case 'break': return '跳出循环'
  }
}
function AST({ model, run }: { model: ReturnType<typeof astModel>; run: Run }) {
  const viewport = useFollow(run, '.fea-node-now', 'both')
  const focus = model.positions[run.index]
  const { width, height } = model
  const moving = run.previous !== run.index && !run.reduced
  const incoming = new Set(focus.inputs)
  const [preview, setPreview] = useState<{step: number; target: number} | null>(null)
  const pointed = preview?.step === run.index ? model.positions[preview.target] ?? focus : focus
  const reverse = run.previous > run.index
  const highlight = (position: ASTPosition) => setPreview({step: run.index, target: position.index})
  return <div className="fea-ast">
    <Editor run={run} model={model} active={pointed.anchor} span={[pointed.start, pointed.end]}/>
    <div className="fea-branches">
    <div className="fea-pane-title"><b>{nodeKind(pointed.node)}</b><span>{nodeInfo(pointed.node)}</span></div>
    <div data-pan="" ref={viewport} role="group" aria-label="按子结点优先的顺序建树，虚线表示尚未组合的部分"
      className="fea-treepan fea-scroll">
      <div className="fea-tree" style={{ minWidth: width, maxWidth: Math.max(290, width * 1.8), height }}>
        <svg width="100%" height={height} viewBox={'0 0 ' + width + ' ' + height} preserveAspectRatio="none" aria-hidden>
          {model.positions.flatMap(p => p.inputs.map(child => {
            const mid = (child.y + p.y) / 2
            const d = 'M' + child.x + ' ' + (child.y - 15) + ' C' + child.x + ' ' + mid + ' ' + p.x + ' ' + mid + ' ' + p.x + ' ' + (p.y + 15)
            const future = p.index > run.index
            return <g key={child.index}>
              <path d={d} vectorEffect="non-scaling-stroke" stroke={future ? 'var(--edge)' : 'var(--fea-wire)'}
                strokeOpacity={future ? .67 : 1} strokeWidth={future ? 1 : 1.2} strokeDasharray={future ? '3 4' : undefined}/>
              {p === focus && <motion.path d={d} vectorEffect="non-scaling-stroke" stroke="var(--blue)"
                strokeLinecap="round" strokeWidth={1.9} initial={moving ? { pathLength: 0, pathOffset: reverse ? 1 : 0 } : false}
                animate={{ pathLength: 1, pathOffset: 0 }} transition={{ duration: time(run, .55), ease }}/>}
            </g>
          }))}
        </svg>
        {model.positions.map(p => {
          const active = p === focus
          const input = incoming.has(p)
          const state = active ? 'now' : input ? 'child' : p.index > run.index ? 'pending' : 'done'
          const caption = nodeKind(p.node) + ' ' + nodeLabel(p.node) + ' · ' + nodeInfo(p.node) + ' · 第 ' + (p.index + 1) + ' 步'
          return <button key={p.index} type="button" className={'fea-node fea-node-' + state}
            style={{ left: (100 * p.x / width) + '%', top: p.y, width: p.width }}
            title={caption} aria-label={caption} aria-current={active ? 'step' : undefined}
            data-pointed={pointed === p && pointed !== focus || undefined}
            onPointerEnter={e => { if (e.pointerType === 'mouse') highlight(p) }} onPointerLeave={() => setPreview(null)}
            onFocus={() => highlight(p)} onBlur={() => setPreview(null)} onClick={() => run.jump(p.index)}>
            <motion.span key={state} initial={active && moving ? { y: p.inputs.length ? 12 : -10, scale: .85 } : false}
              animate={{ y: 0, scale: 1 }} transition={{ duration: time(run, .35), delay: time(run, p.inputs.length ? .27 : 0), ease }}>
              {p.label}
            </motion.span>
          </button>
        })}
      </div>
    </div>
    <div className="fea-tree-legend">
      <span>已构造 {run.index + 1} / {model.count} 个结点</span>
      <span className="fea-later">待组合</span>
    </div>
    </div>
  </div>
}

// A.5–A.7, A.9 share the same finite execution trace. Use the before-image for
// operands and the after-image for destinations, including repeated loop writes.
type Port = { name: string; value: string; step?: number; muted?: boolean }
type OperationView = { operator: string; inputs: Port[]; outputs: Port[]; detail: string }
const format = (value?: Value) => value === undefined ? '未赋值' : String(value)
function operationView(vm: Execution, before: Map<string, Value>): OperationView {
  const { run: { events }, program, end } = vm
  const event = events[end - 1]
  const op = program.code[event.pc]
  const input = (arg: Value | string): Port => {
    if (typeof arg !== 'string') return { name: '常量', value: String(arg) }
    let n = end - 2
    while (n >= 0 && events[n].write?.key !== arg && events[n].reset !== arg) n--
    return { name: arg, value: format(before.get(arg)), step: n < 0 ? undefined : n }
  }
  const dest = (pc: number, name: string): Port => ({
    name, value: pc === program.code.length ? '结束' : '指令 ' + (pc + 1),
    step: pc === event.next && end < events.length ? end : undefined, muted: pc !== event.next
  })
  const write = event.write
  let outputs: Port[] = write ? [{ name: write.key, value: format(write.value) }] : []
  let inputs: Port[] = []
  let operator = ''
  let detail = write?.before !== undefined ? write.key + ' 的原值为 ' + format(write.before) :
    write?.key.startsWith('%') ? '先保存中间结果，供后续指令引用' : '本次写入前还没有值'
  switch (op.op) {
    case 'decl':
      operator = '登记'
      inputs = [{ name: typeName(op.symbol), value: op.symbol.width + ' 字节' }]
      outputs = [{ name: op.symbol.key, value: '未赋值' }]
      detail = '分配字节区间 [' + op.symbol.offset + ', ' + (op.symbol.offset + op.symbol.width) + ')'
      break
    case 'leave':
      operator = '退出'
      inputs = [op.symbol.shape.length ? { name: op.symbol.key, value: '数组' } : input(op.symbol.key)]
      outputs = [{ name: '局部绑定', value: '移除' }]
      detail = '离开块后，该声明不再可见'
      break
    case 'label':
      operator = '接续'
      inputs = [{ name: '标号', value: op.name }]
      outputs = [dest(event.next, '顺序执行')]
      detail = '第 ' + events.slice(0, end).filter(e => e.pc === event.pc).length + ' 次到达 ' + op.name
      break
    case 'goto': {
      operator = '跳转'
      inputs = [{ name: '当前指令', value: String(event.pc + 1) }]
      outputs = [dest(event.next, op.name)]
      const distance = event.next - event.pc - 1
      detail = distance < 0 ? '向前回跳，重新到达 ' + op.name
        : distance > 0 ? '沿这条路径跳过 ' + distance + ' 条记录' : '下一条记录就是目标标号'
      break
    }
    case 'branch': {
      operator = '判定'
      const target = program.code.findIndex(o => o.op === 'label' && o.name === op.name)
      inputs = [input(op.arg)]
      outputs = [dest(target, '真 · ' + op.name), dest(event.pc + 1, '假 · 顺序')]
      detail = target === event.next ? '条件成立，去 ' + op.name : '条件为假，进入下一条指令'
      break
    }
    case 'binary':
      operator = op.operator
      inputs = [input(op.left), input(op.right)]
      detail = '结果类型 ' + op.type + (write?.before !== undefined ? ' · 原值 ' + write.before : '')
      break
    case 'cast': case 'unary': case 'copy':
      operator = op.op === 'cast' ? '转换' : op.op === 'unary' ? '−' : '复制'
      inputs = [input(op.arg)]
      detail = '写入 ' + op.type + ' 类型的临时值'
      break
    case 'check':
      operator = '检查'
      inputs = [input(op.arg)]
      outputs = [{ name: '合法范围', value: '[0, ' + op.limit + ')' }]
      detail = op.symbol.key + ' 第 ' + (op.dim + 1) + ' 维下标有效'
      break
    case 'load': {
      operator = '读取'
      const key = event.read.find(k => k.startsWith(op.symbol.key + '['))
      inputs = [input(op.offset), ...(key ? [input(key)] : [])]
      detail = op.symbol.key + ' 的基址加 ' + inputs[0].value + ' 字节'
      break
    }
    case 'store':
      operator = '写入'
      inputs = [input(op.arg)]
      if (op.offset !== undefined) {
        inputs.unshift(input(op.offset))
        detail = '偏移 ' + inputs[0].value + ' 字节' + (write?.before !== undefined ? ' · 原值 ' + write.before : '')
      }
      break
  }
  if (event.failure) {
    outputs = [{ name: '执行停止', value: '出错' }]
    detail = event.effects
  }
  return { inputs, outputs, operator, detail }
}

function codeWindow(length: number, pc: number, next: number) {
  const rows = Math.min(7, length)
  const lo = Math.min(pc, next), hi = Math.min(length - 1, Math.max(pc, next))
  if (hi - lo < rows) {
    const base = Math.max(0, Math.min(length - rows, Math.floor((hi + lo - rows + 1) / 2)))
    return Array.from({ length: rows }, (_, i) => base + i)
  }
  return pc < next ? [lo, lo + 1, lo + 2, lo + 3, -1, hi - 1, hi]
    : [lo, lo + 1, -1, hi - 3, hi - 2, hi - 1, hi]
}
function InstructionText({text}: {text: string}) {
  return <>{text.split(/(%t\d+|\b(?:local|end|check|if|goto|L\d+)\b)/).map((part, i) =>
    i % 2 ? <span key={i} className={part.startsWith('%') ? 'fea-temp' : 'fea-opcode'}>{part}</span> : part)}</>
}
function Instructions({ vm, run, selected, hover }: {
  vm: Execution; run: VisualProps; selected: number; hover: (pc: number | null) => void
}) {
  const arrow = useId()
  const { program: { code }, run: { events }, end } = vm
  const { pc, next, failure } = events[end - 1]
  const rows = codeWindow(code.length, pc, next)
  const y = rows.indexOf(pc) * 30 + 15
  const destY = rows.indexOf(next) * 30 + 15
  const bend = 'M3 ' + y + ' H15 Q24 ' + y + ' 24 ' + (y + Math.sign(destY - y) * 9) +
    ' V' + (destY - Math.sign(destY - y) * 9) + ' Q24 ' + destY + ' 15 ' + destY + ' H7'
  return <div className="fea-listing" role="group" aria-label="指令窗口，选择执行过的指令定位到相应步骤">
    <div className="fea-pane-title"><b>三地址代码</b><code>PC {pc+1}</code></div>
    <div className="fea-listing-window" onPointerLeave={() => hover(null)}>
      <motion.div aria-hidden className={'fea-pc' + (failure ? ' fea-failed' : '')} initial={false}
        animate={{ y: y - 14 }} transition={{ duration: time(run, .35), ease }}/>
      {rows.map((n, i) => {
        if (n < 0) return <div className="fea-ellipsis" key="ellipsis">··· 省略 {rows[i+1] - rows[i-1] - 1} 条 ···</div>
        const line = code[n]
        const executed = events.map((e, j) => e.pc === n ? j : -1).filter(j => j >= 0)
        const step = n === pc ? end - 1 : executed.find(j => j >= end) ?? executed.at(-1)
        const state = n === pc ? 'current' : n === next ? 'next' : step === undefined ? 'skip' : 'other'
        const tooltip = '指令 ' + (n + 1) + ' · ' + line.text + ' · ' + at(line.at) + (step === undefined ? ' · 本次运行未到达' : ' · 第 ' + (step + 1) + ' 步')
        return <motion.button type="button" key={n} title={tooltip} aria-label={tooltip}
          data-line={state} aria-current={n === pc ? 'step' : undefined}
          data-fe-target={n === selected || undefined}
          onPointerEnter={e => { if (e.pointerType === 'mouse') hover(n) }}
          onFocus={() => hover(n)} onBlur={() => hover(null)}
          onClick={() => { if (step === undefined) { run.pause(); hover(n) } else run.jump(step) }}
          layout={run.reduced ? false : 'position'} transition={{ duration: time(run, .26), ease }}>
          <span className="fea-ln">{n + 1}</span><code><InstructionText text={line.text}/></code>
        </motion.button>
      })}
      {destY > 0 && !failure && <svg className="fea-branch" width="32" height={rows.length * 30} aria-hidden>
        <defs><marker id={arrow} markerUnits="userSpaceOnUse" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
          <path d="M0 0 L8 4 L0 8Z" fill="var(--blue)"/>
        </marker></defs>
        <path d={bend} fill="none" stroke="var(--blue)" strokeWidth="1.25" markerEnd={'url(#' + arrow + ')'}/>
        <circle cx="3" cy={y} r="2.2" fill="var(--blue)"/>
        {!run.reduced && run.index !== run.previous && <motion.path key={run.index} d={bend} fill="none"
          stroke="var(--blue)" strokeWidth="2.25" strokeLinecap="round"
          initial={{ pathLength: .11, pathOffset: 0, opacity: 1 }} animate={{ pathLength: .11, pathOffset: 1, opacity: [1,1,0] }}
          transition={{ duration: time(run, .7), delay: time(run, .15), ease }}/>}
      </svg>}
    </div>
  </div>
}
function PortItem({ port, run, output }: { port: Port; run: Run; output: boolean }) {
  const title = port.name + ' · ' + port.value + (port.step === undefined ? '' : ' · 定位到第 ' + (port.step + 1) + ' 步')
  return <motion.button type="button" disabled={port.step === undefined} title={title}
    aria-label={title} data-dim={port.muted || undefined} onClick={() => port.step !== undefined && run.jump(port.step)}
    initial={!run.reduced && run.index !== run.previous && !port.muted ? { x: (run.index < run.previous ? -1 : 1) * (output ? -6 : 5) } : false}
    animate={{ x: 0 }} transition={{ duration: time(run, .24), delay: time(run, output ? .62 : 0), ease }}>
    <span>{port.name}</span><strong>{port.value}</strong>
  </motion.button>
}
function transferArc(p: Port, i: number, list: Port[], output: boolean, run: Run) {
  const row = list.length === 1 ? 64 : 32 + i * 64
  const d = output ? 'M285 64 C312 64 315 ' + row + ' 342 ' + row :
    'M138 ' + row + ' C165 ' + row + ' 168 64 195 64'
  const backwards = run.index < run.previous
  return <g key={(output ? 'out' : 'in') + i}>
    <path d={d} fill="none" stroke={p.muted ? 'var(--edge)' : 'var(--fea-wire)'}
      strokeWidth={1.2} strokeDasharray={p.muted ? '3 3' : undefined} vectorEffect="non-scaling-stroke"/>
    {!p.muted && <path d={'M' + (output ? 336 : 189) + ' ' + ((output ? row : 64) - 3) + ' l6 3 -6 3'}
      fill="none" stroke="var(--fea-wire)" strokeWidth="1.2" vectorEffect="non-scaling-stroke"/>}
    {!p.muted && !run.reduced && run.previous !== run.index &&
      <motion.path key={run.index} d={d} fill="none" stroke="var(--blue)" strokeWidth="2" vectorEffect="non-scaling-stroke"
        initial={{ pathLength: .26, pathOffset: backwards ? .72 : 0 }}
        animate={{ pathLength: .26, pathOffset: backwards ? 0 : .72, opacity: [0,1,1,0] }}
        transition={{ duration: time(run, .45), delay: time(run, output !== backwards ? .35 : 0), ease: 'easeInOut' }}/>}
  </g>
}

function memoryKeys(symbol: SymbolInfo, after: Map<string, Value>): string[] {
  if (!symbol.shape.length) return [symbol.key]
  const size = symbol.shape.reduce((a,b) => a*b, 1)
  if (size <= 8) {
    let keys = [symbol.key]
    for (const n of symbol.shape) keys = keys.flatMap(k => Array.from({ length: n }, (_, i) => k + '[' + i + ']'))
    return keys
  }
  const written = [...after.keys()].filter(k => k.startsWith(symbol.key + '['))
  return written.length ? written : [symbol.key + '[…]']
}
function RegisterStrip({ vm, run, after }: { vm: Execution; run: Run; after: Map<string, Value> }) {
  const ref = useFollow(run, '[data-fe-write], [data-fe-read]')
  const { run: { events }, program: { code }, end } = vm
  const event = events[end - 1]
  const owners = new Map<string, { symbol: SymbolInfo; step: number }>()
  const writes = new Map<string, number>()
  for (let i = 0; i < end; i++) {
    const e = events[i], op: Instruction = code[e.pc]
    if (op.op === 'decl' && !e.failure) owners.set(op.symbol.key, { symbol: op.symbol, step: i })
    if (op.op === 'leave' && !e.failure) owners.delete(op.symbol.key)
    if (e.write) writes.set(e.write.key, i)
  }
  const slots = [...owners.values()].flatMap(({ symbol, step }) =>
    memoryKeys(symbol, after).map(k => ({ k, step: Math.max(step, writes.get(k) ?? -1), name: symbol.key })))
  for (const k of after.keys()) if (k.startsWith('%')) slots.push({ k, name: k, step: writes.get(k)! })
  const hit = slots.some(s => s.k === event.write?.key || s.name === event.reset)
  return <div className="fea-registers">
    <span>变量值<small>执行后</small></span>
    <div className="fea-scroll" data-pan="" ref={ref}>
      <div className="fea-register-bank" role="group" aria-label="执行后的值，选择名字回到最近一次写入">
        {!slots.length && <span>没有活跃的存储项</span>}
        {slots.map(({ k, name, step }) => {
          const written = k === event.write?.key || name === event.reset
          const read = event.read.includes(k)
          const tip = k + ' · ' + format(after.get(k)) + ' · 回到第 ' + (step + 1) + ' 步'
          return <button type="button" key={k} data-fe-write={written || undefined} data-fe-read={!hit && read || undefined}
            data-status={written ? 'write' : read ? 'read' : k.startsWith('%') ? 'temp' : 'normal'}
            title={tip} aria-label={tip} onClick={() => run.jump(step)}>
            <b>{clip(k, 15)}</b>
            <motion.span key={written ? run.index : 'held'}
              initial={written && !run.reduced && run.index !== run.previous ? { y: -8, opacity: .35 } : false}
              animate={{ y: 0, opacity: 1 }} transition={{ duration: time(run, .28), delay: time(run, .69), ease }}>
              {clip(format(after.get(k)), 17)}
            </motion.span>
          </button>
        })}
      </div>
    </div>
  </div>
}
function ExecutionView({ vm, run }: { vm: Execution; run: VisualProps }) {
  const { run: { events }, end, program } = vm
  const before = replay(events, end - 1), after = replay(events, end)
  const { inputs, outputs, operator, detail } = operationView(vm, before)
  const event = events[end - 1]
  const op = program.code[event.pc]
  const [preview, setPreview] = useState<{ step: number; pc: number } | null>(null)
  const hover = (pc: number | null) => setPreview(pc == null ? null : { step: run.index, pc })
  const selected = !run.playing && preview?.step === run.index && program.code[preview.pc] ? preview.pc : event.pc
  const steps = new Map<number, number>()
  // A loop can map one source token to several dynamic instructions. Prefer
  // the next occurrence, then the latest already-executed occurrence.
  events.forEach((e, i) => {
    const key = program.code[e.pc].at.start
    if ((steps.get(key) ?? -1) <= run.index) steps.set(key, i)
  })
  const origin = program.code[selected].at
  return <div className="fea-vm">
    <div className="fea-exec">
      <Editor model={{source: vm.source, tokens: program.tokens, steps}} run={run} active={origin}/>
      <SourceLink run={run} anchor={selected}/>
      <Instructions vm={vm} run={run} selected={selected} hover={hover}/>
      <div className="fea-logic" data-error={!!event.failure || undefined}>
        <div className="fea-pane-title"><b>执行</b><code title={op.text}>{op.text}</code></div>
        <div className="fea-alu">
          <svg viewBox="0 0 480 128" preserveAspectRatio="none" aria-hidden>
            {inputs.map((p,i) => transferArc(p, i, inputs, false, run))}
            {outputs.map((p,i) => transferArc(p, i, outputs, true, run))}
          </svg>
          <div className="fea-inputs">{inputs.map((p,i) => <PortItem key={run.index+'-'+i} port={p} run={run} output={false}/>)}</div>
          <motion.b key={run.index} className="fea-operator" initial={run.reduced || run.previous === run.index ? false : { scale: .94 }}
            animate={{ scale: 1 }} transition={{ duration: time(run, .28), delay: time(run, .27), ease }}>{operator}</motion.b>
          <div className="fea-outputs">{outputs.map((p,i) => <PortItem key={run.index+'-'+i} port={p} run={run} output/>)}</div>
        </div>
        <p className="fea-exec-detail">{detail}</p>
      </div>
    </div>
    <RegisterStrip vm={vm} run={run} after={after}/>
  </div>
}

type Related = { token: Token; text: string; note: string; depth?: number }
type Phase = { title: string; result: string; entries: Related[] }
function phasesModel(id: string, source: string) {
  const { tokens, root, code, size, symbols } = compile(source)
  if (root.kind !== 'block') return
  const main = id === 'A.2'
  const tree = treeRows(root)
  const first: Related[] = main ? [
    { token: root.at, text: 'new Lexer()', note: '接收字符流' },
    { token: root.at, text: 'new Parser(lex)', note: 'look ← {' },
    { token: root.at, text: 'parse.program()', note: '调用 block()' }
  ] : [
    { token: root.at, text: '{', note: '进入外层块' },
    ...root.locals.map(s => ({ token: s.at, text: typeName(s) + ' ' + s.key, note: '声明' })),
    ...root.items.map(s => ({ token: s.at, text: nodeKind(s), note: '第 ' + s.at.line + ' 行' })),
    { token: tokens[tokens.length-2], text: '}', note: '退出外层块' }
  ]
  const phases: Phase[] = [
    { title: main ? 'Main' : '程序块', result: main ? '入口调用'
      : root.locals.length + ' 个声明 · ' + root.items.length + ' 条语句', entries: first },
    { title: main ? 'Lexer' : '单元流', result: (tokens.length - 1) + ' 个词法单元',
      entries: tokens.map(token => ({ token, text: token.word, note: token.kind })) },
    { title: main ? 'Env' : '符号表', result: symbols.length + ' 个声明 · ' + size + ' 字节',
      entries: symbols.map(s => ({ token: s.at, text: typeName(s) + ' ' + s.key, note: '层 ' + s.depth + ' · 偏移 ' + s.offset })) },
    { title: main ? 'Parser' : '语法树', result: tree.length + ' 个结点',
      entries: tree.map(({node,depth}) => ({token: node.at, text: nodeLabel(node), note: nodeInfo(node), depth})) },
    { title: main ? 'Stmt' : '中间代码', result: code.length + ' 条记录',
      entries: code.map((op, i) => ({ token: op.at, text: op.text, note: String(i + 1) })) }
  ]
  return { kind: 'overview' as const, main, source, tokens, phases, count: phases.length }
}
type PhasesModel = NonNullable<ReturnType<typeof phasesModel>>
function SourceLens({ model, run }: { model: PhasesModel; run: VisualProps }) {
  const phase = model.phases[run.index]
  const [selection, select] = useState({ selected: 0, previous: 0 })
  const { selected, previous } = selection
  const token = phase.entries[selected]?.token ?? model.tokens[0]
  const steps = new Map<number, number>()
  phase.entries.forEach((entry, i) => {
    if ((steps.get(entry.token.start) ?? -1) <= selected) steps.set(entry.token.start,i)
  })
  const correlate = (i: number) => { run.pause(); select({ selected: i, previous: selected }) }
  const localRun = { ...run, index: selected, previous, jump: correlate }
  const results = useFollow(localRun, '[data-fe-target]', 'both')
  const main = model.main && run.index === 0
  const end = model.tokens[model.tokens.length - 2].start
  return <div className="fea-correlate">
    <Editor run={localRun} model={{...model,steps}} active={token} label={model.main ? '标准输入' : '源程序'}
      includeEnd={run.index === 1} linked={main && selected === 2 ? new Set([end]) : undefined}
      span={main && selected === 0 ? [token.start, end] : undefined}/>
    <SourceLink run={localRun} anchor={selected}/>
    <div className="fea-relations">
      <div className="fea-pane-title"><b>{phase.title}</b><span>{phase.result}</span></div>
      <div className="fea-output-list fea-scroll" data-pan="" role="group" aria-label="定位对应的源位置"
        ref={results} data-section={run.index} data-main={model.main || undefined}>
        {!phase.entries.length && <span className="fea-none">{run.index === 2 ? '本程序没有声明' : '没有需要发出的指令'}</span>}
        {phase.entries.map(({ token: atToken, text, note, depth }, i) =>
          <motion.button type="button" key={i} aria-pressed={selected === i} data-fe-target={selected === i || undefined}
            title={text + ' · ' + note + ' · ' + at(atToken)} onClick={() => correlate(i)}
            initial={run.index === run.previous || run.reduced || i > 18 ? false : { x: run.index < run.previous ? 7 : -7 }}
            animate={{ x: 0 }} transition={{ duration: time(run, .34), delay: time(run, .08 + i * .018), ease }}>
            {depth !== undefined && depth > 0 && <i style={{ width: Math.min(7, depth) * 10 }} aria-hidden>↳</i>}
            <b>{text}</b><span>{note}</span>
          </motion.button>)}
      </div>
    </div>
  </div>
}
function Overview({ model, run }: { model: PhasesModel; run: VisualProps }) {
  return <div className="fea-phases">
    <div className="fea-rail" role="group" aria-label="选择需要追踪的前端构造">
      <motion.i aria-hidden initial={false} animate={{ x: (100 * run.index) + '%' }}
        transition={{ duration: time(run, .4), ease }}/>
      {model.phases.map((phase, i) => <button type="button" key={i}
        onClick={() => run.jump(i)} title={phase.result} aria-current={i === run.index ? 'step' : undefined}>
        {phase.title}
      </button>)}
    </div>
    <SourceLens key={run.index} model={model} run={run}/>
  </div>
}

function prepare(id: string, source: string) {
  if (typeof source !== 'string') return
  try {
    if (id === 'A.1' || id === 'A.2') return phasesModel(id, source)
    if (!['A.3', 'A.4', 'A.8'].includes(id)) return
    const tokens = scan(source)
    if (id === 'A.3') return scanModel(source, tokens)
    if (id === 'A.4') return scopeModel(source, tokens)
    if (id === 'A.8') return astModel(source, tokens)
  } catch {
    // Non-program/error frames have their own diagnostic in the original figure.
    return
  }
}
export default function Frontend(props: VisualProps) {
  const { id, index, values, fallback, frames, pause } = props
  const [detail, showDetail] = useState(false)
  const model = useMemo(() => prepare(id, values.source), [id, values.source])
  const vm = ['A.5', 'A.6', 'A.7', 'A.9'].includes(id) ? execution(props.fig) : undefined
  if (index < 0 || index >= frames.length) return fallback
  if (!vm && (!model || !model.count || model.count !== frames.length)) return fallback
  if (vm && (vm.end !== index + 1 || !vm.run.events[index])) return fallback
  const heading = vm ? 'IR · ' + vm.program.code.length + ' 条记录' : model?.kind === 'scan' ? 'Lexer.scan()'
    : model?.kind === 'scope' ? 'Env' : model?.kind === 'overview' ? model.main ? 'Main.main()' : 'program → block' : 'AST'
  let scene: ReactNode
  if (detail) scene = <div className="fea-inspect">{fallback}</div>
  else if (vm) scene = <ExecutionView vm={vm} run={props}/>
  else if (!model) return fallback
  else if (model.kind === 'overview') scene = <Overview model={model} run={props}/>
  else if (model.kind === 'scan') scene = <Tokenizer model={model} run={props}/>
  else if (model.kind === 'scope') scene = <Scope model={model} run={props}/>
  else scene = <AST model={model} run={props}/>
  return <div className="fea" data-still={props.reduced || undefined}>
    <div className="fea-top">
      <b>{heading}</b>
      <button type="button" aria-pressed={detail} title={detail ? '返回动态图解' : '查看当前步骤的原始数据'}
        onClick={() => { pause(); showDetail(!detail) }}>
        {detail ? '返回图解' : '步骤数据'}
      </button>
    </div>
    {scene}
  </div>
}
