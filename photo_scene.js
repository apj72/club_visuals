/* Deterministic 2D rigid-body motion for projected, rotating 3D photo objects. */
(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PhotoScene = api;
})(typeof window !== 'undefined' ? window : globalThis, () => {
  'use strict';
  const MAX_OBJECTS = 24, STEP = 1 / 120;
  const GEOMETRIES = Object.freeze({sphere:'Sphere',box:'Cube',torus:'Donut',cylinder:'Cylinder',capsule:'Capsule'});
  const RADII = {sphere:.5,box:Math.sqrt(3)/2,torus:.5,cylinder:Math.hypot(.32,.5),capsule:.5};
  const number = (v, fallback, min, max) => typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
  function photo(value = {}) {
    const v = value && typeof value === 'object' ? value : {};
    return {url: typeof v.url === 'string' && /^\/photo-asset\/[a-f0-9]{24}\/[a-f0-9]{24}\.jpg$/.test(v.url) ? v.url : '',
      name: typeof v.name === 'string' ? v.name.slice(0,100) : '', mode:v.mode === 'reflection' ? 'reflection' : 'surface',
      repeat:number(v.repeat,1,.25,8)};
  }
  function normalise(value = {}) {
    const v = value && typeof value === 'object' ? value : {}, used = new Set();
    const objects = (Array.isArray(v.objects) ? v.objects.slice(0,MAX_OBJECTS) : []).map((entry,i) => {
      const o = entry && typeof entry === 'object' ? entry : {};
      let id = typeof o.id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(o.id) ? o.id : 'object-'+i;
      while (used.has(id)) id += '_'; used.add(id);
      return {id, geometry:Object.hasOwn(GEOMETRIES,o.geometry) ? o.geometry : 'sphere', photoSource:photo(o.photoSource),
        size:number(o.size,.16,.04,.4), speed:number(o.speed,1,.1,3), spin:number(o.spin,24,-90,90),
        roughness:number(o.roughness,.18,.025,.65)};
    });
    return {enabled:v.enabled === true && objects.length > 0, speed:number(v.speed,1,.1,4),
      seed:Math.round(number(v.seed,1,1,2147483647)), collisions:v.collisions !== false, objects};
  }
  function rotation(x,y,z) {
    const rad=Math.PI/180,cx=Math.cos(x*rad),sx=Math.sin(x*rad),cy=Math.cos(y*rad),sy=Math.sin(y*rad),cz=Math.cos(z*rad),sz=Math.sin(z*rad);
    return [cz*cy,sz*cy,-sy,cz*sy*sx-sz*cx,sz*sy*sx+cz*cx,cy*sx,cz*sy*cx+sz*sx,sz*sy*cx-cz*sx,cy*cx];
  }
  function hull(points) {
    const sorted=points.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
    const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
    const lower=[],upper=[];
    for(const p of sorted){while(lower.length>1&&cross(lower.at(-2),lower.at(-1),p)<=1e-12)lower.pop();lower.push(p);}
    for(const p of [...sorted].reverse()){while(upper.length>1&&cross(upper.at(-2),upper.at(-1),p)<=1e-12)upper.pop();upper.push(p);}
    return [...lower.slice(0,-1),...upper.slice(0,-1)];
  }
  function shape(body,time) {
    const angle=time*body.spin, rotX=body.geometry!=='sphere'?18+angle*.31:0,rotY=angle+body.phase,rotZ=angle*.19;
    const matrix=rotation(rotX,rotY,rotZ), half=body.size/2;
    const points=[];
    if(body.geometry==='box')for(const x of [-half,half])for(const y of [-half,half])for(const z of [-half,half]){
      points.push([matrix[0]*x+matrix[3]*y+matrix[6]*z,matrix[1]*x+matrix[4]*y+matrix[7]*z]);
    }
    if(['torus','cylinder','capsule'].includes(body.geometry)){
      // Sample the support outline of the rotated solid. The ring's exterior
      // forms its collision envelope; rendering retains the open centre.
      for(let i=0;i<24;i++){
        const a=i*Math.PI/12,nx=Math.cos(a),ny=Math.sin(a);
        const n=[matrix[0]*nx+matrix[1]*ny,matrix[3]*nx+matrix[4]*ny,matrix[6]*nx+matrix[7]*ny];
        let p;
        if(body.geometry==='torus'){
          const length=Math.hypot(n[0],n[1]);
          p=[.16*n[0]+(length>1e-10 ? .34*n[0]/length:0),.16*n[1]+(length>1e-10 ? .34*n[1]/length:0),.16*n[2]];
        }else if(body.geometry==='cylinder'){
          const length=Math.hypot(n[0],n[2]);
          p=[length>1e-10 ? .32*n[0]/length:0,Math.sign(n[1])*.5,length>1e-10 ? .32*n[2]/length:0];
        }else p=[.25*n[0],.25*n[1]+Math.sign(n[1])*.25,.25*n[2]];
        points.push([(matrix[0]*p[0]+matrix[3]*p[1]+matrix[6]*p[2])*body.size,(matrix[1]*p[0]+matrix[4]*p[1]+matrix[7]*p[2])*body.size]);
      }
    }
    const polygon=points.length?hull(points):null;
    return {polygon,radius:body.size*(RADII[body.geometry]||.5),rotX,rotY,rotZ,
      bounds:polygon?[Math.min(...polygon.map(p=>p[0])),Math.min(...polygon.map(p=>p[1])),Math.max(...polygon.map(p=>p[0])),Math.max(...polygon.map(p=>p[1]))]:[-half,-half,half,half]};
  }
  function contact(a,b,sa,sb) {
    const dx=b.x-a.x,dy=b.y-a.y;
    if(dx*dx+dy*dy>(sa.radius+sb.radius)**2)return null;
    if(!sa.polygon&&!sb.polygon){
      const distance=Math.hypot(dx,dy),depth=sa.radius+sb.radius-distance;
      return depth>0?{nx:distance>1e-10?dx/distance:1,ny:distance>1e-10?dy/distance:0,depth}:null;
    }
    const axes=[];
    for(const s of [sa,sb])if(s.polygon)for(let i=0;i<s.polygon.length;i++){
      const p=s.polygon[i],q=s.polygon[(i+1)%s.polygon.length],length=Math.hypot(q[0]-p[0],q[1]-p[1]);
      if(length>1e-10)axes.push([-(q[1]-p[1])/length,(q[0]-p[0])/length]);
    }
    if(!sa.polygon||!sb.polygon){
      const circle=sa.polygon?b:a,poly=sa.polygon?a:b,s=sa.polygon?sa:sb;
      const nearest=s.polygon.reduce((best,p)=>{
        const d=(poly.x+p[0]-circle.x)**2+(poly.y+p[1]-circle.y)**2;
        return d<best.d?{p,d}:best;
      },{d:Infinity});
      const ax=poly.x+nearest.p[0]-circle.x,ay=poly.y+nearest.p[1]-circle.y,length=Math.hypot(ax,ay);
      if(length>1e-10)axes.push([ax/length,ay/length]);
    }
    let best={depth:Infinity,nx:1,ny:0};
    for(const [nx,ny] of axes){
      const project=(body,s)=>{
        const centre=body.x*nx+body.y*ny;
        if(!s.polygon)return [centre-s.radius,centre+s.radius];
        const p=s.polygon.map(v=>centre+v[0]*nx+v[1]*ny);return [Math.min(...p),Math.max(...p)];
      };
      const [amin,amax]=project(a,sa),[bmin,bmax]=project(b,sb),depth=Math.min(amax-bmin,bmax-amin);
      if(depth<=0)return null;
      if(depth<best.depth){const sign=dx*nx+dy*ny<0?-1:1;best={nx:nx*sign,ny:ny*sign,depth};}
    }
    return best;
  }
  function wall(body,s,aspect) {
    const [left,bottom,right,top]=s.bounds;
    if(body.x+left<0){body.x=-left;body.vx=Math.abs(body.vx);}
    if(body.x+right>aspect){body.x=aspect-right;body.vx=-Math.abs(body.vx);}
    if(body.y+bottom<0){body.y=-bottom;body.vy=Math.abs(body.vy);}
    if(body.y+top>1){body.y=1-top;body.vy=-Math.abs(body.vy);}
  }
  class Simulator {
    constructor(value,aspect=16/9){this.configure(value,aspect);}
    configure(value,aspect=16/9){
      const scene=normalise(value);aspect=number(aspect,16/9,.1,10);
      const key=JSON.stringify([scene,aspect]);if(key===this.key)return;
      this.key=key;this.scene=scene;this.aspect=aspect;this.steps=0;this.checkpoints=new Map();
      let seed=scene.seed>>>0;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
      const count=scene.objects.length;
      let cols=1,roomScore=0;
      for(let candidate=1;candidate<=Math.max(1,count);candidate++){
        const score=Math.min(aspect/candidate,1/Math.ceil(Math.max(1,count)/candidate));
        if(score>roomScore){cols=candidate;roomScore=score;}
      }
      const rows=Math.max(1,Math.ceil(count/cols));
      const room=Math.min(aspect/cols,1/rows)*.82;
      this.fit=Math.min(1,...scene.objects.map(o=>room/(o.size*RADII[o.geometry]*2)));
      this.bodies=scene.objects.map((o,i)=>{
        const direction=random()*Math.PI*2,velocity=.10*scene.speed*o.speed;
        const row=Math.floor(i/cols),inRow=Math.min(cols,count-row*cols),offset=(cols-inRow)/2;
        return {...o,size:o.size*this.fit,x:((i%cols)+offset+.5)*aspect/cols,y:(row+.5)/rows,
          vx:Math.cos(direction)*velocity,vy:Math.sin(direction)*velocity,phase:random()*360};
      });
      this.checkpoints.set(0,this.bodies.map(b=>({...b})));
    }
    step(){
      const time=(this.steps+1)*STEP,shapes=this.bodies.map(b=>shape(b,time));
      for(let i=0;i<this.bodies.length;i++){
        const b=this.bodies[i];b.x+=b.vx*STEP;b.y+=b.vy*STEP;wall(b,shapes[i],this.aspect);
      }
      if(this.scene.collisions)for(let pass=0;pass<6;pass++){
        let hit=false;
        for(let i=0;i<this.bodies.length;i++)for(let j=i+1;j<this.bodies.length;j++){
          const a=this.bodies[i],b=this.bodies[j],c=contact(a,b,shapes[i],shapes[j]);if(!c)continue;hit=true;
          const ia=1/(a.size*a.size),ib=1/(b.size*b.size),inverse=ia+ib;
          const correction=(c.depth+1e-8)/inverse;
          a.x-=c.nx*correction*ia;a.y-=c.ny*correction*ia;b.x+=c.nx*correction*ib;b.y+=c.ny*correction*ib;
          const relative=(b.vx-a.vx)*c.nx+(b.vy-a.vy)*c.ny;
          if(relative<0){const impulse=-2*relative/inverse;a.vx-=impulse*ia*c.nx;a.vy-=impulse*ia*c.ny;b.vx+=impulse*ib*c.nx;b.vy+=impulse*ib*c.ny;}
        }
        for(let i=0;i<this.bodies.length;i++)wall(this.bodies[i],shapes[i],this.aspect);
        if(!hit)break;
      }
      this.steps++;
      if(this.steps%600===0){
        this.checkpoints.set(this.steps,this.bodies.map(b=>({...b})));
        if(this.checkpoints.size>3000)this.checkpoints.delete([...this.checkpoints.keys()].find(k=>k!==0));
      }
    }
    sample(seconds){
      const target=Math.floor(number(seconds,0,0,86400)/STEP+1e-7);
      if(target<this.steps){
        const nearest=Math.max(...[...this.checkpoints.keys()].filter(k=>k<=target));
        this.bodies=this.checkpoints.get(nearest).map(b=>({...b}));this.steps=nearest;
      }
      while(this.steps<target)this.step();
      const time=this.steps*STEP;
      return this.bodies.map(b=>({...b,...shape(b,time),x:b.x/this.aspect,y:b.y}));
    }
  }
  return {normalise,Simulator,contact,shape,MAX_OBJECTS,STEP,GEOMETRIES};
});
