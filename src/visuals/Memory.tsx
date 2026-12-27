import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { AnimatePresence, motion, useIsPresent, usePresenceData } from 'motion/react'
import type { Row, Tone } from '@/lab/model'
import type { VisualProps } from './types'
import './Memory.css'

type Props = VisualProps<'memory'>
type MapFigure = Props['fig']
type Slot = MapFigure['slots'][number]
type Scene = Props & { sec: number; selected: number | null; byte?: number; select: (i: number, byte?: number) => void }
type Block = Slot & { key: string; name: string; start: number; end: number; size: number; free: boolean; pad: number }
const ease = [.35, 0, .16, 1] as const
const slide = (duration: number) => ({ duration, ease })
const percent = (n: number) => n * 100 + '%'
const paint = (tone?: Tone) => ' dmem-' + (tone ?? 'blue')
const at = (a: number, b: number) => '[' + a + ', ' + b + ')'
const address = (s: Slot) => s.label.match(/@(\d+)/)?.[1]
const vars = (v: Record<string, string | number>) => v as CSSProperties
const center = (position: number, width: number) => ({
  left: `clamp(min(50%, ${width / 2}px), ${percent(position)}, max(50%, calc(100% - ${width / 2}px)))`,
  width: `min(100%, ${width}px)`,
})
const pick = (p: Scene, i: number, detail: string) => ({
  type: 'button' as const, title: detail, 'aria-label': '查看' + detail, 'aria-pressed': p.selected === i,
  'aria-current': p.fig.slots[i]?.hot || undefined,
  onClick: () => p.select(i),
})

function MovingText({ text, sec }: { text: string; sec: number }) {
  return <motion.span key={text} initial={sec ? { y: 3, opacity: .6 } : false}
    animate={{ y: 0, opacity: 1 }} transition={slide(sec * .47)}>{text}</motion.span>
}

function Signal({ path, sec, delay, reverse = false }: { path: string; sec: number; delay: number; reverse?: boolean }) {
  if (!sec) return null
  return <motion.path d={path} className="dmem-flowline" vectorEffect="non-scaling-stroke"
    initial={{ pathLength: .15, pathSpacing: 1.5, pathOffset: reverse ? 1.1 : -.25 }}
    animate={{ pathOffset: reverse ? -.25 : 1.1 }}
    transition={{ duration: sec * .88, delay: sec * delay, ease: 'easeInOut' }}/>
}

function Readouts({ rows, sec, matches }: { rows?: Row[]; sec: number; matches?: (value: string, i: number) => boolean }) {
  if (!rows?.length) return null
  return <div className="dmem-readouts">
    {rows.map((r, i) => <div className={'dmem-reading' + paint(r.tone)} key={r.label + i}>
      <span className="dmem-field">{r.label}</span>
      <div className="dmem-values">{r.cells.map((c, j) =>
        <span key={j} className={r.mark?.includes(j) ? 'dmem-mark' : ''} data-related={matches?.(c, j) || undefined}>
          <MovingText sec={sec} text={c}/></span>)}</div>
      {r.note && <small>{r.note}</small>}
    </div>)}
  </div>
}

function Detail({ selected, children }: { selected: boolean; children: ReactNode }) {
  return <div className={'dmem-detail' + (selected ? ' dmem-inspecting' : '')}>
    <span>{children}</span>
  </div>
}

// Match a free remainder at its high boundary. Its left edge then travels to the
// cut, or back to the first released byte when adjacent intervals coalesce.
function intervals(fig: MapFigure, p: Scene): Block[] {
  const heap = p.id === '7.4'
  const requests = heap ? (p.values.source ?? '').split(/[，,\s]+/).filter(s => /^\+\d+$/.test(s)).map(Number) : []
  let end = 0
  return fig.slots.map((s, i) => {
    const size = s.length && Number.isFinite(s.length) && s.length > 0 ? s.length : 1
    const start = end
    end += size
    const name = heap ? s.label.split(/\s+/)[0] : s.label
    const free = name === '空' || name === '空闲'
    const requested = requests[name.charCodeAt(0) - 65]
    const pad = heap && !free && requested && size - requested < 4 ? Math.max(0, size - requested) : 0
    const key = heap ? (free ? 'free-' + end : name) : p.id === '7.1' ? name : 'offset-' + i
    return { ...s, key, name, start, end, size, free, pad }
  })
}

function describe(b: Block, bytes: boolean) {
  return (b.free ? '空闲' : b.name) + ' ' + at(b.start, b.end) + ' · ' + b.size + (bytes ? ' B' : ' 单位')
    + (b.pad ? '（含对齐空隙 ' + b.pad + ' B）' : '')
}

function byteLabel(b: Block, x: number) {
  const owner = b.free ? '空闲' : b.name + ' + ' + (x - b.start)
  return `@${x}   ${owner}   ${at(b.start, b.end)}` + (b.pad && x >= b.end - b.pad ? ' · 对齐空隙' : '')
}

// Major marks and byte marks share the interval coordinate system. The final
// process address is 255, whereas the heap diagrams use an exclusive end.
function Ruler({ p, blocks, total, focus }: { p: Scene; blocks: Block[]; total: number; focus?: Block }) {
  const process = p.id === '7.1'
  const addressable = (process || p.id === '7.4') && Number.isInteger(total)
  const limit = process ? total - 1 : total
  const tick = addressable ? 1 : total / 32
  const count = addressable ? limit : 32
  const major = Array.from({ length: 9 }, (_, i) => i === 8 ? limit : total * i / 8)
  const lines = ['', '', '']
  for (let i = 0; i <= count; i++) {
    const x = tick * i
    const level = major.includes(x) ? 2 : i % 4 === 0 ? 1 : 0
    lines[level] += `M ${x} 0 v ${[3, 7, 12][level]} `
  }
  const value = p.byte ?? focus?.start ?? 0
  const locate = (x: number) => blocks.findIndex(b => b.start <= x && x < b.end)
  const probe = (n: number) => {
    const x = Math.max(0, Math.min(total - 1, n))
    const i = locate(x)
    if (i >= 0) p.select(i, x)
  }
  return <div className="dmem-ruler" data-dense={total > 100 || undefined}>
    <svg aria-hidden="true" viewBox={`0 0 ${total} 12`} preserveAspectRatio="none">
      {lines.map((d, i) => <path key={i} d={d} vectorEffect="non-scaling-stroke"/>)}
    </svg>
    {major.map((x, i) => <span key={i} aria-hidden="true" className={i % 2 ? 'dmem-sub-tick' : ''}
      style={{ left: percent(x / total) }}>{Number(x.toFixed(2))}</span>)}
    {focus && <motion.i initial={false} className="dmem-measure"
      animate={{ left: percent(focus.start / total), width: percent(focus.size / total) }}
      transition={slide(p.byte === undefined ? p.sec : 0)}/>}
    {addressable && <>
      <input type="range" min={0} max={total - 1} step={1} value={value} data-pan=""
        style={vars({ '--dmem-byte': percent(1 / total) })}
        title="拖动刻度或按方向键逐字节查看" aria-label="查看字节地址"
        aria-valuetext={byteLabel(blocks[locate(value)], value)}
        onPointerDown={e => {
          const r = e.currentTarget.parentElement!.getBoundingClientRect()
          probe(Math.floor((e.clientX - r.left) * total / r.width))
        }}
        onChange={e => probe(Number(e.currentTarget.value))}
        onKeyDown={e => {
          if (e.key === 'Escape' && p.selected !== null) { e.preventDefault(); p.select(p.selected) }
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); probe(value) }
        }}/>
      <i className="dmem-cursor" aria-hidden="true" data-engaged={p.byte !== undefined || undefined}
        style={{ left: percent((value + .5) / total) }}/>
    </>}
  </div>
}

// A travelling pointer follows the actual return value, even when a local
// object is gone and that address now belongs to the free region.
function LifetimeGuide({ p, blocks, total }: { p: Scene; blocks: Block[]; total: number }) {
  const free = blocks.find(b => b.free)
  const origin = blocks.find(b => b.name === 'make') ?? blocks.find(b => b.name === 'main')
  const buf = blocks.find(b => b.name === 'buf')
  const stored = p.fig.side?.find(r => r.label === '返回地址值')?.cells[0]
  const target = buf?.start ?? Number(stored)
  const sec = p.sec
  if (origin && p.index >= 2 && Number.isFinite(target)) {
    const left = target / total, right = (origin.start + origin.size / 2) / total
    const a = 1000 * left, b = 1000 * right, r = Math.min(16, Math.abs(a - b) / 3)
    const d = `M ${b} 22 V 9 Q ${b} 3 ${b-r} 3 H ${a+r} Q ${a} 3 ${a} 9 V 22`
    return <div className={'dmem-guide dmem-pointer' + paint(buf ? 'teal' : 'rose')}>
      <motion.b initial={false} animate={center((left + right) / 2, 207)} transition={slide(sec)}>
        {origin.name} → {buf ? 'buf ' : ''}@{target}{!buf && ' · 已失效'}
      </motion.b>
      <svg aria-hidden="true" viewBox="0 0 1000 24" preserveAspectRatio="none">
        <motion.path initial={false} animate={{ d }} transition={slide(sec)} vectorEffect="non-scaling-stroke"
          strokeDasharray={buf ? undefined : '4 3'}/>
        <Signal key={p.index} path={d} sec={sec} delay={.35}/>
      </svg>
      <motion.i initial={false} animate={{ left: percent(left) }} transition={slide(sec)}/>
    </div>
  }
  if (!free) return null
  return <div className="dmem-guide dmem-fronts">
    <motion.div className="dmem-front dmem-teal" initial={false} animate={{ left: percent(free.start / total) }} transition={slide(sec)}>
      <span>堆顶 {free.start} →</span>
    </motion.div>
    <motion.div className="dmem-front dmem-blue" initial={false} animate={{ left: percent(free.end / total) }} transition={slide(sec)}>
      <span>← 栈顶 {free.end}</span>
    </motion.div>
  </div>
}

function BlockGuide({ block, total, text, sec, warning }: {
  block?: Block; total: number; text: string; sec: number; warning: boolean
}) {
  const width = Array.from(text).reduce((w, c) => w + (c.charCodeAt(0) > 255 ? 15 : 9), 14)
  return <div className={'dmem-guide dmem-bracket' + paint(warning ? 'rose' : 'blue')}>
    <motion.b initial={false} animate={center(block ? (block.start + block.size / 2) / total : .5, width)} transition={slide(sec)}>
      <MovingText text={text} sec={sec}/>
    </motion.b>
    {block && <motion.div initial={false} animate={{ left: percent(block.start / total), width: percent(block.size / total) }}
      transition={slide(sec)}/>}
  </div>
}

function MemoryBlock({ p, b, i, total, preview, bytes, from }: {
  p: Scene; b: Block; i: number; total: number; preview?: Block; bytes: boolean; from: Block[]
}) {
  const present = useIsPresent()
  const to = usePresenceData() as Block[] | undefined
  const { sec } = p
  const region = { left: percent(b.start / total), width: percent(b.size / total) }
  // Adjacent pieces of a frame share an origin. Both borders travel together,
  // even when the local buffer and the caller's frame enter on the same step.
  const collapsed = (other: Block[]) => {
    const source = other.find(o => o.start <= b.start && o.end >= b.end)
    if (b.free && !source?.free) return region
    const stack = p.id === '7.1' && (b.name === 'make' || (b.name === 'buf' && p.values.mode === '栈区'))
    const origin = stack ? source?.end ?? b.end : source?.start ?? b.start
    return { left: percent(origin / total), width: '0%' }
  }
  return <motion.div className={'dmem-block' + paint(b.tone) + (b.free ? ' dmem-free' : '') + (b.hot ? ' dmem-active' : '')}
    aria-hidden={!present} style={{ zIndex: !present ? b.free ? 0 : 5 : p.selected === i ? 4 : b.hot ? 3 : 1, pointerEvents: present ? 'auto' : 'none' }}
    initial={sec ? collapsed(from) : false} animate={region} exit={collapsed(to ?? [])} transition={slide(sec)}>
    <button className="dmem-cell" {...pick(p, i, describe(b, bytes))} tabIndex={present ? 0 : -1}>
      <span className="dmem-face">
        {preview && <motion.span className="dmem-preview" initial={sec ? { width: 0 } : false}
          animate={{ width: percent(preview.size / b.size) }} transition={slide(sec)}/>}
        {!!b.pad && <span className="dmem-padding" style={{ width: percent(b.pad / b.size) }}/>}
        <span className={'dmem-engraving' + (b.name.length > 1 ? ' dmem-long' : '')}>
          <strong>{b.free ? '空闲' : b.name}</strong>
          <span>{b.size}{bytes && ' B'}</span>
        </span>
      </span>
    </button>
  </motion.div>
}

function LinearMemory({ p }: { p: Scene }) {
  const { fig, sec, id, selected } = p
  const process = id === '7.1', heap = id === '7.4', bytes = process || heap
  const blocks = intervals(fig, p), total = blocks.at(-1)?.end || 1
  const active = blocks.find(b => b.hot)
  const chosen = selected === null ? undefined : blocks[selected]
  const previous = p.frames[p.index - 1]?.fig
  const before = previous?.kind === 'memory' ? intervals(previous, p) : []
  const prior = p.frames[p.previous]?.fig
  const from = prior === previous ? before : prior?.kind === 'memory' ? intervals(prior, p) : []
  const stale = process && fig.side?.some(r => r.label === '缓冲区' && r.tone === 'rose')
    ? before.find(b => b.name === 'buf') : undefined
  const next = p.frames[p.index + 1]?.fig
  const preview = heap && active?.free && next?.kind === 'memory' && next.title === fig.title
    ? intervals(next, p).find(b => !b.free && b.start === active.start && b.end <= active.end) : undefined
  const startRow = heap ? fig.side?.find(r => r.label === '块首地址') : undefined
  const rows = fig.side?.filter(r => r !== startRow)
  const request = heap ? Number(fig.title.match(/\+(\d+)/)?.[1]) : NaN
  const release = heap && fig.title.match(/-([A-H])/)?.[1]
  const joined = release && active?.free ? before.filter(b => b.free && b.start >= active.start && b.end <= active.end) : []
  const failed = !!request && !active
  const largest = blocks.filter(b => b.free).sort((a, b) => b.size - a.size)[0]
  const measured = chosen ?? preview ?? active ?? (failed ? largest : undefined)
  const caption = chosen && p.byte !== undefined ? byteLabel(chosen, p.byte) :
    chosen ? describe(chosen, bytes) :
    failed ? `需要 ${Math.ceil(request / 4) * 4} B · 最大连续块 ${largest?.size ?? 0} B` :
    preview ? `拟分配 ${describe(preview, bytes)}` :
    release && !active ? `${release} 未分配，无需释放` :
    joined.length > 1 ? `合并 ${joined.map(b => b.size).join(' + ')} = ${active?.size} B` :
    release && active ? `归还 ${release} · ${at(active.start, active.end)} · ${active.size} B` :
    active ? describe(active, bytes) : '选择一段查看区间'
  return <div className="dmem-linear">
    <div className="dmem-track">
      {process && !chosen ? <LifetimeGuide p={p} blocks={blocks} total={total}/> :
        <BlockGuide block={measured} total={total} text={caption} sec={p.byte === undefined ? sec : 0} warning={failed && !chosen}/>}
      <div className="dmem-rail">
        <AnimatePresence initial={false} custom={blocks}>
          {blocks.map((b, i) => <MemoryBlock p={p} key={b.key} b={b} i={i} total={total} from={from}
            preview={!chosen && b === active ? preview : undefined} bytes={bytes}/>)}
        </AnimatePresence>
        {stale && <motion.span aria-hidden="true" className="dmem-retired"
          style={{ left: percent(stale.start / total), width: percent(stale.size / total) }}
          initial={sec ? { scaleY: .1 } : false} animate={{ scaleY: 1 }} transition={slide(sec)}/>}
        {p.byte !== undefined && <span className="dmem-byte" aria-hidden="true"
          style={{ left: percent(p.byte / total), width: percent(1 / total) }}/>}
      </div>
      <Ruler p={p} blocks={blocks} total={total} focus={process ? chosen : measured}/>
    </div>
    <div className="dmem-legend">
      {startRow && <span className="dmem-field">{startRow.label}</span>}
      {blocks.map((b, i) => <button key={b.key} {...pick(p, i, describe(b, bytes))}
        className={'dmem-key' + paint(b.tone) + (startRow?.mark?.includes(i) ? ' dmem-mark' : '')}>
        <strong>{b.name}</strong>
        {startRow && <span className={b.size / total < .1 ? 'dmem-short-size' : 'dmem-mobile-size'}>{b.size} B</span>}
        <span>{startRow ? '@' + startRow.cells[i] : process ? b.start + '–' + (b.end-1) : b.size}</span>
        {process && <span className="dmem-mobile-size">{b.size} B</span>}
      </button>)}
      {startRow?.note && <small>{startRow.note}</small>}
    </div>
    <Readouts rows={rows} sec={sec} matches={c => !!chosen && (c.replace(/\s/g, '') === '[' + chosen.start + ',' + chosen.end + ')'
      || c === String(chosen.start) || c.endsWith(' ' + chosen.start) || c.endsWith(' ' + chosen.end))}/>
  </div>
}

// Coordinates stay attached to the bottom row. Unwinding therefore removes
// only the top frame and never changes the address of an older invocation.
function stackDetail(s: Slot, id: string) {
  const base = address(s)
  if (!base) return s.label
  if (id === '8.3') return s.label + '  ·  局部变量 @' + (+base + 4)
  if (id === '7.2' && !s.label.startsWith('main')) return s.label.split(' ')[0] + '  ' + at(+base, +base + 16) + '  ·  16 B'
  return s.label
}

function FrameTile({ p, i, depth, s, wrong }: { p: Scene; i: number; depth: number; s: Slot; wrong: boolean }) {
  const present = useIsPresent()
  const { sec, id } = p
  const label = s.label.replace(/@\d+/, '').trim()
  const n = id === '7.2' ? label.match(/^f\((\d+)\)$/)?.[1] : undefined
  const closed = { y: '100%', clipPath: 'inset(0% 0% 100% 0%)' }
  return <motion.button {...pick(p, i, stackDetail(s, id))} tabIndex={present ? 0 : -1} aria-hidden={!present}
    className={'dmem-frame dmem-cell' + paint(wrong ? 'rose' : s.tone) + (s.hot ? ' dmem-active' : '')}
    style={{ bottom: `calc(var(--dmem-unit) * ${depth})`, zIndex: depth + 2, pointerEvents: present ? 'auto' : 'none' }}
    initial={sec ? closed : false}
    animate={{ y: '0%', clipPath: 'inset(0% 0% 0% 0%)' }} exit={closed} transition={slide(sec)}>
    <span className="dmem-face">
      <strong><MovingText sec={sec} text={label}/></strong>
      {n && <span className="dmem-await">{s.hot ? 'n = ' + n : n + (p.values.mode === '阶乘' ? ' × …' : ' + …')}</span>}
    </span>
  </motion.button>
}

function StackBank({ p }: { p: Scene }) {
  const { fig, id, frames, sec, selected } = p
  const same = id === '8.3' && p.values.mode === '静态分配'
  const levels = same ? Number(fig.title.match(/活动层数\s*(\d+)/)?.[1]) || 1 : 0
  const active = Math.max(0, fig.slots.findIndex(s => s.hot))
  const depth = fig.slots.length
  const blueprint = frames.reduce((longest, f) =>
    f.fig.kind === 'memory' && f.fig.vertical && f.fig.slots.length > longest.length ? f.fig.slots : longest, fig.slots)
  const max = Math.max(1, blueprint.length)
  const prev = frames[p.previous]?.fig
  const top = (max - depth + active + .5) / max
  const before = prev?.kind === 'memory' && prev.vertical ? prev.slots.length : depth
  const pushing = same ? fig.footer?.startsWith('M[') : before < depth
  const target = fig.slots[active]
  const saved = target?.label.match(/返回\s+(\d+)/)?.[1]
  const expected = fig.side?.find(r => r.label === '应返回')?.cells[0]
  const wrong = !!(same && saved && expected && saved !== expected)
  const detail = selected === null ? target : fig.slots[selected]
  const y = 100 * top
  const route = `M 0 ${y} H 20 C 60 ${y} 40 50 80 50 H 100`
  const intro = wrong ? `返回点已被覆盖，读到 ${saved}` : same ? '所有调用共用一个返回地址槽' :
    id === '7.2' ? '栈向低地址增长 ↑' : id === '8.3' ? '栈向高地址增长 ↑' : ''
  return <div className={'dmem-stack' + (same ? ' dmem-static' : '')} style={vars({ '--dmem-depth': max })}>
    <div className="dmem-stack-column">
      {same && <div className="dmem-callers" aria-label={'同时活动的调用共 ' + levels + ' 层'}>
        <AnimatePresence initial={false}>
          {Array.from({ length: levels }, (_, n) => <motion.span key={n}
            initial={sec ? { left: '100%', opacity: 0 } : false} animate={{ left: percent((n + .5) / levels), opacity: 1 }}
            exit={{ left: '100%', opacity: 0 }} transition={slide(sec * .68)}>
            f<sub>{n + 1}</sub>
          </motion.span>)}
        </AnimatePresence>
        <svg viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">
          {Array.from({ length: levels }, (_, i) => {
            const x = (i + .5) * 100 / levels
            return <motion.path key={i} initial={false} animate={{ d: `M ${x} 0 C ${x} 18 50 10 50 28` }}
              transition={slide(sec * .68)} vectorEffect="non-scaling-stroke"/>
          })}
        </svg>
      </div>}
      <div className="dmem-well">
        {blueprint.map((b, j) => <div key={j} className="dmem-slot-axis" aria-hidden="true"
          data-occupied={j >= max - depth || undefined} data-active={j === max-depth+active || undefined}
          data-related={selected !== null && j === max-depth+selected || undefined}
          style={{ bottom: `calc(var(--dmem-unit) * ${max - j - 1})` }}>
          <span>{address(b) && '@' + address(b)}</span></div>)}
        <motion.div className={'dmem-sp' + paint(wrong ? 'rose' : 'blue')} aria-hidden="true"
          initial={false} animate={{ top: percent(top) }} transition={slide(sec)}>
          <span>{id === '7.2' ? 'SP' : same ? '+0' : 'FP'}</span>
        </motion.div>
        <AnimatePresence initial={false}>
          {fig.slots.map((s, i) => <FrameTile p={p} s={s} i={i} wrong={wrong && i === active} depth={depth - i - 1}
            key={address(s) ?? depth - i}/>)}
        </AnimatePresence>
        {!same && <svg className="dmem-bus" aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
          <motion.path initial={false} animate={{ d: route }} transition={slide(sec)} vectorEffect="non-scaling-stroke"/>
          <Signal key={p.index} path={route} sec={sec} delay={.49} reverse={pushing}/>
        </svg>}
      </div>
    </div>
    <div className="dmem-registers">
      {intro && <div className={'dmem-register-head' + paint(wrong ? 'rose' : 'gray')}>{intro}</div>}
      <Readouts rows={fig.side} sec={sec}/>
      {detail && <Detail selected={selected !== null}>{stackDetail(detail, id)}</Detail>}
    </div>
  </div>
}

function cacheDescription(s: Slot, i: number) {
  return (i ? '第 ' + (i + 1) + ' 行' : '最近使用') + ' · ' + (s.label === '空' ? '空行' : '下标 ' + s.label)
}

function CacheEntry({ p, s, i, index }: { p: Scene; s: Slot; i: number; index: number }) {
  const present = useIsPresent()
  const { sec, fig } = p
  const [lo, hi] = s.label.split('–').map(Number)
  const count = Math.min(12, Math.max(0, hi - lo + 1))
  const before = p.frames[p.previous]?.fig
  const old = before?.kind === 'memory' ? before.slots.findIndex(b => b.label === s.label) : i
  const shift = s.label !== '空' && old >= 0 && old !== i && (i === 0 || old === 0 && i > 1)
  const amount = 1 / fig.slots.length
  const pos = { width: percent(amount), left: percent(i * amount) }
  return <motion.div aria-hidden={!present}
    className={'dmem-cache-card' + paint(s.label === '空' ? 'gray' : s.tone) + (s.hot ? ' dmem-active' : '') + (s.label === '空' ? ' dmem-free' : '')}
    style={{ zIndex: shift ? 5 : s.hot ? 4 : 1, pointerEvents: present ? 'auto' : 'none' }}
    initial={sec ? { ...pos, y: -19, opacity: 0 } : false}
    animate={{ ...pos, y: sec && shift ? [0, -16, 0] : 0, opacity: 1 }}
    exit={{ y: 19, opacity: 0, transition: slide(sec * .55) }} transition={slide(sec)}>
    <button className="dmem-cell" {...pick(p, i, cacheDescription(s, i))} tabIndex={present ? 0 : -1}>
      <span className="dmem-face">
        <strong>{s.label}</strong>
        {Number.isFinite(count) && <span className="dmem-cache-cells" aria-hidden="true">
          {Array.from({ length: count }, (_, j) => <i key={j} className={lo + j === index ? 'dmem-accessed' : ''}>
            <span>{lo + j}</span></i>)}
        </span>}
      </span>
    </button>
  </motion.div>
}

function Cache({ p }: { p: Scene }) {
  const { selected, fig, sec } = p
  const current = Number(fig.side?.[0]?.cells[0]?.match(/A\[(\d+)\]/)?.[1])
  const hit = fig.slots[0]?.tone === 'teal'
  const n = fig.slots.length
  const [lo, hi] = selected === null ? [] : fig.slots[selected].label.split('–').map(Number)
  const prev = p.frames[p.index - 1]?.fig
  const prior = prev?.kind === 'memory' ? prev.slots : []
  const removed = prior.find(s => s.label !== '空' && !fig.slots.some(v => v.label === s.label))?.label
  const action = !hit ? '装入最左端' : prior[0]?.label === fig.slots[0]?.label ? '保持在最左端' : '移至最左端'
  return <div className="dmem-cache">
    <div className="dmem-cache-bank" style={{ maxWidth: Math.max(260, n * 192) }}>
      <div className="dmem-rank">
        <span>最近使用</span>
        {n > 1 && <><span aria-hidden="true"/><span>最久未用</span></>}
      </div>
      <div className="dmem-rail">
        <AnimatePresence initial={false}>{fig.slots.map((s, i) =>
          <CacheEntry key={s.label === '空' ? 'blank-' + i : s.label} p={p} s={s} i={i} index={current}/>)}</AnimatePresence>
      </div>
    </div>
    {selected !== null && fig.slots[selected] ?
      <Detail selected>{cacheDescription(fig.slots[selected], selected)}</Detail> :
      <div className={'dmem-cache-event' + paint(hit ? 'teal' : 'amber')}>
        <b>{hit ? '命中' : '缺失'}</b>
        <MovingText text={`A[${current}] 所在行${action}${removed ? ' · 淘汰 ' + removed : ''}`} sec={sec}/>
      </div>}
    <Readouts rows={fig.side} sec={sec} matches={c => {
      const value = Number(c.match(/A\[(\d+)\]/)?.[1])
      return value >= lo && value <= hi
    }}/>
  </div>
}

function RollingWindow({ p }: { p: Scene }) {
  const { fig, sec, selected } = p
  const [values, ...remaining] = fig.side ?? []
  const hot = fig.slots.flatMap((s, i) => s.hot ? [i] : [])
  const writing = hot.length === 1
  const count = fig.slots.length
  const output = remaining[0]
  const dst = output?.mark?.[0]
  const first = hot[0]
  const input = (i: number) => Number(fig.slots[i]?.label.slice(1))
  const describeSlot = (i: number) => '槽 ' + i + '  ·  ' + (fig.slots[i].label === '空' ? '空闲' :
    'T[' + input(i) + '] = ' + values?.cells[i])
  const expression = writing ? `T[${input(first)}] = ${values?.cells[first]}  →  槽 ${first}` :
    dst !== undefined ? `B[${dst}] = ${hot.slice().sort((a,b) => input(a)-input(b)).map(i => values?.cells[i]).join(' + ')} = ${output.cells[dst]}` : ''
  return <div className={'dmem-roll' + (count > 6 ? ' dmem-roll-wide' : '')}>
    <div className="dmem-bank" style={{ maxWidth: Math.max(310, count * 112) }}>
      <div className="dmem-columns" style={vars({ '--dmem-slots': count, '--dmem-half': Math.ceil(count / 2) })}>
        {fig.slots.map((s, i) => <div className="dmem-well-cell" key={i} data-line-end={i === Math.ceil(count / 2) - 1 || undefined}>
          <span className="dmem-field">槽 {i}</span>
          <button {...pick(p, i, describeSlot(i))} className={'dmem-cell' + paint(s.label === '空' ? 'gray' : s.tone)
            + (s.label === '空' ? ' dmem-free' : '') + (s.hot ? ' dmem-active' : '')}>
            <span className="dmem-face">
              <AnimatePresence initial={false}>
                <motion.span className="dmem-roll-value" key={s.label}
                  initial={sec ? { y: 30, opacity: .1 } : false} animate={{ y: 0, opacity: 1 }}
                  exit={{ y: -35, opacity: 0, transition: slide(sec * .42) }}
                  transition={{ ...slide(sec * .73), delay: sec * .12 }}>
                  <span>{s.label}</span>
                  <strong>{values?.cells[i]}</strong>
                </motion.span>
              </AnimatePresence>
            </span>
          </button>
        </div>)}
      </div>
      {values?.note && <small>{values.note}</small>}
      <svg viewBox="0 0 1000 32" aria-hidden="true" preserveAspectRatio="none" className={'dmem-wires' + paint(writing ? 'blue' : 'teal')}>
        {(selected === null ? hot : [selected]).map((i, j) => {
          const x = (i + .5) * 1000 / count
          const path = `M ${x} 0 C ${x} 27 500 5 500 32`
          return <g key={i}>
            <path d={path} vectorEffect="non-scaling-stroke"/>
            <Signal key={p.index} path={path} sec={sec} delay={j * .12} reverse={writing && selected === null}/>
          </g>
        })}
      </svg>
    </div>
    {selected !== null && fig.slots[selected] ? <Detail selected>{describeSlot(selected)}</Detail>
      : <div className={'dmem-expression' + paint(writing ? 'blue' : 'teal')}>
        <span>{values?.label}</span><MovingText text={expression} sec={sec}/>
      </div>}
    <Readouts rows={remaining} sec={sec} matches={(c, j) => selected !== null && c !== '·' &&
      (j === input(selected) || j + 1 === input(selected))}/>
  </div>
}

export default function Memory(props: Props) {
  const { id, fig, index, speed, reduced, pause, fallback } = props
  const [focus, setFocus] = useState<{ fig: MapFigure; slot: number; byte?: number } | null>(null)
  useEffect(() => setFocus(null), [fig, id, index])
  if (!fig.slots.length) return fallback
  const selected = focus?.fig === fig ? focus.slot : null
  function select(i: number, byte?: number) {
    if (props.playing) pause()
    setFocus(prev => byte === undefined && prev?.slot === i ? null : { fig, slot: i, byte })
  }
  const sec = reduced ? 0 : .64 / Math.max(.5, speed || 1)
  const p = { ...props, selected, byte: selected === null ? undefined : focus?.byte, select, sec }
  return <div className="dmem-stage" key={id} role="group" aria-label={fig.title} data-still={reduced || undefined}>
    <div className="dmem-title">{fig.title}</div>
    {fig.vertical ? <StackBank p={p}/> : id === '11.5' ? <Cache p={p}/> : id === '11.10' ? <RollingWindow p={p}/> : <LinearMemory p={p}/>}
    {fig.footer && <div className="dmem-footer">{fig.footer}</div>}
  </div>
}
