/* Pure keyframe geometry shared by the editor and its regression checks. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.CutoutSettings=factory();})(typeof window==='undefined'?globalThis:window,()=>{
  const clone=v=>JSON.parse(JSON.stringify(v));
  const clamp=v=>Math.max(0,Math.min(1,v));
  function at(mask,seconds){
    let a=mask.keyframes[0];
    for(const b of mask.keyframes.slice(1)){
      if(seconds<b.at){const f=clamp((seconds-a.at)/(b.at-a.at));return {points:a.points.map(([x,y],i)=>[x+(b.points[i][0]-x)*f,y+(b.points[i][1]-y)*f]),opacity:a.opacity+(b.opacity-a.opacity)*f};}a=b;
    }return clone(a);
  }
  const snap=time=>Math.max(0,Math.round(time*30)/30);
  function put(mask,seconds,state){
    const result=clone(mask),time=snap(seconds),index=result.keyframes.findIndex(k=>Math.abs(k.at-time)<1/60);
    const frame={at:time,points:state.points.map(p=>p.map(clamp)),opacity:clamp(state.opacity)};
    if(index<0)result.keyframes.push(frame);else result.keyframes[index]=frame;
    result.keyframes.sort((a,b)=>a.at-b.at);return result;
  }
  function defaults(type='rectangle'){
    return {type,feather:0,keyframes:[{at:0,opacity:1,points:type==='polygon'?[[.4,.1],[.6,.1],[.75,.45],[.6,.9],[.4,.9],[.25,.45]]:[[.25,.1],[.75,.9]]}]};
  }
  function path(ctx,type,points,w,h){
    ctx.beginPath();
    if(type==='polygon'){points.forEach(([x,y],i)=>ctx[i?'lineTo':'moveTo'](x*w,y*h));ctx.closePath();}
    else{const [[ax,ay],[bx,by]]=points,x=Math.min(ax,bx)*w,y=Math.min(ay,by)*h,width=Math.abs(ax-bx)*w,height=Math.abs(ay-by)*h;
      if(type==='ellipse')ctx.ellipse(x+width/2,y+height/2,width/2,height/2,0,0,Math.PI*2);else ctx.rect(x,y,width,height);}
  }
  return {at,put,defaults,snap,path,clone,clamp};
});
