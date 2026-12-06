/* Private palette editing. Output changes only through the existing Send actions. */
(() => {
  'use strict';
  if(isMacEngine)return;
  const C=ColourSettings, $=id=>document.getElementById(id);
  const el=(tag,className,text)=>{const n=document.createElement(tag);if(className)n.className=className;if(text)n.textContent=text;return n;};
  const button=(text,hint,fn)=>{const b=el('button','',text);b.type='button';b.title=hint;b.addEventListener('click',fn);return b;};
  const field=(text,input,hint)=>{const l=el('label','colour-field');l.append(el('span','',text),input);input.title=hint;return l;};
  const input=(type,value,min,max,step)=>{const n=document.createElement('input');n.type=type;if(value!==undefined)n.value=value;if(min!==undefined)n.min=min;if(max!==undefined)n.max=max;if(step!==undefined)n.step=step;return n;};
  let saved={revision:0,palettes:[]};const editors=new Set();
  async function loadSaved() {
    const response=await fetch('/api/colour-palettes');if(!response.ok)throw new Error('Could not load saved colour palettes.');
    saved=await response.json();for(const editor of editors)editor.refreshPresets();
  }
  class History {
    constructor(){this.past=[];this.future=[];this.key='';this.time=0;}
    record(value,key='') {
      const now=performance.now();
      if(!key||key!==this.key||now-this.time>700)this.past.push(C.clone(value));
      if(this.past.length>80)this.past.shift();this.future=[];this.key=key;this.time=now;
    }
    undo(value){if(!this.past.length)return null;this.future.push(C.clone(value));this.key='';return this.past.pop();}
    redo(value){if(!this.future.length)return null;this.past.push(C.clone(value));this.key='';return this.future.pop();}
  }
  class ColourEditor {
    constructor(parent,prefix,onChange) {
      this.prefix=prefix;this.onChange=onChange;this.value=C.normalise();this.donorRun=0;this.analysisRun=0;this.analyzing=false;editors.add(this);
      const root=this.root=el('div','colour-editor');parent.append(root);
      this.enabled=input('checkbox');this.enabled.id=prefix+'Enabled';
      const enabled=field('Use colour palette',this.enabled,'Turn colour mapping on or off without losing your palette.');enabled.classList.add('colour-check');root.append(enabled);
      this.enabled.addEventListener('change',()=>this.edit(g=>g.enabled=this.enabled.checked));
      this.select=el('select');this.select.id=prefix+'Preset';
      root.append(field('Colour palette',this.select,'Choose any colour family, a metal tone, a neutral palette, or a custom colour.'));
      this.select.addEventListener('change',()=>{
        const id=this.select.value;let grade;
        if(id==='any')grade=C.custom(this.base.value);
        else if(id.startsWith('saved:')){const p=saved.palettes.find(p=>p.id===id.slice(6));if(!p)return;grade={...C.normalise(),enabled:true,palette:C.palette(p),source:{kind:'custom'}};}
        else grade=C.preset(id);
        this.commit({...grade,strength:this.value.strength,gamma:this.value.gamma,blackPoint:this.value.blackPoint,whitePoint:this.value.whitePoint,protectBlack:this.value.protectBlack});
      });
      this.base=input('color','#8040e8');this.base.id=prefix+'Base';
      this.baseRow=field('Base colour',this.base,'Pick any RGB colour to build a ramp of matching shades and highlights.');root.append(this.baseRow);
      this.base.addEventListener('input',()=>{const g=C.custom(this.base.value);this.commit({...this.value,enabled:true,palette:g.palette,source:g.source},'base');});
      this.ramp=el('div','colour-ramp');this.ramp.setAttribute('role','img');root.append(this.ramp);
      const legends=this.legends=el('div','colour-tone-labels');legends.append(el('span','','Shadows'),el('span','','Midtones'),el('span','','Highlights'));root.append(legends);
      this.stops=el('div','colour-stops');root.append(this.stops);
      const actions=el('div','colour-actions');
      this.addStop=button('+ Colour stop','Add a colour halfway across the widest gap in the ramp (up to eight stops).',()=>this.edit(g=>{
        const stops=g.palette.stops;let index=0;
        for(let i=1;i<stops.length-1;i++)if(stops[i+1].at-stops[i].at>stops[index+1].at-stops[index].at)index=i;
        const at=(stops[index].at+stops[index+1].at)/2,pixels=C.ramp(g),p=Math.round(at*1023)*4;
        stops.splice(index+1,0,{at,colour:'#'+[pixels[p],pixels[p+1],pixels[p+2]].map(x=>x.toString(16).padStart(2,'0')).join('')});g.source={kind:'custom'};
      }));
      actions.append(this.addStop,button('Reverse','Reverse the colours without reversing the subject video.',()=>this.edit(g=>{g.palette.stops=g.palette.stops.map(s=>({at:1-s.at,colour:s.colour})).reverse();g.source={kind:'custom'};})));
      root.append(actions);
      this.strength=input('range',1,0,1,.01);this.strength.id=prefix+'Strength';
      this.strengthLabel=field('Colour strength · 100%',this.strength,'100% replaces the original hues. Lower values mix the original colour back in.');root.append(this.strengthLabel);
      this.strength.addEventListener('input',()=>this.edit(g=>g.strength=Number(this.strength.value),'strength'));
      this.black=input('checkbox');this.black.id=prefix+'Black';const protect=field('Protect black',this.black,'Keep the darkest pixels black by overriding the first colour stop.');protect.classList.add('colour-check');root.append(protect);
      this.black.addEventListener('change',()=>this.edit(g=>g.protectBlack=this.black.checked));
      const advanced=el('details','colour-details');advanced.append(el('summary','','Tonal balance and stop positions'));root.append(advanced);
      this.gamma=input('range',1,.25,4,.05);this.gamma.id=prefix+'Gamma';this.gammaLabel=field('Tonal balance · 1.00',this.gamma,'Lower values brighten the mapped tones; higher values darken them.');advanced.append(this.gammaLabel);
      this.gamma.addEventListener('input',()=>this.edit(g=>g.gamma=Number(this.gamma.value),'gamma'));
      const points=el('div','colour-row');
      this.low=input('number',0,0,.98,.01);this.high=input('number',1,.02,1,.01);
      this.low.id=prefix+'Low';this.high.id=prefix+'High';
      points.append(field('Black point',this.low,'Source lightness mapped to the darkest palette colour.'),field('White point',this.high,'Source lightness mapped to the brightest colour. Keep at least 0.02 above black point.'));advanced.append(points);
      for(const [node,key]of[[this.low,'blackPoint'],[this.high,'whitePoint']])node.addEventListener('change',()=>this.edit(g=>g[key]=Number(node.value)));
      this.positions=el('div','colour-positions');advanced.append(this.positions);
      advanced.append(button('Reset adjustments','Restore strength, tonal balance and black protection while keeping the selected colours.',()=>this.edit(g=>Object.assign(g,{strength:1,gamma:1,blackPoint:0,whitePoint:1,protectBlack:true}))));
      this.donorDetails=el('details','colour-details');this.donorDetails.append(el('summary','','Borrow colours from another video'));root.append(this.donorDetails);
      this.donorFilename='';
      this.donorPicker=el('dialog','colour-donor-picker');this.donorPicker.id=prefix+'DonorPicker';this.donorPicker.setAttribute('aria-labelledby',prefix+'DonorPickerTitle');
      const pickerHeader=el('div','colour-picker-header'),pickerTitle=el('h2','','Choose a donor video');pickerTitle.id=prefix+'DonorPickerTitle';
      pickerHeader.append(pickerTitle,button('Close','Close the thumbnail picker and keep the current donor.',()=>this.donorPicker.close()));
      this.search=input('search');this.search.id=prefix+'DonorSearch';this.search.placeholder='Search videos or tags';this.search.setAttribute('aria-label','Search donor videos');this.search.title='Filter the thumbnails by library tags or filename.';
      this.donorCount=el('p','colour-status');this.donorCount.setAttribute('role','status');
      this.donorGrid=el('div','colour-donor-grid');this.donorGrid.setAttribute('role','group');this.donorGrid.setAttribute('aria-label','Donor video thumbnails');
      this.donorPicker.append(pickerHeader,this.search,this.donorCount,this.donorGrid);root.append(this.donorPicker);
      this.chooseDonor=button('Choose donor video','Browse library thumbnails and choose a donor visually. The subject keeps its own transport.',()=>this.openDonorPicker());this.chooseDonor.id=prefix+'Donor';this.chooseDonor.className='colour-donor-choice';this.chooseDonor.setAttribute('aria-haspopup','dialog');this.chooseDonor.setAttribute('aria-controls',this.donorPicker.id);
      this.donorDetails.append(this.chooseDonor);
      this.donorPicker.addEventListener('close',()=>{if(this.root.isConnected&&this.root.getClientRects().length)this.chooseDonor.focus({preventScroll:true});});
      this.donorGrid.addEventListener('keydown',event=>{
        const buttons=[...this.donorGrid.querySelectorAll('button')],index=buttons.indexOf(event.target);if(index<0)return;
        const columns=getComputedStyle(this.donorGrid).gridTemplateColumns.split(' ').length;
        const moves={ArrowLeft:index-1,ArrowRight:index+1,ArrowUp:index-columns,ArrowDown:index+columns,Home:0,End:buttons.length-1};
        if(event.key in moves){event.preventDefault();buttons[Math.max(0,Math.min(buttons.length-1,moves[event.key]))]?.focus();}
      });
      this.donor=document.createElement('video');this.donor.muted=true;this.donor.playsInline=true;this.donor.preload='auto';this.donor.className='colour-donor';this.donor.setAttribute('aria-label','Muted donor preview');
      this.donorSeek=input('range',0,0,1,.01);this.donorSeek.id=prefix+'DonorSeek';this.donorSeek.disabled=true;
      this.donorDetails.append(this.donor,field('Donor frame',this.donorSeek,'Scrub the donor independently to choose the colours to freeze.'));
      this.freeze=button('Freeze this frame','Extract colours from this donor frame. The copied palette needs no donor playback.',()=>this.freezeDonor());this.freeze.id=prefix+'Freeze';this.freeze.disabled=true;this.donorDetails.append(this.freeze);
      this.analysisStart=input('number',0,0,86400,.01);this.analysisEnd=input('number',1,.05,86400,.01);
      this.analysisStart.id=prefix+'DonorIn';this.analysisEnd.id=prefix+'DonorOut';
      const bounds=el('div','colour-row');bounds.append(field('Donor In · seconds',this.analysisStart,'First frame of the donor range.'),field('Donor Out · seconds',this.analysisEnd,'End of the donor range. Palette analysis supports up to 120 seconds; moving colour glass can use the whole video.'));this.donorDetails.append(bounds);
      this.smoothing=input('range',.5,0,2,.1);this.smoothing.id=prefix+'Smoothing';
      this.smoothingLabel=field('Colour smoothing · 0.5s',this.smoothing,'Smooth the sampled colour track before saving it. Zero keeps faster colour changes; larger values make them gentler.');this.donorDetails.append(this.smoothingLabel);
      this.smoothing.addEventListener('input',()=>this.smoothingLabel.firstChild.textContent='Colour smoothing · '+Number(this.smoothing.value).toFixed(1)+'s');
      const analysisActions=el('div','colour-actions');
      this.summary=button('Use range colours','Analyse the selected range and make one stable palette from its colours.',()=>this.analyseDonor(false));this.summary.id=prefix+'Summary';
      this.animate=button('Animate range colours','Analyse changing colours across the range and save a repeatable animated palette with this look.',()=>this.analyseDonor(true));this.animate.id=prefix+'Animate';
      this.useField=button('Use moving colour glass','Use the actual donor video frame at each moment. Each source pixel takes colour from the corresponding donor pixel, retaining source detail.',()=>{
        const start=Number(this.analysisStart.value),end=Number(this.analysisEnd.value);
        if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end>this.donor.duration+.05||end-start<.05){this.message('Choose a valid donor In/Out range inside this video.');return;}
        try{const grade=C.colourField(this.donorFilename,start,end);this.commit({...grade,strength:this.value.strength,blackPoint:this.value.blackPoint,whitePoint:this.value.whitePoint,gamma:this.value.gamma,protectBlack:this.value.protectBlack});this.donorDetails.open=false;this.releaseDonor();this.animationPanel.open=true;this.fieldPanel.open=true;this.message('Moving colour glass follows the donor video pixel by pixel. Save the look or playlist to keep it.');}catch(error){this.message(error.message);}
      });this.useField.id=prefix+'UseField';
      this.cancel=button('Cancel analysis','Stop analysis and keep the previous palette.',()=>{this.releaseDonor();this.message('Analysis cancelled. Previous palette retained.');});this.cancel.id=prefix+'CancelAnalysis';this.cancel.disabled=true;
      analysisActions.append(this.useField,this.summary,this.animate,this.cancel);this.donorDetails.append(analysisActions,el('p','colour-status','Moving colour glass uses actual donor frames. Palette analysis samples up to 121 frames across 120 seconds.'));
      this.fieldPanel=el('details','colour-details');this.fieldPanel.append(el('summary','','Colour glass position and finish'),el('p','colour-status','The donor supplies colour at each position while the source supplies light and detail. Softness affects only the donor colour pattern.'));root.append(this.fieldPanel);
      this.fieldInputs={};
      for(const [key,label,min,max,step,hint]of[
        ['chroma','Colour intensity',0,2,.05,'Amount of donor colour. Zero gives a greyscale source; one transfers the donor chroma.'],
        ['zoom','Donor zoom',.25,4,.05,'Zoom the donor colour image independently of the source.'],
        ['panX','Donor X position',-1,1,.05,'Move the colour pattern left or right across the source.'],
        ['panY','Donor Y position',-1,1,.05,'Move the colour pattern up or down across the source.'],
        ['rotation','Donor rotation',-180,180,1,'Rotate the donor colour pattern in degrees.'],
        ['softness','Colour softness',0,1,.05,'Blur the donor colour pattern while keeping the source detail sharp.']]){
        const control=input('number',key==='zoom'||key==='chroma'?1:0,min,max,step);control.id=prefix+'Field'+key;this.fieldInputs[key]=control;this.fieldPanel.append(field(label,control,hint));
        control.addEventListener('change',()=>this.edit(g=>g.field[key]=Number(control.value)));
      }
      this.animationPanel=el('details','colour-details');this.animationPanel.append(el('summary','','Animated palette timing'));root.append(this.animationPanel);
      this.offset=input('number',0,0,120,.01);this.offset.id=prefix+'Offset';
      this.rate=input('number',1,.25,4,.05);this.rate.id=prefix+'Rate';
      const timing=el('div','colour-row');timing.append(field('Donor offset · seconds',this.offset,'Start this far into the saved palette track. Playlist time then drives the colours.'),field('Colour speed',this.rate,'How quickly the palette runs, independently of subject video speed. 1 is normal.'));this.animationPanel.append(timing);
      this.loop=input('checkbox');this.loop.id=prefix+'PaletteLoop';const loop=field('Loop donor colours',this.loop,'Repeat the saved track. Turn off to hold its last colours at the end.');loop.classList.add('colour-check');this.animationPanel.append(loop);
      this.seam=input('checkbox');this.seam.id=prefix+'PaletteSeam';const seam=field('Blend loop join',this.seam,'Blend the last sampled interval back to the first colours, softening the loop join. Only applies while looping.');seam.classList.add('colour-check');this.animationPanel.append(seam);
      this.animationReadout=el('p','colour-status');this.animationReadout.setAttribute('aria-live','off');this.animationPanel.append(this.animationReadout);
      this.makeStatic=button('Freeze current colours','Replace this animated track with a static, editable copy of its current colours.',()=>this.commit({...this.value,palette:{...C.paletteAt(this.value,this.readTime()),name:'Frozen donor colours'},source:{kind:'custom'}}));this.makeStatic.id=prefix+'MakeStatic';this.animationPanel.append(this.makeStatic);
      for(const [node,key]of[[this.offset,'offset'],[this.rate,'rate']])node.addEventListener('change',()=>this.edit(g=>g.source[key]=Number(node.value)));
      this.loop.addEventListener('change',()=>this.edit(g=>g.source.loop=this.loop.checked));
      this.seam.addEventListener('change',()=>this.edit(g=>g.source.seam=this.seam.checked));
      this.donorDetails.addEventListener('toggle',()=>{if(!this.donorDetails.open)this.releaseDonor();else if(this.donorFilename&&!this.donorPicker.open)this.loadDonor();});
      this.search.addEventListener('input',()=>this.refreshDonors());
      this.donorSeek.addEventListener('input',()=>{this.freeze.disabled=true;this.donor.currentTime=Number(this.donorSeek.value);});
      this.donor.addEventListener('seeked',()=>{this.freeze.disabled=this.analyzing||this.donor.readyState<2;});
      const save=this.saveDetails=el('details','colour-details');save.append(el('summary','','Save or reload reusable palettes'));root.append(save);
      this.name=input('text');this.name.maxLength=80;this.name.placeholder='Palette name';this.name.setAttribute('aria-label','Palette name');this.name.title='Save a copy of these colours for other videos; saved shows keep their own copies.';
      save.append(this.name,button('Save palette','Save a new reusable palette. Existing shows are not changed.',()=>this.savePalette()),button('Reload saved palettes','Reload named palettes saved on this or another screen.',()=>loadSaved().then(()=>this.message('Saved palettes reloaded.')).catch(e=>this.message(e.message))));
      const history=el('div','colour-actions');this.undo=button('Undo colour','Undo the last colour edit.',()=>this.onUndo?.());this.redo=button('Redo colour','Redo the last undone colour edit.',()=>this.onRedo?.());history.append(this.undo,this.redo);root.append(history);
      this.status=el('p','colour-status');this.status.setAttribute('role','status');root.append(this.status);
      this.refreshPresets();this.setValue(this.value,true);

    }
    message(text){this.status.textContent=text;}
    refreshPresets(){
      const selected=this.select.value;this.select.replaceChildren();
      for(const group of ['Colours','Metal tones','Neutrals']){const node=el('optgroup');node.label=group;for(const p of C.presets.filter(p=>p.group===group))node.append(new Option(p.name,p.id));this.select.append(node);}
      if(saved.palettes.length){const group=el('optgroup');group.label='Saved palettes';for(const p of saved.palettes)group.append(new Option(p.name,'saved:'+p.id));this.select.append(group);}
      this.select.append(new Option('Choose any colour…','any'));
      const custom=new Option(C.fieldMode(this.value)?'Moving colour glass':'Custom / borrowed palette','custom');custom.disabled=true;this.select.append(custom);
      this.select.value=selected||'gold';
    }
    setValue(value,force=false){const grade=C.normalise(value);if(!force&&JSON.stringify(grade)===JSON.stringify(this.value))return;const changedDonor=grade.source.filename&&grade.source.filename!==this.donorFilename;if(this.analyzing||changedDonor)this.releaseDonor();this.value=grade;if(grade.source.filename)this.donorFilename=grade.source.filename;this.refresh();if(changedDonor&&this.donorDetails.open)this.loadDonor();}
    commit(value,key=''){
      try{const grade=C.normalise(value);if(JSON.stringify(grade)===JSON.stringify(this.value))return;if(this.analyzing)this.releaseDonor();this.value=grade;this.refresh();this.onChange(grade,key);}
      catch(error){this.message(error.message);this.refresh();}
    }
    edit(fn,key=''){const grade=C.clone(this.value);try{fn(grade);this.commit(grade,key);}catch(error){this.message(error.message);this.refresh();}}
    refresh(){
      const g=this.value,glass=C.fieldMode(g);this.enabled.checked=g.enabled;this.strength.value=g.strength;this.black.checked=g.protectBlack;
      this.enabled.parentElement.firstChild.textContent=glass?'Use moving donor colours':'Use colour palette';
      const animated=C.animated(g),moving=C.moving(g);this.animationPanel.hidden=!moving;this.fieldPanel.hidden=!glass;
      this.animationPanel.querySelector('summary').textContent=glass?'Donor video timing':'Animated palette timing';
      this.seam.parentElement.hidden=glass;this.makeStatic.hidden=glass;this.saveDetails.hidden=glass;
      this.black.parentElement.hidden=glass;
      this.offset.title=glass?'Start this far into the donor In/Out range. Playlist time then drives the donor video.':'Start this far into the saved palette track. Playlist time then drives the colours.';
      this.rate.title=glass?'Donor video speed, independently of subject speed. 1 is normal.':'How quickly the palette runs, independently of subject video speed. 1 is normal.';
      this.loop.title=glass?'Repeat the donor In/Out range. Turn off to hold its last frame.':'Repeat the saved track. Turn off to hold its last colours at the end.';
      this.ramp.hidden=glass;this.legends.hidden=glass;this.stops.hidden=glass;this.addStop.parentElement.hidden=glass;this.positions.hidden=glass;
      if(glass)for(const [key,node]of Object.entries(this.fieldInputs))node.value=g.field[key];
      if(moving){this.offset.value=g.source.offset;this.offset.max=animated?g.source.track.duration:g.source.range.end-g.source.range.start;this.rate.value=g.source.rate;this.loop.checked=g.source.loop;this.seam.checked=g.source.seam===true;this.seam.disabled=!g.source.loop;}
      this.strengthLabel.firstChild.textContent=(glass?'Colour glass strength · ':'Colour strength · ')+Math.round(g.strength*100)+'%';
      this.gamma.value=g.gamma;this.gammaLabel.firstChild.textContent='Tonal balance · '+g.gamma.toFixed(2);this.low.value=g.blackPoint;this.high.value=g.whitePoint;
      this.select.value=g.source.kind==='preset'?g.source.id:g.source.base?'any':'custom';this.baseRow.hidden=!g.source.base;
      this.select.querySelector('option[value="custom"]').textContent=glass?'Moving colour glass':'Custom / borrowed palette';
      if(g.source.base)this.base.value=g.source.base;
      this.ramp.style.background='linear-gradient(90deg,'+g.palette.stops.map((s,i)=>(i===0&&g.protectBlack?'#000000':s.colour)+' '+s.at*100+'%').join(',')+')';
      this.ramp.setAttribute('aria-label',g.palette.name+' from shadows to highlights');
      if(this.stops.children.length!==g.palette.stops.length){this.stops.replaceChildren();this.positions.replaceChildren();
        g.palette.stops.forEach((_,i)=>{
          const picker=input('color');picker.setAttribute('aria-label','Palette colour '+(i+1));picker.title='Edit colour stop '+(i+1)+'.';
          const code=el('small');const row=el('label','colour-stop');row.append(picker,code);this.stops.append(row);
          picker.addEventListener('input',()=>this.edit(v=>{v.palette.stops[i].colour=picker.value;v.source={kind:'custom'};},'stop:'+i));
          const position=input('number',0,0,100,.1);position.setAttribute('aria-label','Stop '+(i+1)+' position percent');
          position.title='Position of this colour in the brightness ramp, as a percentage. Endpoints stay at 0% and 100%.';
          const remove=button('×','Remove colour stop '+(i+1)+'. Endpoints are retained.',()=>this.edit(v=>{v.palette.stops.splice(i,1);v.source={kind:'custom'};}));remove.setAttribute('aria-label','Remove colour stop '+(i+1));
          const positions=el('div','colour-position');positions.append(el('span','','Stop '+(i+1)+' %'),position,remove);this.positions.append(positions);
          position.addEventListener('change',()=>this.edit(v=>{v.palette.stops[i].at=Number(position.value)/100;v.source={kind:'custom'};}));
        });
      }
      g.palette.stops.forEach((s,i)=>{
        this.stops.children[i].querySelector('input').value=s.colour;this.stops.children[i].querySelector('small').textContent=s.colour.toUpperCase();
        this.stops.children[i].querySelector('input').disabled=animated;
        const row=this.positions.children[i],endpoint=i===0||i===g.palette.stops.length-1;row.querySelector('input').value=Number((s.at*100).toFixed(3));row.querySelector('input').disabled=endpoint||animated;row.querySelector('button').disabled=endpoint||animated;
      });this.addStop.disabled=animated||g.palette.stops.length>=8;
      this.addStop.nextElementSibling.disabled=animated;
      this.updateAnalysisButtons();this.updateAnimationPreview();
      this.updateDonorChoice();
      if(document.activeElement!==this.name)this.name.value=g.palette.name;
    }
    donorThumbnail(filename){
      const image=document.createElement('img');image.src='/thumbnail/'+encodeURIComponent(filename);image.alt='';image.loading='lazy';image.decoding='async';
      image.addEventListener('error',()=>{image.hidden=true;image.parentElement?.classList.add('thumbnail-unavailable');});return image;
    }
    updateDonorChoice(){
      if(this.chooseDonor.dataset.filename===this.donorFilename)return;
      this.chooseDonor.dataset.filename=this.donorFilename;this.chooseDonor.classList.remove('thumbnail-unavailable');this.chooseDonor.replaceChildren();
      if(this.donorFilename)this.chooseDonor.append(this.donorThumbnail(this.donorFilename));
      this.chooseDonor.append(el('span','',this.donorFilename?'Change donor video':'Choose donor video'));
      this.chooseDonor.title=this.donorFilename?'Change this donor by choosing a thumbnail. '+this.donorFilename:'Browse library thumbnails and choose a donor visually.';
    }
    openDonorPicker(){
      if(this.analyzing)return;this.search.value='';this.refreshDonors();
      if(!this.donorPicker.open)this.donorPicker.showModal();
      this.search.focus({preventScroll:true});this.donorGrid.querySelector('[aria-pressed="true"]')?.scrollIntoView({block:'nearest'});
    }
    refreshDonors(){
      const term=this.search.value.trim().toLowerCase(),videos=orderedLibraryVideos();
      this.donorGrid.replaceChildren();let count=0;
      for(const video of videos){
        if(term&&!(video.filename.toLowerCase()+' '+JSON.stringify(video.catalog||{}).toLowerCase()).includes(term))continue;
        count++;
        const tile=button('',video.filename,()=>{
          if(this.analyzing)return;this.donorFilename=video.filename;this.updateDonorChoice();this.refreshDonors();this.donorPicker.close();this.loadDonor();
        });tile.className='colour-donor-tile';tile.dataset.filename=video.filename;
        tile.setAttribute('aria-label','Choose donor: '+playlistVideoName(video.filename));tile.setAttribute('aria-pressed',String(video.filename===this.donorFilename));
        tile.append(this.donorThumbnail(video.filename),el('span','colour-donor-selected','✓ Selected'),el('span','colour-donor-unavailable','Thumbnail unavailable'));
        this.donorGrid.append(tile);
      }
      this.donorCount.textContent=`${count} of ${videos.length} videos · choose a thumbnail`;
      if(!count)this.donorGrid.append(el('p','colour-donor-empty',videos.length?'No videos match this search. Try another word or clear the search.':'Your library has no videos yet. Add videos to choose a donor.'));
    }
    readTime(){return typeof getColourTime==='function'?getColourTime():0;}
    updateAnimationPreview(){
      if(!C.moving(this.value)||!this.root.isConnected||!this.root.getClientRects().length||this.root.closest('details:not([open])'))return;
      if(C.fieldMode(this.value)){this.animationReadout.textContent=`Moving colour glass · donor ${C.fieldTime(this.value.source,this.readTime()).toFixed(2)}s`;this.animationReadout.title=this.value.source.filename;return;}
      const g=this.value,seconds=this.readTime(),palette=C.paletteAt(g,seconds),sample=C.sample(g,seconds);
      this.ramp.style.background='linear-gradient(90deg,'+palette.stops.map((s,i)=>(i===0&&g.protectBlack?'#000000':s.colour)+' '+s.at*100+'%').join(',')+')';
      palette.stops.forEach((s,i)=>{const stop=this.stops.children[i];if(stop){stop.querySelector('input').value=s.colour;stop.querySelector('small').textContent=s.colour.toUpperCase();}});
      this.animationReadout.textContent=`Donor ${(g.source.range.start+sample.time).toFixed(2)}s · ${g.source.track.frames.length} saved samples`;this.animationReadout.title=g.source.filename;
    }
    updateAnalysisButtons(){
      const ready=this.donor.readyState>=2&&!!this.donor.getAttribute('src');
      for(const node of [this.summary,this.animate,this.useField])node.disabled=!ready||this.analyzing;
      this.cancel.disabled=!this.analyzing;
      for(const node of [this.analysisStart,this.analysisEnd,this.smoothing,this.chooseDonor,this.search])node.disabled=this.analyzing;
    }
    releaseDonor(){
      this.analysisRun++;this.analyzing=false;this.donorRun++;if(this.donorPicker.open)this.donorPicker.close();this.donor.pause();this.donor.removeAttribute('src');this.donor.load();this.donorSeek.disabled=true;this.freeze.disabled=true;this.updateAnalysisButtons();
    }
    async loadDonor(){
      this.releaseDonor();const filename=this.donorFilename,run=this.donorRun;if(!filename)return;
      this.message('Loading muted donor…');
      try{
        const url=await compatibleVideoSource(filename,message=>{if(run===this.donorRun)this.message(message);});if(run!==this.donorRun)return;
        const loaded=waitTimelineMedia(this.donor,'loadeddata');this.donor.src=url;this.donor.load();await loaded;if(run!==this.donorRun)return;
        this.donorSeek.max=Math.max(0,this.donor.duration-.05);this.donorSeek.value=0;this.donorSeek.disabled=false;this.freeze.disabled=false;
        this.analysisStart.value=0;this.analysisEnd.value=Number(this.donor.duration.toFixed(4));this.updateAnalysisButtons();
        this.message('Use moving colour glass for pixel-by-pixel video colour, or create a sampled palette. Donor audio is muted.');
      }catch(error){if(run===this.donorRun)this.message(error.message);}
    }
    freezeDonor(){
      if(this.donor.readyState<2||this.donor.seeking)return;
      try{
        const canvas=document.createElement('canvas');canvas.width=96;canvas.height=54;const ctx=canvas.getContext('2d',{willReadFrequently:true});
        const scale=Math.min(96/this.donor.videoWidth,54/this.donor.videoHeight),w=this.donor.videoWidth*scale,h=this.donor.videoHeight*scale;
        ctx.drawImage(this.donor,(96-w)/2,(54-h)/2,w,h);
        const sampled=C.extract(ctx.getImageData(0,0,96,54).data),filename=this.donorFilename,at=this.donor.currentTime;
        this.commit({...this.value,mode:'palette',enabled:true,palette:{name:'Borrowed colours',stops:sampled.stops},source:{kind:'video-frame',filename,at}});
        this.donorDetails.open=false;this.releaseDonor();
        this.message(sampled.limited?'Limited donor colours: added a tonal ramp. Try another frame for more variety.':'Palette frozen and donor released. Edit the swatches to refine the look.');
      }catch(error){this.message(error.message);}
    }
    async analyseDonor(animated){
      if(this.analyzing||this.donor.readyState<2)return;
      const start=Number(this.analysisStart.value),end=Number(this.analysisEnd.value),duration=end-start;
      if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end>this.donor.duration+.001||duration<.05||duration>120){this.message('Choose a donor range inside this video, between 0.05 and 120 seconds.');return;}
      const filename=this.donorFilename,run=++this.analysisRun,donorRun=this.donorRun,initial=this.value;
      this.analyzing=true;this.updateAnalysisButtons();this.freeze.disabled=true;this.donorSeek.disabled=true;
      const canvas=document.createElement('canvas');canvas.width=96;canvas.height=54;const ctx=canvas.getContext('2d',{willReadFrequently:true});
      const count=Math.min(121,Math.max(2,Math.ceil(duration*2)+1)),samples=[],frames=[];let dark=0;
      try{
        for(let i=0;i<count;i++){
          if(run!==this.analysisRun||donorRun!==this.donorRun||this.value!==initial)return;
          if(!this.root.getClientRects().length){this.releaseDonor();this.message('Analysis cancelled because the colour editor was closed. Previous palette retained.');return;}
          const at=i===count-1?duration:Math.round(i*duration/(count-1)*1e6)/1e6,target=Math.max(0,Math.min(this.donor.duration-.02,start+at));
          this.message(`Analysing ${i+1} / ${count} donor frames… Cancel to keep the previous palette.`);
          if(this.donor.seeking||Math.abs(this.donor.currentTime-target)>.001){const ready=waitTimelineMedia(this.donor,'seeked');this.donor.currentTime=target;await ready;}
          if(run!==this.analysisRun||donorRun!==this.donorRun||this.value!==initial)return;
          const scale=Math.min(96/this.donor.videoWidth,54/this.donor.videoHeight),w=this.donor.videoWidth*scale,h=this.donor.videoHeight*scale;
          ctx.clearRect(0,0,96,54);ctx.drawImage(this.donor,(96-w)/2,(54-h)/2,w,h);const data=ctx.getImageData(0,0,96,54).data;
          if(animated){
            let palette;
            try{palette=C.extract(data);}catch{dark++;palette={stops:i?samples.at(-1).stops:initial.palette.stops};}
            const pixels=C.ramp({...C.normalise(),protectBlack:false,palette:{name:'Sample',stops:palette.stops}});
            const colours=Array.from({length:5},(_,j)=>{const k=Math.round(j/4*1023)*4;return '#'+[pixels[k],pixels[k+1],pixels[k+2]].map(v=>v.toString(16).padStart(2,'0')).join('');});
            samples.push({at,colours,stops:C.stops(colours)});
          }else frames.push(new Uint8ClampedArray(data));
          await new Promise(resolve=>setTimeout(resolve,0));
        }
        if(run!==this.analysisRun||donorRun!==this.donorRun||this.value!==initial)return;
        if(!this.root.getClientRects().length){this.releaseDonor();return;}
        let grade;
        if(animated){
          if(dark===count)throw new Error('This range is almost black. Choose a brighter donor range.');
          const smoothing=Number(this.smoothing.value),track=C.buildTrack(samples,duration,smoothing);
          grade={...initial,mode:'palette',enabled:true,palette:{name:'Animated donor colours',stops:C.stops(track.frames[0].colours)},source:{kind:'video-palette',filename,range:{start,end},track,smoothing,offset:0,rate:1,loop:true}};
        }else{
          const data=new Uint8ClampedArray(frames.reduce((sum,f)=>sum+f.length,0));let offset=0;for(const f of frames){data.set(f,offset);offset+=f.length;}
          grade={...initial,mode:'palette',enabled:true,palette:{name:'Donor range colours',stops:C.extract(data).stops},source:{kind:'video-summary',filename,range:{start,end}}};
        }
        this.analyzing=false;this.commit(grade);this.donorDetails.open=false;this.releaseDonor();
        if(animated)this.animationPanel.open=true;
        this.message(animated?`Animated palette ready with ${count} samples. Save the look or playlist to keep it.${dark?' Dark frames retain the preceding colours.':''}`:'Stable range palette ready. Donor released.');
      }catch(error){if(run===this.analysisRun){this.analyzing=false;this.message(error.message);this.updateAnalysisButtons();this.donorSeek.disabled=false;this.freeze.disabled=this.donor.readyState<2;}}
    }
    async savePalette(){
      try{
        const palette=C.palette({name:this.name.value,stops:C.paletteAt(this.value,this.readTime()).stops});
        if(saved.palettes.some(p=>p.name.toLowerCase()===palette.name.toLowerCase()))throw new Error('Choose a new palette name; existing saved palettes are kept.');
        const payload={revision:saved.revision,palettes:[...saved.palettes,{id:crypto.randomUUID(),...palette}]};
        const response=await fetch('/api/colour-palettes',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
        const result=await response.json();if(!response.ok)throw new Error(result.error||'Could not save this palette.');
        saved=result;for(const editor of editors)editor.refreshPresets();this.message('Palette saved. Existing looks and playlists keep their own colours.');
      }catch(error){this.message(error.message);}
    }
  }
  const playerPanel=el('section','colour-panel');playerPanel.id='colourPalettePanel';playerPanel.append(el('h3','','Colour palette'));
  $('videoPresetPanel').before(playerPanel);
  const playerHistory=new History();
  const player=new ColourEditor(playerPanel,'colour', (grade,key)=>{playerHistory.record(currentColourGrade,key);setColourGrade(grade);updateHistory(player,playerHistory);});
  player.onUndo=()=>{const state=playerHistory.undo(currentColourGrade);if(state)setColourGrade(state);updateHistory(player,playerHistory);};
  player.onRedo=()=>{const state=playerHistory.redo(currentColourGrade);if(state)setColourGrade(state);updateHistory(player,playerHistory);};
  const inspectorPanel=el('details','colour-panel');inspectorPanel.id='insColourPanel';inspectorPanel.hidden=true;$('insChangePanel').after(inspectorPanel);
  inspectorPanel.append(el('summary','','Colour palette section'));
  const cueSelect=el('select');cueSelect.id='colourCueSelect';inspectorPanel.append(field('Colour section',cueSelect,'Choose a colour block independently of the layout and VFX tracks.'));
  const scope=el('p','colour-scope');inspectorPanel.append(scope);
  const actions=el('div','colour-actions');
  const add=button('+ Colour change at playhead','Create a colour change at the playlist playhead without changing layout or VFX.',()=>mutate(entry=>{
    const {local,duration}=selected();const at=Math.round(local*1000)/1000;
    if(at<.001||at>=duration)throw new Error('Choose a point inside this clip on the time ruler.');
    if((entry.colourCues||[]).some(c=>Math.abs(c.at-at)<.001))throw new Error('A colour change already exists here.');
    (entry.colourCues||=[]).push({at,grade:C.at(entry,local)});entry.colourCues.sort((a,b)=>a.at-b.at);
  }));add.id='colourCueAdd';
  const remove=button('Remove colour change','Remove this timed colour change; the preceding colours then continue.',()=>mutate(entry=>{const {cue}=selected();if(cue)entry.colourCues=entry.colourCues.filter(c=>c!==cue);}));remove.id='colourCueRemove';
  actions.append(add,remove);inspectorPanel.append(actions);
  const atInput=input('number',0,.001,86400,.001);atInput.id='colourCueAt';inspectorPanel.append(field('Change time · seconds into clip',atInput,'Move this colour change to a unique time inside the clip.'));
  const histories=new WeakMap();
  const selected=()=>{
    const entry=plPlaylist.entries[plPreviewIdx],start=timelineSegments[plPreviewIdx]?.start||0,local=Math.max(0,timelineTime-start),duration=timelineSegments[plPreviewIdx]?.duration||0;
    const cue=[...entry?.colourCues||[]].sort((a,b)=>a.at-b.at).filter(c=>c.at<=local).at(-1);return {entry,local,duration,cue,start};
  };
  const state=entry=>({colourGrade:entry.colourGrade??null,colourCues:entry.colourCues||[]});
  const history=entry=>{
    const duration=timelineSegments[plPreviewIdx]?.duration;
    if(!histories.has(entry)||histories.get(entry).duration!==duration){const h=new History();h.duration=duration;histories.set(entry,h);}
    return histories.get(entry);
  };
  function updateHistory(editor,h){editor.undo.disabled=!h.past.length;editor.redo.disabled=!h.future.length;}
  function mutate(fn,key=''){
    const {entry}=selected();if(!entry)return;
    const before=C.clone(state(entry));
    try{fn(entry);C.validateEntry(entry,selected().duration);history(entry).record(before,key);previewTimelineEdit('Colour section updated.').catch(e=>inspector.message(e.message));}
    catch(error){Object.assign(entry,before);inspector.message(error.message);refreshInspector();}
  }
  const inspector=new ColourEditor(inspectorPanel,'insColour',(grade,key)=>mutate(entry=>{const {cue}=selected();if(cue)cue.grade=C.clone(grade);else entry.colourGrade=C.clone(grade);},key));
  for(const direction of ['undo','redo'])inspector['on'+(direction==='undo'?'Undo':'Redo')]=()=>{
    const {entry}=selected();if(!entry)return;const restored=history(entry)[direction](state(entry));if(restored){Object.assign(entry,restored);previewTimelineEdit('Colour edit '+(direction==='undo'?'undone.':'restored.'));}
  };
  cueSelect.addEventListener('change',()=>setTimelinePlayhead(selected().start+Number(cueSelect.value)+.001,{transitionPreview:false}));
  atInput.addEventListener('change',()=>mutate(entry=>{
    const {cue,duration,start}=selected(),at=Number(atInput.value);if(!cue)return;
    if(at<=0||at>=duration||(entry.colourCues||[]).some(c=>c!==cue&&Math.abs(c.at-at)<.001))throw new Error('Choose a unique time inside this clip.');
    cue.at=at;entry.colourCues.sort((a,b)=>a.at-b.at);timelineTime=start+at+.001;
  }));
  function refreshInspector(){
    const {entry,local,cue,duration}=selected();inspectorPanel.hidden=!entry;if(!entry){inspector.releaseDonor();return;}
    const points=[{at:0},...entry.colourCues||[]].sort((a,b)=>a.at-b.at),at=cue?.at||0,end=points.find(c=>c.at>at)?.at??duration;
    cueSelect.replaceChildren(...points.map(p=>new Option((p.at===0?'Start':formatPlaylistTime(p.at))+' · '+(C.at(entry,p.at).enabled?C.at(entry,p.at).palette.name:'Colour off'),String(p.at))));cueSelect.value=String(at);
    scope.textContent=`Colour only: ${formatPlaylistTime(at)}–${formatPlaylistTime(end)} into this clip. Layout and VFX have their own tracks.`;
    atInput.value=at;atInput.disabled=!cue;remove.disabled=!cue;inspector.setValue(C.at(entry,local));updateHistory(inspector,history(entry));
    timelineTrack.querySelectorAll('.colour-event').forEach(b=>b.classList.toggle('selected',Number(b.closest('.timeline-clip').dataset.index)===plPreviewIdx&&Number(b.dataset.at)===at));
  }
  window.ClubColourUI={ColourEditor,refreshInspector,syncPlayer:()=>{player.setValue(currentColourGrade);updateHistory(player,playerHistory);}};
  updateHistory(player,playerHistory);refreshInspector();loadSaved().catch(e=>player.message(e.message));
  window.addEventListener('pagehide',()=>{for(const editor of editors)editor.releaseDonor();});
  window.addEventListener('hashchange',()=>{for(const editor of editors)if(editor.donorPicker.open)editor.donorPicker.close();});
  window.addEventListener('club-library-changed',()=>{for(const editor of editors)if(editor.donorPicker.open)editor.refreshDonors();});
  new MutationObserver(()=>{for(const editor of editors)if(!editor.root.isConnected){editor.releaseDonor();editors.delete(editor);}}).observe(document.body,{childList:true,subtree:true});
  setInterval(()=>{if(colourPipeline.status&&C.active(currentColourGrade))player.message(colourPipeline.status);},3000);
  setInterval(()=>{for(const editor of editors)editor.updateAnimationPreview();},150);
})();
