/* Photos playback and mixing controls, shared by single photos and scenes. */
(() => {
  'use strict';
  function mount({getEditor,getSettings}){
    const root=document.getElementById('photoPlaybackControls');
    root.innerHTML=`<div class="photo-playback-row"><strong>Photos playback</strong><button id="photosPlayAlone" class="primary">Play on its own</button><button id="photosMixVideo">Mix over video</button><button id="photosPause" disabled>Pause Photos</button><button id="photosRestart" disabled>Restart</button><button id="photosStop" disabled>Stop Photos</button><label>Mix opacity <output id="photosOpacityValue">100%</output><input id="photosOpacity" type="range" min="0" max="1" step="0.01" value="1"></label></div>
      <p id="photosPlaybackStatus" class="hint" role="status">Photos has its own playback. Video and VFX keep their own controls.</p>
      <div id="photosLivePanel" hidden><canvas id="photosLiveCanvas" width="1280" height="720" aria-label="Photos playback and video mix"></canvas><div class="photo-playback-row"><button id="photosFullscreen">Fullscreen Photos</button><label>Recording frame<select id="photosRecordAspect"><option value="landscape">16:9 · Landscape</option><option value="portrait">9:16 · Portrait</option><option value="square">1:1 · Square</option></select></label><label>Length · seconds<input id="photosRecordSeconds" type="number" min="0.1" max="600" step="0.1" value="10"></label><button id="photosRecord">Record Photos MP4</button><a id="photosRecording" hidden>Download recording</a></div></div>`;
    const $=id=>document.getElementById(id),canvas=$('photosLiveCanvas'),ctx=canvas.getContext('2d');
    const preview=new PhotoLayer();let local=PhotoLayer.normalise(),key='',last=0,closed=false,recording=false,recorder=null,recordTimer=null,recordResolve=null,wasLoading=false;
    const state=()=>getEditor()?.getPhotoLayerState()||local;
    function set(value){const target=getEditor();if(target)return target.setPhotoLayer(value);local=PhotoLayer.normalise(value);return local;}
    function status(message){$('photosPlaybackStatus').textContent=message;}
    async function play(mode='standalone'){
      const settings=await getSettings();
      const target=getEditor();
      if(mode==='overlay'&&(!target||!target.getPhotoVideoInfo?.().filename))throw new Error('Choose a video in Library or Prepare before mixing Photos over it.');
      set({enabled:true,mode,opacity:Number($('photosOpacity').value),settings,clock:{time:0,startedAt:Date.now(),playing:true}});
      status(mode==='overlay'?'Photos are mixing over the video. Video and VFX are unchanged.':'Photos are playing independently on black.');
      $('photosLivePanel').hidden=false;return settings;
    }
    function guarded(action){return async()=>{try{await action();}catch(error){status(error.message);}};}
    function transport(action){
      const s=PhotoLayer.normalise(state()),time=VfxEngine.animationSeconds({animationClock:s.clock});
      if(action==='stop')s.enabled=false;
      else s.clock={time:action==='restart'?0:time,startedAt:Date.now(),playing:action==='restart'?s.clock.playing:!s.clock.playing};
      set(s);
      status(action==='stop'?'Photos stopped.':s.clock.playing?'Photos playing.':'Photos paused.');
    }
    $('photosPlayAlone').onclick=guarded(()=>play('standalone'));
    $('photosMixVideo').onclick=guarded(()=>play('overlay'));
    $('photosPause').onclick=()=>transport('toggle');$('photosStop').onclick=()=>transport('stop');$('photosRestart').onclick=()=>transport('restart');
    $('photosOpacity').oninput=()=>{
      const s=state();$('photosOpacityValue').textContent=Math.round(Number($('photosOpacity').value)*100)+'%';
      if(s.enabled)set({...s,opacity:Number($('photosOpacity').value)});
    };
    $('photosFullscreen').onclick=guarded(async()=>{await canvas.requestFullscreen();});
    const dimensions=()=>({landscape:[1920,1080],portrait:[1080,1920],square:[1080,1080]})[$('photosRecordAspect').value];
    function draw(){
      const current=PhotoLayer.normalise(state());
      $('photosPause').disabled=$('photosRestart').disabled=$('photosStop').disabled=!current.enabled||recording;
      $('photosPause').textContent=current.clock.playing?'Pause Photos':'Play Photos';
      $('photosLivePanel').hidden=!current.enabled&&!recording;
      if(!current.enabled)return;
      if(document.activeElement!==$('photosOpacity'))$('photosOpacity').value=current.opacity;
      $('photosOpacityValue').textContent=Math.round(current.opacity*100)+'%';
      const config=JSON.stringify([current.settings,current.mode,current.opacity,current.enabled]);
      if(config!==key){preview.configure(current);key=config;}else preview.state.clock=current.clock;
      const dims=recording?dimensions():$('photosRecordAspect').value==='portrait'?[540,960]:$('photosRecordAspect').value==='square'?[800,800]:[1280,720];
      if(canvas.width!==dims[0]||canvas.height!==dims[1]){canvas.width=dims[0];canvas.height=dims[1];}
      ctx.fillStyle='#000';ctx.fillRect(0,0,canvas.width,canvas.height);
      if(current.mode==='overlay')getEditor()?.drawPhotoBackground(canvas);
      preview.draw(canvas,ctx);
      if(preview.status()){status(preview.status());wasLoading=true;}
      else if(wasLoading){status(current.clock.playing?(current.mode==='overlay'?'Photos are mixing over the video.':'Photos are playing independently on black.'):'Photos paused.');wasLoading=false;}
    }
    function tick(now){if(closed)return;requestAnimationFrame(tick);if(now-last<33&&!recording)return;last=now;try{draw();}catch(error){status(error.message);}}
    $('photosRecord').onclick=guarded(async()=>{
      if(recording)return;
      const seconds=Number($('photosRecordSeconds').value);
      if(!Number.isFinite(seconds)||seconds<.1||seconds>600)throw new Error('Choose a recording length from 0.1 to 600 seconds.');
      if(!state().enabled)await play('standalone');
      const current=PhotoLayer.normalise(state());current.clock={time:0,startedAt:Date.now(),playing:true};set(current);
      const deadline=Date.now()+15000;
      while(Date.now()<deadline){draw();if(!preview.status())break;await new Promise(resolve=>setTimeout(resolve,100));}
      if(preview.status())throw new Error(preview.status());
      recording=true;$('photosRecord').disabled=true;$('photosRecording').hidden=true;
      for(const id of ['photosPlayAlone','photosMixVideo','photosRecordAspect','photosRecordSeconds','photosOpacity'])$(id).disabled=true;
      let stream;
      try{
        const ready=PhotoLayer.normalise(state());ready.clock={time:0,startedAt:Date.now(),playing:true};set(ready);
        draw();stream=canvas.captureStream(30);const chunks=[];
        const mime=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(type=>MediaRecorder.isTypeSupported(type));
        if(!mime)throw new Error('This browser does not support video recording.');
        recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:8_000_000});
        const finished=new Promise((resolve,reject)=>{recordResolve=resolve;recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};recorder.onstop=resolve;recorder.onerror=reject;});
        recorder.start(200);status('Recording Photos…');
        recordTimer=setTimeout(()=>{if(recorder?.state==='recording')recorder.stop();},seconds*1000);
        await finished;stream.getTracks().forEach(track=>track.stop());
        if(closed)return;
        if(!chunks.length)throw new Error('No video frames were captured.');
        status('Converting Photos recording to MP4…');
        const profile={landscape:'photo_render_16x9',portrait:'photo_render_9x16',square:'photo_render_1x1'}[$('photosRecordAspect').value];
        const response=await fetch('/api/convert',{method:'POST',headers:{'Content-Type':mime,'X-Recording-Profile':profile,'X-Recording-Duration':String(seconds),'X-Loop-Transition':'none','X-Loop-Transition-Duration':'0'},body:new Blob(chunks,{type:mime})});
        const result=await response.json();if(!response.ok||!result.ok)throw new Error(result.error||'Recording conversion failed.');
        $('photosRecording').href='/video/'+encodeURIComponent(result.filename);$('photosRecording').download=result.filename;$('photosRecording').hidden=false;
        status('Saved '+result.filename+' to the video library.');
      }finally{
        stream?.getTracks().forEach(track=>track.stop());
        clearTimeout(recordTimer);recordResolve=null;recording=false;recorder=null;$('photosRecord').disabled=false;
        for(const id of ['photosPlayAlone','photosMixVideo','photosRecordAspect','photosRecordSeconds','photosOpacity'])$(id).disabled=false;
      }
    });
    window.addEventListener('pagehide',()=>{closed=true;clearTimeout(recordTimer);if(recorder?.state==='recording')recorder.stop();recordResolve?.();preview.dispose();});
    requestAnimationFrame(tick);
    const controls={play};window.PhotoControls=controls;return controls;
  }
  window.PhotoPlaybackControls={mount};
})();
