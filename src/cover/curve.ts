export type Point=[number,number]
export type SpinePoint=[number,number,number,number]
export const highest=10

// Split each segment at its midpoint and move the new hinges in alternating
// normal directions. Old corners keep their turn. Fractional orders animate
// just the newest hinges, so adjacent orders share every other vertex.
export function fold(order:number){
  const level=Math.min(highest,Math.max(0,order))
  let points:Point[]=[[0,0],[1,0]],length=1
  for(let depth=0;depth<level;depth++){
    const amount=Math.min(1,level-depth)
    const next:Point[]=[points[0]]
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i]
      const t=i%2?amount:-amount
      next.push([(a[0]+b[0]+(b[1]-a[1])*t)*.5,(a[1]+b[1]-(b[0]-a[0])*t)*.5],b)
    }
    length*=.5*Math.hypot(1,amount)
    points=next
  }
  return {points,length}
}

// True circular fillets keep the metal strip tangent at every join.
export function spine(order:number){
  const {points,length}=fold(order)
  const rows:SpinePoint[]=[]
  const precision=order<=7?10:order<=9?7:5
  const radius=length*.478
  const section=Math.min(.44,length)
  let u=(points[1][0]-points[0][0])/length,v=(points[1][1]-points[0][1])/length
  rows.push([0,0,u,v])
  for(let i=1;i<points.length-1;i++){
    const [x,y]=points[i],[x1,y1]=points[i+1]
    const a=(x1-x)/length,b=(y1-y)/length
    const angle=Math.atan2(u*b-v*a,u*a+v*b)
    const side=Math.sign(angle),gap=radius*Math.tan(Math.abs(angle)*.5)
    const ox=x-gap*u-side*radius*v,oy=y-gap*v+side*radius*u
    const steps=Math.max(1,Math.ceil(precision*Math.abs(angle)*2/Math.PI-1e-6))
    for(let j=0;j<=steps;j++){
      const co=Math.cos(angle*j/steps),si=Math.sin(angle*j/steps)
      const tx=u*co-v*si,ty=u*si+v*co
      rows.push([ox+side*radius*ty,oy-side*radius*tx,tx,ty])
    }
    u=a;v=b
  }
  rows.push([1,0,u,v])
  return {rows,half:section*.162,height:section*.078,points}
}
export type Strip=ReturnType<typeof spine>

// Sweep a rounded rectangle around the path. Normals follow both the turn
// and the bevel. The start and end faces are closed independently.
export function geometry({rows,half,height}:Strip){
  const r=height*.31,profile:number[][]=[]
  for(let corner=0;corner<4;corner++){
    const x=(corner===0||corner===3?1:-1)*(half-r),z=(corner<2?1:-1)*(height-r)
    for(let step=0;step<=3;step++){
      const theta=(corner+step/3)*Math.PI/2
      const a=Math.cos(theta),b=Math.sin(theta)
      profile.push([x+a*r,z+b*r,a,b])
    }
  }
  const m=profile.length,n=rows.length
  const verts=new Float32Array((n+2)*m*7)
  const faces=new Uint32Array(((n-1)*m*2+(m-2)*2)*3)
  let it=0,idx=0
  for(let j=0;j<n+2;j++){
    const cap=j>=n,sign=j===n?-1:1
    const i=cap?(j===n?0:n-1):j
    const [x,y,u,v]=rows[i]
    for(let k=0;k<m;k++){
      const [s,z,nx,nz]=profile[k]
      verts[it++]=x-v*s;verts[it++]=y+u*s;verts[it++]=z
      verts[it++]=cap?u*sign:-v*nx;verts[it++]=cap?v*sign:u*nx
      verts[it++]=cap?0:nz;verts[it++]=i/(n-1)
      const a=j*m+k,b=j*m+(k+1)%m
      if(cap){
        if(k>0&&k<m-1){faces[idx++]=j*m;faces[idx++]=a;faces[idx++]=b}
      }else if(j){
        faces[idx++]=a-m;faces[idx++]=a;faces[idx++]=b
        faces[idx++]=b;faces[idx++]=b-m;faces[idx++]=a-m
      }
    }
  }
  return {verts,faces}
}
export function camera(strip:Strip,angle:number,tilt:number,w:number,h:number){
  const co=Math.cos(angle),si=Math.sin(angle),up=Math.cos(tilt),front=Math.sin(tilt)
  let l=Infinity,r=-Infinity,t=-Infinity,b=Infinity
  for(const [x,y] of strip.rows){
    const px=co*x-si*y,py=up*(si*x+co*y)
    l=Math.min(l,px);r=Math.max(r,px);t=Math.max(t,py);b=Math.min(b,py)
  }
  const pad=strip.half*2.4+strip.height
  const cx=(r+l)*.5,cy=(t+b)*.5
  const unit=Math.min(w*.925/(r-l+pad),h*.91/(t-b+pad))
  const project=(x:number,y:number,z=0):Point=>[
    (co*x-si*y-cx)*unit+w*.5,h*.485-(up*(si*x+co*y)+front*z-cy)*unit
  ]
  return {unit,co,si,up,front,cx,cy,w,h,project}
}
export type Camera=ReturnType<typeof camera>
