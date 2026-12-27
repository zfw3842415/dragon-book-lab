import {camera,geometry,spine,type Camera,type Strip} from './curve'

const vertex='#version 300 es\n'+
'layout(location=0) in vec3 p;\n'+
'layout(location=1) in vec3 n;\n'+
'layout(location=2) in float s;\n'+
'uniform vec4 rot;\n'+
'uniform vec4 box;\n'+
'out vec3 norm;\n'+
'out vec3 pos;\n'+
'out float along;\n'+
'vec3 view(vec3 a){\n'+
'  vec2 d=mat2(rot.x,rot.y,-rot.y,rot.x)*a.xy;\n'+
'  return vec3(d.x,d.y*rot.z+a.z*rot.w,a.z*rot.z-d.y*rot.w);\n'+
'}\n'+
'void main(){\n'+
'  vec3 q=view(p); q.xy-=box.xy;\n'+
'  pos=vec3(q.xy*box.zw,q.z);\n'+
'  gl_Position=vec4(pos.x,pos.y+0.03,-pos.z*0.36,1.0);\n'+
'  norm=view(n); along=s;\n'+
'}'
const fragment='#version 300 es\n'+
'precision highp float;\n'+
'in vec3 norm;\n'+
'in vec3 pos;\n'+
'in float along;\n'+
'out vec4 color;\n'+
'void main(){\n'+
'  vec3 n=normalize(norm);\n'+
'  vec3 v=normalize(vec3(-pos.xy*.135,1.));\n'+
'  vec3 r=reflect(-v,n);\n'+
'  float ndv=max(0.,dot(n,v));\n'+
'  float sky=.5+.5*dot(n,normalize(vec3(-.32,.63,.88)));\n'+
'  float e=clamp(.41+.43*pos.y-.20*pos.x+.12*sin(6.28318*along),0.,1.);\n'+
'  vec3 blue=mix(vec3(.028,.12,.49),vec3(.018,.38,.95),smoothstep(0.,.5,e));\n'+
'  blue=mix(blue,vec3(.27,.74,1.),smoothstep(.44,1.,e));\n'+
'  vec3 base=blue*(.23+.80*pow(sky,2.8));\n'+
'  float edge=pow(1.-ndv,4.);\n'+
'  float softbox=pow(max(0.,dot(r,normalize(vec3(-.58,.75,.45)))),9.);\n'+
'  float line=pow(max(0.,1.-abs(dot(r,vec3(.86,.07,.25))-.32)),35.);\n'+
'  float fill=pow(max(0.,dot(r,normalize(vec3(.82,-.1,.61)))),19.);\n'+
'  vec3 highlight=vec3(.8,.92,1.)*(edge*.55+softbox*.64+fill*.44+line*.28);\n'+
'  color=vec4(base+highlight,1.);\n'+
'}'

function metal(canvas:HTMLCanvasElement){
  const gl=canvas.getContext('webgl2',{antialias:true,alpha:true,depth:true,preserveDrawingBuffer:false,powerPreference:'low-power'})
  if(!gl)return
  function shader(type:number,source:string){
    const sh=gl!.createShader(type)!
    gl!.shaderSource(sh,source);gl!.compileShader(sh)
    if(!gl!.getShaderParameter(sh,gl!.COMPILE_STATUS))throw Error('Shader compilation failed')
    return sh
  }
  const prog=gl.createProgram()!
  gl.attachShader(prog,shader(gl.VERTEX_SHADER,vertex))
  gl.attachShader(prog,shader(gl.FRAGMENT_SHADER,fragment))
  gl.linkProgram(prog)
  if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw Error('GL program failed')
  const buffer=gl.createBuffer(),index=gl.createBuffer()
  const rot=gl.getUniformLocation(prog,'rot'),box=gl.getUniformLocation(prog,'box')
  gl.enable(gl.DEPTH_TEST)
  gl.useProgram(prog)
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,index)
  for(let a=0;a<3;a++){
    gl.enableVertexAttribArray(a)
    gl.vertexAttribPointer(a,a===2?1:3,gl.FLOAT,false,28,a*12)
  }
  let last:Strip|undefined,size=0
  return (strip:Strip,c:Camera)=>{
    if(gl.isContextLost())throw Error('WebGL context unavailable')
    if(last!==strip){
      const {verts,faces}=geometry(strip)
      gl.bufferData(gl.ARRAY_BUFFER,verts,gl.DYNAMIC_DRAW)
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,faces,gl.DYNAMIC_DRAW)
      last=strip;size=faces.length
    }
    gl.viewport(0,0,canvas.width,canvas.height)
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
    gl.uniform4f(rot,c.co,c.si,c.up,c.front)
    gl.uniform4f(box,c.cx,c.cy,c.unit*2/c.w,c.unit*2/c.h)
    gl.drawElements(gl.TRIANGLES,size,gl.UNSIGNED_INT,0)
  }
}

function track(strip:Strip,c:Camera,height:number){
  const path=new Path2D()
  const {project}=c
  path.moveTo(...project(0,0,height))
  for(const [x,y] of strip.rows)path.lineTo(...project(x,y,height))
  return path
}

function paintShadow(ctx:CanvasRenderingContext2D,strip:Strip,c:Camera,dark:boolean){
  const path=track(strip,c,-strip.height)
  ctx.save()
  ctx.lineWidth=c.unit*strip.half*2
  ctx.lineJoin='round'
  ctx.strokeStyle=dark?'#0008':'#071d51a8'
  const d=c.unit*strip.height
  ctx.filter='blur('+Math.max(1.2,d*.83)+'px)'
  ctx.translate(d*.23,d*.5)
  ctx.stroke(path)
  ctx.translate(d*.51,d*.9)
  ctx.filter='blur('+Math.max(3,d*1.87)+'px)'
  ctx.globalAlpha=.54;ctx.stroke(path)
  ctx.restore()
}

// The canvas version uses the same rounded path and projected extrusion.
function satin(ctx:CanvasRenderingContext2D,strip:Strip,c:Camera){
  const w=c.unit*strip.half*2
  const path=track(strip,c,strip.height)
  ctx.save()
  ctx.lineJoin='round'
  const extrude=c.unit*strip.height*2*c.front
  ctx.lineWidth=w
  for(let i=Math.ceil(extrude);i>0;i--){
    ctx.save();ctx.translate(0,i)
    ctx.strokeStyle=i>extrude*.8?'#072865':'#0a469a'
    ctx.stroke(path);ctx.restore()
  }
  const gradient=ctx.createLinearGradient(c.w*.2,0,c.w*.66,c.h)
  gradient.addColorStop(0,'#8ed3ff');gradient.addColorStop(.25,'#349bff')
  gradient.addColorStop(.57,'#0061e4');gradient.addColorStop(1,'#06266c')
  ctx.strokeStyle='#a9d8ff'
  ctx.stroke(path)
  ctx.lineWidth=Math.max(1,w-1.3)
  ctx.strokeStyle=gradient
  ctx.stroke(path)
  ctx.restore()
}

export function renderer(base:HTMLCanvasElement,model:HTMLCanvasElement){
  const ctx=base.getContext('2d')!
  let draw:ReturnType<typeof metal>,last:Strip|undefined,prev=-1
  try{draw=metal(model)}catch{draw=undefined}
  model.hidden=!draw
  model.addEventListener('webglcontextlost',e=>{e.preventDefault();draw=undefined;model.hidden=true;base.dispatchEvent(new Event('repaint'))})
  model.addEventListener('webglcontextrestored',()=>{try{draw=metal(model)}catch{draw=undefined};model.hidden=!draw;base.dispatchEvent(new Event('repaint'))})
  return (order:number,angle:number,tilt:number,dark:boolean)=>{
    const ratio=Math.max(1.75,Math.min(2.25,devicePixelRatio))
    const w=base.clientWidth,h=base.clientHeight
    if(w===0||h===0)return
    for(const canvas of [base,model]){
      const wide=Math.round(w*ratio),high=Math.round(h*ratio)
      if(canvas.width!==wide||canvas.height!==high){canvas.width=wide;canvas.height=high}
    }
    if(!last||order!==prev){last=spine(order);prev=order}
    const c=camera(last,angle,tilt,w,h)
    ctx.setTransform(ratio,0,0,ratio,0,0)
    ctx.clearRect(0,0,w,h)
    paintShadow(ctx,last,c,dark)
    if(draw){
      try{draw(last,c);return}catch{draw=undefined;model.hidden=true}
    }
    satin(ctx,last,c)
  }
}
