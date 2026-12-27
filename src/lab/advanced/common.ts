import {defaults, ensure, type Control, type Demo, type Edge, type Figure, type Node} from '../model'

/** Bound work before parsing code or expanding an iteration space. */
export function checked(demo: Demo): Demo {
  return {...demo, build(params) {
    const v = {...defaults(demo), ...params}
    for (const c of demo.controls ?? []) {
      const value = v[c.key]
      ensure(typeof value === 'string' && value.trim(), `请输入${c.label}。`)
      if (c.values) ensure(c.values.includes(value), `请在${c.label}中选择${c.values.join('、')}。`)
      else if (c.kind === 'number') {
        ensure(value.length <= 10 && /^-?\d+$/.test(value.trim()) && +value >= c.min! && +value <= c.max!,
          `${c.label}须为 ${c.min} 至 ${c.max} 的整数。`)
      } else ensure(value.length <= (c.maxLength ?? 128), `${c.label}最多 ${c.maxLength ?? 128} 个字符。`)
      v[c.key] = value.trim()
    }
    return demo.build(v)
  }}
}

export const program = (label:string, initial:string, hint:string, maxLength=240):Control =>
  ({label, initial, hint, key:'source', kind:'code', maxLength})

export const uniq = <T>(xs:T[]) => [...new Set(xs)]
export const union = (xs:string[], ys:string[]) => uniq([...xs, ...ys]).sort()
export const intersect = (xs:string[], ys:string[]) => xs.filter(x=>ys.includes(x)).sort()
export const difference = (xs:string[], ys:string[]) => xs.filter(x=>!ys.includes(x)).sort()
export const sameSet = (xs:string[], ys:string[]) => xs.length === ys.length && xs.every(x=>ys.includes(x))
export const set = (xs:string[]) => xs.length ? '{'+xs.join(',')+'}' : '∅'
export const signed = (x:number) => x < 0 ? `− ${Math.abs(x)}` : `+ ${x}`
export const atom = (x:number) => x < 0 ? `(${x})` : String(x)
export const point = (id:string, x:number, y:number, label=id, note?:string):Node => ({id,x,y,label,note})
export const arc = (from:string, to:string, label?:string, bend?:number):Edge => ({from,to,label,bend})
export const graph = (nodes:Node[], edges:Edge[], caption:string, footer?:string):Figure =>
  ({kind:'graph',nodes,edges,caption,footer})
