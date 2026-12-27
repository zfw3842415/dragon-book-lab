import {bytes,Diagnostic,type Base,type Token} from './lexer'

export type SymbolInfo={name:string;key:string;type:Base;shape:number[];width:number;offset:number;depth:number;at:Token}
export type Access={kind:'access';symbol:SymbolInfo;indices:Expr[];at:Token;type:Base}
type ExprNode=
  |{kind:'literal';value:number|boolean}
  |{kind:'binary';op:string;left:Expr;right:Expr}
  |{kind:'unary';op:string;arg:Expr}
export type Expr=Access|(ExprNode & {at:Token;type:Base})
export type Stmt=(
  |{kind:'block';locals:SymbolInfo[];items:Stmt[]}
  |{kind:'assign';target:Access;value:Expr}
  |{kind:'if';test:Expr;then:Stmt;otherwise?:Stmt}
  |{kind:'while'|'do';test:Expr;body:Stmt}
  |{kind:'empty'|'break'}
) & {at:Token}

const rank:Record<Base,number>={bool:0,char:1,int:2,float:3}
const precedence:Record<string,number>={'||':1,'&&':2,'==':3,'!=':3,'>':4,'<':4,'>=':4,'<=':4,'+':5,'-':5,'*':6,'/':6}
const isNumeric=(t:Base)=>t!=='bool'
export function typeName(s:SymbolInfo){return s.type+s.shape.map(n=>'['+n+']').join('')}
export function parse(tokens:Token[], symbols:SymbolInfo[]=[]){
  const scopes:Map<string,SymbolInfo>[]=[]
  const counts=new Map<string,number>()
  let pos=0,offset=0,loops=0,nesting=0
  function peek(){return tokens[pos]}
  function is(word:string){return peek().kind!=='结束'&&peek().word===word}
  function pop(){return tokens[pos++]}
  function skip(word:string){if(!is(word))return false;pop();return true}
  function grammar(m:string):never{throw new Diagnostic('语法',peek(),m)}
  function semantic(at:Token,m:string):never{throw new Diagnostic('语义',at,m)}
  function expect(word:string){
    if(!is(word))grammar('需要“'+word+'”，'+(peek().kind==='结束'?'但程序已结束。':'这里读到“'+peek().word+'”。'))
    return pop()
  }
  function nested<T>(f:()=>T):T{
    if(++nesting>95)grammar('嵌套层级过深，请缩短表达式或减少嵌套。')
    const result=f();nesting--;return result
  }
  function declaration():SymbolInfo{
    const type=pop().word as Base,shape:number[]=[]
    let width=bytes[type]
    while(skip('[')){
      const n=peek()
      if(n.kind!=='整数')grammar('数组长度需要正整数常量。')
      if(+n.word<1||+n.word>1000000)semantic(n,'数组长度须在 1 到 1000000 之间。')
      shape.push(+pop().word);width*=+n.word
      if(!Number.isSafeInteger(width)||width>1000000000||shape.length>12)semantic(n,'数组太大，教学模型最多 12 维、10 亿字节。')
      expect(']')
    }
    if(peek().kind!=='标识符')grammar('基本类型和维度之后需要一个变量名。')
    const at=pop(),name=at.word,scope=scopes.at(-1)!
    if(is('['))grammar('与附录 A 相同，数组的维度写在变量名前，例如 int[4] '+name+'。')
    if(is('='))grammar('声明和赋值分两条语句书写，例如 '+type+' '+name+'; '+name+' = 1;')
    expect(';')
    if(scope.has(name))semantic(at,'同一个块中重复声明了“'+name+'”。')
    const count=(counts.get(name)??0)+1
    counts.set(name,count)
    const symbol={name,key:name+(count===1?'':'#'+count),type,shape,width,offset,depth:scopes.length-1,at}
    offset+=width;symbols.push(symbol);scope.set(name,symbol)
    return symbol
  }
  function resolve(t:Token):SymbolInfo{
    for(let i=scopes.length-1;i>=0;i--){
      const s=scopes[i].get(t.word);if(s)return s
    }
    return semantic(t,'找不到“'+t.word+'”的声明。检查变量名和所属的块。')
  }
  function access():Access{
    const at=pop(),symbol=resolve(at),indices:Expr[]=[]
    while(skip('[')){
      const index=expr()
      if(index.type!=='int'&&index.type!=='char')semantic(index.at,'数组下标需要整数类型。')
      indices.push(index);expect(']')
    }
    if(indices.length!==symbol.shape.length)semantic(at,'“'+symbol.name+'”需要 '+symbol.shape.length+' 个下标，实际有 '+indices.length+' 个。')
    return {kind:'access',symbol,indices,at,type:symbol.type}
  }
  function atom():Expr{
    const at=peek()
    if(skip('(')){const v=expr();expect(')');return v}
    if(skip('true')||skip('false'))return {kind:'literal',type:'bool',value:at.word==='true',at}
    if(at.kind==='整数'||at.kind==='实数'){pop();return {kind:'literal',type:at.kind==='整数'?'int':'float',value:+at.word,at}}
    if(at.kind==='标识符')return access()
    if(skip('-')||skip('!')){
      const arg=nested(atom),op=at.word
      if((op==='!')!==(arg.type==='bool'))semantic(at,op==='!'?'非运算需要布尔值。':'一元负号需要数值。')
      return {kind:'unary',op,arg,type:op==='!'?'bool':arg.type==='float'?'float':'int',at}
    }
    return grammar('需要一个常量、变量、括号表达式或一元运算。')
  }
  function expr(min=1):Expr{
    return nested(()=>{
      let left=atom()
      let seenRel=false
      while(Object.hasOwn(precedence,peek().word)&&precedence[peek().word]>=min){
        const at=pop(),op=at.word,priority=precedence[op]
        if(priority===4&&seenRel)throw new Diagnostic('语法',at,'关系运算不能连写，可以用 && 连接两个比较。')
        if(priority===4)seenRel=true
        const right=expr(priority+1)
        let type:Base='bool'
        if(priority<=2){
          if(left.type!=='bool'||right.type!=='bool')semantic(at,'逻辑运算符 '+op+' 的两侧都需要布尔值。')
        }else if(priority<=4){
          if(left.type!==right.type)semantic(at,'本语言的比较要求两侧类型相同。当前为 '+left.type+' 和 '+right.type+'。')
          if(priority===4&&!isNumeric(left.type))semantic(at,'布尔值不能比较大小。')
        }else{
          if(!isNumeric(left.type)||!isNumeric(right.type))semantic(at,'算术运算 '+op+' 的两侧必须是数值。')
          type=rank[left.type]>=rank[right.type]?left.type:right.type
        }
        left={kind:'binary',left,right,op,type,at}
      }
      return left
    })
  }
  function condition(){
    expect('(');const e=expr();expect(')')
    if(e.type!=='bool')semantic(e.at,'条件需要 bool 值，请使用比较或逻辑表达式。')
    return e
  }
  function statement():Stmt{
    return nested(()=>{
      const at=peek()
      if(skip(';'))return {kind:'empty',at}
      if(is('{'))return block()
      if(skip('if')){
        const test=condition(),then=statement()
        const otherwise=skip('else')?statement():undefined
        return {kind:'if',test,then,otherwise,at}
      }
      if(skip('while')){
        const test=condition();loops++;const body=statement();loops--
        return {kind:'while',test,body,at}
      }
      if(skip('do')){
        loops++;const body=statement();loops--
        expect('while');const test=condition();expect(';')
        return {kind:'do',test,body,at}
      }
      if(skip('break')){
        if(!loops)semantic(at,'break 只能出现在循环内部。')
        expect(';');return {kind:'break',at}
      }
      if(at.kind==='标识符'){
        const target=access();expect('=');const value=expr();expect(';')
        if(isNumeric(target.type)!==isNumeric(value.type))semantic(at,'不能把 '+value.type+' 赋给 '+target.type+' 变量。')
        return {kind:'assign',target,value,at}
      }
      if(at.kind==='基本类型')grammar('声明必须放在本块所有语句之前。可以用新的一对大括号开启内层块。')
      if(at.word==='else')grammar('找不到与 else 相配的 if。')
      return grammar('需要赋值、条件语句、循环、break 或新的块。')
    })
  }
  function block():Stmt{
    const at=expect('{'),locals:SymbolInfo[]=[],items:Stmt[]=[]
    scopes.push(new Map())
    while(peek().kind==='基本类型')locals.push(declaration())
    while(!is('}')&&peek().kind!=='结束')items.push(statement())
    expect('}');scopes.pop()
    return {kind:'block',locals,items,at}
  }
  const root=block()
  if(peek().kind!=='结束')grammar('程序只包含一个最外层块，右大括号后仍有多余内容。')
  return {root,symbols,size:offset}
}
