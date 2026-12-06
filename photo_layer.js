/* Photos owns its playback clock and composition, independently of video/VFX. */
(() => {
  'use strict';
  const clamp=(v,f,min,max)=>typeof v==='number'&&Number.isFinite(v)?Math.max(min,Math.min(max,v)):f;
  function normalise(value={}){
    const v=value&&typeof value==='object'?value:{},s=v.settings&&typeof v.settings==='object'?v.settings:{};
    const settings={...s,photoSource:VfxEngine.normalisePhoto(s.photoSource),photoScene:VfxEngine.normalisePhotoScene(s.photoScene),
      kind:s.kind==='text'?'text':'logo',backdrop:'black'};
    const clock=v.clock||s.animationClock||{};
    return {enabled:v.enabled===true&&(!!settings.photoSource.url||settings.photoScene.enabled),
      mode:v.mode==='overlay'?'overlay':'standalone',opacity:clamp(v.opacity,1,0,1),settings,
      clock:{time:clamp(clock.time,0,0,86400),startedAt:clamp(clock.startedAt,Date.now(),0,1e15),playing:clock.playing===true}};
  }
  class PhotoLayer{
    constructor(canvas=document.createElement('canvas')){
      this.canvas=canvas;this.state=normalise();this.source=document.createElement('canvas');this.source.width=16;this.source.height=9;
      this.source.getContext('2d').fillRect(0,0,16,9);
    }
    configure(value){
      this.state=normalise(value);
      if(this.state.enabled){
        this.engine ||= new VfxEngine(this.canvas,{alpha:true});
        this.engine.setLogo3d({...this.state.settings,animationClock:this.state.clock});
      }
    }
    snapshot(){return {...this.state,clock:{time:VfxEngine.animationSeconds({animationClock:this.state.clock}),startedAt:Date.now(),playing:this.state.clock.playing}};}
    status(){return !this.state.enabled?'Photos stopped.':this.engine?.photoSceneStatus()||this.engine?.photoError||
      (!this.state.settings.photoScene.enabled&&!this.engine?.photoImage?'Loading photo selection…':'');}
    render(width,height){
      if(!this.state.enabled||!this.engine)return null;
      width=Math.max(2,Math.round(width));height=Math.max(2,Math.round(height));
      this.engine.logo3d.animationClock=this.state.clock;
      this.engine.render(this.source,{enabled:true,scene:6,baseEnabled:false,logoEnabled:true,intensity:1,feedback:0,
        transparentBackground:this.state.mode==='overlay'},{width,height,fitObject:true});
      return this.canvas;
    }
    draw(target,ctx=target.getContext('2d')){
      if(!this.state.enabled)return;
      if(this.state.mode==='standalone'){ctx.fillStyle='#000';ctx.fillRect(0,0,target.width,target.height);}
      const frame=this.render(target.width,target.height);
      if(frame){ctx.save();ctx.globalAlpha=this.state.mode==='overlay'?this.state.opacity:1;ctx.drawImage(frame,0,0,target.width,target.height);ctx.restore();}
    }
    dispose(){this.engine?.dispose();}
  }
  PhotoLayer.normalise=normalise;window.PhotoLayer=PhotoLayer;
})();
