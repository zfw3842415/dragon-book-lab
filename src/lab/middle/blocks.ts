import { ensure, fmt, input, range, select, step, table, type Demo, type Edge, type Figure, type Node } from '../model'
import { code, sample, unique } from './shared'

export type Assignment = {text:string; dst:string; args:string[]; op:string}
type Line = {
  text:string; dst?:string; args:string[]
  branch?:'if'|'goto'|'return'; target?:number
}
export const isVar = (x:string)=>/^[a-z]$/.test(x)

function lines(source:string, max:number) {
  const list=source.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)
  ensure(list.length>0&&list.length<=max,'请填写 1 至 '+max+' 行代码，每行一条指令。')
  return list
}
function assignment(text:string,i:number):Assignment {
  const match=text.match(/^([a-z])\s*=\s*([a-z]|0|[1-9]\d?)\s*(?:([+*-])\s*([a-z]|0|[1-9]\d?))?$/)
  ensure(match,'第 '+(i+1)+' 条应写成 x=y 或 x=y+z。可用 +、−、*，单个小写字母或 0 到 99 的整数。')
  const [,dst,a,op='',b]=match
  return {text:dst+' = '+a+(op?' '+op+' '+b:''),dst,args:op?[a,b]:[a],op}
}
function instruction(text:string,i:number):Line {
  const jump=text.match(/^(?:if\s+([a-z])(?:\s*(==|!=|<=|>=|<|>)\s*([a-z]|0|[1-9]\d?))?\s+)?goto\s+([1-9]\d?)$/)
  if(jump) {
    const [,a,,b,target]=jump
    return {text,args:a?b?[a,b]:[a]:[],branch:a?'if':'goto',target:+target}
  }
  const ret=text.match(/^return(?:\s+([a-z]|0|[1-9]\d?))?$/)
  if(ret) return {text,args:ret[1]?[ret[1]]:[],branch:'return'}
  if(/^(?:if|goto|return)/.test(text)) throw new Error('第 '+(i+1)+' 条转移有误。请用 if x goto 2、if x >= n goto 4、goto 1 或 return x。')
  return assignment(text,i)
}

export const blockSource=(s:string)=>code('基本块',s,'每行写 x=y 或 x=y+z，最多 7 行。可用 +、-、*，操作数为单个小写字母或 0 至 99 的整数。')
export const liveNames=(s:string)=>input('出口活跃的名字',s,'列出块外还要读取的变量，如 x y。留空则不要求保留任何结果。','live',40)
export function parseBlock(source:string,live:string) {
  const program=lines(source,7).map(assignment)
  const outputs=live.trim().split(/[\s,，]+/).filter(Boolean)
  ensure(outputs.length<=6&&outputs.every(isVar)&&unique(outputs).length===outputs.length,
    '出口请填至多 6 个不同的单字母变量，用空格隔开。')
  const all=unique(program.flatMap(s=>[s.dst,...s.args.filter(isVar)]))
  ensure(outputs.every(x=>all.includes(x)),'出口变量应出现在这个基本块中。现在有 '+all.join('、')+'。')
  return {program,outputs,all}
}

// Positive entries give the next instruction number. Zero denotes a use past the block.
export type Uses = Map<string,number>
export function nextUses(program:Line[], out:Iterable<string>, offset=0) {
  const next:Uses=new Map([...out].map(x=>[x,0]))
  return program.map((_,i)=>program.length-1-i).map(i=>{
    const {dst,args}=program[i], after=new Map(next)
    if(dst) next.delete(dst)
    for(const a of args) if(isVar(a)) next.set(a,i+offset+1)
    return {before:new Map(next),after}
  }).reverse()
}
const usesText=(next:Uses)=>[...next].sort(([a],[b])=>a.localeCompare(b))
  .map(([x,id])=>x+'→'+(id||'外')).join('  ')||'∅'

const flow:Demo={
  title:'找出所有入口，再画控制流图',
  intro:'在一段有跳转的三地址代码里，标出基本块的边界。切换到后续使用，检查当前值会在哪里被读到。',
  controls:[
    select('观察重点',['划分与连边','后续使用']),
    code('三地址代码','i = 0\nif i >= n goto 5\ni = i + 1\ngoto 2\nreturn i',
      '最多 8 条，非空行从 1 编号。可用 x=y、x=y+1、if p goto 4、if i >= n goto 5、goto 2、return x。操作数限单字母或 0 到 99 的整数。'),
  ],
  presets:[
    sample('双分支汇合','if p goto 4\nx = a+b\ngoto 5\nx = a-b\nreturn x'),
    sample('自环','i=0\ni=i+1\nif i<n goto 2\nreturn i'),
    sample('不可达的一行','goto 3\nx=3\nreturn x'),
    sample('先读后写','t=a+b\ni=i+1\ns=i*t\nt=3\nreturn s',{mode:'后续使用'}),
  ],
  how:'每次条件转移都考虑两种结果。return 或顺序越过末行就离开程序。后续使用按流图逆向传播，箭头后的“外”指本块之后仍需要的值。',
  build({source,mode}) {
    const program=lines(source,8).map(instruction), count=program.length
    const leaders=new Map<number,string[]>()
    function mark(at:number,why:string){
      if(at<count) leaders.set(at,[...(leaders.get(at)??[]),why])
    }
    const listing=(i:number,footer:string)=>table(['行','指令','入口依据'],program.map((s,j)=>[
      String(j+1),s.text,leaders.get(j)?.join('、')||'—',
    ]),i,'入口后连续执行，直到下一入口之前',footer)
    mark(0,'首条')
    const frames=[step('从第 1 行开始','第一条指令一定是入口。接下来扫描跳转，标记它能到达的位置和它后面的指令。',listing(0,'已知入口 1'))]
    for(const [i,s] of program.entries()) {
      if(!s.branch) continue
      if(s.target) {
        ensure(s.target<=count,'第 '+(i+1)+' 条跳到了 '+s.target+'，程序只有 '+count+' 条指令。')
        mark(s.target-1,'来自 '+(i+1))
      }
      mark(i+1,s.branch==='return'?'返回之后':'转移之后')
      const jump=s.branch==='return'?'返回指令结束当前块。':'第 '+s.target+' 行是显式跳转目标。'
      const fall=i+1===count?'':s.branch==='if'?'条件不成立时，顺序进入第 '+(i+2)+' 行。':'第 '+(i+2)+' 行要另起一块，即使它可能永远不会执行。'
      frames.push(step('检查第 '+(i+1)+' 行的转移',jump+fall,listing(i,'入口 '+fmt([...leaders.keys()].sort((a,b)=>a-b).map(k=>k+1)))))
    }
    const starts=[...leaders.keys()].sort((a,b)=>a-b)
    const blocks=starts.map((first,i)=>{
      const last=(starts[i+1]??count)-1
      return {id:'B'+(i+1),first,last,exit:program[last],body:program.slice(first,last+1)}
    })
    const incoming=blocks.map(()=>new Set<string>()), outgoing=blocks.map(()=>new Set<string>())
    const edges:Edge[]=[]
    const name=(i:number)=>blocks[i]?.id??'出口'
    const span=(i:number)=>{
      const {first,last}=blocks[i]
      return String(first+1)+(first===last?'':'–'+(last+1))+' 行'
    }
    const graph=(hot:number,footer:string,caption?:string):Figure=>{
      const nodes:Node[]=range(blocks.length+1).map(i=>({
        id:name(i),label:name(i),shape:'rect',x:7+86*i/blocks.length,y:47,
        note:i<blocks.length?span(i):undefined,active:hot===i,final:i===blocks.length,
        tone:i===blocks.length?'teal':i===hot?'blue':undefined,
      }))
      return {kind:'graph',nodes,edges:edges.map(e=>({...e,active:e.from===name(hot)})),caption:caption??'基本块 '+blocks.length+' 个    下方标出指令范围',footer}
    }
    frames.push(step('划分出 '+blocks.length+' 个基本块','相邻入口之间是一段极大的直线代码。单独画出程序出口，接下来只看各块最后一条指令。',graph(-1,'入口 '+fmt(starts.map(i=>i+1)))))
    function link(i:number,j:number,label?:string) {
      const old=edges.find(e=>e.from===name(i)&&e.to===name(j))
      if(old){ old.label='真/假'; return }
      const gap=Math.abs(i-j)
      const bend=j===i+1||j===i?0:j>i?-(106+gap*12):-(125+gap*9)
      edges.push({from:name(i),to:name(j),label,bend})
    }
    for(const [i,b] of blocks.entries()){
      const s=b.exit
      if(s.target) link(i,starts.indexOf(s.target-1),s.branch==='if'?'真':undefined)
      if(s.branch==='return')link(i,blocks.length)
      else if(s.branch!=='goto')link(i,i+1,s.branch==='if'?'假':undefined)
      const successors=edges.filter(e=>e.from===b.id).map(e=>e.to)
      const why=s.branch==='goto'?'无条件跳转只去指定目标，不另加顺序边。':s.branch==='if'?'条件成立走目标边，否则顺序执行。':s.branch==='return'?'return 把控制交还给调用者。':'块尾没有转移，按顺序继续。'
      frames.push(step(b.id+' 的后继为 '+successors.join('、'),why,graph(i,b.id+' → '+successors.join('、'),'第 '+(b.last+1)+' 行    '+s.text)))
    }
    const reached=new Set(['B1'])
    for(const id of reached) for(const e of edges) if(e.from===id) reached.add(e.to)
    const dead=blocks.filter(b=>!reached.has(b.id))
    frames.push(step('流图共有 '+edges.length+' 条边',dead.length?'从 B1 无法到达 '+dead.map(b=>b.id).join('、')+'。划分时先保留这些块，后续可单独判断是否删除。':'从 B1 沿边可以到达每个基本块。这里分析的是可能的控制流，单次运行只会经过其中一条路径。',graph(-1,'可达基本块 '+(blocks.length-dead.length)+' 个')))
    if(mode!=='后续使用') return frames

    // Starting with empty sets, the transfer functions only add facts, including on back edges.
    const successors=blocks.map(b=>edges.filter(e=>e.from===b.id&&e.to!=='出口').map(e=>blocks.findIndex(t=>t.id===e.to)))
    let changed=true
    while(changed){
      changed=false
      for(let i=blocks.length-1;i>=0;i--){
        for(const j of successors[i]) for(const x of incoming[j]) outgoing[i].add(x)
        for(const x of nextUses(blocks[i].body,outgoing[i])[0].before.keys()) {
          if(!incoming[i].has(x)){ incoming[i].add(x); changed=true }
        }
      }
    }
    const boundary=blocks.map((b,i)=>[b.id,fmt(incoming[i]),fmt(outgoing[i])])
    frames.push(step('先求每块出口的活跃集合','对各后继的入口取并集，再逆扫本块。沿回边重复传递，直到不再增加名字。返回值在 return 处读取。',table(['块','入口活跃','出口活跃'],boundary,undefined,'出口需求来自所有后继')))
    for(const [i,b] of blocks.entries()){
      const uses=nextUses(b.body,outgoing[i],b.first)
      for(let k=b.body.length-1;k>=0;k--){
        const {args,dst}=b.body[k],read=unique(args.filter(isVar))
        const why=(dst?'先移除 '+dst+' 的旧记录。':'本行没有定义。')+(read.length?'再把 '+read.join('、')+' 的下次使用记为第 '+(b.first+k+1)+' 行。':'没有读入变量。')
        const data=b.body.map((s,j)=>[String(b.first+j+1),s.text,j<k?'—':usesText(uses[j].after),j<k?'—':usesText(uses[j].before)])
        frames.push(step('逆扫 '+b.id+' 第 '+(b.first+k+1)+' 行',why,table(['行','指令','执行后','执行前'],data,k,b.id+'    从末行向前推','入口活跃 '+fmt(incoming[i])+'    出口活跃 '+fmt(outgoing[i]))))
      }
    }
    return frames
  },
}

type Value = {id:number; op:string; kids:Value[]; depth:number}
const valueOf=(v:Value)=>'#'+v.id
const optimize:Demo={
  title:'按当前值合并计算，再裁去死代码',
  intro:'把名字挂在值结点上。改写一次 a，观察同样一行 a+b 为什么会指向另一份结果。',
  controls:[
    select('复用规则',['相同运算','允许交换','再做化简']),
    blockSource('p = a+b\nq = a+b\nu = q+1\nr = p*q'),liveNames('r'),
  ],
  presets:[
    sample('中间改写 a','p=a+b\na=a+1\nq=a+b\nr=p-q'),
    sample('别名仍需保存','x=a+b\ny=x\nx=c',{live:'x y'}),
    sample('交换加数','p=a+b\nq=b+a\nr=q*p',{mode:'允许交换'}),
    sample('整条链已死','p=a+b\nq=p*2\nr=q+1',{live:''}),
    sample('零和一','p=a+0\nq=p*1\nr=q-0',{mode:'再做化简'}),
  ],
  how:'只处理无副作用的整数赋值。交换限于加、乘，化简支持 +0、−0、×1。输出用独立临时名与并行赋值，保留被覆盖前的输入。',
  build({mode,source,live}){
    const {program,outputs}=parseBlock(source,live)
    const values:Value[]=[], current=new Map<string,Value>(), byKey=new Map<string,Value>()
    function create(key:string,op:string,kids:Value[]=[]):Value {
      const entry={id:values.length+1,op,kids,depth:kids.length?Math.max(...kids.map(c=>c.depth))+1:0}
      values.push(entry)
      byKey.set(key,entry)
      return entry
    }
    function get(x:string) {
      const v=current.get(x)??byKey.get(x)??create(x,x)
      if(isVar(x)) current.set(x,v)
      return v
    }
    const labels=(v:Value)=>[...current].filter(([,item])=>item===v).map(([x])=>x)
    const needed=new Set<Value>()
    const repr=(v:Value)=>v.kids.length?valueOf(v.kids[0])+v.op+valueOf(v.kids[1]):v.op+(isVar(v.op)?'₀':'')
    function dag(hot:Value|undefined,caption:string,prune=false):Figure {
      const depth=Math.max(0,...values.map(v=>v.depth))
      const layers=range(depth+1).map(d=>values.filter(v=>v.depth===d))
      const footer=prune?'保留 '+needed.size+' 个值    灰色为无用值':'出口需要 '+fmt(outputs)+'    下标 ₀ 表示入口值'
      if(depth>3||layers.some(l=>l.length>7)||values.some(v=>labels(v).length>4)){
        return table(['值','来源','当前名字','出口需要'],values.map(v=>[
          valueOf(v),repr(v),labels(v).join(', ')||'—',prune?needed.has(v)?'保留':'可删':'待定',
        ]),hot?hot.id-1:undefined,caption,footer)
      }
      const nodes:Node[]=values.map(v=>{
        const layer=layers[v.depth], names=labels(v)
        return {id:valueOf(v),label:v.kids.length?v.op:repr(v),x:layer.length===1?50:8+84*layer.indexOf(v)/(layer.length-1),
          y:depth?83-71*v.depth/depth:46,shape:v.kids.length?'circle':'rect',active:v===hot,
          note:valueOf(v)+(names.length?' · '+names.join(','):''),tone:prune?needed.has(v)?'teal':'gray':undefined}
      })
      const edges:Edge[]=values.flatMap(v=>v.kids.map((k,i)=>({
        from:valueOf(v),to:valueOf(k),active:v===hot, bend:v.kids[0]===v.kids[1]?(i?36:-36):0,
        dashed:prune&&!needed.has(v),
      })))
      return {kind:'graph',nodes,edges,caption,footer}
    }
    const frames=[step('先看出口需要哪些名字','每个变量名指向它的当前值。只有出口需要的结果及其输入必须保留。',table(['行','原始指令'],program.map((s,i)=>[String(i+1),s.text]),undefined,'出口活跃 '+fmt(outputs)))]
    let reused=0
    for(const [i,{args,op,dst,text}] of program.entries()){
      const [a,b]=args.map(get)
      let v=a, why='复制只移动名字，两个名字可以同时指向一个值。'
      if(op){
        const unit=op==='*'?'1':'0'
        const simple=mode==='再做化简'?(b.op===unit?a:a.op===unit&&op!=='-'?b:undefined):undefined
        const keys=[a.id,b.id]
        if(mode!=='相同运算'&&op!=='-') keys.sort((l,r)=>l-r)
        const key=op+'('+keys.join(',')+')'
        const old=byKey.get(key)
        v=simple??old??create(key,op,[a,b])
        if(simple||old)reused++
        why=simple?'整数恒等式让这次运算直接沿用 '+valueOf(v)+'。':old?'运算符和两个输入的值编号匹配，复用已有结点。':'输入为 '+valueOf(a)+' 和 '+valueOf(b)+'，建立新的 '+op+' 结点。'
      }
      const prior=current.get(dst)
      current.set(dst,v)
      frames.push(step(dst+' 指向 '+valueOf(v),why+(prior&&prior!==v?'把 '+dst+' 从 '+valueOf(prior)+' 移走，旧值的其他用途仍然有效。':''),dag(v,'第 '+(i+1)+' 行    '+text)))
    }
    const roots=outputs.map(get)
    function retain(v:Value) {
      if(needed.has(v)) return
      needed.add(v)
      v.kids.forEach(retain)
    }
    roots.forEach(retain)
    const dead=values.filter(v=>v.kids.length&&!needed.has(v)).length
    frames.push(step('有 '+dead+' 个运算结点可以删除','从 '+fmt(outputs)+' 指向的值出发，沿边标出其全部输入。灰色结点没有出口用途，且这里没有必须执行的副作用。',dag(undefined,'从出口活跃名反查依赖',true)))
    const kept=values.filter(v=>needed.has(v)&&v.kids.length)
    const addr=(v:Value)=>v.kids.length?'%'+(kept.indexOf(v)+1):v.op
    const emitted=kept.map(v=>[valueOf(v),addr(v)+' = '+addr(v.kids[0])+' '+v.op+' '+addr(v.kids[1])])
    if(outputs.length) emitted.push(['出口',outputs.join(', ')+' ← '+roots.map(addr).join(', ')])
    frames.push(step('重组后剩 '+kept.length+' 次运算','共享和化简省下 '+reused+' 次运算，删除死代码又省 '+dead+' 次。'+(outputs.length?'先按依赖顺序计算临时值，末行先读完右侧再同时更新出口变量。':'本块没有必须交付的结果。'),
      table(['结点','重组后的指令'],emitted.length?emitted:[['—','空基本块']],undefined,'原来 '+program.filter(s=>s.op).length+' 次运算    现在 '+kept.length+' 次','出口活跃 '+fmt(outputs))))
    return frames
  },
}

export const blocks:Record<string,Demo>={'8.4':flow,'8.5':optimize}
