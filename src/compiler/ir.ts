import {bytes,Diagnostic,scan,type Base,type Token} from './lexer'
import {parse,typeName,type Access,type Expr,type Stmt,type SymbolInfo} from './parser'

export type Value=number|boolean
type Atom=Value|string
export type Operation=
 | {op:'decl'|'leave';symbol:SymbolInfo}
 | {op:'label'|'goto';name:string}
 | {op:'branch';arg:Atom;name:string}
 | {op:'binary';temp:string;operator:string;left:Atom;right:Atom;type:Base}
 | {op:'unary'|'copy';temp:string;arg:Atom;type:Base}
 | {op:'cast';temp:string;arg:Atom;type:Base}
 | {op:'check';symbol:SymbolInfo;arg:Atom;limit:number;dim:number}
 | {op:'load';temp:string;symbol:SymbolInfo;offset:Atom}
 | {op:'store';symbol:SymbolInfo;offset?:Atom;arg:Atom}
export type Instruction=Operation & {at:Token;text:string;reads?:Token[]}
export type Program={tokens:Token[];root:Stmt;symbols:SymbolInfo[];size:number;code:Instruction[]}
const describe=(o:Operation):string=>{
  switch(o.op){
    case 'decl':return 'local '+o.symbol.key+' : '+typeName(o.symbol)
    case 'leave':return 'end '+o.symbol.key
    case 'label':return o.name+':'
    case 'goto':return 'goto '+o.name
    case 'branch':return 'if '+o.arg+' goto '+o.name
    case 'binary':return o.temp+' = '+o.left+' '+o.operator+' '+o.right
    case 'unary':return o.temp+' = -'+o.arg
    case 'copy':return o.temp+' = '+o.arg
    case 'cast':return o.temp+' = ('+o.type+') '+o.arg
    case 'check':return 'check 0 ≤ '+o.arg+' < '+o.limit
    case 'load':return o.temp+' = '+o.symbol.key+'['+o.offset+']'
    case 'store':return o.symbol.key+(o.offset===undefined?'':'['+o.offset+']')+' = '+o.arg
  }
}
export function lower(root:Stmt):Instruction[]{
  const code:Instruction[]=[]
  let temp=0, next=0
  const labels=()=> 'L'+(++next)
  const fresh=()=>'%t'+(++temp)
  function emit(at:Token,o:Operation,...operands:Expr[]){
    // The source location of a read can be different from the operator or destination.
    const reads=operands.flatMap(v=>v.kind==='access'?[v.at]:[])
    code.push({...o,at,text:describe(o),...(reads.length?{reads}:{})})
  }
  const mark=(at:Token,name:string)=>emit(at,{op:'label',name})
  const go=(at:Token,name:string)=>emit(at,{op:'goto',name})
  // A coercion is visible as a separate three-address instruction.
  function cast(at:Token,arg:Atom,from:Base,type:Base):Atom{
    if(from===type)return arg
    const temp=fresh()
    emit(at,{op:'cast',arg,type,temp});return temp
  }
  function binary(at:Token,operator:string,left:Atom,right:Atom,type:Base,...operands:Expr[]){
    const temp=fresh()
    emit(at,{op:'binary',temp,left,right,operator,type},...operands)
    return temp
  }
  function addr(a:Access){
    let result:Atom|undefined
    for(const [dim,index] of a.indices.entries()){
      const limit=a.symbol.shape[dim]
      const arg=evalExpr(index)
      emit(index.at,{op:'check',symbol:a.symbol,arg,dim,limit})
      const stride=a.symbol.shape.slice(dim+1).reduce((x,y)=>x*y,bytes[a.type])
      const offset=stride===1?arg:binary(index.at,'*',arg,stride,'int')
      result=result===undefined?offset:binary(index.at,'+',result,offset,'int')
    }
    return result
  }
  function condition(e:Expr,yes:string,no:string):void{
    if(e.kind==='unary'&&e.op==='!')return condition(e.arg,no,yes)
    if(e.kind==='literal'&&e.type==='bool')return go(e.at,e.value?yes:no)
    if(e.kind==='binary'&&(e.op==='&&'||e.op==='||')){
      const mid=labels()
      if(e.op==='&&')condition(e.left,mid,no);else condition(e.left,yes,mid)
      mark(e.right.at,mid)
      condition(e.right,yes,no)
      return
    }
    const arg=evalExpr(e)
    emit(e.at,{op:'branch',arg,name:yes})
    go(e.at,no)
  }
  function boolValue(e:Expr){
    const temp=fresh(),yes=labels(),no=labels(),end=labels()
    condition(e,yes,no)
    mark(e.at,yes)
    emit(e.at,{op:'copy',arg:true,temp,type:'bool'})
    go(e.at,end)
    mark(e.at,no)
    emit(e.at,{op:'copy',arg:false,temp,type:'bool'})
    mark(e.at,end)
    return temp
  }
  function evalExpr(e:Expr):Atom{
    const at=e.at
    switch(e.kind){
      case 'literal':return e.value
      case 'access':{
        const offset=addr(e)
        if(offset===undefined)return e.symbol.key
        const temp=fresh()
        emit(at,{op:'load',symbol:e.symbol,offset,temp})
        return temp
      }
      case 'unary':{
        if(e.op==='!')return boolValue(e)
        const arg=evalExpr(e.arg),temp=fresh()
        emit(at,{op:'unary',temp,arg,type:e.type},e.arg)
        return temp
      }
      case 'binary':{
        if(e.op==='&&'||e.op==='||')return boolValue(e)
        let a=evalExpr(e.left)
        if(e.type!=='bool')a=cast(e.left.at,a,e.left.type,e.type)
        let b=evalExpr(e.right)
        if(e.type!=='bool')b=cast(e.right.at,b,e.right.type,e.type)
        return binary(at,e.op,a,b,e.type,e.left,e.right)
      }
    }
  }
  type Exit={name:string;level:number}
  const active:SymbolInfo[]=[]
  function stmt(s:Stmt,exit?:Exit):void{
    const at=s.at
    switch(s.kind){
      case 'block':{
        for(const symbol of s.locals){
          emit(symbol.at,{op:'decl',symbol});active.push(symbol)
        }
        s.items.forEach(node=>stmt(node,exit))
        for(const symbol of s.locals.slice().reverse()){
          if(s!==root)emit(at,{op:'leave',symbol})
          active.pop()
        }
        break
      }
      case 'assign':{
        const offset=addr(s.target)
        const arg=cast(s.value.at,evalExpr(s.value),s.value.type,s.target.type)
        emit(at,{op:'store',symbol:s.target.symbol,offset,arg},s.value);break
      }
      case 'if':{
        const yes=labels(),no=labels(),end=s.otherwise?labels():no
        condition(s.test,yes,no);mark(s.then.at,yes);stmt(s.then,exit)
        if(s.otherwise){go(at,end);mark(s.otherwise.at,no);stmt(s.otherwise,exit)}
        mark(at,end);break
      }
      case 'while':case 'do':{
        const first=labels(),end=labels(),target={name:end,level:active.length}
        mark(at,first)
        if(s.kind==='while'){
          const body=labels()
          condition(s.test,body,end);mark(s.body.at,body);stmt(s.body,target);go(at,first)
        }else{stmt(s.body,target);condition(s.test,first,end)}
        mark(at,end);break
      }
      case 'break':{
        if(!exit)throw new Diagnostic('语义',at,'找不到 break 要退出的循环。')
        for(let i=active.length-1;i>=exit.level;i--)emit(at,{op:'leave',symbol:active[i]})
        go(at,exit.name);break
      }
      case 'empty':break
    }
  }
  stmt(root)
  return code
}

export function compile(source:string):Program{
  const tokens=scan(source)
  const parsed=parse(tokens)
  return {...parsed,tokens,code:lower(parsed.root)}
}

export type Write={key:string;value?:Value;before?:Value}
export type Event={
  pc:number;next:number;effects:string;read:string[];write?:Write;reset?:string;failure?:Diagnostic
}
export type Run={events:Event[];memory:Map<string,Value>;error?:Diagnostic}
function numeric(value:Value,type:Base,at:Token):Value{
  if(type==='bool')return Boolean(value)
  const n=type==='float'?Number(value):Math.trunc(Number(value))
  if(!Number.isFinite(n)||type!=='float'&&!Number.isSafeInteger(n))throw new Diagnostic('运行',at,'结果超出教学模型的精确表示范围。')
  if(type==='char'&&(n<0||n>255))throw new Diagnostic('运行',at,'此模型中 char 的值须在 0 到 255 之间。')
  return Object.is(n,-0)?0:n
}
function compute(o:Extract<Instruction,{op:'binary'}>,a:Value,b:Value):Value{
  const x=Number(a),y=Number(b)
  switch(o.operator){
    case '+':return x+y
    case '-':return x-y
    case '*':return x*y
    case '/':
      if(y===0)throw new Diagnostic('运行',o.at,'除数为零。可以在除法前用条件判断。')
      return x/y
    case '<':return x<y
    case '>':return x>y
    case '<=':return x<=y
    case '>=':return x>=y
    case '==':return a===b
    case '!=':return a!==b
    default:throw new Diagnostic('运行',o.at,'未知的算术或关系运算。')
  }
}
function indexKey(symbol:SymbolInfo,offset:number){
  let base=offset/bytes[symbol.type],tail=''
  for(const dim of symbol.shape.slice().reverse()){
    tail='['+base%dim+']'+tail
    base=Math.floor(base/dim)
  }
  return symbol.key+tail
}
function forget(memory:Map<string,Value>,symbol:string){
  memory.delete(symbol)
  for(const key of memory.keys())if(key.startsWith(symbol+'['))memory.delete(key)
}
export function replay(events:Event[],end:number,showTemps=true){
  const memory=new Map<string,Value>()
  for(const ev of events.slice(0,end)){
    if(ev.reset)forget(memory,ev.reset)
    if(ev.write&&ev.write.value!==undefined&&(showTemps||!ev.write.key.startsWith('%')))memory.set(ev.write.key,ev.write.value)
  }
  return memory
}
// Execute the teaching IR in an isolated, finite store. No host-language evaluation.
export function execute(program:Program,budget=3000):Run{
  const memory=new Map<string,Value>(),events:Event[]=[]
  const {code}=program
  const labels=new Map<string,number>()
  code.forEach((o,i)=>{if(o.op==='label')labels.set(o.name,i)})
  let pc=0
  const limit=Math.max(1,Math.min(5000,Number.isNaN(budget)?3000:Math.floor(budget)))
  while(pc<code.length){
    const o=code[pc], at=o.at
    const ev:Event={pc,next:pc+1,effects:'',read:[]}
    function read(arg:Atom):Value{
      if(typeof arg!=='string')return arg
      const v=memory.get(arg)
      if(v===undefined)throw new Diagnostic('运行',o.reads?.find(t=>t.word===arg.split('#')[0])??at,'读取“'+arg+'”前还没有给它赋值。')
      if(!ev.read.includes(arg))ev.read.push(arg)
      return v
    }
    function write(key:string,val:Value,type:Base){
      const value=numeric(val,type,at),before=memory.get(key)
      ev.write={key,value,before}
      ev.effects=key+'  ←  '+value+(before!==undefined&&before!==value?'　原值 '+before:'')
      memory.set(key,value)
    }
    function jump(name:string){
      const dest=labels.get(name)
      if(dest===undefined)throw new Diagnostic('运行',at,'目标标号未定义。')
      ev.next=dest
      ev.effects='转到 '+name+'（指令 '+(dest+1)+'）'
    }
    try{
      if(events.length>=limit)throw new Diagnostic('运行',at,'已执行 '+limit+' 步，达到演示上限。请检查循环条件或减小输入。')
      switch(o.op){
        case 'decl':case 'leave':
          ev.reset=o.symbol.key;forget(memory,ev.reset)
          ev.effects=o.op==='decl'?'登记 '+o.symbol.key+'，占 '+o.symbol.width+' 字节，等待赋值。':'离开作用域，移除 '+o.symbol.key+'。'
          break
        case 'label':ev.effects='到达标号 '+o.name;break
        case 'goto':jump(o.name);break
        case 'branch':
          if(read(o.arg)){jump(o.name);ev.effects='条件成立，'+ev.effects}
          else ev.effects='条件为假，执行下一条。'
          break
        case 'binary':write(o.temp,compute(o,read(o.left),read(o.right)),o.type);break
        case 'unary':write(o.temp,-Number(read(o.arg)),o.type);break
        case 'cast':case 'copy':write(o.temp,read(o.arg),o.type);break
        case 'check':{
          const v=Number(read(o.arg))
          if(!Number.isInteger(v)||v<0||v>=o.limit)throw new Diagnostic('运行',at,o.symbol.key+' 的第 '+(o.dim+1)+' 维下标 '+v+' 越界，有效范围是 0 至 '+(o.limit-1)+'。')
          ev.effects='下标 '+v+' 落在 [0, '+o.limit+') 内。'
          break
        }
        case 'load':{
          const key=indexKey(o.symbol,Number(read(o.offset)))
          write(o.temp,read(key),o.symbol.type)
          ev.effects+='　读取 '+key
          break
        }
        case 'store':{
          const key=o.offset===undefined?o.symbol.key:indexKey(o.symbol,Number(read(o.offset)))
          write(key,read(o.arg),o.symbol.type)
          break
        }
      }
    }catch(error){
      if(!(error instanceof Diagnostic))throw error
      ev.next=pc;ev.effects=error.detail;ev.failure=error;events.push(ev)
      return {memory,events,error}
    }
    events.push(ev)
    pc=ev.next
  }
  return {memory,events}
}
export function analyze(source:string){
  const tokens:Token[]=[],symbols:SymbolInfo[]=[]
  try{
    scan(source,tokens)
    const result=parse(tokens,symbols)
    const program={...result,tokens,code:lower(result.root)}
    return {tokens,symbols,program,run:execute(program),diagnostic:null} as const
  }catch(e){
    if(!(e instanceof Diagnostic))throw e
    return {tokens,symbols,program:null,run:null,diagnostic:e} as const
  }
}
