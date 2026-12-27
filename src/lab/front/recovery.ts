import { ensure, row, select, step, trace, type Demo, type Frame } from '../model'
import { append, code, recent, sample, short } from './shared'
import { scan } from './scanner'

type Check={at:number; operand:boolean; depth:number; error:boolean}
export type RecoveryTrace={
  mode:string; input:string[]; phase:'init'|'check'|'edits'|'skip'|'end'
  begin:number; end:number; number:number; check?:Check
  fixes?:[string,string][]; good:number; bad:number
}
const operandToken=(t:string)=>/^(?:[A-Za-z_]\w*|\d+|□)$/.test(t)
const op=(t:string)=>/^[+\-*/]$/.test(t)
// This recognizes exactly the expression skeleton F (op F)* with F an
// operand or a balanced parenthesized expression. It does not evaluate it.
export function checkExpression(tokens:string[]) {
  const records:Check[]=[]
  let operand=true, depth=0
  for (let at=0;at<=tokens.length;at++) {
    const x=tokens[at]
    const error=x===undefined?operand||depth>0:operand?x!=='('&&!operandToken(x):!op(x)&&!(x===')'&&depth)
    records.push({at,operand,depth,error})
    if (error||x===undefined) break
    if (x==='(') depth++
    else if (x===')') depth--
    operand=x==='('||op(x)
  }
  return records
}

// Search a bounded set of one-token edits and actually re-parse each candidate.
export function repairs(tokens:string[],at:number) {
  const results=new Map<string,string>()
  const trial=(candidate:string[],description:string)=>{
    const printed=candidate.join(' ')
    if (!results.has(printed) && !checkExpression(candidate).at(-1)!.error) results.set(printed,description)
  }
  for (const i of [at,at-1,at+1]) {
    if (i<0||i>tokens.length) continue
    const a=tokens.slice(0,i), b=tokens.slice(i)
    for (const x of ['□','+',')','(']) trial([...a,x,...b],'补入 '+x)
    if (i<tokens.length) trial([...a,...b.slice(1)],'删去 '+tokens[i])
  }
  return [...results].slice(0,3)
}

export const recovery:Demo={
  title:'在哪个单元停下，怎样继续检查',
  controls:[code('表达式序列','a + (b * ); 2 x; p + 3',
    '用分号分开表达式。可用名字、整数、四则运算和括号，暂不支持一元运算。','source',90),
    select('出错策略',['跳到分号','尝试局部修复','停在首错'])],
  presets:[sample('越过坏语句','a + * b; 3 * (x + 1)'),sample('相邻操作数','a 2 + 3; b + c',{mode:'尝试局部修复'}),
    sample('右括号前缺项','x + (7 - ); z',{mode:'尝试局部修复'}),sample('括号未闭合','(2 + x; y - 1',{mode:'停在首错'})],
  how:'这里只检查表达式能否分组。局部修复会试验一次插入或删除，再验证整个片段。□ 代表尚待填写的操作数，建议不会改写输入。',
  build:({source,mode})=>{
    const all=scan(source).list.filter(t=>!t.skip)
    ensure(all.every(t=>['NUM','ID'].includes(t.kind)||/^[+\-*/();]$/.test(t.kind)),'本节请使用普通变量、整数、二元四则运算、圆括号和分号。相邻的同号运算符请用空格分开。')
    const frames:Frame[]=[step('先约定能出现的结构','开头、左括号后或运算符后要有操作数。已有操作数时，可接二元运算符、配对的右括号，或在括号闭合后结束本句。',
      trace([row('待检查',short(source.replace(/\s+/g,' '),43),[0]),row('错误处理',mode,[0],'violet')],
        '分号是语句之间的同步点','这里只检查结构，不查变量声明和类型'))]
    let begin=0,good=0,bad=0
    const input=all.map(t=>t.raw)
    const note=(phase:RecoveryTrace['phase'],end:number,number:number,check?:Check,fixes?:[string,string][])=>{
      const diagnosis:RecoveryTrace={input,mode,begin,end,number,check,fixes,good,bad,phase}
      Object.assign(frames.at(-1)!,{diagnosis})
    }
    note('init',all.length,1)
    while (begin<all.length) {
      let end=begin
      while (end<all.length&&all[end].kind!==';') end++
      const boundary=end<all.length?';':'$'
      const chunk=all.slice(begin,end).map(t=>t.raw), number=good+bad+1
      const records=checkExpression(chunk)
      for (const {at,operand,depth,error} of records) {
        const x=chunk[at]??boundary, token=all[begin+at]
        const expected=operand?'操作数或左括号':depth?'运算符或右括号':'运算符或语句结束'
        const loc=token?'第 '+(token.pos+1)+' 个字符':'输入末尾'
        const title=error?'在 '+short(x,9)+' 处发现异常':at===chunk.length?'第 '+number+' 句结构完整':'匹配 '+short(x,10)
        const text=error?'这里需要'+expected+'，却遇到 '+x+'。问题可能出在更早的位置，比如前面漏写了符号。':
          at===chunk.length?'所有括号都已配对，最后一个操作数也完整。可以结束这条表达式。':
          op(x)?'二元运算符的左边已经完整。下一步要找它的右操作数。':
          x==='('?'记下一层尚未闭合的括号。接下来要从头识别里面的表达式。':
          x===')'?'这一层已经有完整的表达式。配对成功，括号内的整体可以作为一个操作数。':
          '这个单元可以充当操作数。接下来检查是继续运算、关闭括号，还是结束本句。'
        append(frames,step(title,text,trace([
          row('已通过',recent(chunk.slice(0,at).map(t=>short(t,9)),7),[],'teal'),
          row('当前单元',short(x,20),[0],error?'rose':'blue'),row('此处期待',expected,[0],'violet'),
          row('待闭合括号',String(depth),[],'amber')
        ],'第 '+number+' 句   ·   '+loc,'匹配前的状态   ·   $ 表示输入末尾')))
        note('check',end,number,{at,operand,depth,error})
      }
      const last=records.at(-1)!
      if (last.error) {
        bad++
        if (mode==='停在首错') return frames
        const fixes=mode==='尝试局部修复'?repairs(chunk,last.at):[]
        if (fixes.length) {
          append(frames,step('找到 '+fixes.length+' 个局部修复示例','这些候选都通过了同一套结构检查。只试报错点附近的一次增删，程序员的意图仍需另外确认。',trace([
            row('原句',short(chunk.join(' ')||'空语句',42),[],'rose'),
            ...fixes.map(([line,desc])=>row(short(desc,8),short(line,42),[0],'teal'))
          ],'保留原始诊断，继续下一句','□ 表示需要补写的操作数')))
          note('edits',end,number,last,fixes)
        } else {
          const skip=chunk.slice(last.at)
          append(frames,step(boundary===';'?'跳到分号后':'到达输入末尾',
            (mode==='尝试局部修复'?'本次试验没有得到可用修复。':'')+
            '放弃本句未读部分，清空尚未闭合的括号。'+(boundary===';'?'越过分号后，从头检查下一句。':'没有后续语句，结束检查。'),
            trace([row('跳过',short(skip.join(' ')||'无需跳过字符',42),[0],'amber'),row('同步点',boundary,[0]),
              row('恢复后',short(all[end+1]?.raw??'输入结束',32),[0],'teal')],'恐慌模式','每次恢复都越过出错语句或终止')))
          note('skip',end,number,last)
        }
      } else good++
      begin=end+1
    }
    append(frames,step('检查结束','共检查 '+(good+bad)+' 条表达式，原始输入中有 '+bad+' 条未通过。一次语法错误不会自动使后面的独立语句失效。',
      trace([row('原句通过',String(good),[0],'teal'),row('原句有错',String(bad),[0],bad?'rose':'gray')],
        '以分号分隔','局部修复只用于给出可能的修改方向')))
    note('end',all.length,good+bad)
    return frames
  }
}
