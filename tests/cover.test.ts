import {test} from 'node:test'
import assert from 'node:assert/strict'
import {highest,fold,spine,camera,geometry} from '../src/cover/curve'

test('封面折叠的每个顶点都对应文法中的前进或转向',()=>{
  let sentence='FX'
  for(let n=0;n<=highest;n++){
    const {points,length}=fold(n)
    assert.equal(points.length,2**n+1)
    assert.ok(Math.abs(length-Math.SQRT1_2**n)<1e-10)
    let heading=-n*Math.PI/4,x=0,y=0,i=0
    for(const ch of sentence){
      if(ch==='+')heading+=Math.PI/2
      if(ch==='−')heading-=Math.PI/2
      if(ch!=='F')continue
      x+=length*Math.cos(heading);y+=length*Math.sin(heading)
      const target=points[++i]
      assert.ok(Math.hypot(x-target[0],y-target[1])<1e-8,'order '+n+' segment '+i)
    }
    assert.equal(i,2**n)
    assert.deepEqual(points.at(-1),[1,0])
    sentence=sentence.replace(/[XY]/g,c=>c==='X'?'X+YF+':'−FX−Y')
  }
})
test('不同阶数之间的过渡保持旧顶点和等长线段',()=>{
  for(let n=0;n<highest;n++){
    const {points:initial}=fold(n)
    for(const t of [.01,.25,.5,.75,.99,1]){
      const {points,length}=fold(n+t)
      initial.forEach((v,i)=>assert.deepEqual(points[i*2],v))
      for(let k=1;k<points.length;k++)assert.ok(Math.abs(Math.hypot(points[k][0]-points[k-1][0],points[k][1]-points[k-1][1])-length)<1e-9)
    }
  }
})
test('旋转与投影保持模型在视口内，圆角、表面法线与面索引有效',()=>{
  for(const n of [0,.5,1,1.5,4,5.7,6,7,8,9.2,10]){
    const strip=spine(n)
    const {verts,faces}=geometry(strip)
    assert.ok(verts.every(x=>Number.isFinite(x)))
    assert.ok(faces.length%3===0&&faces.every(n=>n<verts.length/7))
    for(let i=0;i<verts.length;i+=7)assert.ok(Math.abs(Math.hypot(verts[i+3],verts[i+4],verts[i+5])-1)<1e-5)
    for(const angle of [-1.5,-.21,0,.52,1.7,Math.PI])for(const tilt of [-1.15,.51,1.15]){
      const w=380,h=280
      const view=camera(strip,angle,tilt,w,h)
      for(let i=0;i<verts.length;i+=7*19){
        const [x,y]=view.project(verts[i],verts[i+1],verts[i+2])
        assert.ok(x>=0&&x<=w&&y>=0&&y<=h,'order '+n+' at '+angle+' '+tilt)
      }
    }
  }
})
