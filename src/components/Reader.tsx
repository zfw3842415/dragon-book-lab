import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from './ui/select'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {ShelfLink} from './CourseSwitcher'
import { BookOpen, ChevronLeft, ChevronRight, FileText, LoaderCircle, Minus, Plus, Upload } from 'lucide-react'
import {chapterNumber, chapters, pdfPage, sections} from '@/course'
import {Button} from './ui/button'
import {Pane,Tool} from './Common'
import {getDocument, PDFWorker, type PDFDocumentProxy, type RenderTask} from 'pdfjs-dist'
import workerText from 'pdfjs-dist/build/pdf.worker.min.mjs?raw'
import jbig2Data from 'pdfjs-dist/wasm/jbig2.wasm?url&inline'

const totalPages=648, lastPrinted=631, offset=pdfPage(1)-1

// The active document and any replacement belong to this tab, not a particular
// opening of the dialog. Only publish a new document after validating it.
type Source={pdf:PDFDocumentProxy|null; opening:boolean; error:string}
let source:Source={pdf:null,opening:false,error:''}
let generation=0, loading:ReturnType<typeof getDocument>|undefined
const listeners=new Set<()=>void>()
function subscribe(notify:()=>void){
  listeners.add(notify)
  return ()=>{listeners.delete(notify)}
}
function publish(next:Source){
  source=next
  listeners.forEach(notify=>notify())
}
const snapshot=()=>source
function clearFileError(){
  if(source.error)publish({...source,error:''})
}
async function release(item?:{destroy:()=>Promise<void>}|null){
  try{await item?.destroy()}catch{/* A superseded task may already be closed. */}
}

// Passing an explicit worker keeps PDF.js from tearing down the shared local
// port when an older loading task is cancelled or a document is replaced.
let worker:PDFWorker|undefined
function localWorker(){
  if(worker)return worker
  const url=URL.createObjectURL(new Blob([workerText],{type:'text/javascript'}))
  let port:Worker|undefined
  try{
    port=new Worker(url,{type:'module'})
    const revoke=()=>URL.revokeObjectURL(url)
    port.addEventListener('message',revoke,{once:true})
    const session=PDFWorker.create({port})
    port.addEventListener('error',()=>{
      revoke()
      if(worker!==session)return
      ++generation
      loading=undefined
      worker=undefined
      session.destroy()
      port?.terminate()
      publish({pdf:null,opening:false,error:'PDF 阅读器已停止，请重新选择原书。'})
    },{once:true})
    worker=session
    return session
  }catch(error){port?.terminate();URL.revokeObjectURL(url);throw error}
}
// This scan uses JBIG2 on every page. Resolve the decoder from the bundle,
// never from an external URL, including when the course runs under file://.
function bytesFromBase64(encoded:string){
  const decoded=atob(encoded),bytes=new Uint8Array(decoded.length)
  for(let i=0;i<decoded.length;i++)bytes[i]=decoded.charCodeAt(i)
  return bytes
}
class LocalAssets{
  async fetch({kind,filename}:{kind:string;filename:string}){
    if(kind==='wasmUrl'&&filename==='jbig2.wasm'&&jbig2Data.startsWith('data:')){
      return bytesFromBase64(jbig2Data.slice(jbig2Data.indexOf(',')+1))
    }
    throw new Error('没有可用的本地 PDF 解码器。')
  }
}
function localPdf(){
  const encoded=document.getElementById('local-book')?.textContent
  if(!encoded?.trim())return null
  return bytesFromBase64(encoded.trim())
}
class BookError extends Error{}
async function attach(file?:File){
  if(!file&&(source.pdf||source.opening))return
  const id=++generation, previous=source.pdf
  void release(loading)
  loading=undefined
  publish({pdf:previous,opening:true,error:''})
  try{
    if(file&&!file.name.toLowerCase().endsWith('.pdf'))throw new BookError('请选择 PDF 文件。')
    if(file&&file.size>1.2e8)throw new BookError('请选择不超过 120 MB 的 PDF 文件。')
    const bytes=file?new Uint8Array(await file.arrayBuffer()):localPdf()
    if(id!==generation)return
    if(!bytes){publish({pdf:previous,opening:false,error:''});return}
    loading=getDocument({data:bytes,worker:localWorker(),useWasm:true,useWorkerFetch:false,BinaryDataFactory:LocalAssets,stopAtErrors:true,enableXfa:false})
    const pdf=await loading.promise
    if(id!==generation)return
    if(pdf.numPages!==totalPages)throw new BookError('此书对应 648 页扫描版。请选择原先提供的第二版 PDF。')
    loading=undefined
    publish({pdf,opening:false,error:''})
    if(previous!==pdf)void release(previous)
  }catch(error){
    if(id!==generation)return
    void release(loading)
    loading=undefined
    publish({pdf:previous,opening:false,error:error instanceof BookError?error.message:'无法打开 PDF。请确认是未加密且完整的原书。'})
  }
}
export default function Reader({initial,close}:{initial:number;close:()=>void}){
  const {pdf,opening,error}=useSyncExternalStore(subscribe,snapshot,snapshot)
  const [p,setP]=useState(()=>Math.min(totalPages,Math.max(1,pdfPage(initial))))
  const [field,setField]=useState(String(initial))
  // A.2 and A.3 both begin on p. 612. Prefer the lesson that opened the
  // reader until the user explicitly chooses another section.
  const [choice,choose]=useState(()=>globalThis.location?.hash.match(/^#\/?learn\/([^/]+)/)?.[1]??'')
  const [zoom,scale]=useState(100)
  const [attempt,retry]=useState(0)
  const input=useRef<HTMLInputElement>(null),paper=useRef<HTMLCanvasElement>(null),viewer=useRef<HTMLDivElement>(null)
  const location=p-offset, body=location>0&&location<=lastPrinted
  const section=sections.find(s=>s.id===choice&&s.page===location)??sections.filter(s=>s.page<=location).at(-1)
  // A unique render request prevents even A → B → A from revealing a stale
  // bitmap before the current render succeeds.
  const request=useMemo(()=>({pdf,p,zoom,attempt}),[pdf,p,zoom,attempt])
  const [result,finish]=useState<{request:typeof request; failed:boolean}|null>(null)
  const done=result?.request===request
  const failed=done&&result.failed
  const waiting=opening||!!pdf&&!done
  const goto=(next:number,id?:string)=>{
    const n=Math.min(totalPages,Math.max(1,next))
    if(id)choose(id)
    if(n===p&&failed)retry(v=>v+1)
    setP(n);setField(n>offset&&n<totalPages?String(n-offset):'');clearFileError()
    if(viewer.current){viewer.current.scrollTop=0;viewer.current.scrollLeft=0}
  }
  useEffect(()=>{void attach()},[])
  useEffect(()=>{
    if(viewer.current){viewer.current.scrollTop=0;viewer.current.scrollLeft=0}
  },[pdf])
  useEffect(()=>{
    const {pdf,p,zoom}=request
    if(!pdf||!paper.current)return
    let stop=false,task:RenderTask|undefined
    const canvas=paper.current
    const render=async()=>{
      try{
        const page=await pdf.getPage(p)
        if(stop)return
        const base=page.getViewport({scale:1})
        const width=Math.min(2600,1520*Math.max(1,zoom/110))
        const viewport=page.getViewport({scale:Math.min(width/base.width,4800/base.height)})
        canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height)
        task=page.render({canvas,viewport})
        await task.promise
        if(!stop)finish({request,failed:false})
      }catch{
        if(!stop)finish({request,failed:true})
      }
    }
    void render()
    return ()=>{stop=true;task?.cancel()}
  },[request])
  return <Pane className="reader-pane" open title="原书对照" description="在本机浏览配套扫描版" close={close} hideHeading>
    <div className="reader-head">
      <ShelfLink/>
      <div><FileText size={19}/><strong>原书对照</strong>
        <span>{body?'印刷第 '+location+' 页':'书前及书后页'} · PDF {p} / {totalPages}</span>
      </div>
    </div>
    <input aria-label="选择本地 PDF" ref={input} type="file" hidden accept=".pdf,application/pdf" onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void attach(file)}}/>
    <div className="reader-body" ref={viewer}>
      {pdf?<div className="paper" aria-busy={waiting} style={{width:zoom+'%'}}>
        <canvas ref={paper} aria-hidden={waiting||failed} aria-label={'原书扫描页 '+p}/>
      </div>:
      <div className="import-pdf">
        {!waiting&&<><BookOpen size={42} strokeWidth={1.4}/><h2>打开本机的原书</h2><p>选择配套的 648 页《编译原理》第 2 版 PDF，即可定位到印刷第 {initial} 页。文件只在当前浏览器中读取，关闭页面后需要重新选择。</p>
          <Button onClick={()=>input.current?.click()}><Upload/>选择 PDF</Button>
        </>}
      </div>}
      {waiting&&<div className="reader-loading" role="status"><LoaderCircle className="spin" size={22}/>正在读取…
        {!pdf&&<Button type="button" variant="ghost" size="sm" onClick={()=>input.current?.click()}>另选 PDF</Button>}
      </div>}
    </div>
    {error?<div className="reader-issue" role="alert">
      <span>{error}{pdf&&' 当前仍使用之前的原书。'}</span>
      <Button type="button" size="sm" variant="ghost" onClick={clearFileError}>关闭提示</Button>
    </div>:failed&&!opening&&<div className="reader-issue" role="alert">
      <span>未能显示 PDF 第 {p} 页，请重试或重新选择原书。</span>
      <Button type="button" size="sm" variant="outline" onClick={()=>retry(v=>v+1)}>重试渲染</Button>
    </div>}
    {pdf&&<div className="reader-foot">
      <div className="select-wrap">
        <Select value={body ? section?.id ?? '' : p === totalPages ? 'end' : 'front'}
          onValueChange={id => {
            if (id === 'front') return goto(1, id)
            if (id === 'end') return goto(totalPages, id)
            const next = sections.find(item => item.id === id)
            if (next) goto(pdfPage(next.page), id)
          }}>
          <SelectTrigger className="choice" aria-label="跳转到小节">
            <SelectValue placeholder="跳转到小节"/>
          </SelectTrigger>
          <SelectContent className="section-options" aria-label="跳转到小节">
            <SelectItem value="front">封面与目录</SelectItem>
            {chapters.map(chapter => (
              <SelectGroup key={chapter.id}>
                <SelectLabel>{chapterNumber(chapter.id)}　{chapter.title}</SelectLabel>
                {chapter.sections.map(item => (
                  <SelectItem key={item.id} value={item.id}>{item.id}　{item.title}</SelectItem>
                ))}
              </SelectGroup>
            ))}
            <SelectItem value="end">书末</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div><Tool label="上一页" onClick={()=>goto(p-1)} disabled={p===1}><ChevronLeft/></Tool>
        <form onSubmit={e=>{e.preventDefault();if(Number.isInteger(+field)&&+field>0&&+field<=lastPrinted)goto(pdfPage(+field));else setField(body?String(location):'')}}>
          <input type="number" min={1} max={lastPrinted} aria-label="跳转到印刷页码" value={field} placeholder="页" onChange={e=>setField(e.target.value)} onBlur={()=>setField(body?String(location):'')}/>
        </form>
        <Tool label="下一页" onClick={()=>goto(p+1)} disabled={p===totalPages}><ChevronRight/></Tool>
      </div>
      <div><Tool label="缩小" disabled={zoom<=60} onClick={()=>scale(z=>Math.max(60,z-20))}><Minus/></Tool><button className="reader-zoom" onClick={()=>scale(100)}>{zoom}%</button><Tool label="放大" disabled={zoom>=240} onClick={()=>scale(z=>Math.min(240,z+20))}><Plus/></Tool>
      <Tool label="重新选择原书" onClick={()=>input.current?.click()}><Upload/></Tool></div>
    </div>}
  </Pane>
}
