import { ensure, input, type Edge, type Figure, type Node } from '../model'

export type Expr = { id:string; op:string; kids:Expr[]; name:string; depth:number }

export const expression = (initial:string, atoms='单个小写字母或 0 到 99 的整数', maxLeaves=6) =>
  input('算术表达式',initial,atoms + '，支持 + - * / 和圆括号。最多 '+maxLeaves+' 个操作数，运算嵌套至多 3 层。','source',80)

export const condition = (initial:string) =>
  input('布尔条件',initial,'小写字母表示条件，可用 !、&&、|| 和圆括号。最多 6 个条件，运算至多 3 层。','source',80)

// A bounded, left-associative precedence parser. Never evaluate user input as JavaScript.
export function parse(source:string, logic=false, maxLeaves=6):Expr {
  const tokens = source.match(/&&|\|\||\d+|[^\s]/g) ?? []
  const priority: Record<string,number> = logic ? {'||':1, '&&':2} : {'+':1, '-':1, '*':2, '/':2}
  let i = 0, seq = 0, leaves = 0
  const make = (op:string, ...kids:Expr[]):Expr => {
    const depth = kids.length ? 1 + Math.max(...kids.map(k => k.depth)) : 0
    ensure(depth <= 3, '运算嵌套超过 3 层，请将一部分单独演示。')
    const name = kids.length===2 ? '('+kids[0].name+op+kids[1].name+')' : op + (kids[0]?.name ?? '')
    return {id:'v'+(++seq), op, kids, depth, name}
  }
  function atom():Expr {
    const t = tokens[i++]
    ensure(t, '表达式缺少操作数，请补全运算符右侧。')
    if (t === '(') {
      const inner = binary(1)
      ensure(tokens[i++] === ')', '左括号缺少对应的右括号。')
      return inner
    }
    if (logic && t === '!') return make(t, atom())
    ensure(/^[a-z]$/.test(t) || (!logic && /^(0|[1-9]\d?)$/.test(t)),
      '在“'+t+'”处需要'+(logic?'一个小写字母、! 或左括号。':'单个小写字母、0 到 99 的整数或左括号。'))
    ensure(++leaves<=maxLeaves, '请只保留 '+maxLeaves+' 个以内的操作数。')
    return make(t)
  }
  function binary(min:number):Expr {
    let left = atom()
    while (priority[tokens[i]] >= min) {
      const op = tokens[i++]
      left = make(op, left, binary(priority[op]+1))
    }
    return left
  }
  const root = binary(1)
  ensure(i===tokens.length, '无法连接“'+tokens[i]+'”，请检查括号和运算符。')
  return root
}

export function post(root:Expr):Expr[] {
  return [...root.kids.flatMap(post), root]
}

type View = {
  hot?:string[]; done?:Iterable<string>; notes?:Map<string,string>
  caption?:string; footer?:string; upward?:boolean
  tint?: (node:Expr) => Node['tone'] | undefined
}
export function tree(root:Expr, view:View={}):Figure {
  const nodes:Node[] = [], edges:Edge[] = []
  const done = new Set(view.done), hot = new Set(view.hot)
  const leaves = post(root).filter(n=>!n.kids.length).length
  let leaf = 0
  function place(node:Expr, level:number):number {
    const kids = node.kids.map(child=>place(child,level+1))
    const x = kids.length ? (kids[0]+kids[kids.length-1])/2
      : leaves===1 ? 50 : 9+82*leaf++/(leaves-1)
    const y = root.depth ? 11+72*level/root.depth : 46
    nodes.push({
      id:node.id, x, y, label:node.op, note:view.notes?.get(node.id),
      tone:view.tint?.(node), active:hot.has(node.id), done:done.has(node.id),
      shape:node.kids.length?'circle':'rect',
    })
    for (const child of node.kids) {
      const [from,to] = view.upward ? [child.id,node.id] : [node.id,child.id]
      edges.push({from,to,active:hot.has(node.id)&&(!view.upward || done.has(child.id))})
    }
    return x
  }
  place(root,0)
  return {kind:'graph',nodes,edges,caption:view.caption,footer:view.footer}
}

export const treeName = (node:Expr) =>
  node.kids.length===2 ? node.name.slice(1,-1) : node.name
