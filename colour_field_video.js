/* A silent live donor, decoded at its own range/rate on the colour clock. */
(() => {
  'use strict';
  const urls=new Map();
  async function compatibleSource(filename,progress,signal){
    const safari=typeof requiresSafariPreview!=='undefined'?requiresSafariPreview:((navigator.maxTouchPoints>1&&/Mac|iPad|iPhone/.test(navigator.platform+navigator.userAgent))||(/Safari/.test(navigator.userAgent)&&!/Chrome|Chromium|Edg|Android/.test(navigator.userAgent)));
    if(!safari)return '/video/'+encodeURIComponent(filename);
    if(urls.has(filename))return urls.get(filename);
    const deadline=Date.now()+210000;
    while(Date.now()<deadline){
      const response=await fetch('/api/preview/'+encodeURIComponent(filename),{signal});if(!response.ok)throw new Error('The donor video is unavailable.');
      const result=await response.json();if(result.error)throw new Error(result.error);
      if(result.ready){urls.set(filename,result.url);return result.url;}
      progress('Preparing iPad-compatible donor video…');
      await new Promise((resolve,reject)=>{const abort=()=>{clearTimeout(timer);reject(new DOMException('Cancelled','AbortError'));},timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},500);signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();});
    }
    throw new Error('Donor preparation timed out. Choose the donor again.');
  }
  class ColourFieldVideo {
    constructor(){
      this.video=document.createElement('video');this.video.muted=true;this.video.playsInline=true;this.video.preload='auto';
      this.generation=0;this.seekRun=0;this.pending=new Set();this.filename='';this.ready=false;this.message='';
      this.onHide=()=>this.release();window.addEventListener('pagehide',this.onHide);
      this.video.onerror=()=>{this.ready=false;this.message='Moving colour donor unavailable. Choose another donor video.';};
    }
    wait(event,generation){
      return new Promise(resolve=>{
        let finished=false;
        const finish=ok=>{if(finished)return;finished=true;clearTimeout(timer);clearInterval(poll);this.pending.delete(cancel);this.video.removeEventListener(event,done);this.video.removeEventListener('error',failed);resolve(ok&&generation===this.generation);};
        const done=()=>finish(true),failed=()=>finish(false),cancel=()=>finish(false);
        const timer=setTimeout(()=>{this.message='Moving colour donor took too long to load or seek.';finish(false);},10000);
        const poll=setInterval(()=>{if(generation!==this.generation)finish(false);else if(this.video.readyState>=2&&(event==='loadeddata'||!this.video.seeking))finish(true);},25);
        this.pending.add(cancel);this.video.addEventListener(event,done,{once:true});this.video.addEventListener('error',failed,{once:true});
      });
    }
    configure(source){
      this.source=source;
      if(source.filename===this.filename)return this.loading || Promise.resolve(this.ready);
      this.release();this.source=source;this.filename=source.filename;this.message='Loading moving colour donor…';
      const generation=this.generation;this.controller=new AbortController();
      this.loading=(async()=>{
        try{
          const url=await compatibleSource(source.filename,message=>{if(generation===this.generation)this.message=message;},this.controller.signal);
          if(generation!==this.generation)return false;
          const loaded=this.wait('loadeddata',generation);this.video.src=url;this.video.load();
          const ok=await loaded;if(generation!==this.generation)return false;
          this.ready=ok;if(ok)this.message='';return ok;
        }catch(error){if(generation===this.generation&&error.name!=='AbortError')this.message=error.message;return false;}
      })();
      return this.loading;
    }
    target(source,seconds){
      if(!this.ready||!Number.isFinite(this.video.duration))return null;
      if(source.range.start>=this.video.duration-.01||source.range.end>this.video.duration+.05){this.message='Saved donor range is outside this video. Choose a valid donor In/Out range.';return null;}
      return Math.max(0,Math.min(this.video.duration-.001,ColourSettings.fieldTime(source,seconds)));
    }
    frame(source,seconds,playing=false){
      this.configure(source);const time=this.target(source,seconds);if(time===null)return null;
      if(this.video.seeking){this.message='Seeking moving colour donor…';return null;}
      const duration=source.range.end-source.range.start,elapsed=Math.max(0,seconds)*source.rate+source.offset;
      const play=!!playing&&(source.loop||elapsed<duration-.001);
      this.video.playbackRate=source.rate;
      this.video.loop=source.loop&&source.range.start<.001&&Math.abs(source.range.end-this.video.duration)<.05;
      const tolerance=play?.12:.025;
      if(Math.abs(this.video.currentTime-time)>tolerance){this.message='Seeking moving colour donor…';this.video.currentTime=time;return null;}
      if(play&&this.video.paused&&!this.playPending){this.playPending=true;this.video.play().catch(()=>{this.message='Donor playback could not start. Press Play again.';}).finally(()=>{this.playPending=false;});}
      else if(!play&&!this.video.paused)this.video.pause();
      if(!play||!this.video.paused)this.message='';
      return this.video;
    }
    async prepare(source,seconds){
      const loading=this.configure(source),run=++this.seekRun,generation=this.generation,loaded=await loading;
      if(!loaded||run!==this.seekRun)return false;
      this.video.pause();const time=this.target(source,seconds);if(time===null)return false;
      if(this.video.seeking||Math.abs(this.video.currentTime-time)>.001){
        const sought=this.wait('seeked',generation);this.video.currentTime=time;if(!await sought)return false;
      }
      return run===this.seekRun&&generation===this.generation&&this.ready;
    }
    release(){
      this.generation++;this.seekRun++;this.controller?.abort();for(const cancel of [...this.pending])cancel();
      this.video.pause();this.video.removeAttribute('src');this.video.load();this.filename='';this.ready=false;this.loading=null;this.playPending=false;this.message='';
    }
    dispose(){this.release();window.removeEventListener('pagehide',this.onHide);}
  }
  window.ColourFieldVideo=ColourFieldVideo;
})();
