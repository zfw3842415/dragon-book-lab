// Scanner for the small block language used in Appendix A.
export type TokenKind='基本类型'|'关键字'|'整数'|'实数'|'标识符'|'运算符'|'界符'|'结束'
export type Token={word:string;kind:TokenKind;line:number;col:number;start:number}
export type Stage='词法'|'语法'|'语义'|'运行'
export class Diagnostic extends Error{
  constructor(public stage:Stage,public at:Token,public detail:string){
    super(stage+'错误 · 第 '+at.line+' 行第 '+at.col+' 列，'+detail)
  }
}
const reserved=new Set(['if','else','while','do','break','true','false'])
export const bytes={int:4,float:8,char:1,bool:1}
export type Base=keyof typeof bytes
export function scan(program:string,partial:Token[]=[]):Token[]{
  let at=0,line=1,col=1
  const token=(word:string,kind:TokenKind):Token=>({word,kind,line,col,start:at})
  const newline=/[\r\n\u2028\u2029]/
  function advance(n=1){
    for(let j=0;j<n;j++){
      const ch=program[at++]
      if(ch==='\n'&&program[at-2]==='\r')continue
      if(newline.test(ch)){line++;col=1}else col++
    }
  }
  const fail=(m:string)=>{throw new Diagnostic('词法',token(program[at]??'EOF','界符'),m)}
  if(program.length>12000)fail('程序过长，单次演示最多支持 12000 个字符。')
  const emit=(word:string,kind:TokenKind)=>{
    if(partial.length>=2500)fail('词法单元超过 2500 个，请缩短示例。')
    partial.push(token(word,kind));advance(word.length)
  }
  while(at<program.length){
    const c=program[at]
    if(/\s/.test(c)){advance();continue}
    const pair=program.slice(at,at+2)
    if(pair==='//'){
      while(at<program.length&&!newline.test(program[at]))advance()
      continue
    }
    if(pair==='/*'){
      const end=program.indexOf('*/',at+2)
      if(end===-1)fail('注释缺少结束符 */。')
      advance(end+2-at);continue
    }
    if(['&&','||','!=','==','>=','<='].includes(pair)){emit(pair,'运算符');continue}
    if('+-*/!=<>'.includes(c)){emit(c,'运算符');continue}
    if('(){}[];'.includes(c)){emit(c,'界符');continue}
    if(/[0-9]/.test(c)){
      const lexeme=/^[0-9]+(?:\.[0-9]*)?/.exec(program.slice(at))![0]
      const real=lexeme.includes('.')
      if(!Number.isFinite(+lexeme)||(!real&&!Number.isSafeInteger(+lexeme)))fail('数值超过当前教学模型的精确表示范围。')
      emit(lexeme,real?'实数':'整数');continue
    }
    const word=/^[\p{L}_][\p{L}\p{Nd}_]*/u.exec(program.slice(at))?.[0]
    if(word){emit(word,Object.hasOwn(bytes,word)?'基本类型':reserved.has(word)?'关键字':'标识符');continue}
    if(c==='&'||c==='|')fail('逻辑运算请写成 '+c+c+'。')
    fail('无法识别字符“'+c+'”。')
  }
  partial.push(token('EOF','结束'))
  return partial
}
