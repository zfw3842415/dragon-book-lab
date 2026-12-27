import { defaults, ensure, input, type Control, type Demo, type Frame, type Values } from '../model'

export function sandbox(demo: Demo): Demo {
  const init = defaults(demo)
  return {
    ...demo,
    presets: demo.presets?.map(p => ({...p, params:{...init, ...p.params}})),
    build(partial) {
      const v = {...init, ...partial}
      for (const c of demo.controls ?? []) {
        const s = v[c.key]
        ensure(typeof s === 'string', '请填写' + c.label + '。')
        ensure(s.length <= (c.maxLength ?? 80), c.label + '过长，请缩短输入。')
        if (c.values) ensure(c.values.includes(s), '请重新选择' + c.label + '。')
        if (c.kind === 'number')
          ensure(/^-?\d+$/.test(s) && +s >= c.min! && +s <= c.max!,
            c.label + '须为 ' + c.min + ' 至 ' + c.max + ' 的整数。')
      }
      const frames = demo.build(v)
      ensure(frames.length >= 2 && frames.length <= 80, '这次推演超过展示范围，请缩短输入或简化规则。')
      return frames
    }
  }
}

export const sample = (label:string, source:string, extra:Values = {}) =>
  ({label, params:{source, ...extra}})
export const code = (label:string, value:string, hint:string, key='source', max=140):Control =>
  ({...input(label, value, hint, key, max), kind:'code'})
export const unique = <T>(xs:Iterable<T>):T[] => [...new Set(xs)]
export const pretty = (s:string) => s || 'ε'
export const short = (s:string, max = 38) => s.length > max ? s.slice(0, max - 1) + '…' : s
export const recent = (xs:string[], max = 10, empty = '∅') =>
  xs.length > max ? ['…', ...xs.slice(1-max)] : xs.length ? xs.slice() : [empty]

export function append(frames:Frame[], frame:Frame) {
  ensure(frames.length < 80, '推演步骤超过 80 步，请缩短输入或简化规则。')
  frames.push(frame)
}

// Show the surrounding symbols while keeping their indices relative to the visible window.
export function windowOf(cells:string[], at:number, count = 1, width = 14) {
  const start = Math.max(0, Math.min(at - 4, cells.length - width))
  const visible = cells.slice(start, start + width)
  const mark = visible.flatMap((_, i) => i + start >= at && i + start < at + count ? [i] : [])
  return {cells:visible, mark}
}
export const symbol = (s:string) => s === ' ' ? '␣' : s === '\t' ? '⇥' : s === '\n' ? '↵' : s
