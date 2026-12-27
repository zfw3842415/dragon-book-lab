import { fmt, row, select, step, table, trace, type Demo, type Frame } from '../model'
import { grammar, grammarInput, isVar, parseFrame, ruleText, sentence, wordInput, type ParseRun } from './grammar'
import { conflictName, core, dotted, lrMove, lrTable, runLR, type Event, type Item, type LR, type Method } from './lr'
import { pretty, recent, sample, short, unique } from './shared'

const simple='E → E+T | T\nT → T*i | i'
const assignment='S → L=R | R\nL → *R | i\nR → L'
const mergeExample='S → aAd | aBe | bAe | bBd\nA → c\nB → c'
const pairing='S → CC\nC → cC | d'

const index=(q:number)=>'I'+q
const where=(e:Event)=>'ACTION['+e.state+', '+e.token+']'
const groupedItems=(items:Item[])=>{
  const groups=new Map<number,Item[]>()
  for (const t of items) {
    const k=core(t)
    if (!groups.has(k)) groups.set(k,[])
    groups.get(k)!.push(t)
  }
  return [...groups.values()]
}

export type BuiltState={q:number; from?:number; via?:string; edges:[string,number][]}
function itemFrame(m:LR,q:number) {
  const {items,edges}=m.states[q], localized=Boolean(items[0].look)
  const rows=groupedItems(items).map(group=>{
    const {id,dot}=group[0], r=m.rules[id], x=r.rhs[dot]
    const ahead=group.map(t=>t.look)
    const cols=localized?ahead:m.method==='SLR(1)'?[...m.follow[r.lhs]??[]]:m.terms
    const action=x!==undefined?x+' → '+index(edges.get(x)!):
      id===0?'$ 上接受':'r'+id+'   '+(cols.length?fmt(cols):'∅')
    return [String(id),dotted(r,dot),...localized?[fmt(ahead)]:[],action]
  })
  const head=['规则','项',...localized?['向前看']:[],'转移或完成动作']
  const suffix=items.find(t=>isVar(m.rules[t.id].rhs[t.dot]))
  const completed=items.find(t=>m.rules[t.id].rhs.length===t.dot)
  let reason=''
  if (suffix) {
    const {rhs}=m.rules[suffix.id]
    const x=rhs[suffix.dot], tail=rhs.slice(suffix.dot+1)
    reason='圆点后是 '+x+'，闭包要检查它的每个候选。'+
      (localized?'本项向前看 '+suffix.look+' 时，新项的向前看取 FIRST('+tail+suffix.look+')。':'新项从右部开头起步，圆点前还没有读入符号。')
  } else if (completed) {
    const {id}=completed
    reason=!id?'增广项已完成。只有向前看为 $ 时才能接受，若还有输入就要检查其他项。':
      '圆点走到 '+ruleText(m.rules[id])+' 的末尾。'+(localized?'只在该完成项携带的向前看单元上填 r'+id+'。':
        m.method==='SLR(1)'?'只在 FOLLOW('+m.rules[id].lhs+') 中的列填 r'+id+'。':'LR(0) 会在所有终结符列和结束标记列填 r'+id+'。')
  } else {
    const t=items[0], x=m.rules[t.id].rhs[t.dot]
    reason='沿 '+x+' 前进，把相关项的圆点向右挪一位，再求闭包，得到 '+index(edges.get(x)!)+'。相同的项集复用已有编号。'
  }
  const foot=edges.size?'可走的边   '+[...edges.keys()].join('、'):'没有出边，请查完成项'
  const item:BuiltState={q,edges:[...edges]}
  for (const [p,parent] of m.states.entries()) {
    const via=[...parent.edges].find(([,to])=>to===q)?.[0]
    if (via) {item.from=p;item.via=via;break}
  }
  return Object.assign(step((q?'检查项集 ':'从闭包开始 ')+index(q),reason,table(head,rows,undefined,
    m.method+'   ·   '+index(q)+'   ·   圆点左侧是已识别部分',foot)),{item})
}

function comparison(one:LR,merged:LR,slr:LR) {
  const frames:Frame[]=[]
  const rows=[slr,one,merged].map(m=>[m.method,String(m.states.length),String(m.conflicts.length),
    m===slr?'左部的 FOLLOW':m===one?'单个项的向前看':'同核心项的向前看并集'])
  frames.push(step('同一文法，三种归约范围','SLR 用全局后继集合限制归约。规范 LR(1) 保留项所处的上下文。LALR 把核心相同的状态合起来，以减少表的行数。',
    table(['方法','状态数','冲突格','归约列依据'],rows,undefined,'按同一组产生式构表','冲突格按状态与向前看单元计数')))
  const groups=merged.states.flatMap((s,i)=>s.origins.length>1?[i]:[])
  const bad=unique(merged.conflicts.map(c=>c.state))
  groups.sort((a,b)=>Number(bad.includes(b))-Number(bad.includes(a)))
  for (const i of groups.slice(0,5)) {
    const {origins,items}=merged.states[i]
    const data=groupedItems(items).map(group=>{
      const t=group[0]
      const looks=(q:number)=>one.states[q].items.filter(x=>core(x)===core(t)).map(x=>x.look)
      return [dotted(merged.rules[t.id],t.dot),...origins.map(q=>fmt(looks(q))),fmt(group.map(x=>x.look))]
    })
    const issues=merged.conflicts.filter(c=>c.state===i)
    const existed=one.conflicts.some(c=>origins.includes(c.state))
    const reason=issues.length?(existed?'原状态已经存在冲突。':'合并前每一列都有唯一动作或报错。')+
      '合并后 '+issues[0].token+' 列同时要求 '+issues[0].actions.join('、')+'，出现'+conflictName(issues[0].actions)+'冲突。':
      '忽略向前看后，各列的项完全相同。逐项合并向前看集合，转移也改指向对应的新编号。这个状态没有冲突。'
    frames.push(step('合并为 L'+i,reason,table(['共同的项',...origins.map(index),'合并后'],data,undefined,
      '规范 LR(1) → LALR(1)   ·   '+(issues.length?'发生冲突':'没有冲突'),
      '原编号 '+short(origins.map(index).join('、'),48)+'   →   新编号 '+i)))
  }
  if (groups.length>5) frames.push(step('继续合并其余状态','所有同核心组都按同一规则取并集。新表按各组首次出现的顺序从 0 编号。',table(
    ['合并后','原状态','项数'],groups.map(i=>[String(i),merged.states[i].origins.map(index).join('、'),String(merged.states[i].items.length)]),
    undefined,'全部发生合并的组','单独成组的状态未列出')))
  return frames
}

function actionTable(m:LR) {
  const head=['状态',...m.terms,...m.g.vars]
  const data=m.states.map((state,i)=>[String(i),
    ...m.terms.map(x=>m.action[i].get(x)?.join(' / ')||'·'),
    ...m.g.vars.map(x=>String(state.edges.get(x)??'·'))])
  const hot=m.conflicts.map(c=>[c.state,1+m.terms.indexOf(c.token)])
  const c=m.conflicts[0]
  const reason=c?'在状态 '+c.state+' 遇到 '+c.token+' 有 '+c.actions.join('、')+'，这是'+conflictName(c.actions)+'冲突。该文法的这张表不能直接确定唯一动作。':
    '终结符和 $ 对应 ACTION。s 后接移入的目标状态，r 后接归约规则号，acc 表示接受。右侧大写字母对应归约后查的 GOTO。'
  return step(c?'表中有 '+hot.length+' 个冲突格':'生成 ACTION 和 GOTO',reason,
    table(head,data,undefined,m.method+'   ·   '+data.length+' 个状态','· 表示没有动作或转移',hot))
}

function traceFrame(m:LR,e:Event,s:string) {
  const states=recent(e.states.map(String),12), stack=recent(['$',...e.stack],12)
  const act=e.chosen
  let title='', text='', summary='', pop=0
  if (!act) {
    const expected=m.terms.filter(x=>m.action[e.state].has(x))
    title=e.actions.length?'在冲突格停下':'没有可用动作'
    text=where(e)+(e.actions.length?' 同时给出 '+e.actions.join('、')+'。未指定额外裁决，分析在这里停止。':
      ' 为空。已读 '+e.pos+' 个符号，此处'+(expected.length?'表中有动作的单元为 '+expected.join('、')+'。':'没有可用的向前看单元。'))
    summary=e.actions.length?e.actions.join(' / '):'报错'
  } else if (act==='acc') {
    title='接受输入'
    text=where(e)+' = acc。现在既已认出开始符号 '+m.g.start+'，也到达输入末尾。'
    summary='acc'
  } else if (act.startsWith('s')) {
    title='移入 '+e.token+'，进入 '+e.target
    text=where(e)+' = '+act+'。把 '+e.token+' 和状态 '+e.target+' 分别压栈，输入向前移动一位。'
    summary=act+'   读入 '+e.token
  } else {
    const r=m.rules[+act.slice(1)]
    pop=r.rhs.length
    const q=e.states.at(-pop-1)!
    title='按 '+ruleText(r)+' 归约'
    summary=act+'   GOTO['+q+', '+r.lhs+'] = '+e.target
    text=where(e)+' = '+act+'。'+(pop?'弹出 '+pop+' 个符号和对应状态。':'空右部无需弹栈。')+
      '从状态 '+q+' 沿 '+r.lhs+' 到 '+e.target+'，向前看单元保持不变。'
  }
  const mark=states.flatMap((_,i)=>i>=states.length-Math.max(pop,1)?[i]:[])
  const unread=[...s.slice(e.pos,e.pos+11),s.length-e.pos>11?'…':'$']
  return step(title,text,trace([
    row('状态栈',states,mark,'violet'),row('符号栈',stack,pop?mark:[],'gray'),
    row('未读输入',unread,[0]),row('查表动作',summary,[0],act?'teal':'rose')
  ],m.method+'   ·   栈顶在右侧','当前状态 '+e.state+'     ·     向前看 '+e.token))
}

function lesson(rich:boolean):Demo {
  const methods:Method[]=rich?['LR(1)','LALR(1)','SLR(1)']:['SLR(1)','LR(0)']
  return {
    title:rich?'同核心状态，合并会丢掉什么？':'从带圆点的项到移入和归约',
    controls:[grammarInput(rich?mergeExample:simple),wordInput(rich?'acd':'i+i*i'),select('构表方法',methods),
      select('查看',['完整推演','只看构表','只看分析栈'],'view')],
    presets:rich?[
      sample('合并前',mergeExample,{word:'acd'}),sample('合并后',mergeExample,{word:'acd',mode:'LALR(1)'}),
      sample('SLR 有冲突',assignment,{word:'i=i',mode:'SLR(1)'}),sample('安全合并',pairing,{word:'ccdd',mode:'LALR(1)'})
    ]:[
      sample('限制归约列',simple,{word:'i+i*i'}),sample('不查后继',simple,{word:'i+i*i',mode:'LR(0)'}),
      sample('空串','S → aSb | ε',{word:'ε'}),sample('缺少操作数','S → i+i',{word:'i++'})
    ],
    how:rich?'对同一份文法计算三种表。比较状态数、冲突格及合并时改变的向前看集合，再用所选方法分析输入串。':
      'LR(0) 和 SLR 共享相同的项集与转移。切换方法检查完成项的归约范围，再看栈顶状态与当前输入怎样决定动作。',
    build:({source,word,mode,view})=>{
      const g=grammar(source), s=sentence(word)
      const machines=new Map<Method,LR>()
      const get=(method:Method)=>{
        if (!machines.has(method)) machines.set(method,lrTable(g,method,machines.get('LR(1)')))
        return machines.get(method)!
      }
      const show=view!=='只看分析栈'
      const compare=rich&&show?comparison(get('LR(1)'),get('LALR(1)'),get('SLR(1)')):[]
      const m=get(mode as Method)
      const path=view==='只看构表'?[]:runLR(m,s)
      const frames:Frame[]=[step('增广文法，给规则编号','添加新的开始符号 '+m.rules[0].lhs+'。第 0 条规则只用来判断接受。其他规则的编号就是表中 r 后面的数字。',
        table(['编号','产生式','左部的 FOLLOW'],m.rules.map((r,i)=>[String(i),ruleText(r),i?fmt(m.follow[r.lhs]):'{$}']),
        0,mode+'   ·   输入 '+pretty(s),'开始符号 '+g.start+'   ·   $ 表示输入结束'))]
      if (show) {
        const count=Math.max(0,80-frames.length-path.length-1)
        frames.push(...compare.slice(0,count))
        const room=count-(frames.length-1)
        if (m.states.length<=Math.min(24,room)) {
          m.states.forEach((_,q)=>frames.push(itemFrame(m,q)))
        } else if (room>0) {
          const focus=unique([0,...m.conflicts.map(c=>c.state),...path.map(e=>e.state)]).slice(0,Math.min(5,room-1))
          for (const q of focus) frames.push(itemFrame(m,q))
          const items=m.states.flatMap(({items},i)=>groupedItems(items).map(group=>{
            const t=group[0]
            return [index(i),dotted(m.rules[t.id],t.dot),t.look?fmt(group.map(x=>x.look)):'—']
          }))
          frames.push(step('浏览完整项集族','状态较多，完整项按编号汇总。圆点前面的部分已经识别，圆点后面的部分还要继续读入或展开。',
            table(['状态','项','向前看'],items,undefined,'所有可达项集','共 '+m.states.length+' 个状态')))
        }
        frames.push(actionTable(m))
      }
      const run:ParseRun={direction:'lr',g,tokens:[...s],symbols:s,method:m.method}
      for (const e of path) frames.push(parseFrame(traceFrame(m,e,s),run,lrMove(m,e)))
      return frames
    }
  }
}

export const slr=lesson(false)
export const stronger=lesson(true)
