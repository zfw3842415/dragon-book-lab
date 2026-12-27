import { ensure, input, row, select, step, trace, type Demo, type Edge, type Figure, type Frame, type Node } from '../model'
import { append, recent, sample, short } from './shared'

export const ops = '+-*/'
export type Expr = {op:string; pos:number; children:Expr[]}
// Keep token identities as well as their spellings. Two occurrences of x (or +)
// can have different destinations even when they look identical on the page.
export type Turn = {title:string; text:string; at:number; ops:string[]; out:string[]; stacked:number[]; emitted:number[]}
export type Call = {id:number; name:string; pending?:number}
export type Transfer = {kind:'transfer'; tokens:string[]; at:number; stacked:number[]; emitted:number[]; calls?:Call[]}
export type TreeTrace = {
  kind:'evaluation'; tree:Expr; tokens:string[]; active?:number
  values:Record<number,string>; lines?:string[]
}
export type ExpressionView = Transfer | TreeTrace | ReturnType<typeof compileExpression>
const attach = (fig:Figure,exprView:ExpressionView):Figure & {exprView:ExpressionView} => ({...fig,exprView})
export function expressionView(fig:Figure):ExpressionView | undefined {
  return (fig as Figure & {exprView?:ExpressionView}).exprView
}
const levels = ['常规','同级左结合','同级右结合']
export const priority = (op:string) => op === '+' || op === '-' ? 1 : 2
const formula = (source:string, numeric=false) => input('中缀表达式', source,
  (numeric ? '使用 0–999 的整数' : '使用短变量名、0–999 的整数') + '与 + - * / 及括号，最多 6 个操作数。', 'source', 60)

export function tokenize(source:string, numeric=false, limit=6) {
  const tokens = source.match(/[A-Za-z_]\w*|\d+|[^\s]/g) ?? []
  ensure(tokens.length && tokens.length <= 24, '表达式须含 1 至 24 个词法单元。')
  let operands = 0
  for (const t of tokens) {
    if (t.length === 1 && '+-*/()'.includes(t)) continue
    ensure(/^\d{1,3}$/.test(t) || !numeric && /^[a-zA-Z_]\w{0,4}$/.test(t),
      '无法识别 “' + short(t,10) + '”。' + (numeric ? '请使用 0 至 999 的整数和四则运算。' : '变量名至多 5 位，常量为 0 至 999 的整数。'))
    operands++
  }
  ensure(operands <= limit, '本次最多处理 ' + limit + ' 个操作数。')
  return tokens
}

export function parse(source:string, mode=levels[0], numeric=false) {
  const tokens = tokenize(source, numeric)
  const stack:{op:string; pos:number}[] = [], forest:Expr[] = [], turns:Turn[] = [], out:string[] = []
  const emitted:number[] = []
  const record = (title:string, text:string, at:number) =>
    turns.push({title, text, at, ops:stack.map(x => x.op), out:out.slice(),
      stacked:stack.map(x=>x.pos), emitted:emitted.slice()})
  let expectOperand = true
  function reduce(at:number, why:string) {
    const top = stack.pop()!
    const children = forest.splice(-2)
    ensure(children.length === 2, '运算符 ' + top.op + ' 左右都需要一个操作数。')
    forest.push({...top, children})
    out.push(top.op)
    emitted.push(top.pos)
    record('弹出 ' + top.op, why + '先把栈顶的 ' + top.op + ' 接在它的两个操作数之后。', at)
  }
  tokens.forEach((t, pos) => {
    if (t === '(') {
      ensure(expectOperand, '左括号前缺少运算符。这里不支持省略乘号。')
      stack.push({op:t, pos})
      record('进入括号', '压入左括号作为界线，括号里的运算符不能越过它。', pos+1)
    } else if (t === ')') {
      ensure(!expectOperand, '右括号前缺少操作数。')
      while (stack.length && stack.at(-1)!.op !== '(') reduce(pos, '碰到右括号，先完成括号内的运算。')
      ensure(stack.pop()?.op === '(', '多了一个右括号，请检查配对。')
      record('移除括号', '配对的左右括号完成了分组任务，后缀表示不再需要它们。', pos+1)
    } else if (ops.includes(t)) {
      ensure(!expectOperand, '“' + t + '” 左侧缺少操作数。这里的运算符均为二元运算符。')
      const rank = (op:string) => mode === levels[0] ? priority(op) : 1
      while (stack.length && stack.at(-1)!.op !== '(') {
        const top = stack.at(-1)!.op
        if (rank(top) < rank(t) || (rank(top) === rank(t) && mode === levels[2])) break
        reduce(pos, rank(top) > rank(t) ? '栈顶比即将读到的 ' + t + ' 优先级高。' : '同级运算按左结合处理。')
      }
      stack.push({op:t, pos})
      record('暂存 ' + t, '右操作数还没读完，先将 ' + t + ' 压入运算符栈。', pos+1)
      expectOperand = true
    } else {
      ensure(expectOperand, '相邻的操作数之间缺少运算符。')
      forest.push({op:t, pos, children:[]})
      out.push(t)
      emitted.push(pos)
      record('输出 ' + t, '操作数 ' + t + ' 可以直接送入输出序列，它的相对次序不变。', pos+1)
      expectOperand = false
    }
  })
  ensure(!expectOperand, '表达式末尾缺少操作数。')
  while (stack.length) {
    ensure(stack.at(-1)!.op !== '(', '左括号尚未配对，请补上右括号。')
    reduce(tokens.length, '输入已结束。')
  }
  ensure(forest.length === 1, '请填写一个完整的表达式。')
  return {tree:forest[0], turns, tokens, out}
}

export function post(e:Expr):Expr[] {
  return [...e.children.flatMap(post), e]
}
export function grouped(e:Expr):string {
  return e.children.length ? '(' + grouped(e.children[0]) + e.op + grouped(e.children[1]) + ')' : e.op
}
const height = (e:Expr):number => 1 + Math.max(0, ...e.children.map(height))

export function treeFigure(e:Expr, active:Expr | null, caption:string, footer:string, done=new Map<number,string>()):Figure {
  const nodes:Node[] = [], edges:Edge[] = []
  const h = height(e), count = post(e).filter(n => !n.children.length).length
  let x = 0
  const visit = (n:Expr, depth:number):number => {
    const id = String(n.pos)
    const childX = n.children.map(child => {
      edges.push({from:id, to:String(child.pos), active:n === active})
      return visit(child, depth + 1)
    })
    const px = childX.length ? (childX[0] + childX[1]) / 2 : count === 1 ? 50 : 9 + 82 * x++ / (count - 1)
    const py = h === 1 ? 50 : 11 + 78 * depth / (h - 1)
    const note = done.get(n.pos)
    nodes.push({id, x:px, y:py, label:n.op, active:n === active, tone:n.children.length ? 'blue' : 'teal',
      done:done.has(n.pos) && n !== active, note:note && h <= 4 ? short(note,10) : undefined,
      shape:n.children.length ? 'circle' : 'rect'})
    return px
  }
  visit(e, 0)
  return {kind:'graph', nodes, edges, caption, footer}
}

// Exact fractions keep arithmetic demonstrations independent of floating-point round-off.
export type Ratio = [bigint,bigint]
export function calc(a:Ratio, op:string, b:Ratio):Ratio {
  const [x,y]=a, [u,v]=b
  ensure(op !== '/' || u !== 0n, '出现了除以零的运算，请调整表达式。')
  let [p,q] = op === '+' ? [x*v + u*y, y*v] : op === '-' ? [x*v - u*y,y*v]
    : op === '*' ? [x*u,y*v] : [x*v,y*u]
  if (q < 0n) { p = -p; q = -q }
  let i = p < 0n ? -p : p, j=q
  while (j) [i,j] = [j,i%j]
  return [p/i, q/i]
}
export const show = ([p,q]:Ratio) => q === 1n ? String(p) : p + '/' + q
const value = (e:Expr, values:Map<Expr, Ratio>):Ratio => !e.children.length ? [BigInt(e.op),1n]
  : calc(values.get(e.children[0])!, e.op, values.get(e.children[1])!)

export const postfix:Demo = {
  title:'中缀如何变成后缀',
  intro:'把每个运算符放到两个操作数之后，看看为什么括号可以消失。',
  controls:[formula('a + b * (c - 2)')],
  presets:[sample('先乘后加','a+b*c'), sample('改变分组','(a+b)*c'), sample('连续减法','9-4-2')],
  how:'改写表达式。逐步观察运算符栈最右侧的符号何时进入输出，$ 表示输入结束。',
  build:({source}) => {
    const {turns, tokens, out} = parse(source)
    const figures = (at:number, stack:string[], output:string[], stacked:number[]=[], emitted:number[]=[]) => attach(trace([
      row('待处理', [...tokens.slice(at,at+10), at+10 < tokens.length ? '…' : '$'], [0]),
      row('运算符栈', recent(stack), stack.length ? [Math.min(9, stack.length-1)] : [], 'violet'),
      row('后缀输出', output.length ? output : ['∅'], output.length ? [output.length-1] : [], 'teal')
    ], tokens.join(' '), '栈顶在右侧'),{kind:'transfer',tokens,at,stacked,emitted})
    return [
      step('准备两块工作区','从左向右读取，栈只暂存运算符和左括号，右侧的输出只追加字符。',figures(0,[],[])),
      ...turns.map(t => step(t.title,t.text,figures(t.at,t.ops,t.out,t.stacked,t.emitted))),
      step('后缀序列就绪','结果是 ' + out.join(' ') + '。从左向右扫描它，每遇到一个二元运算符，就能用栈顶的两个值完成一次计算。',figures(tokens.length,[],out,[],turns.at(-1)!.emitted))
    ]
  }
}

export const precedence:Demo = {
  title:'改变规则，树会怎样长',
  controls:[formula('12 - 2 * 3 - 1', true), select('运算规则', levels)],
  presets:[sample('优先级','2+3*4'),sample('结合性','9-5-1'),sample('显式括号','(2+3)*4')],
  how:'常规模式先乘除后加减，同级左结合。另两种模式把所有运算符放到同一级。括号始终优先。',
  build:({source,mode}) => {
    const {tree, tokens} = parse(source,mode,true)
    const nodes = post(tree), done = new Map<number,string>(), values = new Map<Expr, Ratio>()
    const fig = (e:Expr|null, text:string) => attach(treeFigure(tree,e,tokens.join(' '),text,done),
      {kind:'evaluation', tree,tokens, active:e?.pos,values:Object.fromEntries(done)})
    const frames:Frame[] = [step('分组先于计算','按“' + mode + '”把输入组织成树。根结点对应最后完成的运算，括号只决定树的形状。',fig(null, grouped(tree)))]
    for (const n of nodes) {
      const q = value(n,values)
      values.set(n,q)
      if (!n.children.length) continue
      const [a,b] = n.children.map(c => show(values.get(c)!))
      const expr = '(' + a + ') ' + n.op + ' (' + b + ') = ' + show(q)
      done.set(n.pos,show(q))
      frames.push(step('计算 ' + n.op + ' 所在的子树', '左右子树的值已确定。按它们在树中的位置计算 ' + expr + '。', fig(n,expr)))
    }
    const result=show(values.get(tree)!)
    frames.push(step('结果为 ' + result,'完整分组为 ' + grouped(tree) + '。试着只改规则，比较树根的位置和最后的值。',fig(tree,'结果 = ' + result)))
    return frames
  }
}

export const attributes:Demo = {
  title:'沿树向上传递属性',
  controls:[formula('3 * (8 - 2)',true), select('综合属性',['后缀串','数值'])],
  presets:[sample('嵌套','3*(8-2)'),sample('次序','8/(6-2)',{mode:'数值'}),sample('分数','1/3+1/6',{mode:'数值'})],
  how:'按左子树、右子树、父结点的顺序求值。切换属性后，遍历顺序保持不变。',
  build:({source,mode}) => {
    const {tree,tokens} = parse(source,undefined,true)
    const numeric = mode === '数值'
    const done = new Map<number,string>(), values = new Map<Expr,Ratio>()
    const fig = (e:Expr|null, text:string) => attach(treeFigure(tree,e,source,text,done),
      {kind:'evaluation', tree,tokens, active:e?.pos,values:Object.fromEntries(done)})
    const frames:Frame[] = [step('为每个结点留一个属性位置', '叶子的值取自词法单元，父结点读取孩子已经算出的' + mode + '。',fig(null,'后序遍历 · 从左下方开始'))]
    for (const e of post(tree)) {
      const args = e.children.map(c => done.get(c.pos)!)
      if (numeric) values.set(e,value(e,values))
      const attr = numeric ? show(values.get(e)!) : [...args,e.op].join(' ')
      done.set(e.pos,attr)
      const body = !args.length ? '叶子 ' + e.op + ' 的属性直接取 ' + attr + '。' : numeric
        ? '先取左值 ' + args[0] + '，再取右值 ' + args[1] + '。用 ' + e.op + ' 运算得到 ' + attr + '。'
        : '先拼接 “' + args[0] + '” 和 “' + args[1] + '”，再把 ' + e.op + ' 追加到末尾。'
      frames.push(step(e === tree ? '根结点得到完整' + mode : args.length ? '合成父结点的属性' : '读取叶子 ' + e.op,body,
        fig(e,mode + ' = ' + attr)))
    }
    return frames
  }
}

export const translate:Demo = {
  title:'跟着递归下降过程输出后缀式',
  controls:[formula('x - y - 2 * z')],
  presets:[sample('连续减法','x-y-z'),sample('嵌套子式','x-(y-z)'),sample('两级循环','a*b+c/d')],
  how:'E 处理加减，T 处理乘除，F 处理操作数或括号。看输出动作为什么要排在右边过程返回之后。',
  build:({source}) => {
    const {tokens} = parse(source)
    const frames:Frame[] = [], calls:Call[] = [], emitted:number[] = []
    let i=0, nextId=0
    const emit = (title:string, text:string) => append(frames,step(title,text,attach(trace([
      row('调用栈', recent(calls.map(c=>c.name)), calls.length ? [Math.min(calls.length-1,9)] : [],'violet'),
      row('未读', [...tokens.slice(i,i+10), i+10<tokens.length ? '…' : '$'], [0]),
      row('已输出', emitted.length ? emitted.map(p=>tokens[p]) : ['∅'], emitted.length ? [emitted.length-1] : [],'teal')
    ],source,'E → T { (+|−) T }     T → F { (*|/) F }'),
      {kind:'transfer',tokens,at:i,calls:calls.map(c=>({...c})),stacked:[],emitted:emitted.slice()})))
    function descend(level:number) {
      const name = ['E','T','F'][level]
      const call:Call={id:nextId++,name}
      calls.push(call)
      if (level === 2) {
        const t = tokens[i++]
        if (t === '(') {
          emit('F 读到左括号','先递归处理括号内的完整表达式，把里面的输出交给原来的输出流。')
          descend(0)
          i++
          emit('匹配右括号','括号内的 E 已经返回，括号本身不输出。')
        } else {
          emitted.push(i-1)
          emit('F 立即输出 ' + t,'这个操作数不再分解，匹配完成后直接输出。')
        }
      } else {
        const next = level ? 'F' : 'T'
        emit('进入 ' + name,'先调用 ' + next + ' 处理左侧。连续的同级运算将由 ' + name + ' 的循环读完。')
        descend(level+1)
        while (i < tokens.length && (level ? '*/' : '+-').includes(tokens[i])) {
          const pos = i++, op = tokens[pos]
          call.pending=pos
          emit(name + ' 暂存 ' + op,'已匹配运算符。先调用 ' + next + '，此时还不能输出 ' + op + '。')
          descend(level+1)
          emitted.push(pos)
          delete call.pending
          emit('返回后输出 ' + op, '右侧 ' + next + ' 完成，立即输出 ' + op + '。再检查下一个同级运算符，便能保留左结合。')
        }
      }
      calls.pop()
    }
    descend(0)
    emit('外层 E 返回','全部输入都已匹配。后缀式为 ' + emitted.map(p=>tokens[p]).join(' ') + '。每段输出由对应过程直接生成。')
    return frames
  }
}


export const ir:Demo = {
  title:'把树逐步写成三地址代码',
  controls:[formula('(a+b)*(a+b)'), select('生成方式',['逐个生成','复用子式'])],
  presets:[sample('重复子式','(a+b)*(a+b)',{mode:'复用子式'}),sample('次序不同','(a-b)*(b-a)'),sample('共享多级','(x*y+1)/(x*y+1)')],
  how:'所有变量都视为已声明的数值，表达式中没有赋值和其他副作用。复用模式只合并操作符与左右操作数完全相同的子树。',
  build:({source,mode}) => {
    const {tree,tokens} = parse(source)
    const prior = new Map<string,string>(), names = new Map<number,string>(), lines:string[] = []
    const view = (e?:Expr):TreeTrace => ({kind:'evaluation',tree,tokens,active:e?.pos,values:Object.fromEntries(names),lines:lines.slice()})
    const frames = [step('先找到运算的依赖','树叶表示已有的值。每个内部结点消费两个值，生成一个临时结果。',attach(treeFigure(tree,null,source,'按后序生成指令'),view()))]
    for (const e of post(tree)) {
      if (!e.children.length) {
        names.set(e.pos,e.op)
        continue
      }
      const [a,b] = e.children.map(c => names.get(c.pos)!)
      const key = grouped(e)
      const old = mode === '复用子式' ? prior.get(key) : undefined
      const result = old ?? '%' + (lines.length+1)
      names.set(e.pos,result)
      prior.set(key,result)
      const line = result + ' = ' + a + ' ' + e.op + ' ' + b
      if (!old) lines.push(line)
      frames.push(step(old ? '复用 ' + result : '写出 ' + result,
        old ? key + ' 先前已经算过，操作数没有改变。直接引用 ' + old + '，省下一条指令。'
          : '左右输入分别为 ' + a + ' 和 ' + b + '。为本次运算分配新临时名，得到 ' + line + '。',
        attach(treeFigure(tree,e,source,old ? '命中已有子式 → ' + result : line,names),view(e))))
    }
    const result = names.get(tree.pos)!
    frames.push(step('结果保存在 ' + result,'生成了 ' + lines.length + ' 条二元运算指令。每条指令的右侧至多引用两个地址，所有临时值都先定义后使用。',attach(trace(
      lines.length ? lines.map((line,i) => row('指令 ' + (i+1),line,i===lines.length-1?[0]:[],'teal'))
        : [row('直接取值',result,[0]),row('临时名','无需分配')],
      source, '最终值 ' + result),view())))
    return frames
  }
}

type ValueSite = {name:string; type:'int'|'real'; origins:number[]}
type Place = ValueSite & {exact?:bigint}
type Instruction = {result:string; op:string; args:string[]; type:Place['type']; pos:number; inputs:number[][]}
const symbols:Record<string,string> = {'+':'ADD','-':'SUB','*':'MUL'}

function lower(tree:Expr, fold:boolean) {
  const code:Instruction[] = [], sites:Record<number,ValueSite> = {}
  function emit(op:string, operands:Place[], type:Place['type'], pos:number):Place {
    const result = '%' + (code.length+1)
    code.push({op,args:operands.map(p=>p.name),type,result,pos,inputs:operands.map(p=>p.origins)})
    return {name:result,type,origins:[pos]}
  }
  function coerce(p:Place):Place {
    if (p.type === 'real') return p
    const pos = p.origins.at(-1)!
    if (fold && p.exact !== undefined)
      return sites[pos]={name:String(p.exact)+'.0', type:'real',origins:p.origins}
    return emit('i2r',[p],'real',pos)
  }
  function walk(node:Expr):Place {
    const p=produce(node)
    sites[node.pos]={name:p.name,type:p.type,origins:p.origins}
    return p
  }
  function produce(node:Expr):Place {
    if (!node.children.length) return /^\d+$/.test(node.op)
      ? {name:String(BigInt(node.op)), type:'int', exact:BigInt(node.op),origins:[node.pos]}
      : {name:node.op, type:'real',origins:[node.pos]}
    let [a,b] = node.children.map(walk)
    if (fold && a.exact !== undefined && b.exact !== undefined) {
      const exact = node.op === '+' ? a.exact+b.exact : node.op === '-' ? a.exact-b.exact : a.exact*b.exact
      return {name:String(exact), type:'int', exact,origins:[...a.origins,...b.origins,node.pos]}
    }
    if (a.type !== b.type) { a=coerce(a); b=coerce(b) }
    return emit(node.op,[a,b],a.type,node.pos)
  }
  const result = coerce(walk(tree))
  return {code, result:result.name,sites,origins:result.origins}
}

function irLines(block:ReturnType<typeof lower>, target:string) {
  return [...block.code.map(({args,result,op}) => result + ' = ' + (op === 'i2r' ? 'i2r(' + args[0] + ')' : args.join(' ' + op + ' '))),target + ' = ' + block.result]
}
const addr = (s:string) => s[0] === '%' ? 'R'+s.slice(1) : /^-?\d/.test(s) ? '#'+s : '['+s+']'
function assembly(block:ReturnType<typeof lower>, target:string) {
  return [...block.code.map(({result,args,op,type}) => (op === 'i2r' ? 'I2R' : (type === 'real' ? 'R' : 'I') + symbols[op]) + ' ' + [result,...args].map(addr).join(', ')),
    'STORE [' + target + '], ' + addr(block.result)]
}

export function compileExpression(source:string, mode:string) {
  const m = source.match(/^\s*([A-Za-z_]\w{0,4})\s*=\s*([^=;]+?)\s*;?\s*$/)
  ensure(m, '请写一条形如 sum = x * (2 + 3) 的赋值语句，左侧是至多 5 位的变量名。')
  const target=m[1], body=m[2]
  ensure(!body.includes('/'), '本节的整数与实数演示仅支持 + - *，请去掉除号。')
  const {tree,tokens}=parse(body)
  const names = [...new Set([target,...tokens.filter(t => /^[A-Za-z_]/.test(t))])]
  const raw=lower(tree,false), result=lower(tree,mode==='常量折叠')
  const before=irLines(raw,target), after=irLines(result,target), machine=assembly(result,target)
  const converted=raw.code.filter(t=>t.op==='i2r')
  return {kind:'compilation' as const,target,tree,tokens,names,raw,result,before,after,machine,converted}
}

// Find the exact operand slot, then follow the uniquely defined temporary to
// its consumer. Names alone cannot distinguish the two x values in x - x.
export function valueRoute(program:ReturnType<typeof compileExpression>, pos:number, form:'raw'|'optimized'|'target') {
  const block=form==='raw'?program.raw:program.result
  const display=(s:string)=>form==='target'?addr(s):s
  const path:string[]=[], rows:{line:number; operand:number}[]=[]
  let previous:string|undefined
  const add=(s:string)=>{
    const label=display(s)
    if(label!==program.tokens[pos]||path.length) path.push(label)
  }
  if(pos>=0&&pos<program.tokens.length){
    block.code.forEach((inst,line)=>{
      const operand=previous===undefined?inst.inputs.findIndex(origins=>origins.includes(pos)):inst.args.indexOf(previous)
      if(operand<0&&inst.pos!==pos) return
      if(previous===undefined&&operand>=0) add(inst.args[operand])
      rows.push({line,operand})
      previous=inst.result
      add(previous)
    })
    if(previous===undefined&&block.origins.includes(pos)) add(block.result)
  }
  if(pos!==-2||form==='target') path.push(display(program.target))
  return {path,rows}
}

export const pipeline:Demo = {
  title:'一条赋值语句的编译旅程',
  controls:[input('赋值语句','sum = rate * (2 + 3)','名字最多 5 位，整数 0–999，支持 + - * 与括号，最多 6 个操作数。','source',72),
    select('优化',['常量折叠','原样生成'])],
  presets:[sample('混合类型','sum = rate * (2 + 3)'),sample('纯常量','y = 6 * 7 - 2'),sample('重复变量','cost = x * x + 1')],
  how:'假定所有名字已声明为实数，整数与实数混算前要做 i2r 转换。这里采用精确数值和可直接访问内存的教学指令集。',
  build:({source,mode}) => {
    const view=compileExpression(source,mode)
    const {target,tree,tokens,names,before,after,machine,converted}=view
    function lines(title:string, program:string[], footer:string):Figure {
      const width = Math.ceil(program.length / 5)
      const parts = Array.from({length:Math.ceil(program.length / width)},(_,i)=>program.slice(i*width,i*width+width))
      return trace(parts.map((seq,i)=>row(String(i*width+1).padStart(2,'0'),seq,i===parts.length-1?[seq.length-1]:[],'teal')),title,footer)
    }
    return [
      step('词法分析','把字符切成词法单元。名字对应符号表中的条目，整数记录数值，空白只起分隔作用。',trace([
        row('赋值目标', [target,'='],[0]),
        row('右部',tokens,[0],'blue'),
        row('名字', names,names.map((_,i)=>i),'teal'),
        row('整数',tokens.filter(t=>/^\d/.test(t)),[],'amber')
      ],source,'同一个名字共享一条符号表记录')),
      step('语法分析','右部的树保留运算和分组。把根的值交给左侧变量 ' + target + '，无需为成对括号再分配结点。',treeFigure(tree,tree,source,target + ' ← ' + grouped(tree))),
      step('语义分析',converted.length ? '所有名字都取实数类型。把参加混合运算或即将赋给实数变量的整数转成实数，共需 ' + converted.length + ' 次转换。'
        : '这里的操作数都是实数，结果也满足赋值目标的类型，当前不需要转换。',trace([
          row('实数变量',names,[],'blue'),
          row('转换位置',converted.length?converted.map(t=>'i2r('+t.args[0]+')'):['无需转换'],converted.map((_,i)=>i),'violet'),
          row('目标类型',target+' ∶ real',[0],'teal')
        ],'类型检查','% 后的数字表示下一步分配的临时名')),
      step('生成中间代码','按后序访问运算结点。先定义右侧会用到的临时值，最后才写入 ' + target + '。',lines('三地址代码',before,'共 ' + before.length + ' 条')),
      step(mode==='常量折叠'?'折叠常量':'保留中间代码',mode==='常量折叠'
        ? '提前求出纯整数子树的值，并把已知的整数转成实数常量。运行时可少执行 ' + (before.length-after.length) + ' 条指令。'
        : '关闭常量折叠，保留全部算术和类型转换，便于对照优化后的指令序列。',lines(mode,after,before.length + ' 条 → ' + after.length + ' 条')),
      step('选择目标指令','给临时值顺次分配虚拟寄存器。I 和 R 区分整数与实数运算，# 引出立即数，方括号标出内存位置。',lines('教学机指令',machine,'写回 ' + target))
    ].map(frame=>({...frame,fig:attach(frame.fig,view)}))
  }
}
