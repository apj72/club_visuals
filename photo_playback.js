/* Host-side Photos layer. This never changes the video's VFX configuration. */
(() => {
  'use strict';
  const stage=document.getElementById('videoStage'),wrap=document.getElementById('videoWrap');
  if(!stage||!wrap)return;
  const canvas=document.createElement('canvas');canvas.id='photoLayerCanvas';canvas.hidden=true;
  canvas.setAttribute('aria-label','Photos playback');canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;z-index:25;pointer-events:none';
  stage.append(canvas);
  const style=document.createElement('style');style.textContent='#photoLayerCanvas[hidden]{display:none!important}.photo-only .caption-overlay{display:none!important}';document.head.append(style);
  const layer=new PhotoLayer(canvas);let raf=0;
  function draw(){
    if(!layer.state.enabled){raf=0;return;}
    const width=stage.clientWidth||canvas.width||1280,height=stage.clientHeight||canvas.height||720;
    layer.render(width,height);raf=requestAnimationFrame(draw);
  }
  function set(value,{publish=true}={}){
    layer.configure({...layer.state,...value});canvas.hidden=!layer.state.enabled;
    canvas.style.opacity=layer.state.mode==='overlay'?layer.state.opacity:1;
    wrap.classList.toggle('photo-only',layer.state.enabled&&layer.state.mode==='standalone');
    if(layer.state.enabled){
      document.getElementById('playerSection')?.classList.add('visible');
      if(typeof sizeOutputPreviewFrame==='function')sizeOutputPreviewFrame();
      if(!raf)raf=requestAnimationFrame(draw);
    }
    if(publish&&typeof broadcastState==='function')broadcastState({type:'photoLayer',settings:layer.snapshot()});
    window.dispatchEvent(new CustomEvent('club-photo-playback',{detail:layer.snapshot()}));
    return layer.snapshot();
  }
  function control(action){
    const state=layer.snapshot();
    if(action==='stop')state.enabled=false;
    else state.clock={time:action==='restart'?0:state.clock.time,startedAt:Date.now(),
      playing:action==='play'?true:action==='pause'?false:action==='restart'?state.clock.playing:!state.clock.playing};
    return set(state);
  }
  window.PhotoPlayback={layer,get enabled(){return layer.state.enabled;},draw:(target,ctx)=>layer.draw(target,ctx)};
  window.setPhotoLayer=set;window.getPhotoLayerState=()=>layer.snapshot();window.controlPhotoLayer=control;
  window.drawPhotoBackground=target=>{
    if(typeof drawCompositeFrame==='function')drawCompositeFrame(target,target.getContext('2d'),true,true,true,false);
    else{const ctx=target.getContext('2d');ctx.fillStyle='#000';ctx.fillRect(0,0,target.width,target.height);const video=document.getElementById('video');if(video.readyState>=2)ctx.drawImage(video,0,0,target.width,target.height);}
  };
  window.getPhotoVideoInfo=()=>({filename:typeof currentFilename==='string'?currentFilename:document.getElementById('video')?.getAttribute('src')||'',playing:!document.getElementById('video')?.paused});
  if(window.pendingPhotoLayer){set(window.pendingPhotoLayer,{publish:false});delete window.pendingPhotoLayer;}
  window.addEventListener('pagehide',()=>{cancelAnimationFrame(raf);layer.dispose();});
})();
