import {input,row,step,table,trace,ensure,type Demo,type Frame,type Figure,type Values} from './model'
import examples from '../course/notes/A.json'
import {scan,type Token} from '../compiler/lexer'
import {parse,typeName,type SymbolInfo} from '../compiler/parser'
import {compile,execute,replay,type Program,type Run} from '../compiler/ir'
import {children,nodeInfo,nodeLabel,walkAST} from '../compiler/inspect'

const samples=(i:number)=>examples[i-1].example.code
const alternates=[
  '{ int x; x = 5; { int y; y = x * 2; } }',
  '{ bool open; open = true; }',
  '{ float x; x = 0.5; if (x >= 0.1) x = x + 1; }',
  '{ int x; x = 1; { float y; y = 5.0; { int x; x = 7; y = x; } } }',
  '{ int[2][3] a; int x; a[1][2] = 12; x = a[1][2] / 4; }',
  samples(6).replace('d = 0;', 'd = 3;'),
  '{ int n; n = 4; do { n = n - 1; } while (n > 0); }',
  '{ int x; x = 1 + 2 * 3; if (x == 7) x = -x; }',
  '{ int n; int sum; n = 4; sum = 0; while (n > 0) { sum = sum + n; n = n - 1; } }'
]
const different=['内层块','布尔常量','实数与比较','内层遮蔽','数组寻址','执行除法','先做后判','条件与优先级','累加循环']
const setup=(i:number,title:string,build:(source:string)=>Frame[],hint?:string):Demo=>({
  title,
  how:hint??'改写示例，或选择另一个程序来对比。这里使用附录 A 的块语言，数组维度写在名字前。较长的程序可在编译工作台运行。',
  controls:[{...input('源程序',samples(i),'声明放在块的开头，赋值另起一条语句。','source',900),kind:'code'}],
  presets:[{label:'本节示例',params:{source:samples(i)}},{label:different[i-1],params:{source:alternates[i-1]}}],
  build:({source}:Values)=>{
    ensure(source.trim().length>0,'请先输入源程序。')
    const frames=build(source)
    ensure(frames.length>0&&frames.length<=160,'请缩短程序，或在工作台逐指令运行。')
    return frames
  }
})
function sourceFrames(source:string,start:boolean){
  const program=compile(source)
  const {tokens,symbols,code,root}=program
  const nodes=walkAST(root)
  const lex=tokens.slice(0,-1)
  const phases=[
    step(start?'确定程序的外层块':'从 Main 接收输入',start?'这一对大括号限定了最外层环境。声明先进入环境，后面的语句才能使用这些名字。':'书中的 Java 前端按需读取词法单元。这里先扫描完整段程序，便于核对每个词法单元的位置，再交给语法分析器。',{
      kind:'trace',rows:[row('外层声明',root.kind==='block'?root.locals.map(s=>typeName(s)+' '+s.name):[]),row('语句数',root.kind==='block'?String(root.items.length):'0',[0],'teal')],
      source:source.split('\n'),cursor:[0,source.split('\n').length-1],caption:'程序的边界',footer:'块 → { 声明序列 语句序列 }'}),
    step('从字符读出词法单元','共识别 '+lex.length+' 个词法单元，空白与注释不进入语法。输入末尾再送出一个结束标记。',trace([
      row('类型',lex.filter(t=>t.kind==='基本类型').map(t=>t.word),[],'teal'),
      row('名字',lex.filter(t=>t.kind==='标识符').map(t=>t.word),[],'violet'),
      row('运算',lex.filter(t=>t.kind==='运算符').map(t=>t.word),[],'blue'),
    ],'Lexer.scan','带行列位置的词法单元流')),
    step('识别声明并登记名字','解析每个声明时查同层环境，给名字分配偏移量。这段程序登记了 '+symbols.length+' 个名字，按示例模型共占 '+program.size+' 字节。',table(
      ['名字','类型','层次','偏移','宽度'],symbols.map(s=>[s.key,typeName(s),String(s.depth),String(s.offset),String(s.width)]),symbols.length?0:undefined,'Parser.block → decls','层次 0 是最外层。')),
    step('从语句构造语法树','赋值、运算与控制结构各有对应结点。按后序访问时，先看到各个子表达式，再看到组合它们的父结点。',trace([
      row('后序',nodes.map(nodeLabel),[nodes.length-1]),row('根',nodeInfo(root),[0],'teal')
    ],'Parser.program → block → stmts','树中有 '+nodes.length+' 个结点')),
    step('输出三地址代码',code.length?'沿语法树生成 '+code.length+' 条记录，含标号、边界检查与存储期标注。生成代码和运行代码是两个阶段。':'这是空块，没有需要执行的操作。',table(
      ['序号','源代码行','指令'],code.map((c,i)=>[String(i+1),String(c.at.line),c.text]),code.length?0:undefined,'Stmt.gen','在编译工作台可逐条执行这些指令。'))
  ]
  return phases
}
function lexFrames(source:string){
  const ts=scan(source)
  ensure(ts.length<=160,'本动画演示最多 159 个词法单元，长程序请使用工作台。')
  return ts.map((t,i)=>{
    const end=t.kind==='结束'
    const info=t.kind==='标识符'?(ts.slice(0,i).some(p=>p.word===t.word)?'已有相同拼写，可复用原词条。当前作用域中的声明稍后解析。':'先按标识符记录这段拼写，实际声明由语法分析阶段确定。'):
      t.kind==='基本类型'?'该拼写在保留字表中已登记为类型。':
      end?'输入已经读完，后续不再产生用户词法单元。':
      t.kind==='实数'||t.kind==='整数'?'连续的数字按一个数读入。此处值为 '+Number(t.word)+'。':
      t.kind==='运算符'&&t.word.length===2?'预读成功，两字符组成一个完整的运算符。':'当前位置的 '+t.word+' 形成一个'+t.kind+'。'
    return step(end?'返回结束标记':'识别'+t.kind+' '+t.word,'第 '+t.line+' 行第 '+t.col+' 列。'+info,
      {kind:'trace',source:ts.map(x=>x.word),cursor:[i],rows:[row('种类',t.kind,[0]),row('位置',t.line+' : '+t.col),row('已识别',ts.slice(0,i+1).map(x=>x.word),[i],'teal')]})
  })
}
function scopeFrames(source:string){
  const ts=scan(source),{symbols}=parse(ts),scopes:Map<string,SymbolInfo>[]=[]
  const marks=ts.filter(t=>t.word==='{'||t.word==='}'||t.kind==='标识符')
  return marks.map(t=>{
    const before=scopes.length
    let title='',why='',found:SymbolInfo|undefined
    if(t.word==='{'){
      scopes.push(new Map());title='进入第 '+scopes.length+' 层环境';why=before?'建立空表，把它的外层指针连到原环境。':'从全新的最外层环境开始。'
    }else if(t.word==='}'){
      const exited=scopes.pop()!
      title='退出第 '+before+' 层环境'
      why=(exited.size?'离开名字 '+[...exited.keys()].join('、')+' 的这一组绑定。':'这层环境没有新声明。')+(scopes.length?'现在从上一层开始查找。':'全部块都已关闭。')
    }else{
      const decl=symbols.find(s=>s.at===t)
      found=decl??[...scopes].reverse().map(m=>m.get(t.word)).find(Boolean)
      if(decl){
        scopes.at(-1)!.set(t.word,decl)
        title='登记名字 '+decl.key
        why=typeName(decl)+' 占 '+decl.width+' 字节，起始偏移为 '+decl.offset+'。'+(decl.key!==t.word?'后缀用于区分不同声明。':'')
      }else{
        title='查找 '+t.word
        why='从最内层向外，命中第 '+(found!.depth+1)+' 层的 '+found!.key+'。更外层的同名项不再参与。'
      }
    }
    return step(title,why,trace(scopes.map((scope,i)=>{
      const items=[...scope.values()]
      return row('第 '+(i+1)+' 层',items.map(s=>s.key+' · '+typeName(s)),items.flatMap((s,j)=>s===found?[j]:[]),i%2?'violet':'blue')
    }),'第 '+t.line+' 行，第 '+t.col+' 列 · '+t.word,why))
  })
}
function syntaxFrames(source:string){
  const root=parse(scan(source)).root,nodes=walkAST(root)
  return nodes.map((node,i)=>{
    const sub=children(node)
    return step('构造 '+nodeLabel(node)+' 结点',(sub.length?'把 '+sub.map(nodeLabel).join('、')+' 连接到当前结点。':'读到叶子 '+nodeLabel(node)+'。')+nodeInfo(node)+'。',trace([
      row('处理顺序',nodes.slice(0,i+1).map(nodeLabel),[i]),
      row('子结点',sub.map(nodeLabel),[],'violet'),row('父结点',nodeLabel(node),[0],'teal')
    ],'第 '+node.at.line+' 行 · 第 '+node.at.col+' 列',nodeInfo(node)))
  })
}
export type Execution={program:Program;source:string;run:Run;end:number}
export function execution(fig:Figure){return (fig as Figure&{vm?:Execution}).vm}
function executionFrames(source:string){
  const program=compile(source)
  const run=execute(program,155)
  if(!run.events.length)return [step('空块','编译成功。源程序没有可执行语句。',trace([row('程序','{ }')]))]
  ensure(run.events.length<=155,'执行轨迹超过 155 步。请缩短程序，或在工作台检查循环。')
  const frames=run.events.map((event,i)=>{
    const op=program.code[event.pc]
    const result=event.effects
    const memo=[...replay(run.events,i+1,false)]
    const info={
      decl:'登记存储空间',leave:'离开内层块',label:'到达标号',goto:'无条件跳转',branch:'按真假选择去向',
      binary:'计算 '+(op.op==='binary'?op.operator:''),unary:'取负值',copy:'写入布尔结果',cast:'转换类型',
      check:'检查数组下标',load:'从数组取值',store:'把结果写回变量'
    }[op.op]
    const fig:Figure&{vm:Execution}={kind:'trace',caption:op.text,rows:[row('读取',event.read),row('存储',memo.map(([k,v])=>k+' = '+v))],footer:result,vm:{program,source,run,end:i+1}}
    const reason=op.op==='check'?'读取前逐维检查，避免越界。':op.op==='load'||op.op==='store'&&op.offset!=null?'中间代码方括号中使用相对数组基址的字节偏移。':''
    return step(event.failure?'运行在这里停止':info,'源程序第 '+op.at.line+' 行。'+result+(result.endsWith('。')?'':'。')+reason,fig)
  })
  return frames
}
export const appendixDemos:Record<string,Demo>={
  'A.1':setup(1,'把一段块语言程序拆开看',s=>sourceFrames(s,true)),
  'A.2':setup(2,'跟踪 Main 如何调用前端',s=>sourceFrames(s,false)),
  'A.3':setup(3,'逐个扫描词法单元',lexFrames,'改动标识符、比较符或数字，查看词法分析器在每一步读了几个字符。'),
  'A.4':setup(4,'跟踪每次入表和向外查找',scopeFrames),
  'A.5':setup(5,'从二元运算到临时变量',executionFrames),
  'A.6':setup(6,'用短路跳转绕过除零',executionFrames),
  'A.7':setup(7,'走过循环的两个出口',executionFrames),
  'A.8':setup(8,'按后序拼接抽象语法树',syntaxFrames),
  'A.9':setup(9,'编译并执行完整的示例程序',executionFrames)
}
