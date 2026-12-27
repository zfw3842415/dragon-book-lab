import {useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {ChevronRight} from 'lucide-react'
import type {analyze} from '@/compiler/ir'
import type {Token} from '@/compiler/lexer'
import {nodeInfo,nodeLabel,treeRows} from '@/compiler/inspect'
import {typeName} from '@/compiler/parser'
import {cn} from '@/lib/utils'
import {Tabs,TabsContent,TabsList,TabsTrigger} from './ui/tabs'

type Result=ReturnType<typeof analyze>
export type Inspection='ir'|'tree'|'tokens'|'symbols'
type Props={
  result:Result; tab:Inspection; setTab:(t:Inspection)=>void; pc:number; token?:Token
  inspect:(token:Token)=>void; marked:Set<number>; toggle:(pc:number)=>void; running:boolean; stale:boolean
}
const tabs:Record<Inspection,string>={tokens:'词法单元',tree:'语法树',symbols:'符号表',ir:'三地址码'}

function Empty({children}:{children:ReactNode}){return <p className="wb-empty">{children}</p>}
export default function Inspector({result,tab,setTab,pc,token,inspect,marked,toggle,running,stale}:Props){
  const {program,tokens,symbols}=result
  const tree=useMemo(()=>program?treeRows(program.root):[],[program])
  const [folded,setFolded]=useState(new Set<number>())
  const visible=useMemo(()=>{
    const out:number[]=[]
    for(let i=0;i<tree.length;i++){
      out.push(i)
      if(folded.has(i))i=tree[i].end
    }
    return out
  },[tree,folded])
  const fold=(id:number)=>{
    const next=new Set(folded)
    if(next.has(id))next.delete(id);else next.add(id)
    setFolded(next)
  }
  const view=useRef<HTMLDivElement>(null)
  const matches=(at:Token)=>token?.start===at.start
  useLayoutEffect(()=>{
    if(stale)return
    const host=view.current?.querySelector<HTMLElement>('[role=tabpanel][data-state=active]')
    const row=host?.querySelector<HTMLElement>('.wb-matched')??host?.querySelector<HTMLElement>('.wb-current')
    if(!host||!row)return
    const y=row.offsetTop,offset=y-host.scrollTop
    if(offset<4||offset+row.offsetHeight>host.clientHeight-4)host.scrollTop=Math.max(0,y-host.clientHeight*.35)
  },[tab,token,pc,stale,program])
  const status=tab==='ir'?(program?.code.length??0)+' 条记录':tab==='tree'?tree.length+' 个结点':tab==='tokens'?tokens.filter(t=>t.kind!=='结束').length+' 个词法单元':symbols.length+' 个声明'+(program?' · '+program.size+' 字节':'')
  return <div className="wb-inspector" ref={view}>
    <Tabs value={tab} onValueChange={v=>setTab(v as Inspection)}>
      <div className="wb-strip">
        <TabsList aria-label="编译结果">{(Object.keys(tabs) as Inspection[]).map(k=><TabsTrigger key={k} value={k}>{tabs[k]}</TabsTrigger>)}</TabsList>
      </div>
      {stale?<div className="wb-stale"><Empty>源程序已经改动。<br/>点击「编译」更新结果。</Empty></div>:<>
        <TabsContent value="ir" aria-label="三地址码列表">
          {!program?<Empty>修正源程序中的错误后，重新编译。</Empty>:!program.code.length?<Empty>这是空程序，没有要执行的指令。</Empty>:
            program.code.map((op,i)=><div key={i} className={cn('wb-row wb-ir',pc===i&&'wb-current',matches(op.at)&&'wb-matched',marked.has(i)&&'wb-stop',op.op==='label'&&'wb-label',op.op==='decl'||op.op==='leave'?'wb-meta':'')}>
              <button className="wb-break" aria-label={'第 '+(i+1)+' 条指令断点'} title={marked.has(i)?'移除断点':'设置断点'} aria-pressed={marked.has(i)} onClick={()=>toggle(i)}>{i+1}</button>
              <button className="wb-command" onClick={()=>inspect(op.at)} title={'定位到源程序第 '+op.at.line+' 行第 '+op.at.col+' 列'} aria-current={pc===i?'step':undefined}>
                <code>{op.text}</code><small>{op.at.line} 行</small>
              </button>
            </div>)}
        </TabsContent>
        <TabsContent value="tokens">
          {!tokens.length?<Empty>还没有可识别的词法单元。</Empty>:tokens.map((t,i)=><button key={i} className={cn('wb-row wb-token',matches(t)&&'wb-matched')} onClick={()=>inspect(t)}>
            <span className="wb-num">{i+1}</span><code>{t.word}</code><span>{t.kind}</span><small title="行和列">{t.line}:{t.col}</small>
          </button>)}
        </TabsContent>
        <TabsContent value="tree">
          {!program?<Empty>编译成功后，可在这里展开语句和表达式。</Empty>:visible.map(i=>{
            const {node,depth,end}=tree[i],at=node.at
            return <div key={i} className={cn('wb-row wb-branch',matches(at)&&'wb-matched')} style={{paddingInlineStart:8+Math.min(10,depth)*13}}>
              {end>i?<button className="wb-expand" aria-expanded={!folded.has(i)} aria-label={(folded.has(i)?'展开':'收起')+nodeLabel(node)+'子树'} onClick={()=>fold(i)}><ChevronRight size={14}/></button>:<span className="wb-leaf"/>}
              <button className="wb-command" onClick={()=>inspect(at)} title={'第 '+(depth+1)+' 层 · 第 '+at.line+' 行'}>
                <code>{nodeLabel(node)}</code><small>{nodeInfo(node)}</small>
              </button>
            </div>
          })}
        </TabsContent>
        <TabsContent value="symbols">
          {!symbols.length?<Empty>这里还没有变量声明。</Empty>:<>
            <div className="wb-row wb-symbol wb-column"><span>名字</span><span>类型</span><span>层次</span><span>偏移</span><span>字节</span></div>
            {symbols.map((s,i)=><button key={i} className={cn('wb-row wb-symbol',matches(s.at)&&'wb-matched')} onClick={()=>inspect(s.at)}>
              <code>{s.key}</code><code>{typeName(s)}</code><span>{s.depth}</span><span>{s.offset}</span><span>{s.width}</span>
            </button>)}</>}
        </TabsContent>
      </>}
    </Tabs>
    <div className="wb-foot">{!stale&&<><span>{status}</span><span>{tab==='ir'?marked.size?marked.size+' 个断点':running?'执行中':'点序号设断点':tab==='symbols'?'偏移以字节计':'点击定位到源码'}</span></>}</div>
  </div>
}
