import test from 'node:test'
import assert from 'node:assert/strict'
import {glyph} from '../src/assets/vga'
import {introDemos} from '../src/lab/intro'
import {defaults} from '../src/lab/model'
import {drawPanel,formatInput,instruction,names,panelState,type Readout} from '../src/visuals/engine/flip'

const demo=introDemos['1.1']
const modes=['编译器','解释器','混合实现']
const factors=Array.from({length:8},(_,i)=>2+i)
const layouts=[false,true]

// Read back the lit discs, independent of the compositor's spacing and centering.
// Each column is an eight-bit vertical mask. A missing edge or merged character
// produces an unknown signature even when the accessible text is still correct.
function signature(ch:string) {
  const columns=Array.from({length:8},(_,x)=>
    glyph(ch).reduce((bits,row,y)=>bits|(((row>>x)&1)<<y),0))
  while(columns[0]===0)columns.shift()
  while(columns.at(-1)===0)columns.pop()
  return columns.join(',')
}
const alphabet=Array.from({length:94},(_,i)=>String.fromCharCode(33+i)).concat('×','→')
const letters=new Map(alphabet.map(ch=>[signature(ch),ch]))
function read(panel:Readout,tree=false) {
  const {cols,rows,pixels}=panel
  const center=Math.floor(rows/2)
  const first=pixels.findIndex(c=>c>0&&c!==5)
  const tops=tree?[1,rows-8]:first<(center-3)*cols?[center-8,center+2]:[center-3]
  const colors:number[]=[]
  const lines=tops.map(top=>{
    const columns:number[]=[]
    let text='',ink=0
    for(let x=0;x<=cols;x++){
      let mask=0
      if(x<cols)for(let y=0;y<8;y++){
        const color=pixels[(top+y)*cols+x]
        if(!color||color===5)continue // tree edges and VM column divider
        if(ink&&ink!==color)assert.fail('同一字形出现多种墨色 '+panel.alt)
        ink=color
        mask|=1<<y
      }
      if(mask)columns.push(mask)
      else if(columns.length){
        text+=letters.get(columns.join(','))??'�'
        colors.push(ink)
        columns.length=0
        ink=0
      }
    }
    return text
  })
  return {lines,text:lines.join(''),colors}
}

test('VGA 点阵的可打印字符、乘号和右箭头都具有可区分的 8×8 字形',()=>{
  assert.equal(signature(' '),'')
  assert.equal(letters.size,alphabet.length)
  for(const ch of alphabet){
    assert.equal(glyph(ch).length,8,ch)
    assert.ok(glyph(ch).every(v=>Number.isInteger(v)&&v>=0&&v<=255),ch)
    assert.notEqual(signature(ch),'',ch)
  }
  // With bit zero on the left the arrowhead must point right.
  assert.ok(glyph('→')[2]>glyph('→')[1])
  assert.notEqual(signature('×'),signature('*'))
})

test('三种方式的步骤、可跳转位置和面板尺寸与 1.1 的控制项一致',()=>{
  assert.deepEqual(defaults(demo),{mode:'编译器',factor:'3',n:'4'})
  const controls=demo.controls!
  assert.deepEqual(controls.find(c=>c.key==='mode')?.values,modes)
  assert.deepEqual(controls.filter(c=>c.kind==='number').map(c=>[c.key,c.min,c.max]),
    [['factor',2,9],['n',-99,99]])
  for(const [mode,name] of modes.entries()){
    const frames=demo.build({mode:name,n:'4'})
    assert.equal(frames.length,[5,4,4][mode])
    assert.equal(names[mode].length,frames.length)
    for(const [index,{fig}] of frames.entries()){
      assert.ok(fig.kind==='machine')
      assert.equal(fig.mode,mode)
      assert.equal(fig.output,12)
      assert.equal(fig.highlight,[[0,1,2,2,3],[0,1,1,3],[0,1,2,3]][mode][index])
      assert.deepEqual(fig.links?.map(j=>{
        const linked=frames[j].fig
        assert.ok(linked.kind==='machine')
        return linked.highlight
      }),[0,1,mode===1?3:2])
      for(const compact of layouts){
        const state=panelState(mode,index,3,4,compact)
        assert.deepEqual([state.cols,state.rows],compact?[79,25]:[99,21])
        assert.equal(state.pixels.length,state.cols*state.rows)
        assert.ok(state.pixels.every(c=>c<=5)&&state.pixels.some(Boolean))
        assert.ok(state.alt&&state.legend&&state.register)
      }
    }
  }
})

test('紧凑版和宽版的链接示意保留 read、右箭头和 print 的完整字形',()=>{
  for(const compact of layouts){
    const linked=panelState(0,3,3,4,compact)
    assert.equal(read(linked).text,'read→print',linked.cols+' 列面板左右边缘不可裁字')
    assert.equal(linked.alt,'read → 6B C0 03 → print')
  }
})

test('源程序、语法树、指令和字节码只依赖乘数，不随运行时输入变化',()=>{
  for(const k of factors)for(const compact of layouts){
    for(const [mode,index] of [[0,0],[0,1],[0,2],[0,3],[1,0],[2,0],[2,1]]){
      const state=panelState(mode,index,k,-99,compact)
      assert.deepEqual(state,panelState(mode,index,k,99,compact))
      if(!index){
        const source=read(state)
        assert.equal(source.text,'print('+k+'*n)')
        assert.equal(source.colors[6],2)
        assert.equal(source.colors[8],3)
      }else if(mode===0&&index===1){
        assert.deepEqual(read(state,true).lines,['*',k+'n'])
        assert.ok(state.pixels.includes(5))
      }else if(mode===2){
        assert.deepEqual(read(state).lines,['LOADnMUL','PUSH'+k+'OUT'])
        assert.equal(state.alt,'LOAD n, PUSH '+k+', MUL, OUT')
      }
    }
  }
})

test('解码 6B /r ib，两个寄存器字段均为 EAX，立即数及其字节高亮对应乘数',()=>{
  for(const k of factors){
    const hex=instruction(k)
    assert.match(hex,/^[0-9A-F]{2} [0-9A-F]{2} [0-9A-F]{2}$/)
    const code=Buffer.from(hex.replaceAll(' ',''),'hex')
    assert.equal(code[0],0x6b)
    assert.equal(code[1]>>6,3)
    assert.equal((code[1]>>3)&7,0)
    assert.equal(code[1]&7,0)
    assert.equal(code.readInt8(2),k)
    for(const compact of layouts)for(const part of [0,1,2,3]){
      const state=panelState(0,2,k,-99,compact,part)
      const rendered=read(state)
      assert.equal(rendered.text,hex.replaceAll(' ',''))
      assert.equal(state.alt,hex)
      assert.equal(state.legend.replace(/\s+/g,' '),'imul eax, eax, '+k)
      assert.deepEqual(rendered.colors.slice(0,4),part===1?[3,3,1,1]:part===2?[1,1,3,3]:[1,1,1,1])
      assert.deepEqual(rendered.colors.slice(-2),[2,2])
    }
  }
})

test('合法整数的前导零、小数及指数写法不应改变讲解中的机器码',()=>{
  for(const factor of ['03','3.0','3e0']){
    const frames=demo.build({mode:'编译器',factor,n:'4'})
    const displayed=panelState(0,2,Number(factor),4,false).alt
    for(const i of [2,4])assert.equal(frames[i].text.match(/6B C0 [\w.]+/)?.[0],displayed,factor)
  }
})

test('全部乘数与输入组合的乘积、符号、解释器绑定和虚拟机出栈都能从面板读回',()=>{
  for(const k of factors){
    const hex=instruction(k)
    const immediate=Buffer.from(hex.replaceAll(' ',''),'hex').readInt8(2)
    for(let n=-99;n<=99;n++){
      const expected=Math.imul(n,immediate)
      const operand=n<0?'('+n+')':String(n)
      assert.equal(formatInput(n),operand)
      for(const [mode,name] of modes.entries()){
        const frames=demo.build({mode:name,factor:String(k),n:String(n)})
        const last=frames.at(-1)!
        assert.ok(last.fig.kind==='machine')
        assert.equal(last.fig.output,expected)
        assert.equal(last.text.match(/输出\s*(-?\d+)/)?.[1],String(expected))
        if(mode===0)assert.ok(frames[2].text.includes(hex)&&last.text.includes(hex))
        for(const compact of layouts){
          const output=panelState(mode,frames.length-1,k,n,compact)
          assert.equal(output.alt,k+' × '+operand+' = '+expected)
          assert.equal(read(output).text,k+'×'+operand+'='+expected)
          assert.equal(output.register,'stdout')
          if(mode===0){
            assert.ok(output.legend.includes(hex))
          }else if(mode===1){
            assert.equal(output.legend,'print('+expected+')')
            assert.equal(read(panelState(1,1,k,n,compact)).text,'n='+n)
            assert.equal(read(panelState(1,2,k,n,compact)).text,k+'×'+operand)
          }else if(mode===2){
            assert.equal(output.legend.match(/OUT\s*·\s*(-?\d+)/)?.[1],String(expected))
            const stack=panelState(2,2,k,n,compact)
            assert.equal(read(stack).text,'['+n+','+k+']→['+expected+']')
          }
        }
      }
    }
  }
})

// A canvas recorder reads the sprite chosen for each disc back from drawImage.
// One CSS cell is 6px, so at 2x a flat disc occupies a 12px square.
function recorder({cols,rows}:Readout) {
  const pixels=new Uint8Array(cols*rows).fill(255)
  const heights=new Float64Array(cols*rows)
  const dirty=new Set<number>()
  const callbacks=new Map<number,FrameRequestCallback>()
  let now=0,sequence=0
  const ctx={
    clearRect(){},
    drawImage(_sprite:unknown,sx:number,_sy:number,sw:number,_sh:number,x:number,y:number,w:number,h:number){
      const col=Math.floor((x+w/2)/12),row=Math.floor((y+h/2)/12)
      if(col<0||col>=cols||row<0||row>=rows||!(h>0&&h<=12))assert.fail('翻片越界')
      const index=row*cols+col
      pixels[index]=sx/sw
      heights[index]=h
      dirty.add(index)
    }
  }
  const node={
    width:cols*12,height:rows*12,getContext:()=>ctx,
    getBoundingClientRect:()=>({width:cols*6,height:rows*6})
  } as unknown as HTMLCanvasElement
  function advance(ms:number){
    now+=ms
    const next=[...callbacks.values()]
    callbacks.clear()
    for(const tick of next)tick(now)
  }
  function paint(state:Readout,before?:Readout,options:Partial<Parameters<typeof drawPanel>[3]>={}){
    return drawPanel(node,state,before,{day:false,reduced:false,reverse:false,quick:false,speed:1,...options})
  }
  return {node,pixels,heights,dirty,callbacks,advance,paint,now:()=>now,
    request:(tick:FrameRequestCallback)=>{callbacks.set(++sequence,tick);return sequence}}
}

function withPanel(state:Readout,run:(board:ReturnType<typeof recorder>)=>void){
  const board=recorder(state)
  const undo:(()=>void)[]=[]
  const replace=(target:object,key:string,value:unknown)=>{
    const old=Object.getOwnPropertyDescriptor(target,key)
    Object.defineProperty(target,key,{value,configurable:true})
    undo.push(()=>old?Object.defineProperty(target,key,old):Reflect.deleteProperty(target,key))
  }
  const sprite={
    save(){},restore(){},translate(){},scale(){},beginPath(){},arc(){},fill(){},
    createLinearGradient:()=>({addColorStop(){}})
  }
  try{
    replace(globalThis,'window',{devicePixelRatio:2})
    replace(globalThis,'document',{createElement:()=>({getContext:()=>sprite})})
    replace(globalThis,'requestAnimationFrame',board.request)
    replace(globalThis,'cancelAnimationFrame',(id:number)=>board.callbacks.delete(id))
    replace(performance,'now',board.now)
    run(board)
  }finally{
    for(const restore of undo.reverse())restore()
  }
}

test('第一次点亮、逐页前进、跳回首页和逆序翻页均逐点收敛到该页',()=>{
  for(const compact of layouts)for(const [mode,steps] of names.entries()){
    const pages=steps.map((_,i)=>panelState(mode,i,9,-99,compact))
    const indices=pages.map((_,i)=>i)
    withPanel(pages[0],({paint,pixels,heights,advance,callbacks})=>{
      let previous:Readout|undefined
      for(const i of [...indices,0,...indices.slice().reverse()]){
        const next=pages[i]
        paint(next,previous,{reverse:previous!==undefined&&pages.indexOf(previous)>i})
        assert.deepEqual(pixels,previous?.pixels??new Uint8Array(pixels.length))
        assert.equal(callbacks.size,1)
        advance(1150)
        assert.equal(callbacks.size,0)
        assert.deepEqual(pixels,next.pixels,steps[i])
        assert.ok(heights.every(h=>h===12))
        previous=next
      }
    })
  }
})

test('翻片先收窄，在侧面换色后展开，逆向播放从右侧起动且时长跟随倍速',()=>{
  const source=panelState(0,0,3,4,false)
  const far=source.cols-1
  source.pixels.fill(0)
  const target={...source,pixels:source.pixels.slice()}
  target.pixels[0]=2
  target.pixels[far]=3
  for(const speed of [.5,1,3])for(const reverse of [false,true]){
    withPanel(source,({paint,pixels,dirty,heights,advance,callbacks})=>{
      const first=reverse?far:0,last=reverse?0:far
      paint(target,source,{speed,reverse})
      dirty.clear()
      advance(120/speed)
      assert.equal(pixels[first],0)
      assert.ok(heights[first]<12)
      const folding=heights[first]
      advance(25/speed)
      assert.ok(heights[first]<folding)
      advance(75/speed)
      assert.equal(pixels[first],target.pixels[first])
      assert.ok(heights[first]>folding)
      assert.equal(pixels[last],0)
      assert.deepEqual([...dirty],[first])
      advance(600/speed)
      assert.deepEqual(pixels,target.pixels)
      assert.deepEqual([...dirty],[first,last])
      assert.equal(callbacks.size,0)
    })
  }
})

test('拖动乘数只翻转变化的点，取消旧翻页后不再修改画面',()=>{
  const a=panelState(0,2,2,4,true),b=panelState(0,2,9,4,true)
  withPanel(a,({paint,pixels,dirty,advance,callbacks})=>{
    const cancel=paint(b,a)
    assert.ok(cancel)
    advance(400)
    assert.equal(callbacks.size,1)
    cancel()
    const snapshot=pixels.slice()
    advance(1000)
    assert.equal(callbacks.size,0)
    assert.deepEqual(pixels,snapshot)
    paint(b,a,{quick:true})
    dirty.clear()
    advance(225)
    assert.equal(callbacks.size,0)
    assert.deepEqual(pixels,b.pixels)
    const changed=new Set([...a.pixels.keys()].filter(j=>a.pixels[j]!==b.pixels[j]))
    assert.deepEqual(dirty,changed)
  })
})

test('减少动态效果、已在同一页、尺寸变化及画布不可见时均不留动画任务',()=>{
  const a=panelState(2,2,9,-99,true),b=panelState(2,3,9,-99,true)
  withPanel(a,({node,paint,pixels,dirty,callbacks})=>{
    paint(a,undefined,{reduced:true})
    assert.deepEqual(pixels,a.pixels)
    assert.equal(callbacks.size,0)
    paint(a,a,{day:true})
    assert.equal(callbacks.size,0)
    node.width=1
    paint(b,a)
    assert.deepEqual(pixels,b.pixels)
    assert.equal(callbacks.size,0)
    node.getBoundingClientRect=()=>({width:0,height:0} as DOMRect)
    dirty.clear()
    paint(a,b)
    assert.equal(dirty.size,0)
    assert.equal(callbacks.size,0)
  })
})
