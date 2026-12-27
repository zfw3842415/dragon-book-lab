import {glyph} from '../../assets/vga'
export type Ink=0|1|2|3|4|5
export type Segment=[string,Ink?]
export const names=[
  ['源程序','语法树','机器指令','链接与加载','输出'],
  ['源程序','绑定变量','求值','输出'],
  ['源程序','字节码','虚拟机栈','输出'],
]
export type Readout={pixels:Uint8Array;cols:number;rows:number;alt:string;legend:string;register:string}
export const formatInput=(n:number)=>n<0?'('+n+')':String(n)
export function instruction(f:number){
  return [0x6b,0xc0,f].map(x=>x.toString(16).padStart(2,'0').toUpperCase()).join(' ')
}
export function panelState(mode:number,index:number,k:number,n:number,compact:boolean,part=0):Readout{
  const cols=compact?79:99, rows=compact?25:21,mid=(cols-1)/2
  const pixels=new Uint8Array(cols*rows)
  function set(x:number,y:number,c:Ink){
    if(x>=0&&x<cols&&y>=0&&y<rows)pixels[y*cols+x]=c
  }
  const string=(content:Segment[],cx:number,cy:number,spacing=1)=>{
    const letters=content.flatMap(([piece,color=1])=>[...piece].map(ch=>{
      const map=glyph(ch)
      let first=8,last=-1
      for(const row of map)for(let col=0;col<8;col++)if((row>>col)&1){first=Math.min(col,first);last=Math.max(col,last)}
      const width=last<0?4:last-first+1
      return {map,first,width,color}
    }))
    const w=letters.reduce((n,l)=>n+l.width+spacing,0)-spacing
    let start=Math.floor(cx-(w-1)/2)
    for(const {map,first,width,color} of letters){
      if(first!==8)map.forEach((mask,y)=>{
        for(let x=0;x<width;x++)if((mask>>(x+first))&1)set(start+x,cy-3+y,color)
      })
      start+=width+spacing
    }
  }
  const center=Math.floor(rows/2)
  const label=(words:Segment[],gap=1)=>string(words,mid,center,gap)
  const m=String(k),v=String(n),p=String(k*n),variable=formatInput(n)
  let alt='',legend='',register=''
  const final=index===names[mode].length-1
  if(!index){
    alt='print('+m+'*n)'
    label([['print('],[m,2],['*'],['n',3],[')']],compact?1:2)
    legend='n = read()';register='main.src'
  }else if(final){
    alt=m+' × '+variable+' = '+p
    const left:Segment[]=[[m,2],['×'],[variable,3]]
    const right:Segment[]=[['='],[p,1]]
    if(compact&&alt.length>12){string(left,mid,center-5);string(right,mid,center+5)}
    else label([...left,...right],alt.length>12||compact?1:2)
    legend=mode===0?'EAX  '+v+' → '+p+'   ·   '+instruction(k):mode===1?'print('+p+')':'OUT   ·   '+p
    register='stdout'
  }else if(mode===0){
    if(index===1){
      alt='乘法语法树，左操作数 '+k+'，右操作数 n'
      string([['*']],mid,4)
      const wide=compact?17:21
      const low=rows-11
      for(let x=-wide;x<=wide;x++)set(mid+x,low,5)
      for(let y=8;y<low;y++)set(mid,y,5)
      for(const sign of [-1,1]){set(mid+sign*wide,low+1,5);set(mid+sign*wide,low+2,5)}
      string([[m,2]],mid-wide,rows-5);string([['n',3]],mid+wide,rows-5)
      legend='int × int   →   int';register='AST'
    }else if(index===2){
      alt=instruction(k)
      label([['6B',part===1?3:1],[' '],['C0',part===2?3:1],[' '],['0'+m,2]],compact?1:2)
      legend='imul  eax, eax, '+m;register='x86 · 32 bit'
    }else{
      alt='read → '+instruction(k)+' → print'
      // A schematic of linked call sites, not an address or a real encoding of both calls.
      string([['read',3],[compact?'→':' → '],['print']],mid,center,compact?1:2)
      legend='call read   ·   imul   ·   call print';register='main.o'
    }
  }else if(mode===1){
    if(index===1){
      label([['n',3],[' = '],[v,3]],2)
      alt='n = '+v;legend='read()   →   '+v;register='env'
    }else{
      label([[m,2],['×'],[variable,3]],2)
      alt=m+' × '+variable;legend='eval('+m+' * n)';register='eval'
    }
  }else if(index===1){
    string([['LOAD '],['n',3]],mid-18,center-5)
    string([['PUSH '],[m,2]],mid-18,center+5)
    string([['MUL']],mid+24,center-5)
    string([['OUT']],mid+24,center+5)
    for(let y=2;y<rows-2;y+=2)set(mid+7,y,5)
    alt='LOAD n, PUSH '+m+', MUL, OUT'
    legend='LOAD n   ·   PUSH '+m+'   ·   MUL   ·   OUT';register='bytecode'
  }else{
    alt='['+v+', '+k+'] → ['+p+']'
    const expr:Segment[]=[['['],[v,3],[','],[m,2],[']']]
    if(compact&&alt.length>12){
      string(expr,mid,center-5)
      string([['→'],['['+p+']']],mid,center+5)
    }else label([...expr,['→'],['['+p+']']],1)
    legend='MUL   ·   '+v+' × '+m;register='VM stack'
  }
  return {pixels,cols,rows,alt,legend,register}
}

// A flip disc turns through 180°. Its visible face changes at the midpoint.
// Draw from a small sprite sheet on each frame so the work scales with changed discs only.
const palettes=[
  ['#202327','#f1f2ee','#ffa14a','#72caf9','#a1f2b6','#7a8088'],
  ['#d1d4d8','#191d24','#a84909','#0065b3','#008667','#9097a0']
]
function plate(cell:number,day:boolean){
  const canvas=document.createElement('canvas')
  const size=Math.min(48,Math.max(14,Math.ceil(cell)))
  canvas.width=size*6;canvas.height=size
  const c=canvas.getContext('2d')!
  const palette=palettes[day?1:0]
  for(let i=0;i<palette.length;i++){
    c.save();c.translate((i+.5)*size,size*.5);c.scale(size/20,size/20)
    const r=8.05
    if(i!==0){c.fillStyle=day?'#0003':'#0009';c.beginPath();c.arc(0,.82,r+.28,0,Math.PI*2);c.fill()}
    c.fillStyle=palette[i];c.beginPath();c.arc(0,0,r,0,Math.PI*2);c.fill()
    const shade=c.createLinearGradient(-1,-8,2,8)
    shade.addColorStop(0,day?'#ffffff49':i?'#ffffff4d':'#ffffff0b')
    shade.addColorStop(.2,'#ffffff00');shade.addColorStop(.8,'#00000000')
    shade.addColorStop(1,day?'#00000014':i?'#00000042':'#00000020')
    c.fillStyle=shade;c.fill()
    c.restore()
  }
  return {canvas,size}
}
export function drawPanel(node:HTMLCanvasElement,state:Readout,before:Readout|undefined,opts:{day:boolean;speed:number;reduced:boolean;reverse:boolean;quick:boolean}){
  const {cols,rows,pixels}=state,rect=node.getBoundingClientRect()
  if(!rect.width||!rect.height)return
  const scale=Math.max(1.5,Math.min(3,window.devicePixelRatio||1))
  const w=Math.round(rect.width*scale),h=Math.round(rect.height*scale)
  const ctx=node.getContext('2d',{alpha:true})!
  const dim=w!==node.width||h!==node.height
  if(dim){node.width=w;node.height=h}
  const stepX=w/cols,stepY=h/rows,d=Math.min(stepX,stepY)
  const {canvas,size}=plate(d,opts.day)
  const changes:number[]=[]
  const old=before?.cols===cols?before.pixels:null
  function dot(index:number,tint:number,turn=1){
    const x=index%cols,y=Math.floor(index/cols)
    const x0=Math.round(x*stepX),y0=Math.round(y*stepY)
    const dw=Math.round((x+1)*stepX)-x0,dh=Math.round((y+1)*stepY)-y0
    ctx.clearRect(x0,y0,dw,dh)
    const width=Math.min(dw,d),height=Math.min(dh,d)*Math.max(.075,turn)
    ctx.drawImage(canvas,tint*size,0,size,size,x0+(dw-width)/2,y0+(dh-height)/2,width,height)
  }
  const instant=opts.reduced||Boolean(dim&&before)
  for(let j=0;j<pixels.length;j++){
    const prev=old?.[j]??0
    if(instant||pixels[j]===prev)dot(j,pixels[j])
    else{changes.push(j);dot(j,prev)}
  }
  if(!changes.length)return
  let id=0,stamp=performance.now()
  const wave=(opts.quick?55:before?455:690)/opts.speed
  const flip=(opts.quick?142:285)/opts.speed
  function tick(now:number){
    const dt=now-stamp
    for(const j of changes){
      const x=j%cols,y=Math.floor(j/cols)
      const phase=(opts.reverse?cols-1-x:x)/cols
      const delay=(phase*.85+y/rows*.10+(j*47%19)/380)*wave
      const u=Math.max(0,Math.min(1,(dt-delay)/flip))
      if(!u)continue
      const angle=Math.PI*u*u*(3-2*u)
      dot(j,u<.5?(old?.[j]??0):pixels[j],Math.abs(Math.cos(angle)))
    }
    if(dt<wave+flip+10)id=requestAnimationFrame(tick)
  }
  id=requestAnimationFrame(tick)
  return ()=>cancelAnimationFrame(id)
}
