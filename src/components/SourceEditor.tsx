import {useCallback,useLayoutEffect,useMemo,useRef,type ReactNode} from 'react'
import {scan,type Token} from '@/compiler/lexer'
import {cn} from '@/lib/utils'

type Props={
  value:string; focusAt?:Token; error?:boolean; follow:boolean
  update:(v:string)=>void; compile:()=>void; inspect:(at:number)=>void
}
const syntax:Record<Token['kind'],string>={
  '基本类型':'type','关键字':'keyword','整数':'value','实数':'value','标识符':'name','运算符':'operator','界符':'punctuation','结束':'end'
}
function highlight(source:string){
  const result:ReactNode[]=[]
  const tokens:Token[]=[]
  try{scan(source,tokens)}catch{/* Even incomplete statements keep their highlighted prefix. */}
  let last=0
  for(const token of tokens){
    if(last<token.start)result.push(<span className="ed-gap" key={'g'+last}>{source.slice(last,token.start)}</span>)
    const end=token.kind==='结束'?token.start:token.start+token.word.length
    result.push(<span className={'ed-'+syntax[token.kind]} key={token.start} data-at={token.start}>{source.slice(token.start,end)}</span>)
    last=end
  }
  if(last<source.length)result.push(source.slice(last))
  result.push('\n')
  return result
}
// Text and selection stay in a real textarea. The aligned, inert layer just supplies colour.
export function SourceEditor({value,focusAt,error,follow,update,compile,inspect}:Props){
  const input=useRef<HTMLTextAreaElement>(null),gutter=useRef<HTMLDivElement>(null),paint=useRef<HTMLPreElement>(null)
  const code=useMemo(()=>highlight(value),[value])
  const lines=useMemo(()=>value.split('\n').length,[value])
  const sync=useCallback(()=>{
    const box=input.current
    if(!box||!gutter.current||!paint.current)return
    gutter.current.style.transform='translateY('+-box.scrollTop+'px)'
    paint.current.style.transform='translate('+-box.scrollLeft+'px,'+-box.scrollTop+'px)'
  },[])
  useLayoutEffect(()=>{
    const box=input.current,back=paint.current
    if(!box||!back)return
    const selected=focusAt&&back.querySelector<HTMLElement>('[data-at="'+focusAt.start+'"]')
    if(selected)selected.classList.add('ed-selected')
    if(focusAt&&follow){
      const top=12+(focusAt.line-1)*24
      if(top<box.scrollTop||top+28>box.scrollTop+box.clientHeight)box.scrollTop=Math.max(0,top-box.clientHeight*.4)
      const left=selected?.offsetLeft??0
      if(left<box.scrollLeft||left+(selected?.offsetWidth??5)>box.scrollLeft+box.clientWidth-18)box.scrollLeft=Math.max(0,left-44)
    }
    sync()
    return ()=>selected?.classList.remove('ed-selected')
  },[focusAt,follow,code,sync])
  const seek=()=>{
    if(input.current)inspect(input.current.selectionStart)
  }
  return <div className={cn('source-editor',error&&'source-error',lines>=1000&&'ed-wide')}>
    <div className="ed-gutter" aria-hidden="true" ref={gutter}>
      {Array.from({length:lines},(_,i)=><span key={i} className={i+1===focusAt?.line?'ed-at':''}>{i+1}</span>)}
    </div>
    <div className="ed-code">
      <pre aria-hidden="true" ref={paint}>{code}</pre>
      <textarea aria-label="编辑源程序" value={value} spellCheck={false} autoComplete="off" autoCorrect="off" autoCapitalize="off" wrap="off" maxLength={12000}
        ref={input} onScroll={sync} onClick={seek}
        onChange={e=>update(e.target.value)}
        onKeyUp={e=>{if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End'].includes(e.key))seek()}}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing)return
          if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();compile()}
        }}/>
    </div>
  </div>
}
