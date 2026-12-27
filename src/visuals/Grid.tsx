import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from 'react'
import { animate, motion } from 'motion/react'
import { ArrowUpRight, X } from 'lucide-react'
import type { Frame } from '@/lab/model'
import type { VisualProps } from './types'
import './Grid.css'

type Props = VisualProps<'table'>
type Table = Props['fig']
type Point = [row: number, col: number]
type Pin = { key: string; col: number; term?: string }
type Snapshot = { index: number; fig: Table; keys: string[]; hot: Set<string> }
type Delta = { at: Point; before: string; after: string }
type Span = { start: number; size: number }
type Layout = { rows: Span[]; cols: Span[]; viewport: number }
const addr = (row: number, col: number) => row + '/' + col
const contains = (f: Table, [r, c]: Point) => f.data[r]?.[c] !== undefined
const full = (s: string) => s === '' ? '空白' : s
const compact = (s: string, n = 24) => s.length > n ? s.slice(0, n - 1) + '…' : full(s)

// Keep the point of divergence visible when only the tail of a long set changes.
function preview(before: string, after: string) {
  let same = 0
  while (same < before.length && before[same] === after[same]) same++
  function excerpt(value: string) {
    if (value.length <= 12) return full(value)
    if (same < 5) return value.slice(0, 6) + '…' + value.slice(-5)
    const start = Math.min(same - 4, value.length - 11)
    return '…' + compact(value.slice(start), 11)
  }
  return excerpt(before) + ' → ' + excerpt(after)
}
const center = (s: Span) => s.start + s.size / 2
const curve = [.2, .75, .27, 1] as const
const rowFocus = (f: Table) => f.row !== undefined && f.data[f.row]?.length ? f.row : -1
const costTable = (f: Table) => f.head.join('|') === '行|指令|代价'
const getCost = (f: Table) => f.data.reduce((n, row) => n + Number(row[2]), 0)
const codeColumn = (title: string) => /指令|条件跳转|表达式|原语句|改写后/.test(title)
const termAt = (target: EventTarget) => target instanceof Element
  ? target.closest<HTMLElement>('[data-term]')?.dataset.term : undefined

// One zero baseline per quantity. Identifiers and sequence numbers are deliberately excluded.
function metricScales(f: Table) {
  const rates = new Set(['完成时间', '效率', '过早读取', '累计等待拍数', '结束时刻', '临时槽数'])
  return f.head.map((title, c) => {
    if (!rates.has(title) || !f.data.every(row => /^\d+(?:\.\d+)?%?$/.test(row[c]))) return undefined
    return title === '效率' ? 100 : Math.max(1, ...f.data.map(row => Number.parseFloat(row[c])))
  })
}

// Identify records independently of screen positions. Schedules are sliding windows, and
// the peephole exercise renumbers instructions after every deletion.
function records(f: Table, last?: Snapshot) {
  if (costTable(f) && last && f.data[0]?.[0] !== '—') {
    const old = last.fig.data
    if (old.length === f.data.length) return last.keys
    const cut = rowFocus(last.fig)
    if (cut >= 0 && old.length === f.data.length + 1
      && f.data.every((line, i) => line[1] === old[i + Number(i >= cut)][1])) {
      return last.keys.filter((_, i) => i !== cut)
    }
  }
  const pair = ['过程|上下文', '规则|项', '调用点|实际实现', '状态|项'].includes(f.head.slice(0, 2).join('|'))
  const seen = new Map<string, number>()
  return f.data.map(row => {
    const id = JSON.stringify(row.slice(0, pair ? 2 : 1))
    const count = seen.get(id) ?? 0
    seen.set(id, count + 1)
    return id + ':' + count
  })
}

// Widths are based on the entire run, so the columns stay put when a set grows.
function measureText(text: string) {
  let width = 0
  for (const ch of text) width += /[\u2e80-\u9fff\uff00-\uffef]/.test(ch) ? 1.7 : 1
  return width
}

function readSheet(frames: Frame[], signature: string) {
  const steps = new Map<number, Snapshot>()
  const lengths: number[] = []
  let last: Snapshot | undefined
  frames.forEach(({ fig }, index) => {
    if (fig.kind !== 'table' || JSON.stringify(fig.head) !== signature) return
    const keys = records(fig, last)
    const hot = new Set(fig.active?.map(([r, c]) => addr(r, c)))
    last = { fig, keys, hot, index }
    steps.set(index, last)
    for (const row of fig.data) row.forEach((text, c) => {
      lengths[c] = Math.max(lengths[c] ?? 0, measureText(text))
    })
  })
  return { steps, lengths }
}
type Sheet = ReturnType<typeof readSheet>

function compare(now: Snapshot, from?: Snapshot) {
  const changed: Delta[] = [], added = new Set<string>(), gone: number[] = []
  if (from) {
    now.keys.forEach((key, r) => {
      const before = from.fig.data[from.keys.indexOf(key)]
      if (!before) added.add(key)
      else now.fig.data[r].forEach((after, c) => {
        if (before[c] !== after) changed.push({ at: [r, c], before: before[c] ?? '', after })
      })
    })
    from.keys.forEach((key, r) => { if (!now.keys.includes(key)) gone.push(r) })
  }
  const useful = changed.filter(x => x.at[1] !== 0 || !costTable(now.fig))
  return { changed: useful, added, gone }
}

type Link = { from: number; to: number; name: string; secondary?: boolean; terms?: string[] }
type Routing = { col: number; side: 'before' | 'after' | 'between'; links: Link[]; gap: number }

// An overwritten name has a new source row. Its earlier uses must keep the old binding.
const wireId = (edge: Link) => 'def/' + edge.from + '/' + edge.name
const relatedTo = (link: Link, term?: string) =>
  !!term && (wireId(link) === term || !!link.terms?.includes(term))

// These three listings have explicit operands. Draw only a proven dependency, never
// infer an edge merely because two cells happen to contain the same string.
function routes(f: Table): Routing | undefined {
  const head = f.head.join('|')
  const links: Link[] = []
  if (head === '行|指令|入口依据') {
    f.data.forEach(([, , why], to) => {
      for (const reason of why.split('、')) {
        const match = /^来自 (\d+)$/.exec(reason)
        const from = match ? f.data.findIndex(row => row[0] === match[1]) : to - 1
        if (from >= 0 && (match || ['转移之后', '返回之后'].includes(reason))) {
          links.push({ from, to, name: reason, secondary: !match })
        }
      }
    })
    return { col: 1, side: 'between', links, gap: 42 }
  }
  if (head === '行|指令|执行后|执行前') {
    f.data.forEach((row, to) => {
      if (row[2] !== '—' && row[2] === f.data[to + 1]?.[3]) {
        links.push({ from: to + 1, to, name: '沿用下一条指令执行前的记录',
          terms: row[2].split(/\s+/).map(part => 'read/' + part) })
      }
    })
    return { col: 2, side: 'after', links, gap: 32 }
  }
  if (['行|原始指令', '结点|重组后的指令', '值|来源|当前名字|出口需要'].includes(head)) {
    const definitions = new Map<string, number>()
    f.data.forEach(([label, text], to) => {
      const [left, right] = text.split(/\s*(?:=|←)\s*/)
      const dag = f.head[0] === '值'
      const operands = (dag ? text : right)?.match(dag ? /#\d+/g : /%\d+|[a-z]/g)
      for (const name of new Set(operands)) {
        const from = definitions.get(name)
        if (from !== undefined) links.push({ from, to, name })
      }
      if (dag) definitions.set(label, to)
      else if (right && !text.includes('←')) definitions.set(left, to)
    })
    return { col: 1, side: 'before', links, gap: 42 }
  }
  if (costTable(f)) {
    const to = rowFocus(f)
    if (to > 0) {
      const [a, x, y] = f.data[to - 1][1].split(/[, ]+/)
      const [b, v, w] = f.data[to][1].split(/[, ]+/)
      if ((a + b === 'STLD' || a + b === 'LDST') && x === w && y === v) {
        links.push({ from: to - 1, to, name: '地址与寄存器相同' })
      }
    }
    return { col: 1, side: 'before', links, gap: 28 }
  }
}

function columns(f: Table, lengths: number[], routing?: Routing) {
  const widths = f.head.map((title, i) => {
    const extra = i === routing?.col ? routing.gap : 0
    const h = measureText(title), n = Math.max(h, lengths[i] ?? 0)
    const min = Math.max(40, Math.min(88, h * 8 + 18), Math.min(i ? 86 : 76, n * 7 + 16))
    const ideal = Math.min(i ? 440 : 186, Math.max(62, n * 9 + 32))
    if (costTable(f) && i === 2) return { min: 64, ideal: 100 }
    return { min: Math.ceil(min) + extra, ideal: Math.ceil(ideal) + extra }
  })
  const floor = widths.reduce((n, x) => n + x.min, 0)
  const ideal = widths.reduce((n, x) => n + x.ideal, 0)
  return { widths, floor, ideal }
}

function useLayout(table: RefObject<HTMLTableElement | null>, now: Snapshot, speed: number, reduced: boolean) {
  const [layout, setLayout] = useState<Layout>({ rows: [], cols: [], viewport: 0 })
  const prior = useRef<{ snap: Snapshot; rows: Span[] } | null>(null)
  useLayoutEffect(() => {
    const el = table.current
    if (!el) return
    const animations: Animation[] = []
    function measure() {
      if (!el?.tHead) return
      const box = el.getBoundingClientRect()
      const cols = Array.from(el.tHead.rows[0].cells, (cell, i) => {
        const rect = cell.getBoundingClientRect()
        return { start: i === 0 ? 0 : rect.left - box.left, size: rect.width }
      })
      const last = prior.current
      if (!reduced && last && last.snap !== now && costTable(now.fig)) {
        const removed = last.snap.keys.findIndex(key => !now.keys.includes(key))
        const note = el.closest('.gbv-sheet')?.querySelector<HTMLElement>('.gbv-delta[data-removed] code')
        if (removed >= 0 && note?.offsetWidth && last.rows[removed]) {
          const dest = note.getBoundingClientRect()
          const dx = box.left + cols[1].start + 40 - dest.left
          const dy = Math.min(330, box.top + center(last.rows[removed]) - dest.top - dest.height / 2)
          animations.push(note.animate([
            { transform: 'translate(' + dx + 'px,' + dy + 'px)', opacity: 1, background: 'var(--paper)' },
            { transform: 'translate(0,0)', opacity: 1, background: 'var(--paper)' },
          ], { duration: 480 / speed, easing: 'cubic-bezier(.2,.72,.3,1)' }))
        }
      }
      const rows = Array.from(el.tBodies[0].rows, (row, i) => {
        const rect = row.getBoundingClientRect(), start = rect.top - box.top
        if (last && last.snap !== now && !reduced) {
          const j = last.snap.keys.indexOf(now.keys[i])
          const dy = (last.rows[j]?.start ?? start) - start
          if (j !== i && Math.abs(dy) > 1) {
            row.querySelectorAll('button').forEach(b => animations.push(b.animate(
              [{ transform: 'translateY(' + dy + 'px)' }, { transform: 'translateY(0)' }],
              { duration: 360 / speed, easing: 'cubic-bezier(.2,.76,.24,1)' },
            )))
          }
        }
        return { start, size: rect.height }
      })
      prior.current = { snap: now, rows }
      const viewport = el.closest('.gbv-scroll')?.clientWidth ?? box.width
      setLayout({ rows, cols, viewport })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    const scroller = el.closest('.gbv-scroll')
    if (scroller) observer.observe(scroller)
    for (const row of el.rows) observer.observe(row)
    return () => { observer.disconnect(); animations.forEach(a => a.cancel()) }
  }, [table, now, speed, reduced])
  return layout
}

function cellName(f: Table, r: number, c: number) {
  const row = f.data[r], column = f.head[c]
  if (!row || !c) return '第 ' + (r + 1) + ' 行 · ' + column
  if (f.head[2] === '行' && c > 1 && row[2]) return '行 ' + row[2] + (c === 2 ? '' : ' · ' + column)
  const name = f.head[1] === '上下文' ? row[0] + row[1] : f.head[0] === '行' ? '行 ' + row[0] : row[0]
  const label = f.head.includes(column, c + 1) || f.head.indexOf(column) !== c ? f.head[c - 1] + ' ' + column : column
  return compact(name, 18) + ' · ' + label
}

// A record can be added, read repeatedly, changed, and finally removed. Skip the
// identical snapshots in between without losing the real step numbers.
function history(sheet: Sheet, pin: Pin) {
  const events: { index: number; value?: string; name: string }[] = []
  let oldValue: string | undefined, wasActive = false
  for (const { index, fig, keys, hot } of sheet.steps.values()) {
    const r = keys.indexOf(pin.key)
    const value = fig.data[r]?.[pin.col]
    const active = r >= 0 && (hot.has(addr(r, pin.col)) || fig.row === r)
    if (value !== oldValue || (active && !wasActive)) {
      const name = r >= 0 ? cellName(fig, r, pin.col) : (events.at(-1)?.name ?? '')
      events.push({ index, value, name })
    }
    wasActive = active
    oldValue = value
  }
  return events
}

function Inspector({ pin, now, sheet, frames, jump, close, route, follow }: {
  pin: Pin; now: Snapshot; sheet: Sheet; frames: Frame[]; jump: Props['jump']; close: () => void
  route?: Routing; follow: (r: number, c: number, term?: string) => void
}) {
  const list = useRef<HTMLDivElement>(null)
  const path = history(sheet, pin), r = now.keys.indexOf(pin.key)
  const value = now.fig.data[r]?.[pin.col]
  const current = path.reduce((last, e, i) => e.index <= now.index ? i : last, -1)
  const events = path.length === 1 && path[0].index === now.index ? [] : path
  const related = route?.links.filter(l => l.to === r || l.from === r) ?? []
  const label = r >= 0 ? cellName(now.fig, r, pin.col) : path[Math.max(0, current)]?.name
  const line = now.fig.data[r]?.[0]
  let origin = -1
  if (line && now.fig.head[1] === '原始指令') {
    origin = frames.findIndex(({ fig }) => 'caption' in fig && fig.caption?.startsWith('第 ' + line + ' 行'))
  } else if (line?.startsWith('#') && now.fig.head[1] === '重组后的指令') {
    origin = frames.findIndex(({ fig }) => fig.kind === 'graph'
      ? fig.nodes.some(n => n.id === line.slice(1) && n.active)
      : fig.kind === 'table' && fig.head[0] === '值' && fig.data[rowFocus(fig)]?.[0] === line)
  }
  useLayoutEffect(() => {
    const el = list.current, event = el?.querySelector<HTMLElement>('[data-current]')
    if (el && event) el.scrollLeft = event.offsetLeft - .5 * (el.clientWidth - event.offsetWidth)
  }, [pin, current])
  return <section className="gbv-inspect" aria-label="单元格详情" data-pan="">
    <div className="gbv-selected">
      <span>{label}</span>
      <code>{value === undefined ? '本步未列出' : full(value)}</code>
      <button type="button" aria-label="关闭单元格详情" title="关闭详情" onClick={close}><X size={17} /></button>
    </div>
    {(events.length > 0 || origin >= 0 || related.length > 0) &&
      <div className="gbv-journey" ref={list} data-pan="" role="group" aria-label="历史记录与相关指令">
        {events.map((event, i) => <span className="gbv-milestone" key={event.index} data-current={i === current || undefined}>
          <button type="button" aria-current={i === current ? 'step' : undefined}
            disabled={event.index === now.index} onClick={() => jump(event.index)}
            title={'第 ' + (event.index + 1) + ' 步 · ' + frames[event.index].title + '\n' + (event.value === undefined ? '未列出' : full(event.value))}>
            <span>第 {event.index + 1} 步</span>
            <code>{event.value === undefined ? '未列出' : compact(event.value === events[i - 1]?.value
              ? frames[event.index].title : event.value, 22)}</code>
          </button>
        </span>)}
        {route && related.map((link, i) => {
          const outbound = link.from === r
          const next = outbound ? link.to : link.from
          const col = route.col + Number((outbound && route.side === 'between') || (!outbound && route.side === 'after'))
          const other = now.fig.data[next]
          const label = now.fig.head[0] === '行' ? '第 ' + other[0] + ' 行' : other[0]
          const action = route.side === 'between' ? (outbound ? '标记' : '依据')
            : costTable(now.fig) ? '关联' : outbound ? '传至' : '来自'
          return <button type="button" className="gbv-related" key={'link' + i}
            data-lit={relatedTo(link, pin.term) || undefined}
            title={link.name + ' · ' + label + '　' + other[col]}
            onClick={() => follow(next, col, relatedTo(link, pin.term) ? pin.term : wireId(link))}>
            {route.side === 'before' && !costTable(now.fig) ? <code>{link.name}</code> : null}
            {action} {label}
          </button>
        })}
        {origin >= 0 && <button type="button" className="gbv-origin" onClick={() => jump(origin)}
          title={frames[origin].title}>查看值结点<ArrowUpRight size={15} aria-hidden /></button>}
      </div>}
  </section>
}

function RichText({ text, label, before, cost, links, r, line, term }: {
  text: string; label: string; before?: string; cost: boolean; links?: Routing; r: number; line: string[]; term?: string
}) {
  const word = (token: string, key: number, ref: string, style?: string) =>
    <span key={key} className={style} data-term={ref} data-lit={term === ref || undefined}>{token}</span>
  if (cost) return <span className="gbv-price">{text}
    <span aria-hidden><i data-paid={Number(text) >= 1 || undefined} /><i data-paid={Number(text) >= 2 || undefined} /></span>
  </span>
  if (['保留', '相等', '✓'].includes(text)) return <b className="gbv-positive">{text}</b>
  if (['删除', '可删'].includes(text)) return <b className="gbv-minus">{text}</b>
  if (['·', '—', '∅'].includes(text)) return <span className="gbv-vacant">{text}</span>
  if (links?.side === 'before' && ['原始指令', '重组后的指令', '值', '来源'].includes(label)) {
    const firstIsWrite = label === '值' || text.includes('=')
    return <>{text.split(/(%\d+|#\d+|[a-z])/g).map((part, i) => {
      if (!(i % 2)) return part
      const edge = links.links.find(l => (firstIsWrite && i === 1 ? l.from : l.to) === r && l.name === part)
      return edge ? word(part, i, wireId(edge), firstIsWrite && i === 1 ? 'gbv-def' : 'gbv-ref') : part
    })}</>
  }
  if (links?.side === 'between' && label === '入口依据') {
    return <>{text.split(/(、)/).map((part, i) => {
      const edge = links.links.find(l => l.to === r && l.name === part)
      return edge ? word(part, i, wireId(edge), before && !before.includes(part) ? 'gbv-positive' : '') : part
    })}</>
  }
  if (label === '各处理器耗时' || label === '最终 B') {
    return <>{text.split(/(-?\d+)/g).map((part, i) => i % 2 ? word(part, i, 'position/' + i) : part)}</>
  }
  if (/指令|条件跳转|原语句|改写后/.test(label)) {
    const jump = links?.side === 'between' && links.links.find(l => l.from === r && !l.secondary)
    const code = /(\b(?:LD|ST|MUL|ADD|SUB|if|goto|return|true|false|[a-z])\b|#-?\d+|%\d+|R\d+|\?|\d+)/g
    const parts = text.split(code)
    return <>{parts.map((part, i) => {
      if (!(i % 2)) return part
      if (jump && i === parts.length - 2 && /^\d+$/.test(part)) return word(part, i, wireId(jump), 'gbv-def')
      if (/^[a-z]$/.test(part)) {
        const use = part + '→' + line[0]
        return links?.side === 'after' && line[3].split(/\s+/).includes(use) && !(i === 1 && /^[a-z]\s*=/.test(text))
          ? word(part, i, 'read/' + use, 'gbv-def') : part
      }
      if (/^[R%]/.test(part)) return word(part, i, 'register/' + part, 'gbv-register')
      if (/^\d/.test(part)) return part
      return <b key={i} className={part === '?' ? 'gbv-blank' : part.startsWith('#') ? 'gbv-immediate' : 'gbv-op'}>{part}</b>
    })}</>
  }
  if (/^\{.*\}$/.test(text) || label === '执行前' || label === '执行后') {
    const sep = /([{},、\s]+)/, existing = new Set(before?.split(sep))
    const different = label === '执行后' ? 'gbv-blank' : 'gbv-positive'
    const prefix = label === '执行前' || label === '执行后' ? 'read/' : 'member/'
    return <>{text.split(sep).map((token, i) => i % 2 || !token ? token :
      word(token, i, prefix + token, before && !existing.has(token) ? different : undefined))}</>
  }
  return <>{text}</>
}

// Keep the focus visible behind both sticky axes without scrolling the lesson page.
function useFollow(ref: RefObject<HTMLDivElement | null>, layout: Layout, row: number, col: number, speed: number, reduced: boolean) {
  useLayoutEffect(() => {
    const node = ref.current, y = layout.rows[row], x = layout.cols[col]
    if (!node || !y) return
    function follow(s: Span, pinned: number, position: number, size: number) {
      if (s.start >= position + pinned && s.start + s.size <= position + size) return position
      return Math.max(0, s.start - pinned - Math.max(0, (size - pinned - s.size) / 2))
    }
    const left = node.scrollLeft, top = node.scrollTop
    const tx = x && col > 0 ? follow(x, layout.cols[0].size, left, node.clientWidth) : left
    const ty = follow(y, layout.rows[0].start, top, node.clientHeight)
    if (Math.abs(tx - left) + Math.abs(ty - top) < 1) return
    if (reduced) { node.scrollTo(tx, ty); return }
    const move = animate(0, 1, {
      duration: .43 / speed, ease: curve,
      onUpdate: p => node.scrollTo(left + (tx - left) * p, top + (ty - top) * p),
    })
    const stop = () => move.stop()
    node.addEventListener('wheel', stop, { passive: true })
    node.addEventListener('pointerdown', stop)
    return () => {
      stop()
      node.removeEventListener('wheel', stop)
      node.removeEventListener('pointerdown', stop)
    }
  }, [ref, layout, row, col, speed, reduced])
}

type OverlayProps = {
  layout: Layout; glance: Point; row: number; pin: boolean; route?: Routing
  speed: number; reduced: boolean; term?: string
}

// Short references run closest to the operand. Non-overlapping intervals share one rail.
function rails(links: Link[]) {
  const slots: [number, number][][] = [], indices = new Map<Link, number>()
  const distance = (l: Link) => Math.abs(l.from - l.to)
  for (const link of [...links].sort((a, b) => distance(a) - distance(b))) {
    const start = Math.min(link.from, link.to), end = Math.max(link.from, link.to)
    let n = slots.findIndex(slot => slot.every(([a, b]) => start > b || end < a))
    if (n < 0) n = slots.push([]) - 1
    slots[n].push([start, end])
    indices.set(link, n)
  }
  return (link: Link) => slots.length === 1 ? .5 : (indices.get(link) ?? 0) / (slots.length - 1)
}

function elbow(x1: number, y1: number, x2: number, y2: number, x: number) {
  const r = Math.min(5, Math.abs(x1 - x), Math.abs(x2 - x), Math.abs(y1 - y2) / 2)
  if (!r) return 'M' + x1 + ' ' + y1 + 'H' + x2
  const dy = r * Math.sign(y2 - y1)
  return ['M', x1, y1, 'H', x - r * Math.sign(x - x1), 'Q', x, y1, x, y1 + dy,
    'V', y2 - dy, 'Q', x, y2, x + r * Math.sign(x2 - x), y2, 'H', x2].join(' ')
}

function Overlay({ layout: { rows, cols }, glance, row, pin, route, speed, reduced, term }: OverlayProps) {
  const [r, c] = glance, x = cols[c], y = rows[r], band = rows[row]
  const duration = reduced ? 0 : .37 / speed
  const transition = { duration, ease: curve }
  const lane = route && cols[route.col]
  const rail = rails(route?.links ?? [])
  const tracing = route?.links.some(l => relatedTo(l, term))
  return <>
    {band && <motion.div aria-hidden className="gbv-scan" initial={reduced ? false : { scaleX: 0 }}
      animate={{ y: band.start, height: band.size, scaleX: 1 }} transition={transition} />}
    {x && y && c > 0 && <motion.div aria-hidden className="gbv-column" initial={reduced ? false : { scaleY: 0 }}
      animate={{ x: x.start, width: x.size, scaleY: 1 }} transition={transition} />}
    {x && y && c > 0 && <motion.div aria-hidden className="gbv-reticle" data-pin={pin || undefined} initial={false}
      animate={{ x: x.start, width: x.size, y: y.start, height: y.size }} transition={transition} />}
    {lane && route && !!route.links.length && <svg aria-hidden className="gbv-paths" width="100%" height="100%">
      {route.links.map((link, i) => {
        const { from, to, secondary, name } = link
        if (!rows[from] || !rows[to]) return null
        const port = (node: number, side: 'from' | 'to') => {
          const ports = route.side === 'before'
            ? [...route.links.filter(l => l.to === node), ...route.links.filter(l => l.from === node)]
            : route.links.filter(l => l[side] === node)
          const shift = ports.indexOf(link) - (ports.length - 1) / 2
          return center(rows[node]) + shift * Math.min(10, 28 / ports.length)
        }
        const origin = port(from, 'from'), target = port(to, 'to')
        const active = tracing ? relatedTo(link, term) :
          pin ? (from === r || to === r) : route.side === 'between' ? from === row
          : route.side === 'after' ? to === row : from === row || to === row
        const before = route.side === 'before', reverse = route.side === 'after'
        const end = lane.start + lane.size, gap = route.gap
        const x1 = before ? lane.start + gap + 2 : reverse ? end + 3 : end - gap + 2
        const x2 = before ? x1 : reverse ? end - gap + 3 : end - 2
        const laneX = before ? lane.start + 6 + (gap - 16) * (1 - rail(link))
          : (x1 + x2) / 2 + (rail(link) - .5) * (gap - 22)
        const direction = reverse ? -1 : 1
        const track = elbow(x1, origin, x2, target, laneX)
        const delay = reduced || tracing ? 0 : Math.min(i, 5) * .032 / speed
        const draw = before && !reduced && !active && !pin && !tracing && row < 0
        return <g key={[name, from, to].join(':')} opacity={active ? 1 : tracing || pin ? .35 : .86}
          fill="none" strokeLinecap="round" strokeLinejoin="round"
          style={{ color: active ? 'var(--gbv-ink)' : 'var(--gbv-wire)' }}>
          <circle cx={x1} cy={origin} r={active ? 2.2 : 1.45} fill="currentColor" />
          {before ? <motion.path d={track} stroke="var(--gbv-wire)" strokeWidth="1.1"
            initial={draw ? { pathLength: 0 } : false} animate={{ pathLength: 1 }}
            transition={{ duration, delay, ease: curve }} />
            : <path d={track} stroke="var(--gbv-wire)" strokeWidth="1.1" strokeDasharray={secondary ? '2 3' : undefined} />}
          {active && <motion.path d={track} stroke="currentColor" strokeWidth="1.65"
            initial={reduced ? false : { pathLength: 0 }} animate={{ pathLength: 1 }}
            transition={{ duration: duration * (tracing ? .65 : 1.12), delay, ease: 'easeInOut' }} />}
          <motion.path initial={draw ? { opacity: 0 } : false} animate={{ opacity: 1 }}
            transition={{ duration: duration * .2, delay: duration * .8 + delay }}
            d={'M ' + (x2 - 4 * direction) + ' ' + (target - 3.2) + ' L ' + x2 + ' ' + target + ' l ' + (-4 * direction) + ' 3.2'}
            stroke="currentColor" strokeWidth={active ? 1.65 : 1.15} />
        </g>
      })}
    </svg>}
  </>
}

type Summary = { pin: Pin; label: string; detail?: string; removed?: boolean }

function summary(now: Snapshot, from: Snapshot | undefined, diff: ReturnType<typeof compare>, pin: Pin | null): Summary | undefined {
  if (!from) return
  const { changed, added, gone } = diff
  const cost = costTable(now.fig)
  if (cost && gone.length && from.fig.data[gone[0]][0] !== '—') {
    const i = gone[0]
    return {
      pin: { key: from.keys[i], col: 1 }, label: '移除 ' + gone.length + ' 条',
      detail: from.fig.data[i][1], removed: true,
    }
  }
  if (changed.length) {
    const current = changed.findIndex(({ at: [r, c] }) => pin?.key === now.keys[r] && pin.col === c)
    const next = (current + 1) % changed.length
    const { at: [r, c], before, after } = changed[next]
    return {
      pin: { key: now.keys[r], col: c },
      label: current >= 0 && changed.length > 1 ? '下一处 ' + (next + 1) + '/' + changed.length : changed.length + ' 格变化',
      detail: preview(before, after),
    }
  }
  if (added.size) {
    const key = [...added][0]
    return { pin: { key, col: now.fig.head.length > 1 ? 1 : 0 }, label: '新列出 ' + added.size + ' 行' }
  }
}

function lens(f: Table, changed: Delta[], pinned?: Point): Point {
  if (pinned && contains(f, pinned)) return pinned
  const hot = f.active?.find(([r, c]) => contains(f, [r, c]))
  if (hot) return [hot[0], hot[1]]
  const r = rowFocus(f)
  if (r >= 0) {
    if (costTable(f) || f.head[2] === '入口依据') return [r, 1]
    if (f.head[3] === '执行前') return [r, 3]
    return changed.find(d => d.at[0] === r)?.at ?? [r, -1]
  }
  return changed[0]?.at ?? [-1, -1]
}

function Ledger({ props, sheet, now }: { props: Props; sheet: Sheet; now: Snapshot }) {
  const { frames, index, previous, jump, pause, reduced, fig: f } = props
  const speed = Number.isFinite(props.speed) && props.speed > 0 ? props.speed : 1
  const [pin, setPin] = useState<Pin | null>(null)
  const [hover, setHover] = useState<string>()
  const table = useRef<HTMLTableElement>(null), viewport = useRef<HTMLDivElement>(null)
  const from = index === previous ? undefined : sheet.steps.get(previous)
  const diff = useMemo(() => compare(now, from), [now, from])
  const change = summary(now, from, diff, pin)
  const route = useMemo(() => routes(f), [f])
  const scales = useMemo(() => metricScales(f), [f])
  const layout = useLayout(table, now, speed, reduced)
  const pinned: Point | undefined = pin ? [now.keys.indexOf(pin.key), pin.col] : undefined
  const glance = lens(f, diff.changed, pinned), [focusRow, focusCol] = glance
  const hasPin = !!pinned && contains(f, pinned)
  const term = hover ?? (hasPin ? pin?.term : undefined)
  const row = rowFocus(f), tab = addr(Math.max(0, focusRow), Math.max(0, focusCol))
  useFollow(viewport, layout, focusRow, focusCol, speed, reduced)
  const cost = costTable(f)
  const initialCost = cost && getCost(sheet.steps.values().next().value?.fig ?? f)
  const { widths, floor, ideal } = columns(f, sheet.lengths, route)
  const available = Math.max(floor, layout.viewport)
  const spread = (available - floor) / Math.max(1, ideal - floor)
  const sizes = widths.map(({ min, ideal }) => min + (ideal - min) * spread)
  if (sizes.length > 1 && layout.viewport) {
    const maxFirst = Math.max(widths[0].min, Math.min(widths[0].ideal * 1.55, layout.viewport * .34))
    const excess = Math.max(0, sizes[0] - maxFirst)
    sizes[0] -= excess
    for (let i = 1; i < sizes.length; i++) sizes[i] += excess / (sizes.length - 1)
  }
  const style = {
    '--gbv-speed': speed,
    '--gbv-width': Math.max(widths.length === 2 ? 466 : 578, Math.min(1020, ideal * 1.24)) + 'px',
    '--gbv-floor': floor + 'px',
    '--gbv-lane': (route?.gap ?? 0) + 'px',
    '--gbv-direction': previous > index ? -1 : 1,
  } as CSSProperties
  const inspect = (next: Pin) => {
    pause()
    setHover(undefined)
    setPin(next.key === pin?.key && next.col === pin.col && next.term === pin.term ? null : next)
  }
  const cell = (r: number, c: number) => table.current?.tBodies[0].rows[r]?.cells[c]?.querySelector('button')
  const close = () => {
    setPin(null)
    setHover(undefined)
    cell(Math.max(0, focusRow), Math.max(0, focusCol))?.focus({ preventScroll: true })
  }
  const follow = (r: number, c: number, term?: string) => {
    pause()
    setHover(undefined)
    setPin({ key: now.keys[r], col: c, term })
    cell(r, c)?.focus({ preventScroll: true })
  }
  function navigate(e: KeyboardEvent<HTMLButtonElement>, r: number, c: number) {
    if (e.altKey || e.metaKey) return
    switch (e.key) {
      case 'ArrowLeft': c--; break
      case 'ArrowRight': c++; break
      case 'ArrowUp': r--; break
      case 'ArrowDown': r++; break
      case 'Home': if (e.ctrlKey) r = 0; c = 0; break
      case 'End': if (e.ctrlKey) r = f.data.length - 1; c = f.data[r].length - 1; break
      default: return
    }
    e.preventDefault()
    if (!contains(f, [r, c])) return
    follow(r, c)
  }

  return <div className={'gbv-root tone-' + (f.tone ?? 'blue')} data-reduced={reduced || undefined}
    style={style} onKeyDown={e => {
      if (pin && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() }
    }}>
    <div className="gbv-sheet">
      <div className="gbv-top">
        {f.caption && <div className="gbv-caption">{f.caption}</div>}
        {!!initialCost && <div className="gbv-gauge" role="img" title={'指令总代价 ' + getCost(f) + ' / ' + initialCost}
          aria-label={'指令总代价 ' + getCost(f) + '，原代价 ' + initialCost}>
          {Array.from({ length: initialCost }, (_, i) => <i key={i} data-paid={i < getCost(f) || undefined} />)}
        </div>}
        {change && <button type="button" className="gbv-delta" data-removed={change.removed || undefined}
          title={change.label + (change.detail ? ' · ' + change.detail : '') + '，查看变化记录'} onClick={() => inspect(change.pin)}>
          <span>{change.label}</span>
          {change.detail && <code>{change.detail}</code>}
        </button>}
      </div>
      <div className="gbv-scroll" ref={viewport} data-pan="">
        <div className="gbv-plane">
          <Overlay layout={layout} glance={glance} row={hasPin || row < 0 ? focusRow : row} pin={hasPin}
            route={route} speed={speed} reduced={reduced} term={term} />
          <table className="gbv-table" ref={table} aria-label={f.caption || frames[index].title}
            aria-description="点选单元格查看详情。使用方向键追踪相邻单元格，按 Esc 关闭详情。"
            onPointerOver={e => { if (e.pointerType === 'mouse') setHover(termAt(e.target)) }}
            onPointerLeave={() => setHover(undefined)}>
            <colgroup>{sizes.map((size, i) => <col key={i} style={{ width: size }} />)}</colgroup>
            <thead><tr>{f.head.map((label, c) => <th scope="col" key={c}
              data-align={scales[c] ? 'end' : codeColumn(label) || sheet.lengths[c] >= 18 ? 'start' : undefined}
              data-lane={route?.col === c ? route.side : undefined}
              data-axis={focusCol === c || undefined} data-pin={focusCol === c && hasPin || undefined}>
              {label}
            </th>)}</tr></thead>
            <tbody>{f.data.map((line, r) => {
              const key = now.keys[r], old = from?.fig.data[from.keys.indexOf(key)]
              const entering = diff.added.has(key)
              return <tr key={key} data-running={r === row || undefined} data-axis={r === focusRow || undefined}
                data-pin={hasPin && r === focusRow || undefined}>
                {line.map((text, c) => {
                  const Cell = c ? 'td' : 'th'
                  const id = addr(r, c), hot = now.hot.has(id)
                  const selected = hasPin && id === tab
                  const changed = old && old[c] !== text && !(cost && !c)
                  const lane = route?.col === c ? route.side : undefined
                  const scale = scales[c]
                  const details = [
                    cellName(f, r, c) + '　' + full(text),
                    ...(changed ? ['第 ' + (previous + 1) + ' 步　' + full(old[c] ?? '')] : []),
                    ...(scale ? ['刻度 0–' + scale + (text.endsWith('%') ? '%' : '')] : []),
                    ...((lane || (route && c === route.col + 1)) ? route?.links.filter(l => l.to === r)
                      .map(l => l.name + ' · ' + f.head[0] + ' ' + f.data[l.from][0]) ?? [] : []),
                  ].join('\n')
                  const delay = entering ? .036 * Math.min(c, 7) : route && c > route.col ? .19 : .055
                  return <Cell scope={!c ? 'row' : undefined} key={c} data-lane={lane}
                    data-align={scale ? 'end' : codeColumn(f.head[c]) || sheet.lengths[c] >= 18 ? 'start' : undefined}>
                    <button type="button" className="gbv-cell" title={details} data-hot={hot || undefined}
                      data-change={changed || undefined} data-pinned={selected || undefined}
                      aria-pressed={selected} aria-label={details + (hot || r === row ? '，当前重点' : '')}
                      tabIndex={id === tab ? 0 : -1} onClick={e => inspect({ key, col: c, term: termAt(e.target) })}
                      onKeyDown={e => navigate(e, r, c)}>
                      {scale && <span className="gbv-measure" aria-hidden>
                        <motion.i initial={reduced ? false : { scaleX: 0 }} animate={{ scaleX: Number.parseFloat(text) / scale }}
                          transition={{ duration: reduced ? 0 : .46 / speed, ease: curve }} />
                      </span>}
                      <span className="gbv-value" key={text} data-enter={entering || changed || undefined}
                        style={{ '--gbv-wait': delay + 's' } as CSSProperties}>
                        {changed && !reduced && <span aria-hidden className="gbv-old">{old[c]}</span>}
                        <span className="gbv-now"><RichText label={f.head[c]} text={text} cost={cost && c === 2}
                          links={route} r={r} line={line} term={term}
                          before={f.head[c] === '执行前' ? line[2] : f.head[c] === '执行后' ? line[3] : changed ? old[c] : undefined} /></span>
                      </span>
                    </button>
                  </Cell>
                })}
              </tr>
            })}</tbody>
          </table>
        </div>
      </div>
      {pin && <Inspector pin={pin} now={now} sheet={sheet} frames={frames} jump={jump} close={close}
        route={route} follow={follow} />}
      {f.footer && <div className="gbv-footer">{f.footer}</div>}
    </div>
  </div>
}

export default function Grid(props: Props) {
  const signature = JSON.stringify(props.fig.head)
  const sheet = useMemo(() => readSheet(props.frames, signature), [props.frames, signature])
  const now = sheet.steps.get(props.index)
  return now ? <Ledger key={props.id + signature + JSON.stringify(props.values)} props={props} sheet={sheet} now={now} />
    : props.fallback
}
