import { defaults, ensure, input, type Control, type Demo, type Values } from '../model'

// Validate values from the editor, presets and restored sessions at a single boundary.
export function checked(demo: Demo): Demo {
  const initial = defaults(demo)
  return {
    ...demo,
    presets: demo.presets?.map(p => ({...p, params: {...initial, ...p.params}})),
    build(values: Values) {
      const v = {...initial, ...values}
      for (const c of demo.controls ?? []) {
        const s = v[c.key]
        ensure(typeof s === 'string' && s.length <= (c.maxLength ?? 100), c.label + '过长，请缩短输入。')
        if (c.values) ensure(c.values.includes(s), '请重新选择' + c.label + '。')
        if (c.kind === 'number') {
          ensure(/^-?\d+$/.test(s) && Number(s) >= c.min! && Number(s) <= c.max!,
            c.label + '须为 ' + c.min + ' 至 ' + c.max + ' 的整数。')
          v[c.key] = String(+s)
        }
      }
      const frames = demo.build(v)
      // Graph vertices are also timeline controls. Keep explicit destinations when supplied.
      const first = new Map<string,number>()
      frames.forEach(({fig},i)=>{
        if(fig.kind==='graph') for(const n of fig.nodes) {
          if(n.active && !first.has(n.id)) first.set(n.id,i)
        }
      })
      for(const {fig} of frames) if(fig.kind==='graph') {
        fig.nodes=fig.nodes.map(n=>({...n,jump:n.jump??first.get(n.id)}))
      }
      return frames
    },
  }
}

export const sample = (label: string, source: string, rest: Values = {}) =>
  ({label, params: {source, ...rest}})

export const code = (label:string, source:string, hint:string, maxLength = 200): Control =>
  ({...input(label, source, hint, 'source', maxLength), kind: 'code'})

export const align = (offset:number, boundary:number) => Math.ceil(offset / boundary) * boundary

export const unique = <T>(xs:Iterable<T>) => [...new Set(xs)]
export const cells = (xs:string[], empty = '—') => xs.length ? xs.slice() : [empty]

export function names(s:string, max=6):string[] {
  const xs = s.trim().split(/[\s,，]+/)
  ensure(xs.length <= max && xs.every(x => /^[a-z][a-z0-9_]{0,4}$/.test(x)),
    '用空格或逗号隔开 1 至 ' + max + ' 个名字。每个名字以小写字母开头，最多 5 个字母、数字或下划线。')
  ensure(unique(xs).length === xs.length, '同一列表中不能重复写入名字。')
  return xs
}

export const mnemonic: Record<string,string> = {'+':'ADD', '-':'SUB', '*':'MUL', '/':'DIV'}
