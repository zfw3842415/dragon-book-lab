import { ensure, row, select, step, table, trace, type Demo, type Edge, type Figure, type Frame, type Node } from '../model'
import { chart, grammar, grammarInput, parseFrame, ruleText, sentence, wordInput, type Grammar, type ParseRun, type Tree } from './grammar'
import { append, pretty, recent, sample, short, windowOf } from './shared'

const nested='S → aSb | ε'
const expr='E → E+T | T\nT → T*F | F\nF → (E) | i'
const list='L → L,i | i'
const branches='S → AB\nA → aA | a\nB → bB | b'

function noTree(g:Grammar,s:string,rounds:string[][]) {
  const frames:Frame[]=[step('寻找可推导的子串','用 A[i,j) 记录非终结符 A 能推出从位置 i 开始、在 j 之前结束的子串。空串对应 i = j。',
    trace([row('开始符号',g.start,[0]),row('输入',pretty(s),[0],'teal')],'位置从 0 开始','目标 '+g.start+'[0,'+s.length+')'))]
  const data=rounds.map((xs,i)=>[String(i+1),String(xs.length),xs.slice(0,5).join('  ')+(xs.length>5?'  …':'')])
  if (data.length) frames.push(step('尝试拼出更长的片段','反复检查所有右部。只有相邻的片段能按右部顺序接起来，才能给左部增加一条记录。',
    table(['轮次','新增条数','本轮样例'],data,data.length-1,'迭代到没有新记录','同一条记录只加入一次')))
  const unknown=[...s].find(c=>!g.alphabet.includes(c))
  frames.push(step('文法不能生成这个串',unknown?'字符 '+unknown+' 不在这份文法的终结符集合中。':
    '反复应用所有产生式后，不再得到新记录。没有任何一棵以 '+g.start+' 为根的树能覆盖整个输入。',
    trace([row('检查目标',g.start+'[0,'+s.length+')',[0]),row('结果','未找到',[0],'rose')],pretty(s),'没有完整推导')))
  frames.forEach((f,i)=>Object.assign(f,{chartFailure:{s,start:g.start,rounds,phase:i===0?'start':i===frames.length-1?'end':'iterate'}}))
  return frames
}

// Compute one stable layout for the whole derivation. Children are only revealed
// after their parent is expanded, so existing nodes never exchange identities.
function layout(root:Tree) {
  const span=new Map<Tree,{id:string;x:number;depth:number}>()
  let leaves=0, maxDepth=0, count=0
  function visit(t:Tree,depth:number):number {
    const id=String(count++)
    maxDepth=Math.max(maxDepth,depth)
    const xs=t.kids.map(k=>visit(k,depth+1))
    const x=xs.length?(xs[0]+xs.at(-1)!)/2:leaves++
    span.set(t,{id,x,depth})
    return x
  }
  visit(root,0)
  const visible=new Set<Tree>([root])
  return (hot:Tree,form:string,caption:string):Figure=>{
    for (const child of hot.kids) visible.add(child)
    if (maxDepth>3 || leaves>10) {
      return trace([
        row('这一步',hot.rule?ruleText(hot.rule):'开始',[0]),
        row('当前句型',short(pretty(form),43),[0],'violet'),
        row('剩余变量',[...form].filter(c=>/[A-Z]/.test(c)).join(' ')||'∅',[],'teal')
      ],caption,'树较深或较宽，改用句型追踪')
    }
    const nodes:Node[]=[], edges:Edge[]=[]
    for (const t of visible) {
      const {x,id,depth}=span.get(t)!
      nodes.push({id,label:t.root,x:leaves===1?50:6+88*x/(leaves-1),y:13+74*depth/maxDepth,
        active:t===hot,tone:t.rule?'blue':t.root==='ε'?'gray':'teal',shape:'circle'})
      for (const k of t.kids) if (visible.has(k))
        edges.push({from:id,to:span.get(k)!.id,active:t===hot})
    }
    return {kind:'graph',nodes,edges,caption,footer:'当前句型   '+pretty(form),plain:true}
  }
}

export const derive:Demo = {
  title:'从同一棵树读出两种推导',
  controls:[grammarInput(branches),wordInput('aabb'),select('展开顺序',['最左推导','最右推导'])],
  presets:[sample('先左后右',branches,{word:'aabb'}),sample('先右后左',branches,{word:'aabb',mode:'最右推导'}),
    sample('成对嵌套',nested,{word:'aabb'}),sample('次序不符',nested,{word:'abab'})],
  how:'先为输入寻找一棵有限的分析树，再按所选顺序展开。若有多棵树，只演示其中一棵。ε 没有字符，读叶子时略过它。',
  build:({source,word,mode})=>{
    const g=grammar(source),s=sentence(word)
    const {tree,updates}=chart(g,s)
    if (!tree) return noTree(g,s,updates)
    const left=mode==='最左推导'
    const draw=layout(tree)
    const frontier:Tree[]=[tree]
    const run:ParseRun={direction:'derive',method:mode,g,tokens:[...s],symbols:s}
    const frames=[parseFrame(step('从 '+g.start+' 出发','要得到 '+pretty(s)+'，先在句型中找到最'+(left?'左':'右')+'边的非终结符。终结符一旦出现就不再改写。',
      trace([row('起点',g.start,[0]),row('目标',pretty(s),[],'teal')],mode,'首行左部是开始符号')),run,{type:'start',pos:0})]
    while (true) {
      const choices=frontier.flatMap((t,i)=>t.rule?[i]:[])
      if (!choices.length) break
      const i=left?choices[0]:choices.at(-1)!, hot=frontier[i], r=hot.rule!
      const before=frontier.map(t=>t.root).join('')
      frontier.splice(i,1,...hot.kids.filter(t=>t.root!=='ε'))
      const after=frontier.map(t=>t.root).join('')
      const why=choices.length>1?'还有 '+choices.length+' 个非终结符，按约定选最'+(left?'左':'右')+'侧的 '+hot.root+'。':
        '当前只剩一个非终结符 '+hot.root+'。'
      append(frames,parseFrame(step(ruleText(r),why+(r.rhs?'把它换成 '+r.rhs+'，其他符号保持原位。':'应用空产生式，这个位置不再占用字符。'),
        draw(hot,after,short(before,33)+'  ⇒  '+short(pretty(after),33))),run,{type:'expand',at:i,rule:r,pos:0}))
    }
    append(frames,parseFrame(step('叶子拼出 '+pretty(s),'句型中已没有非终结符。对同一棵分析树，最左推导和最右推导可以有不同的步骤次序，却给出相同的终结符串。',
      trace([row('输入串',pretty(s),[0]),row('叶子从左到右',pretty(frontier.map(k=>k.root).join('')),[0],'teal')],
        mode+'   ·   共展开 '+(frames.length-1)+' 次','展开次序不同，不能据此判断文法有二义性')),run,{type:'accept',pos:0}))
    return frames
  }
}

export const handles:Demo = {
  title:'把正确的句柄从栈顶剪下',
  controls:[grammarInput(list),wordInput('i,i,i'),select('观察角度',['移入与归约','逆向最右推导'])],
  presets:[sample('列表中两个候选',list,{word:'i,i'}),sample('乘法先归约',expr,{word:'i+i*i'}),
    sample('空句柄',nested,{word:'aabb'}),sample('回看推导',branches,{word:'aabb',mode:'逆向最右推导'})],
  how:'用一棵已验证的分析树指定正确句柄，按后序重放移入和归约。这里已经知道整串，下一节再用 LR 表在线选择动作。',
  build:({source,word,mode})=>{
    const g=grammar(source), s=sentence(word)
    const {tree,updates}=chart(g,s)
    if (!tree) return noTree(g,s,updates)
    const reverse=mode==='逆向最右推导', stack:string[]=[], forms=[s]
    let pos=0
    const run:ParseRun={direction:'lr',method:mode,g,tokens:[...s],symbols:s}
    const frames:Frame[]=[parseFrame(step('先把输入放在栈外','每次移入只取一个终结符，归约则用产生式左部替换栈顶的一段。栈和未读输入拼起来就是当前句型。',
      trace([row('符号栈','$',[0],'violet'),row('未读输入',pretty(s)+'$',[0])],'栈顶在右侧','目标   $'+g.start+'    ·    未读 $')),run,{type:'start',pos:0})]
    function visit(t:Tree) {
      if (!t.rule) {
        if (t.root==='ε') return
        stack.push(s[pos++])
        if (reverse) return
        const visible=recent(['$',...stack],12)
        append(frames,parseFrame(step('移入 '+t.root,'把 '+t.root+' 压到栈顶，输入指针前移。移入只改变两边的分界，整个句型不变。',
          trace([row('符号栈',visible,[visible.length-1],'violet'),
            row('未读输入',s.slice(pos)+'$',[0]),row('当前句型',stack.join('')+s.slice(pos),[],'teal')],'移入后','栈顶在右侧')),run,{type:'shift',pos:pos-1}))
        return
      }
      t.kids.forEach(visit)
      const r=t.rule, n=r.rhs.length
      const before=stack.join(''), suffix=s.slice(pos)
      ensure(before.endsWith(r.rhs),'句柄没有落在栈顶，请简化文法。')
      const others=g.rules.filter(q=>q!==r&&before.endsWith(q.rhs))
      const handle=windowOf(['$',...stack],1+stack.length-n,n,14)
      stack.splice(stack.length-n,n,r.lhs)
      const after=stack.join('')+suffix
      forms.push(after)
      const why=!n?'空句柄在栈顶右侧，不弹出任何符号就压入 '+r.lhs+'。':
        others.length?'栈顶还匹配 '+ruleText(others[0])+'。沿这棵树回溯时，要撤销的却是 '+ruleText(r)+'。':
          '栈顶 '+r.rhs+' 对应最右推导中最近一次展开，把这段换成 '+r.lhs+'。'
      const rows=reverse?[
        row('原句型',pretty(before+suffix),[0]),row('句柄',pretty(r.rhs),[0],'amber'),
        row('归约后',pretty(after),[0],'teal'),row('正向看',after+' ⇒ '+pretty(before+suffix),[],'violet')
      ]:[
        row('归约前的栈',handle.cells,handle.mark,'violet'),row('未读输入',suffix+'$',[]),
        row('句柄',pretty(r.rhs),[0],'amber'),row('归约后的栈','$'+stack.join(''),[0],'teal')
      ]
      append(frames,parseFrame(step('按 '+ruleText(r)+' 归约',why+'输入位置不变。',
        trace(rows,'归约 '+(forms.length-1)+'   ·   '+ruleText(r),'新句型   '+after)),run,{type:'reduce',pos,rule:r}))
    }
    visit(tree)
    const derivation=forms.slice().reverse()
    append(frames,parseFrame(step('接受并读回最右推导','栈中只剩开始符号，输入也已用完。把归约前后的句型倒排，就能逐行检查一条最右推导。',
      table(['步','展开前','展开后'],derivation.slice(1).map((f,i)=>[String(i+1),derivation[i],pretty(f)]),
        undefined,'从上向下读最右推导','每次都展开最右边的非终结符')),run,{type:'accept',pos}))
    return frames
  }
}
