import {
  ensure, fmt, input, num, parseInts, row, select, step, table, trace,
  type Demo, type Figure, type Frame,
} from '../model'
import { cells, sample, unique } from './shared'
import { condition, parse, post, tree, treeName, type Expr } from './tree'

const truth = (value:boolean)=>value?'真':'假'

const shortCircuit:Demo = {
  title:'短路时，哪些条件根本不读？',
  intro:'改变为真的字母，沿条件树跟踪实际访问次序。可以让同一表达式再完整求值一次。',
  controls:[
    select('求值方式',['短路','全部求值']),
    condition('p && (q || !r)'),
    input('取真值的条件','q','填写为真的字母，如 pq。其余为假，留空表示全部为假。','values',32),
  ],
  presets:[
    sample('跳过右子树','p && (q || !r)',{values:'q'}),
    sample('或已成立','p && (q || !r)',{values:'pq'}),
    sample('读到最后','p && (q || !r)',{values:'pr'}),
  ],
  how:'每个字母代表一个不会改变状态的布尔测试。先读左边，假 && 和真 || 已经决定结果。灰色的“略”表示从未读取。',
  build({mode,source,values}){
    const root=parse(source,true), flags=values.replace(/[\s,，]/g,'')
    ensure(/^[a-z]*$/.test(flags),'真值列表只接受小写字母，留空表示全假。')
    const notes = new Map<string,string>(), visited:string[]=[]
    const draw = (hot:string[]=[])=>tree(root,{
      hot,notes,done:notes.keys(),caption:source,footer:'已读取  '+(visited.join(' → ')||'∅'),
      tint:n=>notes.get(n.id)==='略'?'gray':notes.get(n.id)==='真'?'teal':undefined,
    })
    const frames = [step('从最左边的测试开始','本次取真值的字母为 '+(unique(flags).join('、')||'空集')+'。所有其他字母的值都是假。',draw())]
    function evaluate(n:Expr):boolean {
      const [l,r] = n.kids
      if(!l) {
        const v = flags.includes(n.op)
        visited.push(n.op)
        notes.set(n.id,truth(v))
        frames.push(step('读取 '+n.op+' = '+truth(v),'只在控制流实际经过这个测试时，才把 '+n.op+' 记入读取序列。',draw([n.id])))
        return v
      }
      const a=evaluate(l)
      if(!r) {
        notes.set(n.id,truth(!a))
        frames.push(step('取反得到'+truth(!a),'交换子条件的真假出口。只计算一次内部条件。',draw([n.id])))
        return !a
      }
      const and = n.op==='&&', determined = and?!a:a
      if(determined && mode==='短路') {
        post(r).forEach(m=>notes.set(m.id,'略'))
        notes.set(n.id,truth(a))
        frames.push(step('略过 '+treeName(r),and?'左边为假，整个与表达式必为假。右边不执行。':'左边为真，整个或表达式必为真。右边不执行。',draw([n.id])))
        return a
      }
      frames.push(step('转到右侧测试',determined?'左侧已经决定结果。当前选择全部求值，仍会访问右侧。':'单凭左侧的'+truth(a)+'还无法确定 '+n.op+' 的结果，继续检查右侧。',draw([r.id])))
      const b=evaluate(r), value=and?a&&b:a||b
      notes.set(n.id,truth(value))
      frames.push(step(truth(a)+' '+n.op+' '+truth(b)+' = '+truth(value),'两侧都已求值，现在将结果传回上一层。',draw([n.id])))
      return value
    }
    const answer=evaluate(root), total=post(root).filter(n=>!n.kids.length).length
    frames.push(step('最终为'+truth(answer),'共有 '+total+' 个字母出现位置，实际读取 '+visited.length+' 次，跳过 '+(total-visited.length)+' 次。',draw([root.id])))
    return frames
  },
}

type Lists = {yes:number[]; no:number[]}
type Test = {atom:string;yes?:number;no?:number}
export type PatchSnapshot = {
  tests: Test[]
  lists: Lists
  focus: number[]
  action: 'emit'|'invert'|'join'|'patch'|'exit'
  expression: string
  returns: number
}
export type PatchTable = Extract<Figure,{kind:'table'}> & {patch:PatchSnapshot}

const backpatch:Demo = {
  title:'给空白的跳转目标回填行号',
  intro:'每个字母先发出两条目标未定的跳转。跟着 &&、|| 和 ! 追踪尚未填写的真假链。',
  controls:[condition('(p || q) && !r')],
  presets:[sample('两次合并','p && q || r'),sample('整体取反','!(p || q)'),sample('双重分支','(a && b) || (c && d)')],
  how:'每行并列显示两条跳转。集合显示当前子式待填的指令行号，外层保留的链在合并时再显示。回填只改目标字段，取反只交换两条链。',
  build({source}) {
    const tests:Test[] = [], terminal:string[][] = [], frames:Frame[]=[]
    function draw(node:Expr,action:PatchSnapshot['action'],title:string,text:string,lists:Lists,focus:number[]=[]) {
      const rows=tests.map((t,i)=>[
        String(2*i+1),'if '+t.atom+' goto '+(t.yes??'?'),
        String(2*i+2),'goto '+(t.no??'?'),
      ])
      const active=focus.map(i=>[Math.floor((i-1)/2),i%2?1:3])
      // A snapshot is taken before backpatch mutates the targets again.
      const patch:PatchSnapshot = {
        tests:tests.map(t=>({...t})), lists:{yes:[...lists.yes],no:[...lists.no]}, focus:[...focus],
        action, expression:treeName(node), returns:terminal.length ? terminal[0][2] ? 2 : 1 : 0,
      }
      const fig:PatchTable=Object.assign(table(
        ['行','条件跳转','行','无条件跳转'],[...rows,...terminal],undefined,source,
        '真链 '+fmt(lists.yes)+'    假链 '+fmt(lists.no),active,
      ) as Extract<Figure,{kind:'table'}>,{patch})
      frames.push(step(title,text,fig))
    }
    function patch(ids:number[],target:number) {
      ids.forEach(i=>{ tests[Math.floor((i-1)/2)][i%2?'yes':'no']=target })
    }
    function generate(n:Expr):Lists {
      const [l,r]=n.kids
      if(!l) {
        const i=2*tests.length+1, lists={yes:[i],no:[i+1]}
        tests.push({atom:n.op})
        draw(n,'emit','为 '+n.op+' 建立两条链','第 '+i+' 行在 '+n.op+' 成立时跳走，失败时顺序执行第 '+(i+1)+' 行。两个出口都还没有目标。',lists,[i,i+1])
        return lists
      }
      const left=generate(l)
      if(!r) {
        const lists={yes:left.no,no:left.yes}
        draw(n,'invert','交换真假链','对 '+treeName(l)+' 取反，原来的假出口成为真出口，原来的真出口成为假出口。现有指令可以保持原样。',lists)
        return lists
      }
      const and = n.op==='&&', start = 2*tests.length+1
      const link = and?left.yes:left.no
      patch(link,start)
      draw(l,'patch','回填左侧'+(and?'真':'假')+'链 → '+start,
        '下一个可用行号为 '+start+'。'+(and?'左侧为真时才需要判断右侧。':'左侧为假时才需要判断右侧。')+'把 '+fmt(link)+' 的目标填为这个入口。',
        and?{yes:[],no:left.no}:{yes:left.yes,no:[]},link)
      const right=generate(r)
      const lists = and?{yes:right.yes,no:[...left.no,...right.no]}:{yes:[...left.yes,...right.yes],no:right.no}
      draw(n,'join','合并 '+treeName(n)+' 的出口',and?'两边只要有一边失败，整个与表达式就失败。合并假链，真链来自右侧。':'两边只要有一边成立，整个或表达式就成立。合并真链，假链来自右侧。',lists)
      return lists
    }
    const root=parse(source,true), all=generate(root), t=2*tests.length+1
    patch(all.yes,t)
    terminal.push([String(t),'return true','',''])
    draw(root,'exit','真出口接到 '+t,'在末尾生成返回真的指令，填好 '+fmt(all.yes)+' 中各行的跳转目标。',{yes:[],no:all.no},all.yes)
    patch(all.no,t+1)
    terminal[0]=[String(t),'return true',String(t+1),'return false']
    draw(root,'exit','假出口接到 '+(t+1),'把 '+fmt(all.no)+' 中各行接到返回假的指令。两条链都已清空，所有路径都有确定的终点。',{yes:[],no:[]},all.no)
    return frames
  },
}

const dispatch:Demo = {
  title:'同一个 switch，三种分派',
  intro:'让同一个键走比较链、二分查找或跳转表。比较执行了几次测试，又为表中的空位付出了多少空间。',
  controls:[
    select('分派',['跳转表','比较链','二分查找']),
    input('case 常量','-1 0 2 3 4','输入 1 至 8 个互异整数，范围 −8 至 8。'),
    num('待分派的键',2,-20,20),
  ],
  presets:[sample('表内空位','-1 0 2 3 4',{n:'1'}),sample('范围之外','1 2 3',{n:'5'}),sample('稀疏分支','-8 -3 2 8',{n:'8'})],
  how:'分支标签按源程序先后编号。这里只研究入口选择，每个分支独立结束。表中 D 代表 default。',
  build({source,mode,n}) {
    const keys = parseInts(source,1,8,8), key=+n
    ensure(unique(keys).length===keys.length,'case 常量不能重复。')
    const label=(k:number)=>keys.includes(k)?'L'+(keys.indexOf(k)+1):'D'
    const ordered=mode==='比较链'?keys:[...keys].sort((a,b)=>a-b)
    const min=Math.min(...keys), max=Math.max(...keys)
    const frames:Frame[]=[]
    if(mode==='跳转表'){
      const slots=Array.from({length:max-min+1},(_,i)=>i+min)
      const draw=(i:number,footer:string):Figure=>trace([
        row('键值',slots.map(String),i>=0?[i]:[]),
        row('目标',slots.map(label),i>=0?[i]:[],'teal'),
        row('待查',String(key),[0],'violet'),
      ],'有效范围 ['+min+', '+max+']    D = default',footer)
      frames.push(step('分配 '+slots.length+' 个表项','从最小键到最大键连续建表。其中 '+(slots.length-keys.length)+' 个空位直接指向默认入口。',draw(-1,'范围宽度 '+slots.length+'    分支数 '+keys.length)))
      const offset=key-min, outside=key<min||key>max
      frames.push(step('计算偏移 '+offset,'待查键减去最小键。'+(outside?'偏移越界，禁止读取表项。':'偏移位于合法范围内，可以索引跳转表。'),draw(outside?-1:offset,key+' − ('+min+') = '+offset)))
      frames.push(step('进入 '+label(key),outside?'范围检查失败，直接转到默认分支。':keys.includes(key)?'从表中读出目标地址并间接跳转。':'键在范围内，但这一格是空位，表项指定默认分支。',draw(outside?-1:offset,'目标入口 '+label(key))))
      return frames
    }
    let lo=0,hi=ordered.length-1, comparisons=0,found=-1
    const binary=mode==='二分查找'
    const draw = (focus:number,footer:string)=>trace([
      row('case',ordered.map(String),focus>=0?[focus]:[]),
      row('入口',ordered.map(label),focus>=0?[focus]:[],'teal'),
      row('候选',ordered.map((_,i)=>i>=lo&&i<=hi?'·':'×'),ordered.flatMap((_,i)=>i>=lo&&i<=hi?[i]:[]),'amber'),
    ],'待查键 '+key+'    '+mode,footer)
    frames.push(step(binary?'按键值排序':'保持源码次序',binary?'重排比较顺序，同时保留每个键对应的原始标签。':'逐项比较，第一次命中就转向该分支。',draw(-1,'开始分派')))
    while(lo<=hi) {
      const mid=binary?Math.floor((lo+hi)/2):lo,k=ordered[mid]
      comparisons++
      frames.push(step('比较 '+key+' 与 '+k,key===k?'相等，找到分支 '+label(k)+'。':!binary?'本项不相等，继续看下一个 case。':key<k?'待查键更小，可排除中点及右半段。':'待查键更大，可排除中点及左半段。',draw(mid,'第 '+comparisons+' 次键值比较')))
      if(k===key) {found=mid;lo=hi=mid;break}
      if(binary && key<k) hi=mid-1
      else lo=mid+1
    }
    frames.push(step('进入 '+label(key),(found<0?'候选已经用完，执行 default。':'命中对应的分支入口。')+'合计检查 '+comparisons+' 个 case。',draw(found,'目标入口 '+label(key))))
    return frames
  },
}

type Term={name:string; args?:Term[]}
function callTree(source:string):Term {
  const tokens=source.match(/[a-z][a-z0-9_]*|\d+|[^\s]/g)??[]
  let i=0, terms=0
  const arity = new Map<string,number>()
  function term(depth:number):Term {
    ensure(++terms<=13,'调用与实参合计最多 13 项，请拆开演示。')
    const name=tokens[i++]
    ensure(name && /^([a-z][a-z0-9_]{0,4}|\d{1,3})$/.test(name),'应填小写名字或 0 到 999 的常量。名字最多 5 个字符。')
    if(tokens[i]!=='(') return {name}
    ensure(depth<3 && /^[a-z]/.test(name),'调用最多嵌套 3 层，函数名须以字母开头。')
    i++
    const args:Term[]=[]
    if(tokens[i]!==')'){
      do {
        ensure(args.length<4,'每次调用最多接收 4 个实参。')
        args.push(term(depth+1))
        if(tokens[i]!==',') break
        i++
      } while(true)
    }
    ensure(tokens[i++]===')','实参之间需要逗号，每次调用都要有配对的右括号。')
    ensure(!arity.has(name)||arity.get(name)===args.length,'本实验中，同名函数的实参数量须一致。')
    arity.set(name,args.length)
    return {name,args}
  }
  const root=term(0)
  ensure(i===tokens.length && root.args,'请填写一个完整调用，例如 mix(x, inc(y))。')
  return root
}

const calls:Demo = {
  title:'为嵌套调用分组传参',
  intro:'内层调用也要发送 param。先保存每个实参的求值结果，再把同一次调用的参数连续送出。',
  controls:[
    select('求值顺序',['从左到右','从右到左']),
    input('函数调用','mix(x, inc(y), 3)','最多 3 层调用，每次至多 4 个实参。支持小写名字、非负整数和无参调用。','source',100),
  ],
  presets:[sample('两个子调用','pair(f(a), g(b))'),sample('可能改变变量','mix(x, bump())'),sample('零个实参','read()')],
  how:'演示按值传参的两种语言约定。求值顺序可变，param 一律按形参位置发送。% 开头的临时名只用于中间代码。',
  build({source,mode}){
    const root=callTree(source), stack:string[]=[], lines:string[]=[]
    const frames:Frame[]=[]
    let serial=0
    const emit=(title:string,text:string,args:string[]=[],line?:string)=>{
      if(line) lines.push(line)
      const recent=lines.slice(-3)
      frames.push(step(title,text,trace([
        row('调用路径',cells(stack),stack.length?[stack.length-1]:[],'violet'),
        row('参数槽',cells(args),args.flatMap((a,i)=>a!=='?'?[i]:[]),'teal'),
        ...recent.map((op,i)=>row(String(lines.length-recent.length+i+1),op,i===recent.length-1&&line?[0]:[])),
      ],'实参求值  '+mode,'已生成 '+lines.length+' 条指令    显示最近三条')))
    }
    function compile({name,args}:Term):string {
      if(!args) {
        if(/^\d+$/.test(name)) return name
        const temp='%'+(++serial)
        emit('保存 '+name+' 的当前值','在求值这一刻读出变量。后续调用即使修改它，已经求好的实参也保持原值。',[],temp+' = '+name)
        return temp
      }
      stack.push(name)
      const slots:string[]=args.map(()=>'?')
      emit('进入 '+name+' 的实参列表','为 '+args.length+' 个实参准备独立位置。外层调用先等待本次结果。',slots)
      const order=args.map((_,i)=>i)
      if(mode==='从右到左') order.reverse()
      for(const i of order) {
        slots[i]=compile(args[i])
        emit('确定第 '+(i+1)+' 个实参','把 '+slots[i]+' 保存在 '+name+' 的第 '+(i+1)+' 个位置。等其他实参也准备好再发出 param。',slots)
      }
      slots.forEach((val,i)=>emit('发送 param '+val,'这是 '+name+' 的第 '+(i+1)+' 个参数。连续发送时，内层调用已经全部完成。',slots,'param '+val))
      const temp='%'+(++serial)
      emit('调用 '+name+'，结果为 '+temp,'取最近 '+args.length+' 个参数，按位置绑定给形参，再将返回值保存到临时名。',slots,temp+' = call '+name+', '+args.length)
      stack.pop()
      return temp
    }
    const result=compile(root)
    emit('整个调用的结果位于 '+result,'所有参数组都已消费。切换求值顺序可以改变生成指令的先后，形参位置始终对应源码中的实参位置。')
    return frames
  },
}

export const control:Record<string,Demo> = {
  '6.6':shortCircuit,'6.7':backpatch,'6.8':dispatch,'6.9':calls,
}
