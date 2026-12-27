import { ensure, input, row, select, step, table, trace, type Demo, type Frame } from '../model'
import { calc, grouped, ops, priority, show, tokenize, treeFigure, type Expr, type Ratio } from './expression'
import { grammar, parseFrame, ruleText, type ParseAction, type ParseRun } from './grammar'
import { lrMove, lrTable, runLR, type Event, type LR, type Resolver } from './lr'
import { append, recent, sample, short } from './shared'

const policies=['通常优先级','加减右结合','全部同级左结合','冲突时移入','保留冲突']
const calculator=()=>lrTable(grammar('E → E+E | E-E | E*E | E/E | (E) | n'),'LALR(1)')
const lineParser=()=>lrTable(grammar('L → E; | @;\nE → E+E | E-E | E*E | (E) | n'),'LALR(1)')

export function arbitrate(mode:string):Resolver {
  return ({actions,token},m)=>{
    const shift=actions.find(a=>a.startsWith('s')), reduce=actions.find(a=>a.startsWith('r'))
    if (!shift || !reduce || mode===policies[4]) return
    if (mode===policies[3]) return {action:shift,why:'这里没有其他裁决，按约定优先移入 '+token+'。'}
    const prior=m.rules[+reduce.slice(1)].rhs[1]
    const level=(x:string)=>mode===policies[2]?1:priority(x)
    const delta=level(token)-level(prior)
    const right=mode===policies[1] && level(token)===1
    const take=delta>0 || (delta===0 && right)
    const why=delta===0?'两个运算符同级，按'+(right?'右':'左')+'结合'+(take?'移入 '+token:'先归约 '+prior)+'。':
      delta>0?'向前看的 '+token+' 比栈中的 '+prior+' 优先级高，先移入。':
        '栈中的 '+prior+' 比向前看的 '+token+' 优先级高，先归约。'
    return {action:take?shift:reduce,why}
  }
}

type Semantic={raw:string;pos:number; expr?:Expr; value?:Ratio}
const literal=(t:string)=>/^\d+$/.test(t)
const categories=(tokens:string[])=>tokens.map(t=>literal(t)?'n':t).join('')
const shift=(x:string,pos:number):Semantic=>literal(x)?
  {raw:x,pos,expr:{op:x,pos,children:[]},value:[BigInt(x),1n]}:{raw:x,pos}
const describe=(e:Event)=>'ACTION['+e.state+', '+e.token+'] = '+(e.actions.join(' / ')||'·')
const contents=(a:Semantic)=>a.value?show(a.value):a.raw
const pending=(tokens:string[],pos:number)=>[...tokens.slice(pos,pos+10),tokens.length-pos>10?'…':'$']

function reduceExpression(body:string,kids:Semantic[]) {
  if (body==='n'||body==='(E)') {
    const result=kids[body==='n'?0:1]
    const why=body==='n'?'取词法单元携带的整数。':'括号只决定分组，直接取中间表达式的值。'
    return {result,why,code:body==='n'?'$$ = $1':'$$ = $2'}
  }
  const [a,b,c]=kids
  const value=calc(a.value!,b.raw,c.value!)
  const expr:Expr={op:b.raw,pos:b.pos,children:[a.expr!,c.expr!]}
  const result:Semantic={value,expr,pos:b.pos,raw:'E'}
  const why='('+contents(a)+') '+b.raw+' ('+contents(c)+') = '+show(value)+'。'
  return {result,why,code:'$$ = $1 '+b.raw+' $3'}
}

export const ambiguity:Demo={
  title:'在冲突格里决定运算顺序',
  controls:[input('整数表达式','18 - 3 * 4 - 1','0–999 的整数、二元四则运算和圆括号，最多 6 个操作数。','source',52),
    select('冲突裁决',policies)],
  presets:[sample('先乘后减','18-3*4-1'),sample('减法右结合','18-3*4-1',{mode:policies[1]}),
    sample('总是先移入','8-3-2',{mode:policies[3]}),sample('不加裁决','8-3-2',{mode:policies[4]})],
  how:'固定使用没有优先级层次的二义性文法。只有当前表项同时要求移入和归约时，额外约定才会介入。最后按栈中实际合成的树核对分组。',
  build:({source,mode})=>{
    const tokens=tokenize(source,true), m=calculator(), decide=arbitrate(mode)
    const run:ParseRun={g:m.g,direction:'lr',method:m.method,tokens,symbols:categories(tokens)}
    const events=runLR(m,run.symbols,decide)
    const frames:Frame[]=[step('让四种运算处在同一层','文法允许同一个串有不同的分组。n 代表整数。分析器按 LALR(1) 构表，再用当前选择的约定处理冲突。',
      trace([row('二元运算','E → E+E | E-E | E*E | E/E',[0]),
        row('基本对象','E → (E) | n',[],'violet'),row('裁决',mode,[0],'teal')],
        '输入   '+source,'原始表中共有 '+m.conflicts.length+' 个冲突格'))]
    const stack:Semantic[]=[]
    const balances=new Map<number,string>()
    for (const e of events) {
      const record=(frame:Frame,extra?:Partial<ParseAction>)=>append(frames,parseFrame(frame,run,lrMove(m,e,extra)))
      const {chosen,stack:symbols,pos}=e
      const left=recent(['$',...symbols],12), vals=recent(stack.map(contents),11)
      const scene=(label:string,conflict=false)=>trace([
        row('符号栈',left,[left.length-1],'violet'),row('对应的值',vals,[],'teal'),
        row('未读输入',pending(tokens,pos),[0]),row('动作',label,[0],conflict?'amber':'blue')
      ],describe(e),mode+'   ·   栈顶在右侧')
      if (e.actions.length>1) {
        const r=m.rules[+e.actions.find(a=>a.startsWith('r'))!.slice(1)]
        const why='可以按 '+ruleText(r)+' 归约，也可以移入 '+e.token+'。'+(e.why??'保留冲突时，不能决定接下来的分组，分析在这里停止。')
        record(step(chosen?'冲突裁决   '+(chosen.startsWith('s')?'移入':'归约'):'仍有两种选择',why,
          scene(chosen?e.actions.join(' / ')+' → '+chosen:e.actions.join(' / '),true)),{type:'decide'})
        if (!chosen) break
      }
      if (!chosen) {
        const valid=m.terms.filter(x=>m.action[e.state].has(x))
        record(step('遇到语法错误','在 '+(tokens[pos]??'输入末尾')+' 处找不到可用动作。当前状态有动作的列为 '+valid.join('、')+'。',scene('报错',true)))
        break
      }
      if (chosen==='acc') {
        const value=stack[0], tree=value.expr!
        record(step('结果为 '+contents(value),'本次裁决给出的完整分组是 '+grouped(tree)+'。改变规则时，原文法不变，但冲突格中选取的动作可能改变。',
          treeFigure(tree,tree,source,'分组   '+grouped(tree),balances)),{value:contents(value),code:grouped(tree)})
      } else if (chosen.startsWith('s')) {
        const x=tokens[pos]
        record(step('移入 '+x,literal(x)?'把整数的词法类别 n 和数值 '+x+' 一起压栈。':'读入 '+x+'，先保留在栈中，尚未执行运算。',
          scene(chosen+'   进入状态 '+e.target)),{value:x})
        stack.push(shift(x,pos))
      } else {
        const r=m.rules[+chosen.slice(1)], kids=stack.splice(-r.rhs.length)
        const {result,why}=reduceExpression(r.rhs,kids)
        stack.push(result)
        if (r.rhs.length===3&&ops.includes(r.rhs[1])) balances.set(result.pos,contents(result))
        record(step('归约 '+ruleText(r),why+'用所得的 E 替换右部，未读输入保持不变。',
          scene(chosen+'   E 的值为 '+contents(result))),{value:contents(result)})
      }
    }
    return frames
  }
}

const declarations=['乘法优先','全部左结合','不声明优先级']
const declaration=(mode:string)=>mode===declarations[0]?["%left '+' '-'","%left '*'"]:
  mode===declarations[1]?["%left '+' '-' '*'"]:['省略 %left 和 %right']

function yaccLine(m:LR,tokens:string[],line:number,mode:string,frames:Frame[],output:string[]) {
  const decide=arbitrate(mode===declarations[0]?policies[0]:mode===declarations[1]?policies[2]:policies[3])
  const run:ParseRun={g:m.g,direction:'lr',method:'Yacc · 第 '+line+' 句',tokens,symbols:categories(tokens),yacc:true}
  const events=runLR(m,run.symbols,decide,{errorToken:'@',sync:';'})
  const values:Semantic[]=[]
  const caption='第 '+line+' 条   ·   '+short(tokens.join(' '),42)
  for (const e of events) {
    const record=(frame:Frame,extra?:Partial<ParseAction>)=>append(frames,parseFrame(frame,run,lrMove(m,e,extra)))
    const {chosen,pos,stack,recovery}=e
    const status=(label:string,bad=false)=>trace([
      row('文法符号',recent(['$',...stack.map(x=>x==='@'?'error':x==='n'?'COUNT':x)],10),[],'violet'),
      row('语义值',recent(values.map(contents),10),[],'teal'),
      row('未读输入',pending(tokens,pos),[0]),row('动作',label,[0],bad?'rose':'blue')
    ],caption,describe(e).replace(', n]',', COUNT]'))
    if (recovery) {
      const {popped,dropped}=recovery
      record(step('移入特殊符号 error','弹出 '+popped+' 个栈符号和对应语义值，再移入 error。跳过 '+dropped+' 个单元，保留分号作为恢复规则的结尾。',
        status('error   →   等待分号',true)),{value:'error'})
      values.splice(values.length-popped,popped,{raw:'error',pos})
    } else if (chosen==='acc') {
      const value=values[0]
      output.push(value.value?contents(value):'跳过')
      record(step(value.value?'输出 '+contents(value):'跳过本句的值',value.value?
        '本句已经完整归约为 L。输出语义值 '+contents(value)+'，下一句重新从初态启动。':
        '恢复规则已读完分号。不给出这条坏语句的计算结果，可以继续检查后面的表达式。',status('acc')),{value:value.value?contents(value):'跳过'})
    } else if (chosen?.startsWith('s')) {
      const x=tokens[pos], number=literal(x)
      record(step(number?'yylex 返回 COUNT':'移入 '+x,(e.why??'')+
        (number?'词法分析器交出单元类别 COUNT，同时令 yylval = '+x+'。移入时把这个值压入语义栈。':
          '词法分析器按字符返回 '+x+'。压入它对应的符号位置，等右部完整再执行动作。'),
        status(number?'yylval = '+x:chosen+'   '+x)),{value:x,code:number?'yylval = '+x:undefined})
      values.push(shift(x,pos))
    } else if (chosen?.startsWith('r')) {
      const r=m.rules[+chosen.slice(1)], kids=values.slice(-r.rhs.length)
      const lineRule=r.lhs==='L', error=r.rhs==='@;'
      const {why,result,code}=lineRule?
        {why:error?'匹配 error 和分号，清除错误恢复状态，本句不产生有效值。':'表达式的值是 $1，分号仅用于划分语句。',
          result:kids[0],code:error?'yyerrok   ·   标为无效':'$$ = $1'}:reduceExpression(r.rhs,kids)
      const rule=ruleText(r).replace('@','error ').replace('n','COUNT')
      record(step('归约 '+rule,(e.why??'')+why+(error?'':'新值为 '+contents(result)+'。'),status(code,error)),{code,value:contents(result)})
      values.splice(-r.rhs.length,r.rhs.length,result)
    } else {
      throw new Error('遇到无法恢复的输入，请用分号结束本句。')
    }
  }
}

export const yacc:Demo={
  title:'让 Yacc 在归约时执行语义动作',
  controls:[input('待计算的表达式','3 + 2 * 5; (3 + 2) * 5;',
    '用分号分开，最多 4 句。每个整数 0–999，可用 + - * 和括号，共不超过 22 个单元。','source',80),
    select('优先级声明',declarations)],
  presets:[sample('按级别归约','3+2*5; (3+2)*5;'),sample('同级左结合','3+2*5; 9-4-1;',{mode:declarations[1]}),
    sample('默认移入','9-4-1;',{mode:declarations[2]}),sample('跳到下个分号','3+; 4*5;')],
  how:'用固定的 Yacc 风格计算器规约生成 LALR 表。每个分号结束一次分析，末句可省略分号。$1、$3 指右部位置，$$ 是左部的值。error 由分析器内部移入。',
  build:({source,mode})=>{
    const raw:string[]=source.match(/\d+|\S/g)??[]
    ensure(raw.length>0 && raw.length<=22,'请填写 1 至 22 个单元，使用整数、四则运算中的 + - *、括号和分号。')
    ensure(raw.every(t=>/^(?:\d{1,3}|[+*();-])$/.test(t)),'本节只支持 0 至 999 的整数、+ - *、圆括号和分号。')
    if (raw.at(-1)!==';') raw.push(';')
    ensure(raw.filter(t=>t===';').length<=4,'一次最多分析 4 条表达式。')
    const m=lineParser()
    const frames:Frame[]=[step('读取声明，生成分析表',mode===declarations[0]?'后声明的运算符级别更高。同一级按 %left 的约定先归约。':
      mode===declarations[1]?'同一行声明的三个运算符级别相同。%left 让已经到齐的左侧运算先归约。':
      '没有优先级声明时，Yacc 默认用移入解决移入与归约的冲突。用连续减法就能看到分组发生变化。',
      trace([row('词法接口','%token COUNT',[0]),...declaration(mode).map(s=>row('声明',s,[0],'violet')),
        row('恢复规则','L → error ;',[],'amber')],'每次从 L 开始   ·   '+m.states.length+' 个 LALR 状态',
        '本次规约有 '+m.conflicts.length+' 个原始冲突格')),
      step('为各个右部安排动作','归约时，先取出右部已有的语义值，执行动作，再把左部的新值放回栈中。运算符本身也占一个位置。',
        table(['产生式','动作'],[['E → COUNT','$$ = $1'],['E → E + E','$$ = $1 + $3'],['E → E - E','$$ = $1 - $3'],
          ['E → E * E','$$ = $1 * $3'],['E → ( E )','$$ = $2'],['L → E ;','$$ = $1'],['L → error ;','yyerrok，跳过输出']],
          undefined,'教学用规约片段','编号从右部左端的 $1 开始'))]
    let line=1, start=0
    const output:string[]=[]
    raw.forEach((t,i)=>{
      if (t===';') {
        yaccLine(m,raw.slice(start,i+1),line++,mode,frames,output)
        start=i+1
      }
    })
    append(frames,step('核对各句结果','共完成 '+output.length+' 次分析。语法错误的句子只记录为跳过，其语义值不会进入下一次计算。',
      trace([row('语句编号',output.map((_,i)=>String(i+1))),
        row('输出',output,output.flatMap((x,i)=>x==='跳过'?[]:[i]),'teal')],mode,'以分号为同步点')))
    return frames
  }
}
