import { ensure, fmt, input, row, select, step, table, trace, type Demo, type Frame } from '../model'
import { tokenize, ops } from './expression'
import { firstFollow, grammar, grammarInput, isVar, parseFrame, ruleText, sentence, wordInput, type Grammar, type ParseAction, type ParseRun, type Rule } from './grammar'
import { append, pretty, recent, sample, short } from './shared'

const expressionGrammar='E → TR\nR → +TR | -TR | ε\nT → FY\nY → *FY | /FY | ε\nF → (E) | n'
const groups='S → AB\nA → aA | ε\nB → bB | c'
const setText=(s:Set<string>)=>s.size?fmt(s):'∅'

function tableContent(g:Grammar, by:ReturnType<typeof firstFollow>) {
  const multi:number[][]=[]
  const data=by.cells.map((line,i)=>[g.vars[i],...line.map((rs,j)=>{
    if (rs.length>1) multi.push([i,j+1])
    return rs.map(r=>pretty(r.rhs)).join(' ／ ')||'·'
  })])
  return {head:['栈顶',...by.terms],data,multi}
}

function predictive(g:Grammar,s:string,by:ReturnType<typeof firstFollow>,frames:Frame[],tokens=[...s]) {
  const cols=tableContent(g,by)
  if (cols.multi.length) return
  const stack=['$',g.start]
  const watch=new Set<string>()
  const input=[...tokens,'$']
  const run:ParseRun={direction:'ll',method:'LL(1)',g,tokens,symbols:s}
  let pos=0
  while (stack.length) {
    const look=s[pos]??'$', top=stack.at(-1)!
    const state=stack.join('')+' @'+pos
    ensure(!watch.has(state) && stack.length<=60,'当前展开出现循环。请先检查左递归或可空规则。')
    watch.add(state)
    const make=(type:ParseAction['type'],title:string,why:string,action:string,rule?:Rule)=>{
      const recentStack=recent(stack,11)
      const unread=input.slice(pos,pos+10)
      if (input.length-pos>10) unread.push('…')
      const lookup=isVar(top)?{row:top,entries:by.terms.map((token,j)=>({
        token,choices:by.cells[g.vars.indexOf(top)][j].map(ruleText)
      }))}:undefined
      append(frames,parseFrame(step(title,why,trace([
        row('符号栈',recentStack,[recentStack.length-1],'violet'),
        row('未读输入',unread,[0],'blue'),
        row('当前动作',action,[0],'teal')
      ],'栈顶在右侧   ·   已读 '+pos+' 个单元','栈顶 '+top+'    ·    向前看 '+look)),run,{type,pos,rule,lookup}))
    }
    if (top==='$' && look==='$') {
      make('accept','接受输入','符号栈和输入同时到达结束标记。所有产生式选择只使用了一个向前看单元。','接受')
      break
    }
    if (!isVar(top)) {
      if (top!==look) {
        make('error','终结符不匹配','当前要求 '+top+'，实际读到 '+look+'。在此停止，已读前缀不符合接下来的要求。','期望 '+top)
        break
      }
      make('match','匹配 '+tokens[pos],'弹出终结符 '+top+'，输入前移一个单元。'+(look!==tokens[pos]?'本例把具体名字和整数统一映射成 n。':''),'匹配并前移')
      stack.pop()
      pos++
      continue
    }
    const line=by.cells[g.vars.indexOf(top)]
    const r=line[by.terms.indexOf(look)]?.[0]
    if (!r) {
      const expected=by.terms.filter((_,i)=>line[i].length).join('、')
      make('error','预测表为空','M['+top+', '+look+'] 无可用规则。'+(expected?'可接受的向前看单元有 '+expected+'。':'这个非终结符没有可选的产生式。'),'报错')
      break
    }
    make('expand','展开 '+top,'查 M['+top+', '+look+'] 选中 '+ruleText(r)+'。'+(r.rhs?
      '弹出 '+top+'，按逆序压入右部，输入位置不变。':'右部为空，只弹出 '+top+'，保留当前向前看单元。'),ruleText(r),r)
    stack.pop()
    stack.push(...[...r.rhs].reverse())
  }
}

export const prediction:Demo = {
  title:'用一个向前看单元选择产生式',
  controls:[input('表达式','x + 2 * y','可用四则运算、括号、短变量名和整数，最多 6 个操作数。','source',44)],
  presets:[sample('含括号','(2+x)*y'),sample('左结合','7-3-2'),sample('缺少操作数','x + * 2')],
  how:'这里把操作数都记为 n。循环尾 R 负责加减，Y 负责乘除。留意右括号或结束标记何时让它们采用空产生式。',
  build:({source})=>{
    const tokens=tokenize(source)
    const normalized=tokens.map(t=>(ops+'()').includes(t)?t:'n').join('')
    const g=grammar(expressionGrammar)
    const frames=[step('把操作数统一成 n','消除左递归后，从 E 开始展开。遇到带括号的因子，F 会再次调用 E。',trace([
      row('输入',short(tokens.join(' '),42)),
      row('表达式','E → TR     R → +TR | -TR | ε',[0]),
      row('项','T → FY     Y → *FY | /FY | ε',[],'teal'),
      row('因子','F → (E) | n',[],'violet')
    ],'从 E 开始','词法类别   '+normalized))]
    predictive(g,normalized,firstFollow(g),frames,tokens)
    return frames
  }
}

export const ll:Demo = {
  title:'从 FIRST 和 FOLLOW 到预测分析',
  controls:[grammarInput(groups),wordInput('aabc'),select('查看',['完整推演','预测表','分析栈'])],
  presets:[sample('可空前缀',groups,{word:'aabc'}),sample('共同前缀','S → aB | aC\nB → b\nC → c',{word:'ab'}),
    sample('后继冲突','S → Aa\nA → a | ε',{word:'a'})],
  how:'可编辑文法和输入串。每轮只使用上一轮的集合。表格每格显示候选右部，若一格有多个候选，就无法仅凭当前单元决定。',
  build:({source,word,mode})=>{
    const g=grammar(source), s=sentence(word), by=firstFollow(g)
    const frames:Frame[]=[]
    if (mode==='完整推演') {
      const data=g.vars.map(x=>[x,g.rules.filter(r=>r.lhs===x).map(r=>pretty(r.rhs)).join(' | '),'∅',x===g.start?'{$}':'∅'])
      frames.push(step('初始化集合','FIRST 记录可能的首个终结符和可空性。FOLLOW 记录它后面可以出现的单元，先把结束标记加入开始符号的 FOLLOW。',
        table(['左部','右部','FIRST','FOLLOW'],data,0,'开始符号 '+g.start,'集合只增加元素，不会删去已发现的符号')))
      for (const round of by.rounds) {
        const first=round.phase==='FIRST'
        const rows=g.vars.map((x,i)=>[x,data[i][1],setText(round.first[x]),setText(round.follow[x])])
        const why=round.changed.length?(first?'从每个右部开头向后看，只有前面的符号可空才继续。若整个右部可空，就加入 ε。':
          '对 A → αBβ，把 FIRST(β) 中除 ε 外的符号交给 B。若 β 可空，再把 FOLLOW(A) 交给 B。')
          :'本轮没有新增符号，'+round.phase+' 已经稳定。'
        frames.push(step(round.phase+' 第 '+round.pass+' 轮',why,table(
          ['左部','右部','FIRST','FOLLOW'],rows,undefined,'更新 '+round.phase,
          round.changed.length?'本轮有变化   '+round.changed.join('、'):'集合稳定',
          round.changed.map(x=>[g.vars.indexOf(x),first?2:3]))))
      }
    }
    const {head,data,multi}=tableContent(g,by)
    if (mode!=='分析栈') {
      const rows=g.rules.map((r,i)=>[ruleText(r),setText(by.select[i])])
      frames.push(step('计算每条规则的预测集合','先取右部的 FIRST 并去掉 ε。若整个右部可以为空，再加入左部的 FOLLOW。',table(
        ['产生式','可选的向前看单元'],rows,undefined,'候选右部的选择条件','同一左部的预测集合应两两不交')))
    } else frames.push(step('核对输入串','先检查整张表有没有歧义，再把结束标记和开始符号压入栈。',trace([
      row('开始符号',g.start,[0]),row('输入',pretty(s),[0],'teal')
    ],'自顶向下分析','首行左部决定开始符号')))
    const conflict=multi[0]
    const problem = conflict?'M['+g.vars[conflict[0]]+', '+head[conflict[1]]+'] 有多个候选。一个向前看单元不能唯一确定产生式，应先改写文法。':
      '每格至多一条候选。· 表示该位置无法展开，ε 则表示可以弹出栈顶且不读入新单元。'
    frames.push(step(multi.length?'发现 LL(1) 冲突':'生成预测表',problem,table(
      head,data,undefined,'按非终结符与向前看单元查询',multi.length?'冲突格 '+multi.length+' 个':'表格内容为产生式右部',multi)))
    if (mode!=='预测表') predictive(g,s,by,frames)
    return frames
  }
}
