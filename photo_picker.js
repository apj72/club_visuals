/* A searchable image dropdown for choosing an original's named selection. */
(() => {
  'use strict';
  let active=null,serial=0;
  const thumbnail=url=>url.replace('/photo-asset/','/photo-selection-thumb/');
  function close(restore=false){
    if(!active)return;
    const {anchor,menu}=active;active=null;anchor.setAttribute('aria-expanded','false');menu.remove();
    if(restore&&anchor.isConnected)anchor.focus();
  }
  function open({anchor,photos,value,onPick}){
    if(active?.anchor===anchor){close(true);return;}
    close();
    const menu=document.createElement('div');menu.className='photo-selection-menu';
    const search=document.createElement('input');search.type='search';search.placeholder='Find a photo or selection…';search.setAttribute('aria-label','Search photo selections');
    const list=document.createElement('div');list.className='photo-selection-options';list.setAttribute('role','listbox');
    list.id='photo-selection-options-'+(++serial);list.setAttribute('aria-label','Photo selections');
    const hint=document.createElement('p');hint.className='photo-selection-hint';hint.textContent='Choose the artwork by its thumbnail. Each image shows the saved selection.';
    menu.append(search,hint,list);document.body.append(menu);
    anchor.setAttribute('aria-expanded','true');anchor.setAttribute('aria-controls',list.id);
    active={anchor,menu};
    const entries=photos.flatMap(photo=>(photo.selections||photo.crops||[]).map(selection=>({photo,selection})));
    function render(){
      const query=search.value.trim().toLocaleLowerCase();
      list.replaceChildren();
      for(const {photo,selection}of entries){
        if(query&&!(`${photo.name} ${selection.name}`).toLocaleLowerCase().includes(query))continue;
        const option=document.createElement('button');option.type='button';option.setAttribute('role','option');
        option.setAttribute('aria-selected',String(selection.url===value));option.dataset.photoUrl=selection.url;option.tabIndex=-1;
        const img=new Image();img.src=thumbnail(selection.url);img.alt='';img.loading='lazy';
        const info=document.createElement('span'),name=document.createElement('strong'),source=document.createElement('small');
        name.textContent=selection.name;source.textContent=photo.name;info.append(name,source);option.append(img,info);
        option.onclick=()=>{close();onPick(selection);if(anchor.isConnected)anchor.focus();};list.append(option);
      }
      if(!list.children.length){const empty=document.createElement('p');empty.textContent='No matching photo selections.';list.append(empty);}
    }
    search.oninput=render;
    menu.onkeydown=event=>{
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close(true);return;}
      if(event.key==='Tab'){close(true);return;}
      if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
      const options=[...list.querySelectorAll('[role=option]')];if(!options.length)return;
      event.preventDefault();let index=options.indexOf(document.activeElement);
      index=event.key==='Home'?0:event.key==='End'?options.length-1:index<0?(event.key==='ArrowUp'?options.length-1:0):(index+(event.key==='ArrowDown'?1:-1)+options.length)%options.length;
      options[index].focus();options[index].scrollIntoView({block:'nearest'});
    };
    render();
    const bounds=anchor.getBoundingClientRect(),width=Math.min(540,innerWidth-24),height=Math.min(440,innerHeight-24);
    menu.style.width=width+'px';menu.style.maxHeight=height+'px';
    menu.style.left=Math.max(12,Math.min(bounds.left,innerWidth-width-12))+'px';
    const below=innerHeight-bounds.bottom-12;
    menu.style.top=(below>=Math.min(260,height)?bounds.bottom+6:Math.max(12,bounds.top-height-6))+'px';
    menu.style.maxHeight=Math.min(height,innerHeight-parseFloat(menu.style.top)-12)+'px';
    search.focus();
  }
  document.addEventListener('pointerdown',event=>{if(active&&!active.menu.contains(event.target)&&!active.anchor.contains(event.target))close();},true);
  document.addEventListener('scroll',event=>{if(active&&!active.menu.contains(event.target))close();},true);
  window.addEventListener('resize',()=>close());
  function mount({select,photos,label}){
    select.classList.add('photo-picker-native');select.tabIndex=-1;select.setAttribute('aria-hidden','true');
    const button=document.createElement('button');button.type='button';button.className='photo-picker-trigger';
    button.setAttribute('aria-haspopup','listbox');button.setAttribute('aria-expanded','false');button.setAttribute('aria-label',label);
    const image=new Image(),name=document.createElement('span'),arrow=document.createElement('span');image.alt='';arrow.textContent='▾';arrow.setAttribute('aria-hidden','true');
    button.append(image,name,arrow);select.after(button);
    const update=()=>{
      const selection=photos().flatMap(p=>p.selections||p.crops||[]).find(s=>s.url===select.value);
      image.src=thumbnail(select.value);name.textContent=selection?.name||'Choose a photo selection';button.title=selection?.name||'';
    };
    button.onclick=()=>open({anchor:button,photos:photos(),value:select.value,onPick:selection=>{
      select.value=selection.url;select.dispatchEvent(new Event('change',{bubbles:true}));update();
    }});
    select.addEventListener('change',update);update();return {button,update};
  }
  window.PhotoPicker={mount,close,thumbnail};
})();
