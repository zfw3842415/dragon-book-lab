import { ensure, input, num, range, row, select, step, table, trace, type Demo, type Figure, type Frame } from '../model'
import { append, pretty, recent, sample, short, unique } from './shared'
import { closure, determinize, dfaScene, dfaTable, groupName, label, languages, move, nfaScene, pattern, positions, refine,
  terms, thompson, word, type Dfa, type Nfa, type Regex } from './regex'

// Preserve the ordinary figures as a second view. The animated view uses the
// actual intermediate objects, including repeated occurrences of a subterm.
export type PositionData=ReturnType<typeof positions>
export type AutomataBeat =
  | {kind:'language'; root:Regex; part?:Regex; sets:Map<Regex,Set<string>>; bound:number}
  | {kind:'read'; n:Nfa; d?:Dfa; q:number; from:number; before:number[]; via:number[]; active:number[]; ch:string; word:string; done:boolean}
  | {kind:'piece'; n:Nfa; part?:Regex}
  | {kind:'subset'; d:Dfa; basis:Nfa|PositionData; q:number; known:number; old:number}
  | {kind:'dfa'; d:Dfa; minimized?:boolean}
  | {kind:'scan'; snap:ScanSnapshot; done?:boolean}
  | {kind:'groups'; d:Dfa; parts:number[][]; round:number; stable:boolean; min?:Dfa}
  | {kind:'positions'; basis:PositionData; part?:Regex; follow?:boolean}

function animate(frame:Frame,automata:AutomataBeat) {
  return Object.assign(frame,{automata})
}
export const automataBeat=(frame:Frame)=>(frame as Frame & {automata?:AutomataBeat}).automata

const reInput=(source:string,key='source',title='正则表达式')=>input(title,source,
  '用至多 3 种小写字母，支持 ε、连接、|、*、+、? 与圆括号。',''+key,24)
const strInput=(s:string)=>input('测试串',s,'只写小写字母。空串可写 ε 或留空。','word',12)
const common=[
  sample('以 abb 结尾','(a|b)*abb',{word:'aabb'}),
  sample('允许空串','(ab)?',{word:'ε'}),
  sample('有一位不符','a+b',{word:'abaa'})
]
const actions:Record<Regex['kind'],[string,string]> = {
  atom:['单个符号','建立一条有向边连接首尾两个状态。ε 边不消费输入。'],
  alt:['合并两个选择','新初态可沿 ε 边进入任一分支，两个分支的出口都连向新终态。'],
  cat:['首尾相接','把左片段的终态与右片段的初态合为一个状态，不增加额外输入字符。'],
  '*':['允许零次或多次','从入口直达出口的 ε 边可以略过整个片段，回边使它能够反复执行。'],
  '+':['至少一次','保留从片段出口回到入口的 ε 边，初态没有直接绕过片段的捷径。'],
  '?':['可有可无','用一条 ε 边绕过整个片段。省略时不消耗字符，也不重复片段。']
}

export const language:Demo = {
  title:'把正则式展开成有限样本',
  controls:[reInput('(a|b)*a'),num('最长串长',3,0,4)],
  presets:[sample('先选再连','(a|b)c'),sample('闭包','(ab)*',{n:'4'}),sample('空串与可选','(a|ε)b?')],
  how:'列举指定长度以内的全部串。每一步只处理一个子式，重复出现的串只计一次。ε 表示长度为零的串，∅ 表示没有符合条件的串。',
  build:({source,n})=>{
    const root=pattern(source), sets=languages(root,+n)
    const frames:Frame[]=[step('设定长度界限','串的连接不会缩短长度，因此每个中间集合都能安全舍去超过 '+n+' 个字符的串。',trace([
      row('正则式',source,[0]),row('允许长度',range(+n+1).map(String),[],'teal')
    ],'在给定长度内精确枚举','结果是有界样本，原语言可以是无限的'))]
    const explain:Record<Regex['kind'],string> = {
      atom:'一个字母只表示它自己。ε 单独表示空串。',
      alt:'把两个集合取并。同一个串即使能从两个分支得到，也只保留一份。',
      cat:'左集合的每个串与右集合的每个串按顺序连接，舍去长度超限的结果。',
      '*':'先放入空串，再反复追加子式中的串，直到得不到新的短串。',
      '+':'从一次匹配开始，不断追加子式的串。只有子式本身能产生空串，结果才会含 ε。',
      '?':'至多用一次子式，因此在原有集合里额外加入空串。'
    }
    for (const [r,set] of sets) {
      const sorted = [...set].sort((a,b)=>a.length-b.length || a.localeCompare(b))
      const data=range(+n+1).map(i=>{
        const words = sorted.filter(s=>s.length===i).map(pretty)
        return [String(i),String(words.length),words.length?words.join('  '):'∅']
      })
      frames.push(step(r===root?'得到 '+set.size+' 个不同的串':actions[r.kind][0],explain[r.kind],
        table(['长度','个数','全部匹配串'],data,undefined,'当前子式   '+r.text,'长度 ≤ '+n+'    ·    总计 '+set.size+' 个    ·    '+(set.has('')?'包含 ε':'不包含 ε'))))
    }
    const parts=terms(root)
    return frames.map((frame,i)=>animate(frame,{kind:'language',root,part:parts[i-1],sets,bound:+n}))
  }
}

function followInput(fig:Figure, s:string, index:number) {
  if (fig.kind==='graph') {
    fig.source=[...s,'$']
    fig.cursor=[index]
  }
  return fig
}
function walked(n:Nfa, prev:number[], next:number[], ch:string) {
  return n.links.filter(l=>l.ch===ch && prev.includes(l.a) || l.ch==='ε' && next.includes(l.a))
}

export const accepts:Demo = {
  title:'同一个串，两种自动机',
  controls:[reInput('(a|b)*a'),strInput('aba'),select('机器',['NFA','DFA'])],
  presets:common,
  how:'点选字符可查看读到这一位时的状态。NFA 同时追踪所有可能状态，DFA 只追踪一个子集编号。读完最后一个字符，再看是否接受整个串。',
  build:({source,word:s0,mode})=>{
    const s=word(s0), n=thompson(pattern(source)), frames:Frame[]=[]
    let active=closure(n,[0]), q=0
    const d=mode==='DFA'?determinize(n):undefined
    const draw=(title:string,text:string,at:number,prev:number[]=[],from=-1,ch='',via:number[]=[0],done=false)=>{
      const footer=(d&&q>=0?label(q)+' 对应 ':'当前集合 ')+groupName(active)
      const fig = d?dfaScene(d,q,'初态 D0 · 双圈表示接受 · '+source,footer,done?-1:from)
        : nfaScene(n,active,footer,done?[]:walked(n,prev,active,ch))
      frames.push(animate(step(title,text,followInput(fig,s,at)),{
        kind:'read',n,d,q,from,before:prev,via,active,ch,word:s,done
      }))
    }
    draw('先求初始 ε 闭包',d?'D0 代表从 NFA 初态不读任何字符就能到达的完整状态集合。':
      '把初态 0 放进集合，沿所有虚线 ε 边扩展，直到没有新状态。',0)
    for (let i=0;i<s.length;i++) {
      const c=s[i], prev=active, via=move(n,prev,c), from=q
      active=closure(n,via)
      if (d) {
        const k=d.alphabet.indexOf(c)
        q=q<0||k<0?-1:d.delta[q][k]
      }
      const why=d?(from<0?'之前已读到字母表外的字符，后续输入无法恢复匹配。':q<0?'该字符不在字母表内，已经不可能接受。':label(from)+' 沿 '+c+' 边进入 '+label(q)+'，一步完成整组 NFA 状态的更新。')
        :'先沿 '+c+' 边到 '+groupName(via)+'，再沿 ε 边扩展到 '+groupName(active)+'。'
      draw('读入 '+c,why,i,prev,from,c,via)
    }
    const yes=active.includes(n.end)
    draw(yes?'接受整个串':'拒绝整个串','读完 “'+pretty(s)+'” 后，活跃集合'+(yes?'包含':'不包含')+' NFA 终态 '+n.end+'。中途经过终态不足以决定整串是否匹配。',s.length,active,q,'',[],true)
    return frames
  }
}

function subsetFrames(d:Dfa, basis:Nfa|PositionData):Frame[] {
  const positionMode='follow' in basis
  const naming=positionMode?'位置集合':'NFA 状态集'
  const {head,data}=dfaTable(d,naming)
  const frames:Frame[]=[]
  const end=positionMode?'集合含结束标记 # 的位置时接受。':'集合含 NFA 终态时接受。'
  const relation=positionMode?'对当前集合中标有该字母的位置取 followpos 并集。':'先沿字母边移动，再取 ε 闭包。'
  const first=positionMode?'把增广根的 firstpos 作为初态。':'把初态 0 的 ε 闭包作为第一个子集。'
  frames.push(animate(step('确定初态 D0',first+end,table(head,[[...data[0].slice(0,2),...d.alphabet.map(()=> '·')]],0,'只生成可达的状态',naming+' → 新编号')),
    {kind:'subset',d,basis,q:-1,known:1,old:0}))
  let known=1
  d.delta.forEach((targets,i)=>{
    const old=known
    known=Math.max(known,...targets.map(t=>t+1))
    const discovered=range(known-old).map(j=>label(j+old))
    const visible = data.slice(0,known).map((line,j)=>j<=i?line:[...line.slice(0,2),...d.alphabet.map(()=> '·')])
    frames.push(animate(step('处理 '+label(i)+' 的出边',relation+(discovered.length?'新发现 '+discovered.join('、')+'，把它们加入待处理队列。':'没有新的集合，已有编号可以直接引用。'),
      table(head,visible,i,'确定化 · ✓ 表示接受', '已处理 '+(i+1)+' 个，待处理 '+(known-i-1)+' 个')),
      {kind:'subset',d,basis,q:i,known,old}))
  })
  frames.push(animate(step('得到 '+d.sets.length+' 个可达状态','每一行对每一个字母都有唯一的目的状态。空集若可达，也保留为不能接受的陷阱状态。',
    dfaScene(d,0,'初态 D0 · 双圈表示接受','字母表 '+(d.alphabet.join('、')||'∅')+'    ·    终态 '+(range(d.sets.length).filter(i=>d.accept[i]).map(label).join('、')||'∅'))),
    {kind:'dfa',d}))
  return frames
}

export const construction:Demo = {
  title:'从正则式拼出 NFA，再确定化',
  controls:[reInput('(a|b)*a'),select('构造范围',['完整过程','只看 NFA','只看 DFA'])],
  presets:[sample('分支和循环','(a|b)*a'),sample('可选前缀','a?bc'),sample('重复片段','(ab)+')],
  how:'点选子式查看 Thompson 片段，带撇号的入口将在连接时合并。再把可同时到达的状态集合编号，点选编号可查看出边。复杂图可切换到数据表。',
  build:({source,mode})=>{
    const root=pattern(source), n=thompson(root), frames:Frame[]=[]
    if (mode!=='只看 DFA') {
      const built=new Set<Regex>()
      for (const part of terms(root)) {
        built.add(part)
        const [start,end]=n.span.get(part)!
        const [name,reason]=actions[part.kind]
        const changed=n.links.filter(t=>t.owner===part)
        const hot=part.kind==='cat'?[n.span.get(part.kids[0])![1]]:unique([start,end,...changed.flatMap(t=>[t.a,t.b])])
        const fig=nfaScene(n,hot,'本片段入口 '+start+'    ·    出口 '+end,changed,built)
        if (fig.kind==='graph'||fig.kind==='table') fig.caption='正在构造   '+part.text
        frames.push(animate(step(name,reason,fig),{kind:'piece',n,part}))
      }
    }
    frames.push(animate(step('完整的 ε-NFA','入口固定为 0，出口为 '+n.end+'。虚线允许不消费输入就转移，实线需要读入对应的字符。',nfaScene(n,[0],n.states.length+' 个状态 · '+n.links.length+' 条边')),{kind:'piece',n}))
    if (mode!=='只看 NFA') frames.push(...subsetFrames(determinize(n),n))
    return frames
  }
}


export type Match = {from:number; to:number; kind:string; raw:string}
export type ScanSnapshot = {
  start:number;pos:number;latest:number;winner:number;sets:number[][];title:string;text:string;tokens:Match[]
  accepting:boolean[]; states?:number[]; emitted:boolean
}

export function scanRules(patterns:string[], s:string, mode:string, notify?:(snap:ScanSnapshot)=>void) {
  const machines=patterns.map(source=>thompson(pattern(source)))
  const sets0=machines.map(n=>closure(n,[0]))
  ensure(machines.every((n,i)=>!sets0[i].includes(n.end)),'词法规则不得匹配空串，否则返回空词素后无法推进。请把 * 改成 + 或加入必读字符。')
  const dfas=mode==='DFA'?machines.map(determinize):undefined
  const tokens:Match[]=[]
  let start=0
  while (start<s.length) {
    let pos=start, latest=start, winner=-1
    let sets=sets0, states=machines.map(()=>0)
    function emit(title:string,text:string,emitted=false) {
      notify?.({start,pos,latest,winner,sets,title,text,tokens:tokens.slice(),emitted,
        accepting:machines.map((n,i)=>sets[i].includes(n.end)),states:dfas?states:undefined})
    }
    emit('从第 '+(start+1)+' 位开始','两条规则一起启动。每次先记住最近的可接受位置，再测试是否还能继续。')
    while (pos<s.length && sets.some(xs=>xs.length)) {
      const c=s[pos++]
      if (dfas) {
        states=states.map((q,i)=>{
          const k=dfas[i].alphabet.indexOf(c)
          return q<0||k<0?-1:dfas[i].delta[q][k]
        })
        sets=states.map((q,i)=>q<0?[]:dfas[i].sets[q])
      } else {
        sets=machines.map((n,i)=>closure(n,move(n,sets[i],c)))
      }
      const accepting=machines.flatMap((n,i)=>sets[i].includes(n.end)?[i]:[])
      if (accepting.length) {
        latest=pos
        winner=accepting[0]
      }
      const why = accepting.length>1?'两条规则在同一位置接受。长度相同时按先后次序，记录规则 A。'
        : accepting.length?'规则 '+(winner?'B':'A')+' 接受当前前缀。更新最近接受位置，继续试探。'
        : sets.some(xs=>xs.length)?'至少有一台机器还活跃，但此刻都不能接受。保留原来的接受记录。'
        :'两条规则都走不下去，停止试探。'
      emit('试读 '+c,why)
    }
    const end=winner<0?start+1:latest
    const raw=s.slice(start,end)
    tokens.push({from:start,to:end,kind:winner<0?'错误':winner?'B':'A',raw})
    emit(winner<0?'跳过无法匹配的字符':'返回 '+(winner?'B':'A')+'('+raw+')',
      winner<0?'从这里开始没有任何前缀能匹配。报告错误并仅跳过一个字符，让扫描继续。':
      (pos>latest?'撤回 '+(pos-latest)+' 个试读字符。':'')+'把最长可接受前缀 “'+raw+'” 作为一个词素，下次从它的末尾继续。',true)
    start=end
  }
  return tokens
}

export const maximal:Demo = {
  title:'最长匹配如何记录和回退',
  controls:[reInput('a|ab*c','source','规则 A'),reInput('b|c','second','规则 B'),
    input('待切分的串','abbabc','输入 1 至 9 个小写字母。规则 A 优先于 B，两条规则都不能匹配空串。','word',9),select('运行方式',['NFA','DFA'])],
  presets:[sample('回退多位','a|ab*c',{second:'b|c',word:'abbabc'}),
    sample('长度相同','ab',{second:'a(a|b)*',word:'ab'}),
    sample('更长者胜','ab',{second:'a(a|b)*',word:'abba'})],
  how:'为两条规则分别执行自动机。先看能匹配的最长前缀，再用规则顺序裁决平手。切换到 DFA 后，可以核对相同的状态子集。',
  build:({source,second,word:s,mode})=>{
    ensure(/^[a-z]+$/.test(s),'请输入 1 至 9 个小写字母。')
    const frames:Frame[]=[]
    const names = [source,second].map((p,i)=>(i?'B':'A')+' = '+p)
    const rules=[source,second]
    const tokens=scanRules(rules,s,mode,snap=>{
      const {start,pos,latest,winner,sets,title,text,tokens}=snap
      const values=sets.map((xs,i)=>{
        const q=snap.states?.[i]
        return (q!==undefined&&q>=0?label(q)+'  ':'') + groupName(xs)
      })
      append(frames,animate(step(title,text,trace([
        row('正在试读',[...s],range(pos-start).map(i=>i+start)),
        row('规则 A',values[0],sets[0].length?[0]:[],'violet'),
        row('规则 B',values[1],sets[1].length?[0]:[],'amber'),
        row('最近接受',winner<0?'∅':(winner?'B':'A')+'  '+s.slice(start,latest),winner<0?[]:[0],'teal'),
        row('已返回',recent(tokens.map(t=>t.kind+'('+t.raw+')'),5),[],'gray')
      ],names.join('      '),mode==='DFA'?'两台 DFA 各自从 D0 开始编号':'集合记录各自 NFA 中仍活跃的状态')),{kind:'scan',snap}))
    })
    const last=automataBeat(frames[frames.length-1])
    if(last?.kind==='scan')append(frames,animate(step('完成切分','扫描器选择了 '+tokens.length+' 个片段，其中 '+tokens.filter(t=>t.kind==='错误').length+' 个字符无法匹配。回退的字符会留给后面的词素。',table(
      ['开始','结束','词素','规则'],tokens.map(t=>[String(t.from+1),String(t.to),t.raw,t.kind]),undefined,s,'起止位置从 1 开始，包含两端')),{kind:'scan',snap:last.snap,done:true}))
    return frames
  }
}

export const optimize:Demo = {
  title:'从位置集合到最小 DFA',
  controls:[reInput('a(a|b)*|b(a|b)*'),select('方法',['划分求精','位置法'])],
  presets:[sample('等价终态','a(a|b)*|b(a|b)*'),sample('末尾为 abb','(a|b)*abb',{mode:'位置法'}),sample('需要区分','ab|ba')],
  how:'划分求精从 Thompson 自动机的可达子集开始。位置法给叶子编号并计算 followpos，直接建出另一台等价的 DFA。比较它们的状态数。',
  build:({source,mode})=>{
    const root=pattern(source), frames:Frame[]=[]
    if (mode==='位置法') {
      const basis=positions(root), {info,dfa,labels,follow,root:aug}=basis
      const rows:string[][]=[]
      const numbered=labels.slice(1).map((c,i)=>c+'₍'+(i+1)+'₎').join('  ')
      frames.push(step('添加结束标记 #','从左到右给非 ε 叶子编号。同一个字母的两次出现占据不同位置，# 独占最后一个位置。',trace([
        row('增广式',aug.text,[0]),row('叶子',numbered,[0],'teal')
      ],'位置编号从 1 开始','ε 叶子没有位置')) )
      for (const [n,v] of info) {
        rows.push([n.text,v.nullable?'是':'否',groupName(v.first),groupName(v.last)])
        const body=n.kind==='cat'?'连接时，只有左边可空才让右边的位置进入 firstpos。lastpos 的条件正好相反。'
          : n.kind==='alt'?'选择结点把两边的首位置合并，再把两边的末位置合并。任一分支可空即可空。'
          : n.kind==='atom'?'普通叶子的首末集合都只含自己的位置。ε 的两个集合均为空。'
          : '此处的首末位置与孩子相同。* 和 ? 可取零次，+ 则要求孩子本身可空才能可空。'
        frames.push(step('计算 '+short(n.text,16),body,table(
          ['子式','可空','firstpos','lastpos'],rows.slice(),rows.length-1,'可空性和首末位置',numbered)))
      }
      const pairs=labels.slice(1).map((c,i)=>[String(i+1),c,groupName(follow[i+1])])
      frames.push(step('收集 followpos','在连接处，把右侧首位置加入每个左侧末位置的后继。对 * 或 +，再从孩子的末位置连回它的首位置。',table(
        ['位置','字符','followpos'],pairs,undefined,aug.text,'结束标记 # 不再有后继')))
      const parts=terms(aug)
      return [...frames.map((frame,i)=>animate(frame,{kind:'positions',basis,part:parts[i-1],follow:i===frames.length-1})),
        ...subsetFrames(dfa,basis)]
    }
    const d=determinize(thompson(root)), {min,rounds}=refine(d)
    const initial = dfaTable(d)
    frames.push(step('只考虑可达的状态','通过子集构造拿到原 DFA。两个状态只有在读任意后缀时都给出相同的接受结论，才可以合并。',
      table(initial.head,initial.data,undefined,'原 DFA · ✓ 表示接受','初态 D0   ·   '+d.sets.length+' 个可达状态')))
    rounds.forEach((parts,i)=>{
      const group=(q:number)=>'G'+(parts.findIndex(xs=>xs.includes(q))+1)
      const lines=d.delta.map((tos,q)=>[label(q),d.accept[q]?'是':'否',group(q),...tos.map(group)])
      const stable=i===rounds.length-1
      const reason=i===0?'空后缀已经能区分终态与非终态，先按是否接受分组。':'按上轮的目标组序列拆开了可区分的状态。'
      frames.push(step(i===0?'按接受性分组':'第 '+i+' 轮细分',reason+(stable?'每组内部的转移目标组完全相同，划分稳定。':'同组成员若对某个字母走向不同的组，下一轮就要分开。'),
        table(['状态','接受','所在组',...d.alphabet.map(c=>'读 '+c)],lines,undefined,'每一列记录读入该字母后的目标组',
          short(parts.map((p,j)=>'G'+(j+1)+' = '+groupName(p)).join('   '),78))))
    })
    const quotient=dfaTable(min,'原状态编号')
    frames.push(step('每个稳定组只留一个状态','按组中最小的原编号重新排序，让含原初态的组重新成为 D0。各组取任一代表的转移都得到相同的目标组。',table(
      quotient.head,quotient.data,undefined,'最小 DFA 的转移表',d.sets.length+' 个状态 → '+min.sets.length+' 个状态')))
    frames.push(step('最小化完成','共减少 '+(d.sets.length-min.sets.length)+' 个状态。这里仅区分接受与拒绝。若终态对应不同词法动作，初始划分还要按动作区分。',
      dfaScene(min,0,'最小 DFA · 双圈表示接受',source)))
    return frames.map((frame,i)=>{
      if(i===frames.length-1)return animate(frame,{kind:'dfa',d:min,minimized:true})
      const quotient=i===frames.length-2
      const parts=(quotient?min.sets:rounds[i-1])??[range(d.sets.length)]
      return animate(frame,{kind:'groups',d,parts,round:i-1,stable:i>=rounds.length,min:quotient?min:undefined})
    })
  }
}
