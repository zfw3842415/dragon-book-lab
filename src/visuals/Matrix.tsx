import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { motion } from 'motion/react'
import { ArrowDown, ArrowRight } from 'lucide-react'
import type { VisualProps } from './types'
import './Matrix.css'

type Props = VisualProps<'matrix'>
type Plane = NonNullable<Props['fig']['second']>
type Visit = { frame: number; grid: Plane; cells: number[] }
type Log = { visits: Visit[]; occurrences: number[][]; order: (number | undefined)[] }
type Probe = { right: boolean; cell: number; frame: number; origin: number }
type Link = { from: number; to?: number; risk?: boolean; preview?: boolean }
type Point = [number, number]

const options: Record<string, string> = {
  '11.3': '完整次序', '11.4': '首访序号', '11.7': '分链次序', '11.8': '读写时刻', '11.9': '全部依赖',
}
const descriptions: Record<string, string> = {
  '11.3': '显示整个迭代域的执行序号，虚线表示后续路径',
  '11.4': '按迭代次序给每个单元标出首次访问的序号，横线表示没有访问',
  '11.7': '用数字标明每个点所在的链，链按检查顺序编号',
  '11.8': '分别显示每一行的写完时刻和每个元素的实际读取时刻',
  '11.9': '显示所有依赖边，橙色表示前驱没有更早执行',
}
const range = (n: number) => Array.from({ length: n }, (_, i) => i)
const cellXY = (cell: number, w: number): Point => [cell % w, Math.floor(cell / w)]
const coord = (cell: number, w: number) => `(${Math.floor(cell / w)}, ${cell % w})`
const numbers = (s: string | undefined) => s?.trim().split(/[,，\s]+/).map(Number) ?? []
const duration = ({ reduced, speed }: Props) => reduced ? 0 : .76 / Math.max(.5, speed)
const smooth = [.23, .85, .26, 1] as const
const getPlane = (p: Props, i: number, right: boolean): Plane | undefined => {
  const fig = p.frames[i]?.fig
  if (fig?.kind === 'matrix' && !!fig.second === !!p.fig.second) return right ? fig.second : fig
}

// A wave or a set of parallel reads is one event. Never invent an ordering within it.
function record(p: Props, grid: Plane, right: boolean): Log {
  const { w, h } = grid
  const occurrences = range(w * h).map((): number[] => [])
  const order: Log['order'] = range(w * h).map(() => undefined)
  const visits: Visit[] = []
  p.frames.forEach((_, frame) => {
    const item = getPlane(p, frame, right)
    if (!item || item.w !== w || item.h !== h) return
    if (frame === p.frames.length - 1 && (p.id === '11.7' || p.id === '11.9')) return
    const cells = item.active.filter(i => Number.isInteger(i) && i >= 0 && i < w * h)
    // The equality test inspects the whole row, even when only the match is highlighted.
    const checked = p.id === '11.6' && cells.length ? range(w).map(j => Math.floor(cells[0] / w) * w + j) : cells
    for (const i of checked) {
      occurrences[i].push(frame)
      if (p.id !== '11.8') order[i] ??= visits.length + 1
    }
    if (p.id === '11.8') for (const i of item.visited ?? []) order[i] ??= frame
    visits.push({ frame, cells, grid: item })
  })
  return { visits, order, occurrences }
}

function seekIndex(log: Log, cell: number, index: number) {
  const candidates = log.occurrences[cell]
  return candidates?.find(i => i > index) ?? candidates?.[0]
}

function nextProbe(p: Props, log: Log, cell: number, right: boolean): Probe | undefined {
  const frame = p.id === '6.4' ? 0 : seekIndex(log, cell, p.index)
  return frame === undefined ? undefined : { right, cell, frame, origin: p.index }
}

// All points lie on the same registration grid as the type. Text knocks out the
// line beneath it. Return strokes run in the gutter, never across a third point.
function vertex(i: number, w: number): Point {
  const [x, y] = cellXY(i, w)
  return [x * 60 + 30, y * 50 + 25]
}

function segment(a: number, b: number, w: number) {
  const [x, y] = vertex(a, w), [u, v] = vertex(b, w)
  const dx = u - x, dy = v - y
  const rx = 8 * Math.sign(dx), ry = 8 * Math.sign(dy)
  let mx = (x + u) / 2, my = (y + v) / 2
  let angle = Math.atan2(dy, dx) * 180 / Math.PI
  let turn = ''
  if (Math.abs(dx) > 60 && Math.abs(dy) === 50) {
    angle = dx > 0 ? 0 : 180
    turn = `V${my - ry} Q${x} ${my} ${x + rx} ${my} H${u - rx} Q${u} ${my} ${u} ${my + ry}`
  } else if (Math.abs(dy) > 50 && Math.abs(dx) === 60) {
    angle = dy > 0 ? 90 : -90
    turn = `H${mx - rx} Q${mx} ${y} ${mx} ${y + ry} V${v - ry} Q${mx} ${v} ${mx + rx} ${v}`
  } else if (Math.abs(dx) > 60 && Math.abs(dy) > 50) {
    // Use the same two gutters in reverse, including long antidiagonal returns.
    const channel = Math.max(x, u) - 30
    my = dx > 0 ? y + Math.sign(dy) * 25 : v - Math.sign(dy) * 25
    mx = (Math.min(x, u) + channel) / 2
    angle = dx > 0 ? 0 : 180
    turn = dx > 0
      ? `V${my - ry} Q${x} ${my} ${x + rx} ${my} H${channel - rx} Q${channel} ${my} ${channel} ${my + ry} V${v - ry} Q${channel} ${v} ${channel + rx} ${v}`
      : `H${channel - rx} Q${channel} ${y} ${channel} ${y + ry} V${my - ry} Q${channel} ${my} ${channel + rx} ${my} H${u - rx} Q${u} ${my} ${u} ${my + ry}`
  }
  return { d: `${turn} L${u} ${v}`, marker: `translate(${mx} ${my}) rotate(${angle})` }
}

function thread(ids: number[], w: number): string {
  if (!ids.length) return ''
  return 'M' + vertex(ids[0], w).join(' ') + ' ' + ids.slice(1).map((b, i) => segment(ids[i], b, w).d).join(' ')
}

function Pulse({ d, seconds }: { d: string; seconds: number }) {
  if (!seconds) return null
  return <motion.path d={d} className="dm-pulse" initial={{ pathOffset: 0, pathLength: .001, opacity: 0 }}
    animate={{ pathOffset: .999, pathLength: .001, opacity: [0, 1, 1, 0] }}
    transition={{ duration: seconds, ease: 'linear', opacity: { duration: seconds, times: [0, .08, .88, 1] } }}/>
}

function Thread({ p, ids, w, live = true }: { p: Props; ids: number[]; w: number; live?: boolean }) {
  if (ids.length < 2 || ids.every(i => i === ids[0])) return null
  const d = thread(ids, w)
  const seconds = live && p.previous !== p.index ? duration(p) : 0
  return <g key={p.index} className="dm-thread">
    <motion.path d={d} initial={seconds ? { pathLength: 0 } : false} animate={{ pathLength: 1 }}
      transition={{ duration: seconds, ease: 'linear' }}/>
    <Pulse d={d} seconds={seconds}/>
    {ids.slice(1).map((to, k) => to !== ids[k] && <g key={k} transform={segment(ids[k], to, w).marker}>
      <motion.path d="M-3 -3.5 L1 0 -3 3.5" initial={seconds ? { opacity: 0 } : false} animate={{ opacity: 1 }}
        transition={{ duration: seconds * .12, delay: seconds * (k + .5) / (ids.length - 1) }}/>
    </g>)}
  </g>
}

function Walk({ p, grid, log, right, detail, picked }: Pick<GridProps, 'p' | 'grid' | 'log' | 'right' | 'detail' | 'picked'>) {
  const { w, active } = grid
  if (p.id === '11.7') {
    const summary = p.index === p.frames.length - 1
    const selected = picked === undefined ? undefined : log.visits.find(v => v.frame !== p.index && v.cells.includes(picked))
    return <>
      {log.visits.map(v => v.cells.length > 1 && v.frame !== p.index && v !== selected && (detail || v.frame < p.index) &&
        <path key={v.frame} className={v.frame < p.index ? 'dm-history' : 'dm-next'} d={thread(v.cells, w)}/>)}
      {!summary && <g opacity={selected ? .3 : 1}><Thread p={p} ids={active} w={w}/></g>}
      {selected && <Thread p={p} ids={selected.cells} w={w} live={false}/>}
    </>
  }
  if (p.id === '6.4') {
    const horizontal = p.values.mode === '行优先'
    const step = horizontal ? 1 : w
    const target = log.visits[0]?.cells[0] ?? 0
    const start = horizontal ? target - target % w : target % w
    const ids = range((target - start) / step + 1).map(i => start + i * step)
    return p.index >= 2 ? <Thread p={p} ids={ids} w={w} live={p.previous < 2}/> : null
  }
  if (p.id === '11.8') {
    if (!right) return null
    // Each consumer walks down its own column. Pauses don't change the predecessor.
    return <>{active.map(i => i >= w && <Thread key={i % w} p={p} ids={[i - w, i]} w={w}/>)}</>
  }
  if (p.id === '11.9' || p.id === '11.6' || active.length !== 1) return null
  const visits = log.visits
  const current = visits.findIndex(v => v.frame === p.index)
  const prior = visits.findIndex(v => v.frame === p.previous)
  if (current < 0) return null
  const history = visits.flatMap((v, k) => {
    if (!k || v.cells.length !== 1 || visits[k - 1].cells.length !== 1) return []
    const a = visits[k - 1].cells[0], b = v.cells[0]
    const [x, y] = cellXY(a, w), [nx, ny] = cellXY(b, w)
    if (a === b || (Math.abs(x - nx) > 1 && Math.abs(y - ny) > 1)) return []
    const path = thread([a, b], w)
    if (k < current && (detail || k >= current - 5)) return <path key={k} d={path} className="dm-history"/>
    if (detail && k > current) return <path key={k} d={path} className="dm-next"/>
    return []
  })
  const from = prior === -1 || prior === current ? Math.max(current - 1, 0) : prior
  const path = visits.slice(Math.min(from, current), Math.max(from, current) + 1)
  const ids = path.every(v => v.cells.length === 1) ? path.map(v => v.cells[0]) : []
  // A seek may travel through several cells, but its trail must settle on the
  // chronological incoming edge. In particular, rewinding leaves no future cells lit.
  if (from !== current - 1) {
    const previous = visits[current - 1]?.cells
    const last = previous?.length === 1 ? [previous[0], active[0]] : []
    const d = ids.length > 1 ? thread(from > current ? ids.reverse() : ids, w) : ''
    return <>{history}<Thread p={p} ids={last} w={w} live={false}/>
      {d && <Pulse key={p.index} d={d} seconds={duration(p)}/>}
    </>
  }
  return <>{history}<Thread p={p} ids={ids} w={w}/></>
}

function incoming(i: number, w: number) {
  return [...(i >= w ? [i - w] : []), ...(i % w ? [i - 1] : [])]
}
function conflict(grid: Plane, from: number, to: number) {
  return Number(grid.labels?.[from]) >= Number(grid.labels?.[to])
}

function WaveEdges({ p, detail, picked }: { p: Props; detail: boolean; picked?: number }) {
  const { w, h, active } = p.fig
  const summary = p.index === p.frames.length - 1
  const seconds = p.previous === p.index ? 0 : duration(p)
  const targets = detail ? range(w * h) : picked === undefined || active.includes(picked) ? active : [...active, picked]
  return <>{targets.map(to => {
    const [x, y] = cellXY(to, w)
    return incoming(to, w).map(from => {
      const bad = conflict(p.fig, from, to)
      if (summary && !bad && !detail && picked !== to) return null
      const above = to - from === w
      const opacity = picked === undefined ? active.includes(to) || summary ? 1 : .45 : picked === to ? 1 : .26
      return <g key={from + '-' + to} className={bad ? 'dm-violation' : 'dm-legal'}
        opacity={opacity}
        transform={above ? `translate(${x * 60 + 30} ${y * 50}) rotate(90)` : `translate(${x * 60} ${y * 50 + 25})`}>
        <motion.path d="M-9 0 H8 M3 -4 L8 0 3 4" initial={seconds && picked === undefined ? { pathLength: 0 } : false}
          animate={{ pathLength: 1 }} transition={{ duration: seconds * .68 }}/>
      </g>
    })
  })}</>
}

function Equality({ p }: { p: Props }) {
  const [a, b] = numbers(p.values.write), [c, d] = numbers(p.values.read)
  const { w, h, active } = p.fig
  const i = Math.floor(active[0] / w)
  if (!(a > 0 && c > 0 && Number.isFinite(i))) return null
  const at = (y: number) => (a * (y / 50 - .5) + b - d) / c * 60 + 30
  const seconds = p.previous === p.index ? 0 : duration(p)
  return <>
    <path className="dm-equality" d={`M${at(0)} 0 L${at(h * 50)} ${h * 50}`}/>
    <motion.path className="dm-scan" initial={false} animate={{ y: i * 50 }} d={`M0 42 H${w * 60}`}
      transition={{ duration: seconds * .58, ease: smooth }}/>
    {seconds > 0 && <Pulse key={p.index} d={`M0 ${i * 50 + 42} H${w * 60} `} seconds={seconds}/>}
  </>
}

type Rect = { x: number; y: number; w: number; h: number }
type Layout = { left: Rect; right: Rect; vertical: boolean }

// Read the actual tile bounds. The same paths then work in full screen and when the pair stacks.
function useMatrixLayout(paired: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  const [layout, setLayout] = useState<Layout>()
  useLayoutEffect(() => {
    const holder = ref.current
    if (!holder || !paired) return
    const planes = holder.querySelectorAll('.dm-board')
    if (planes.length !== 2) return
    const read = () => {
      const box = holder.getBoundingClientRect()
      const [left, right] = Array.from(planes, plane => {
        const r = plane.getBoundingClientRect()
        return { x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height }
      })
      if (left.w && right.w) setLayout({ left, right, vertical: right.y >= left.y + left.h })
    }
    read()
    const observer = new ResizeObserver(read)
    observer.observe(holder)
    planes.forEach(plane => observer.observe(plane))
    return () => observer.disconnect()
  }, [paired])
  return { ref, layout }
}

function port(box: Rect, g: Plane, i: number, vertical: boolean, receiving = false): Point {
  const [x, y] = cellXY(i, g.w)
  const along = receiving ? .2 : .8
  return [box.x + (x + (vertical ? .9 : along)) * box.w / g.w, box.y + (y + (vertical ? along : .89)) * box.h / g.h]
}

function Bridge({ p, layout, links }: { p: Props; layout: Layout; links: Link[] }) {
  const { left, right, vertical } = layout
  const second = p.fig.second!
  const seconds = p.previous !== p.index ? duration(p) : 0
  const comparing = links.some(link => link.preview)
  const wires = links.map(({ from, to, risk, preview }, k) => {
    const [x, y] = port(left, p.fig, from, vertical)
    const end = to === undefined ? undefined : port(right, second, to, vertical, true)
    const a = left.x + left.w, b = left.y + left.h
    // Finish the curved part before the target's row indices.
    const rail = right.x - 29
    const mx = (a + rail) / 2, my = (b + right.y) / 2
    const [u, v] = end ?? (vertical ? [x, my] : [mx, y])
    const d = !end ? `M${x} ${y} L${u} ${v}` : vertical
      ? `M${x} ${y} V${b} C${x} ${my} ${u} ${my} ${u} ${right.y} V${v}`
      : `M${x} ${y} H${a} C${mx} ${y} ${mx} ${v} ${rail} ${v} H${u}`
    const stroke = risk ? 'var(--orange)' : 'var(--blue)'
    const opacity = comparing && !preview ? .3 : 1
    return { x, y, u, v, d, end, stroke, preview, opacity, key: (preview ? 'peek' : 'wire') + k }
  })
  return <svg className="dm-links" aria-hidden="true">
    {wires.map(({ key, stroke, preview, opacity, d, end }) =>
      <g key={key} stroke={stroke} opacity={opacity}>
        <path className="dm-halo" d={d}/>
        <path d={d} strokeDasharray={preview || !end ? '4 4' : undefined}/>
      </g>)}
    {wires.map(({ key, x, y, u, v, d, end, stroke, preview, opacity }) =>
      <g key={key + '-ports'} stroke={stroke} opacity={opacity}>
        <circle cx={x} cy={y} r="2.25" fill="var(--paper)"/>
        {end ? <path d="M-4 -3 L0 0 -4 3" transform={`translate(${u} ${v}) rotate(${vertical ? 90 : 0})`}/>
          : <path d="M-4 -4 L4 4 M-4 4 L4 -4" transform={`translate(${u} ${v})`}/>}
        {!preview && <Pulse key={p.index} d={d} seconds={seconds}/>}
      </g>)}
  </svg>
}

function Axis({ length, positions, column, p, pick }: { length: number; positions: Set<number>; column?: boolean; p: Props; pick?: number }) {
  const style = { [column ? 'width' : 'height']: 100 / length + '%' }
  const marks = pick !== undefined ? [pick] : positions.size < length ? [...positions].sort((a,b) => a - b) : []
  return <div className={column ? 'dm-columns' : 'dm-rows'} aria-hidden="true">
    {marks.map((n, k) =>
      <motion.i key={k} initial={false} style={style} animate={column ? { x: n * 100 + '%' } : { y: n * 100 + '%' }}
        transition={{ duration: duration(p) * (pick === undefined ? .64 : .23), ease: smooth }}/>)}
    {range(length).map(i => <span key={i} className={marks.includes(i) ? 'dm-mark' : undefined}>{i}</span>)}
  </div>
}

function moveFocus(e: KeyboardEvent<HTMLButtonElement>, i: number, w: number, h: number) {
  if (e.altKey || e.metaKey || e.ctrlKey) return
  const [x, y] = cellXY(i, w)
  const destinations: Record<string, number> = {
    ArrowLeft: x ? i - 1 : i, ArrowRight: x < w - 1 ? i + 1 : i,
    ArrowUp: y ? i - w : i, ArrowDown: y < h - 1 ? i + w : i,
    Home: i - x, End: i - x + w - 1,
  }
  if (!(e.key in destinations)) return
  e.preventDefault()
  e.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`[data-pos="${destinations[e.key]}"]`)?.focus()
}

function warning(p: Props, grid: Plane, i: number) {
  if (p.id === '11.8') return p.fig.second?.labels?.[i] === '早' && (grid === p.fig.second || grid.active.includes(i))
  if (p.id === '11.7') {
    const rank = grid.active.indexOf(i)
    return p.index === p.frames.length - 1 ? rank >= 0 : rank > 0 && grid.labels?.[i] !== grid.labels?.[grid.active[rank - 1]]
  }
  return p.id === '11.9' && grid.active.includes(i) && incoming(i, grid.w).some(from => conflict(grid, from, i))
}

type GridProps = {
  p: Props; grid: Plane; log: Log; detail: boolean; right: boolean; linked: number[]; picked?: number
  inspect?: (next?: Probe) => void
}

function Lattice({ p, grid, log, detail, right, linked, picked, inspect }: GridProps) {
  const [focus, setFocus] = useState<number>()
  const titleId = useId()
  const { w, h, active, visited, labels } = grid
  const { id, index } = p
  const aim = picked ?? linked[0]
  const axisPoint = aim ?? (active.length === 1 ? active[0] : undefined)
  const tab = focus ?? active[0] ?? log.occurrences.findIndex(xs => xs.length)
  const cols = new Set(active.map(i => i % w)), rows = new Set(active.map(i => Math.floor(i / w)))
  const old = getPlane(p, p.previous, right)
  const seconds = duration(p)
  const paired = !!p.fig.second
  const pitch = Math.min(66, (paired ? 304 : 334) / w)
  const height = Math.min(56 * h, 244)
  const style = {
    '--dm-w': w, '--dm-h': h, '--dm-width': (w * pitch + 34) + 'px',
    '--dm-ratio': w * pitch / height, '--dm-font': (pitch < 50 ? 14 : 15) + 'px',
  } as CSSProperties
  const axis = right && id === '11.4' ? ['u', 'v'] : id === '11.2' ? (right ? ['k', 'j'] : ['i', 'k']) : ['i', 'j']
  const title = grid.title ?? (id === '6.4' ? '线性序号' : '')
  const stamps = detail && id !== '11.9'
  const heading = !stamps ? title : id === '11.4' ? (right ? 'A[u, v] 的首次访问序号' : '迭代序号')
    : id === '11.8' ? (right ? '消费者读取时刻' : '生产者写完时刻')
    : id === '11.7' ? '依赖链编号' : title
  const ready = !right && !detail && id === '11.8' ? numbers(p.values.source) : []
  const pending = ready.map((t, i) => t > index && !rows.has(i) && (aim === undefined || Math.floor(aim / w) !== i))
  const desc = axis[0] + ' 为行，' + axis[1] + ' 为列。用方向键选择，回车键定位。'
  function choose(i: number, probe?: Probe) {
    if (!probe) return
    if (id === '6.4') {
      p.pause()
      p.change({ ...p.values, source: Math.floor(i / w) + ' ' + i % w })
    } else {
      inspect?.(probe)
      p.jump(probe.frame)
    }
  }
  return <section style={style} aria-labelledby={heading ? titleId : undefined} className={'dm-panel' + (right ? ' dm-right' : '')}>
    {!!heading && <div id={titleId} className={heading === '行 i · 列 j' ? 'sr-only' : 'dm-title'} title={title}>{heading}</div>}
    <div className="dm-plate">
      <div aria-hidden="true" className="dm-origin"><i>{axis[0]}</i><svg viewBox="0 0 24 24"><path d="M2 3 22 21"/></svg><i>{axis[1]}</i></div>
      <Axis p={p} length={w} positions={cols} pick={aim === undefined ? undefined : aim % w} column/>
      <Axis p={p} length={h} positions={rows} pick={aim === undefined ? undefined : Math.floor(aim / w)}/>
      <div role="group" aria-label={heading + '。' + desc} className="dm-board" data-pan=""
        onPointerLeave={() => inspect?.()} onBlur={e => {
          if (!e.currentTarget.contains(e.relatedTarget)) { setFocus(undefined); inspect?.() }
        }}>
        {range(w * h).map(i => {
          const isActive = active.includes(i), seen = visited?.includes(i)
          const risk = warning(p, grid, i)
          const probe = nextProbe(p, log, i, right)
          const unavailable = labels?.[i] === '×'
          const raw = labels?.[i] ?? ''
          const row = Math.floor(i / w)
          const aligned = axisPoint !== undefined && (Math.floor(axisPoint / w) === row || axisPoint % w === i % w)
          const text = pending[row] ? '' : stamps && !unavailable ? String(log.order[i] ?? '–') : risk && raw === '·' ? '待' : raw
          const changed = old && old !== grid && (old.labels?.[i] !== raw || !!old.visited?.includes(i) !== !!seen)
          const rank = id === '11.7' ? active.indexOf(i) / active.length : id === '11.6' ? (i % w) / w : 0
          const delay = seconds * .55 * Math.max(0, rank)
          const help = id === '6.4' ? '以此下标重新计算地址' : !probe
            ? unavailable ? '不在迭代域内' : '本次没有访问'
            : (log.occurrences[i].length > 1 ? '共 ' + log.occurrences[i].length + ' 次，' : '') + '定位到第 ' + (probe.frame + 1) + ' 步'
          const tip = [coord(i, w), raw && raw !== '·' && raw, stamps && '图中标记 ' + text,
            ready[row] > index && '距就绪 ' + (ready[row] - index) + ' 拍', help].filter(Boolean).join(' · ')
          const cls = ['dm-tile', seen && 'dm-seen', unavailable && 'dm-out', isActive && 'dm-on', risk && 'dm-risk',
            isActive && active.length === 1 && 'dm-single', aligned && 'dm-aligned',
            raw === '·' && !stamps && 'dm-empty', aim === i && 'dm-preview'].filter(Boolean).join(' ')
          return <button key={i} type="button" className={cls} data-pos={i} title={tip} aria-label={tip} aria-disabled={!probe}
            aria-current={isActive ? 'step' : undefined} tabIndex={i === Math.max(tab, 0) ? 0 : -1}
            onKeyDown={e => moveFocus(e, i, w, h)} onFocus={() => { setFocus(i); inspect?.(probe) }}
            onPointerEnter={e => { if (e.pointerType === 'mouse') inspect?.(probe) }} onClick={() => choose(i, probe)}>
            <motion.span className="dm-digit" key={text} initial={changed && seconds ? { opacity: .45, y: index > p.previous ? 3 : -3 } : false}
              animate={{ opacity: 1, y: 0 }} transition={{ duration: seconds * .36, delay, ease: smooth }}>{text}</motion.span>
          </button>
        })}
        {ready.map((t, i) => pending[i] && <div className="dm-countdown" key={i} aria-hidden="true"
          style={{ top: i * 100 / h + '%', height: 100 / h + '%' }}>
          <span>距就绪 {t - index} 拍</span>
          <i><motion.b initial={false} animate={{ scaleX: index / t }} transition={{ duration: seconds * .76, ease: smooth }}/></i>
        </div>)}
        <svg className="dm-traces" viewBox={`0 0 ${60 * w} ${50 * h}`} preserveAspectRatio="none" aria-hidden="true">
          <path className="dm-gridlines" d={[
            ...range(w - 1).map(i => `M${(i + 1) * 60} 0 V${h * 50}`),
            ...range(h - 1).map(i => `M0 ${(i + 1) * 50} H${w * 60}`),
          ].join(' ')}/>
          <Walk {...{ p, grid, right, log, detail, picked }}/>
          {id === '11.6' && <Equality p={p}/>}
          {id === '11.9' && <WaveEdges p={p} detail={detail} picked={picked}/>}
        </svg>
      </div>
    </div>
    {!right && p.fig.sizes && <small>{p.fig.sizes.join(' × ')}</small>}
  </section>
}

function Address({ p, log, cell }: { p: Props; log: Log; cell?: number }) {
  const { w, h, labels } = p.fig
  const stride = p.values.mode === '行优先' ? w : h
  const target = log.visits[0]?.cells[0] ?? 0
  const offset = Number(labels?.[target] ?? 0)
  const pos = cell !== undefined ? Number(labels?.[cell] ?? cell) : p.index === 0 ? 0 : p.index === 1 ? offset - offset % stride : offset
  const bytes = Number(p.values.width), base = Number(p.values.base)
  const count = Math.min(w * h, 5), start = Math.max(0, Math.min(w * h - count, pos - 2))
  const mark = (i: number) => p.index < 3 ? i : i * bytes + (p.index === 3 ? 0 : base)
  const unit = ['数组起点', p.values.mode === '行优先' ? '目标行首' : '目标列首', '目标序号', '字节偏移', '字节地址'][p.index]
  const arrayCell = labels?.indexOf(String(pos)) ?? pos
  return <>
    <div className="dm-label">连续内存<span>{cell === undefined ? unit : '所选元素'}</span></div>
    <div className="dm-memory" aria-hidden="true">
      <motion.div initial={false} style={{ width: 100 / count + '%' }} animate={{ x: -100 * start + '%' }}
        transition={{ duration: duration(p) * (cell === undefined ? .83 : .28), ease: smooth }}>
        {range(w * h).map(i => <span key={i} className={pos === i ? 'dm-chosen' : ''}>
          <small>{cellXY(labels?.indexOf(String(i)) ?? i, w).reverse().join(',')}</small>
          <b>{mark(i)}</b>
        </span>)}
      </motion.div>
    </div>
    <div className="dm-relation">
      <span>序号 {pos}</span> → <strong>{p.index < 3 ? `A[${Math.floor(arrayCell / w)}][${arrayCell % w}]` : unit + ' ' + mark(pos)}</strong>
    </div>
  </>
}

type ViewProps = { p: Props; log: Log; cell?: number; inspect: (next?: Probe) => void }

function Itinerary({ p, log, cell, inspect }: ViewProps) {
  const index = log.visits.findIndex(v => v.frame === p.index)
  const focus = cell === undefined ? index : log.visits.findIndex(v => v.cells.includes(cell))
  const windowStart = Math.max(0, Math.min(index - 1, log.visits.length - 3))
  const start = focus >= windowStart && focus < windowStart + 3 ? windowStart : Math.max(0, Math.min(focus - 1, log.visits.length - 3))
  const mode = p.values.mode
  const key = mode === '按行' ? 'i, j' : mode === '按列' ? 'j, i' : 'i+j, i'
  return <>
    <div className="dm-label dm-sort"><span>次序</span><span>迭代点</span><span>排序键 ({key})</span></div>
    <div className="dm-queue" onPointerLeave={() => inspect()} onBlur={() => inspect()}>
      {log.visits.map(({ cells, frame }, n) => {
        if (n < start || n >= start + 3 || !cells.length) return null
        const [j, i] = cellXY(cells[0], p.fig.w)
        const sort = mode === '按行' ? [i, j] : mode === '按列' ? [j, i] : [i + j, i]
        const peek = () => inspect({ right: false, cell: cells[0], frame, origin: p.index })
        return <motion.button key={frame} type="button" title={'定位到第 ' + (frame + 1) + ' 步'} onClick={() => p.jump(frame)}
          onPointerEnter={e => { if (e.pointerType === 'mouse') peek() }} onFocus={peek} className={n === focus ? 'dm-picked' : undefined}
          initial={false} animate={{ y: (n - start) * 100 + '%' }} transition={{ duration: duration(p) * .7, ease: smooth }}
          aria-current={n === index ? 'step' : undefined}>
          <small>{n + 1}</small><span>{coord(cells[0], p.fig.w)}</span><b>({sort.join(', ')})</b>
        </motion.button>
      })}
    </div>
  </>
}

function Compare({ p, cell }: { p: Props; cell?: number }) {
  const [a, b] = numbers(p.values.write), [c, d] = numbers(p.values.read)
  const { w, active } = p.fig, i = Math.floor((cell ?? active[0]) / w)
  if (!(a > 0 && c > 0 && Number.isFinite(i))) return null
  const address = a * i + b, match = (address - d) / c
  const equal = match >= 0 && match < w && Number.isInteger(match)
  const pick = cell === undefined ? undefined : cell % w
  const x = (j: number) => 21 + 198 * j / Math.max(1, w - 1)
  const out = match < 0 || match > w - 1
  return <>
    <div className="dm-label">写 {a} × {i} + {b}<strong>A[{address}]</strong></div>
    <svg className="dm-mini" viewBox="0 0 240 85" role="img" aria-label={'读取下标依次为 ' + range(w).map(j => j * c + d).join('、')}>
      <path className="dm-rail" d="M6 36 H234"/>
      {range(w).map(j => <g key={j} transform={`translate(${x(j)} 36)`}>
        <path d="M0 -4 V5" stroke="var(--sub)" strokeWidth="1"/>
        {pick === j && <circle r="7" fill="none" stroke="var(--blue)" strokeWidth="1.4"/>}
        {j === match && <circle r="4" fill="var(--blue)"/>}
        <text y="26" className={j === match ? 'dm-hit' : undefined}>{j * c + d}</text>
      </g>)}
      <motion.g initial={false} animate={{ x: Math.max(6, Math.min(234, x(match))) }} transition={{ duration: duration(p), ease: smooth }}>
        <path fill="none" stroke="var(--blue)" strokeWidth="1.75" d="M0 6 V26 M-5 21 0 26 5 21" transform={out ? `rotate(${match < 0 ? 90 : -90} 0 16)` : undefined}/>
      </motion.g>
      <text x="120" y="81">读取下标 {c}j + {d}</text>
    </svg>
    <div className="dm-relation">{pick !== undefined ? `j = ${pick} · 读下标 ${pick * c + d} ${pick === match ? '=' : '≠'} ${address}`
      : equal ? <>与 j = {match} 的读取重合</> : '这一行没有匹配项'}</div>
  </>
}

function Lanes({ p, log, cell }: ViewProps) {
  const selected = cell === undefined ? undefined : log.visits.find(v => v.cells.includes(cell))
  const summary = !selected && p.index === p.frames.length - 1
  const chain = selected?.cells ?? p.fig.active
  const cpu = (i: number) => Number(p.fig.labels?.[i]?.slice(1) ?? 0)
  const limit = Math.min(4, Math.max(2, Number(p.values.cores) || 2))
  const y = (n: number) => 21 + 96 * n / (limit - 1)
  const point = (i: number, k: number) => [chain.length === 1 ? 129 : 44 + 179 * k / (chain.length - 1), y(cpu(i))]
  const transfers = log.visits.filter(v => summary || v.frame === (selected?.frame ?? p.index)).flatMap(v => v.cells.filter((i, k) => k && cpu(v.cells[k - 1]) !== cpu(i)))
  const seconds = p.previous !== p.index && !selected ? duration(p) : 0
  return <>
    <div className="dm-label">{summary ? '跨核依赖终点' : `第 ${(selected?.frame ?? p.index) + 1} 条链`}<span>{transfers.length} 次跨核</span></div>
    <svg viewBox="0 0 240 138" className="dm-mini" role="img" aria-label={summary ? '各处理器收到的跨核依赖数' : '逐点显示链在处理器间的走向'}>
      {range(limit).map(n => <g key={n} transform={`translate(0 ${y(n)})`}>
        <text x="13" y="4">P{n}</text><path d="M34 0 H234" className="dm-rail"/>
        {summary && <><rect x="34" y="-2.5" height="5" width={165 * transfers.filter(i => cpu(i) === n).length / Math.max(transfers.length, 1)} fill="var(--orange)"/>
          <text x="222" y="5">{transfers.filter(i => cpu(i) === n).length}</text></>}
      </g>)}
      {!summary && <g key={p.index}>
        {chain.slice(1).map((i, k) => <motion.path key={i} fill="none" strokeWidth="1.6"
          stroke={cpu(i) !== cpu(chain[k]) ? 'var(--orange)' : 'var(--blue)'}
          d={`M${point(chain[k], k).join(' ')} L${point(i, k + 1).join(' ')}`}
          initial={seconds ? { pathLength: 0 } : false} animate={{ pathLength: 1 }}
          transition={{ duration: seconds / chain.length, delay: seconds * k / chain.length, ease: 'linear' }}/>)}
        {chain.map((i, k) => <motion.g key={i} transform={'translate(' + point(i, k).join(' ') + ')'}
          initial={seconds ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={{ duration: seconds * .15, delay: seconds * k / chain.length }}>
          <circle r="10" strokeWidth="1.3" stroke={transfers.includes(i) ? 'var(--orange)' : 'var(--blue)'}
            fill={cell === i ? 'var(--blue)' : 'var(--paper)'}/>
          <text y="4.5" className={cell === i ? 'dm-ordinal' : undefined}>{k + 1}</text>
        </motion.g>)}
      </g>}
    </svg>
  </>
}

function Predecessors({ p, cell }: { p: Props; cell?: number }) {
  const { w, active, labels } = p.fig
  const target = cell ?? active.find(i => warning(p, p.fig, i)) ?? active.find(i => i >= w && i % w) ?? active[0]
  if (target === undefined) return <div className="dm-relation">所有前驱都更早执行</div>
  const risk = incoming(target, w).some(i => conflict(p.fig, i, target))
  const inputs = [target >= w ? target - w : undefined, target % w ? target - 1 : undefined]
  return <>
    <div className="dm-label">前驱时刻<span>目标 {coord(target, w)}</span></div>
    <div className="dm-deps">
      {inputs.map((from, k) => {
        const edge = from === undefined
        const bad = !edge && conflict(p.fig, from, target)
        const Icon = k === 0 ? ArrowDown : ArrowRight
        return <div className={k ? 'dm-left' : 'dm-above'} key={k}>
          <small>{k ? '左' : '上'}</small>
          {edge ? '边界' : 't=' + labels?.[from]}
          <Icon size={22} color={edge ? 'var(--edge)' : bad ? 'var(--orange)' : 'var(--blue)'}/>
        </div>
      })}
      <b className={risk ? 'dm-bad' : ''}>t={labels?.[target]}</b>
    </div>
    <div className={'dm-relation' + (risk ? ' dm-bad' : '')}>{risk ? '前驱未能提前完成' : '前驱已就绪'}</div>
  </>
}

function Instrument(props: ViewProps) {
  const { p, cell } = props
  const device = p.id === '6.4' ? <Address {...props}/>
    : p.id === '11.3' ? <Itinerary {...props}/>
    : p.id === '11.6' ? <Compare p={p} cell={cell}/>
    : p.id === '11.7' ? <Lanes {...props}/>
    : p.id === '11.9' ? <Predecessors p={p} cell={cell}/> : null
  if (!device) return null
  return <aside className="dm-instrument">{device}
    <div className="dm-hint">{p.id === '6.4' ? '选取矩阵元素可重算地址' : '选取格点可跳到对应步骤'}</div>
  </aside>
}

function mapping(p: Props, probe?: Probe): Link[] {
  const left = probe ? getPlane(p, probe.frame, false) : p.fig
  const right = probe ? getPlane(p, probe.frame, true) : p.fig.second
  if (!left || !right) return []
  return left.active.flatMap((from, k) => {
    const to = right.active[k]
    if (probe && probe.cell !== (probe.right ? to : from)) return []
    return [{ from, to, risk: to === undefined || right.labels?.[to] === '早', preview: !!probe }]
  })
}

function PairLabel({ p, probe }: { p: Props; probe?: Probe }) {
  const frame = probe?.frame ?? p.index
  if (p.id === '11.8') return <>t = {frame}{probe && ` · A[${Math.floor(probe.cell / p.fig.w)}, ${probe.cell % p.fig.w}] → P${probe.cell % p.fig.w}`}</>
  if (p.id !== '11.4') return null
  const i = getPlane(p, frame, false)?.active[0] ?? p.fig.active[0], j = getPlane(p, frame, true)?.active[0]
  const [x, y] = cellXY(i, p.fig.w)
  const evaluate = (key: string) => {
    const [a, b, c] = numbers(p.values[key])
    return a * y + b * x + c
  }
  return <>{coord(i, p.fig.w)} → {' '}
    {j === undefined ? <b>({evaluate('u')}, {evaluate('v')}) 越界</b> : coord(j, p.fig.second!.w)}</>
}

export default function Matrix(p: Props) {
  const { fig, frames, index, id } = p
  const [detail, toggle] = useState(false)
  const [probe, inspect] = useState<Probe>()
  const { ref, layout } = useMatrixLayout(!!fig.second)
  const left = useMemo(() => record(p, fig, false), [id, frames, fig.w, fig.h, !!fig.second])
  const right = useMemo(() => fig.second && record(p, fig.second, true), [id, frames, fig.second?.w, fig.second?.h])
  const pairs = mapping(p)
  const focus = !p.playing && probe && (probe.origin === index || probe.frame === index) ? probe : undefined
  const preview = focus && focus.frame !== index && fig.second ? mapping(p, focus) : []
  const caption = fig.caption
  const props = { p, detail, inspect }
  return <div className="dm-matrix" style={{ '--dm-time': duration(p) * .45 + 's' } as CSSProperties}>
    {(caption || options[id]) && <div className="dm-caption">
      <span>{caption}</span>
      {options[id] && <button type="button" className="dm-switch" title={descriptions[id]} aria-pressed={detail} onClick={() => toggle(!detail)}>
        {options[id]}</button>}
    </div>}
    <div ref={ref} className={'dm-body' + (fig.second ? ' dm-pair' : '')}>
      <Lattice {...props} grid={fig} log={left} right={false} picked={focus?.right ? undefined : focus?.cell} linked={preview.map(link => link.from)}/>
      {fig.second && right ? <>
        <Lattice {...props} grid={fig.second} log={right} right picked={focus?.right ? focus.cell : undefined} linked={preview.flatMap(link => link.to ?? [])}/>
        {layout && <Bridge p={p} layout={layout} links={[...pairs, ...preview]}/>}
      </> : <Instrument p={p} log={left} cell={focus?.cell} inspect={inspect}/>}
    </div>
    {fig.second && <div className="dm-readout"><strong>{preview.length > 0 && <small>预览</small>}<PairLabel p={p} probe={focus}/></strong>
      <span className="dm-hint">选取格点可跳到{right?.occurrences.some(xs => xs.length > 1) ? '下次访问' : '对应步骤'}</span>
    </div>}
    {fig.footer && <div className="dm-footer">{fig.footer}</div>}
  </div>
}
