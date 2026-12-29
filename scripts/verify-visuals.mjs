// Exercise the same registry, import.meta.glob mapping and optional controls as the app.
import {createServer} from 'vite'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {strict as assert} from 'node:assert'
import {fileURLToPath} from 'node:url'

const root=fileURLToPath(new URL('../',import.meta.url))
const vite=await createServer({root,appType:'custom',logLevel:'error',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,watch:null,ws:false}})
try{
  const [{Stage},{sections},{registry,defaults},{inquiries}]=await Promise.all(
    ['/src/visuals/Stage.tsx','/src/course/index.ts','/src/lab/index.ts','/src/course/inquiry.ts'].map(path=>vite.ssrLoadModule(path)))
  const noop=()=>{}
  const use=new Map()
  const signals=new Map([
    ['3.6',/stroke-dashoffset=/],
    ['5.1',/class="trn-flight"/],
    ['7.3',/class="dgx-(?:trace|arrival)/],
    ['8.2',/<g aria-hidden="true"[^>]*opacity="0"/]
  ])
  const animated=new Set()
  function render(props,where){
    const html=renderToStaticMarkup(createElement(Stage,props))
    assert.ok(html.length>25,'Blank stage in '+where)
    assert.doesNotMatch(html,/\b(?:undefined|null)px|(?:width|height|left|right|top|bottom|cx|cy|d|x|y|r|points|viewBox)[=:]"?[^";<>]{0,160}(?:Infinity|NaN)/,'Invalid dimension in '+where)
    const ids=[...html.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1])
    assert.equal(new Set(ids).size,ids.length,'Duplicate element IDs in '+where)
    const pulse=signals.get(props.id)
    if(pulse&&pulse.test(html)){
      assert.ok(!props.reduced,'Motion remains in a reduced-motion frame '+where)
      animated.add(props.id)
    }
    return html
  }
  let visits=0,steps=0,alternate=0,seeks=0
  for(const {id} of sections){
    const d=registry[id],q=inquiries[id]
    assert.ok(q, 'Missing challenge for '+id)
    const scenarios=[{},...(d.presets??[]).map(e=>e.params),q.params]
    for(const [pos,input] of scenarios.entries()){
      const values={...defaults(d),...input},frames=d.build(values)
      assert.ok(frames.length>0,'Empty frame list '+id)
      const locked=pos===scenarios.length-1
      visits++
      for(const [index,frame] of frames.entries()){
        const where=[id,pos,index].join(' / ')
        const props={id,index,frames,fig:frame.fig,values,previous:Math.max(0,index-1),playing:index>0,
          reduced:locked,speed:locked?2:1,jump:noop,pause:noop,change:noop,tune:locked?undefined:noop}
        const html=render(props,where)
        if(!pos&&!index&&id==='7.3'){
          const calls=html.split('class="dgx-zoom"')[0].matchAll(/<button [^>]*class="dgx-term[^>]*>(\w+)<\/button>/g)
          assert.deepEqual([...calls].map(m=>m[1]),['P','Q','S','R'],'The call chain must have one target per procedure')
        }
        if(!pos&&!index&&id==='8.2'){
          const program=[...html.matchAll(/<code class="rg-asm">(.*?)<\/code>/g)].map(m=>m[1]).join('')
          const operands=program.matchAll(/<button [^>]*data-place="([^"]+)"[^>]*aria-pressed="false"/g)
          assert.deepEqual([...operands].map(m=>m[1]),['R0','a'],'Only the current instruction should offer operand inspection')
        }
        if(!pos&&frames.length>1&&(index===0||index===frames.length-1||signals.has(id))){
          // A seek can cross several visual subtypes. Revisit it both at slow
          // speed and with all motion reduced, using the same destination.
          const previous=index===0?frames.length-1:index===frames.length-1?0:index+1
          for(const reduced of [false,true]){
            render({...props,playing:false,previous,reduced,speed:reduced?2:.5},where+' from '+previous)
            seeks++
          }
        }
        const key=html.match(/class="([^" ]+)/)?.[1]??'unknown'
        if(!use.has(key))use.set(key,new Set())
        use.get(key).add(id)
        if(locked)alternate++
        steps++
      }
    }
  }
  console.log(sections.length+' lessons / '+visits+' scenarios / '+steps+' rendered frames ('+alternate+' with input disabled).')
  assert.deepEqual(animated,new Set(signals.keys()),'Expected animated transitions were never exercised')
  console.log(seeks+' additional seeks with normal and reduced motion across default scenarios.')
  console.log([...use].map(([key,ids])=>key+' '+ids.size).join(' · '))
  for(const view of ['unknown','scene'])assert.equal(use.has(view),false,'A registered exercise fell back to the generic stage.')
}finally{await vite.close()}
