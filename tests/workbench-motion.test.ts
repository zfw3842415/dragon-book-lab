import assert from 'node:assert/strict'
import {test} from 'node:test'
import {fileURLToPath} from 'node:url'
import {createServer} from 'vite'

test('编译工作台在弹窗、失去可见性和卸载时都不越过当前指令',async t=>{
  const vite=await createServer({
    root:fileURLToPath(new URL('../',import.meta.url)),configFile:false,appType:'custom',
    resolve:{alias:{'@':fileURLToPath(new URL('../src',import.meta.url))}},
    optimizeDeps:{noDiscovery:true},server:{middlewareMode:true,hmr:false,watch:null,ws:false}
  })
  t.after(()=>vite.close())
  const {scheduleInstruction}=await vite.ssrLoadModule('/src/components/Workbench.tsx') as typeof import('../src/components/Workbench')
  t.mock.timers.enable({apis:['setTimeout']})
  for(const mode of ['focus','late','hidden','unmount','play']){
    const actions:string[]=[]
    let dialog=false
    const page=Object.assign(new EventTarget(),{hidden:false,querySelector:(s:string)=>s==='[role="dialog"]'&&dialog})
    const stop=scheduleInstruction(720,()=>actions.push('next'),()=>actions.push('pause'),page)
    t.mock.timers.tick(719)
    assert.deepEqual(actions,[])
    if(mode==='focus'||mode==='late')dialog=true
    if(mode==='focus'){page.dispatchEvent(new Event('focusin'));dialog=false}
    if(mode==='hidden'){page.hidden=true;page.dispatchEvent(new Event('visibilitychange'));page.hidden=false}
    if(mode==='unmount')stop?.()
    t.mock.timers.tick(1000)
    dialog=true
    page.dispatchEvent(new Event('focusin'))
    assert.deepEqual(actions,mode==='play'?['next']:mode==='unmount'?[]:['pause'],mode)
  }
})
