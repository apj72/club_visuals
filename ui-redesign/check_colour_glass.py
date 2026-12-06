"""Actual donor frames supply different colours to equal-brightness source pixels."""
import json
from pathlib import Path
import subprocess
import sys
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parent.parent
sys.path.insert(0,str(ROOT/'showcase'))
from runtime import fixture
from colour_settings import ColourPalettes

v,httpd,origin,work=fixture();media=work/'media';media.mkdir()
v.CONFIG_FILE.write_text(json.dumps({'download_dir':str(media),'instagram_clip_dir':str(media)}));v.COLOUR_PALETTES=ColourPalettes(work/'palettes.json')
ffmpeg=v.find_working_ffmpeg()
for name,source in [('subject.mp4',"nullsrc=s=320x180:r=20:d=6,geq=lum='40+180*Y/H':cb=128:cr=128"),('donor.mp4',"color=c=red:s=320x180:r=20:d=3,drawbox=x=160:y=0:w=160:h=180:color=blue:t=fill,hflip=enable='gte(t,1)'")]:
    subprocess.run([ffmpeg,'-v','error','-y','-f','lavfi','-i',source,'-c:v','libx264','-pix_fmt','yuv420p',str(media/name)],check=True)
errors=[]
def pixels(page):
    return page.evaluate('''()=>{const c=document.createElement('canvas');c.width=640;c.height=360;drawCompositeFrame(c,c.getContext('2d'),false,false,false);const ctx=c.getContext('2d');return [[160,180],[480,180],[160,90],[160,270]].map(([x,y])=>[...ctx.getImageData(x,y,1,1).data].slice(0,3));}''')
def close(a,b,tolerance=3):return max(abs(x-y)for x,y in zip(a,b))<=tolerance
try:
  with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,executable_path='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
    page=browser.new_page(viewport={'width':1440,'height':1050});page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(origin+'/#prepare',wait_until='domcontentloaded');page.wait_for_function('typeof ClubColourUI!=="undefined"&&videoListCache.length===2')
    page.evaluate("showVideo('subject.mp4',{type:'cut'},null,{paused:true})");page.wait_for_function('video.readyState>=2&&!video.seeking')
    original=pixels(page)
    page.locator('#colourPalettePanel').evaluate('e=>e.closest("details").open=true')
    page.locator('#colourPalettePanel summary').filter(has_text='Borrow colours').click();page.locator('#colourDonor').click()
    picker=page.locator('#colourDonorPicker');assert picker.is_visible()
    assert picker.locator('.colour-donor-tile').count()==2
    assert 'donor.mp4' not in picker.inner_text()
    picker.locator('input[type=search]').fill('no-such-video');assert picker.locator('.colour-donor-tile').count()==0
    picker.locator('input[type=search]').fill('');assert picker.locator('.colour-donor-tile').count()==2
    page.keyboard.press('Escape');assert not picker.is_visible();assert page.locator('#colourDonor').evaluate('e=>e===document.activeElement')
    page.locator('#colourDonor').click();tile=picker.locator('[data-filename="donor.mp4"]')
    tile.locator('img').wait_for();page.wait_for_function('document.querySelector("#colourDonorPicker [data-filename=\\"donor.mp4\\"] img").naturalWidth>0')
    tile.click();page.wait_for_function('!document.getElementById("colourUseField").disabled')
    assert page.locator('#colourDonor img').count()==1
    page.locator('#colourDonor').click();assert picker.locator('[data-filename="donor.mp4"]').get_attribute('aria-pressed')=='true';page.keyboard.press('Escape')
    page.locator('#colourUseField').click();assert page.evaluate('currentColourGrade.mode')=='colour-field'
    assert page.locator('#colourPalettePanel .colour-ramp').is_hidden()
    async_seek='''async time=>{setColourClock(time,false);return colourPipeline.prepare(currentColourGrade,time);}'''
    assert page.evaluate(async_seek,.2);a=pixels(page)
    assert a[0][0]>a[0][2]+40 and a[1][2]>a[1][0]+40,a
    assert a[2][0]<a[3][0],a
    assert page.evaluate(async_seek,1.2);b=pixels(page)
    assert b[0][2]>b[0][0]+40 and b[1][0]>b[1][2]+40,b
    assert page.evaluate(async_seek,.2);assert all(close(x,y)for x,y in zip(a,pixels(page)))
    lightness=page.evaluate('pairs=>pairs.map(([a,b])=>[ColourSettings.lab(a.map(v=>v/255))[0],ColourSettings.lab(b.map(v=>v/255))[0]])',list(zip(original,a)))
    assert all(abs(x-y)<.015 for x,y in lightness),lightness
    page.locator('#colourFieldzoom').fill('.5');page.locator('#colourFieldzoom').press('Tab')
    edge=page.evaluate('''()=>{const c=document.createElement('canvas');c.width=640;c.height=360;drawCompositeFrame(c,c.getContext('2d'),false,false,false);return [...c.getContext('2d').getImageData(20,180,1,1).data].slice(0,3)}''')
    assert max(edge)-min(edge)<3,edge
    page.locator('#colourFieldzoom').fill('1');page.locator('#colourFieldzoom').press('Tab')
    page.evaluate('window.glassLook=ColourSettings.clone(currentColourGrade)')
    page.evaluate("document.getElementById('videoPresetName').value='Colour glass';document.getElementById('videoPresetName').dataset.manual='true';saveCurrentVideoPreset()")
    page.wait_for_function('videoPresetCache.get("subject.mp4")?.length===1')
    assert json.loads(v.video_preset_path('subject.mp4').read_text())['presets'][0]['colourGrade']['source']['kind']=='video-field'
    page.locator('.rd-nav [data-screen=playlist]').click()
    page.evaluate('''()=>{plPlaylist={name:'Glass',entries:[{video:'subject.mp4',view:'single',preset:1,loopMode:1,speed:1,zoom:1,panX:0,panY:0,duration:{type:'seconds',value:4},transition:{type:'cut'},colourGrade:glassLook}]};renderPlaylistEntries();return setTimelinePlayhead(1.2,{transitionPreview:false});}''')
    assert all(close(x,y)for x,y in zip(b,pixels(page))),pixels(page)
    page.evaluate('()=>setTimelinePlayhead(.2,{transitionPreview:false})');assert all(close(x,y)for x,y in zip(a,pixels(page)))
    assert not v.STATE_SNAPSHOT
    output=browser.new_page(viewport={'width':640,'height':360});output.on('pageerror',lambda e:errors.append(str(e)))
    output.goto(origin+'/output?monitor=1',wait_until='domcontentloaded')
    output.evaluate('g=>{handleOutputCommand({type:"loadVideo",filename:"subject.mp4"});handleOutputCommand({type:"setColourGrade",grade:g,clock:{time:.2,startedAt:Date.now(),playing:false}})}',page.evaluate('glassLook'))
    output.wait_for_function('video.readyState>=2&&clones.length===1&&clones[0].width>0')
    assert output.evaluate('()=>colourPipeline.prepare(currentColourGrade,.2)');output.wait_for_timeout(100)
    out=output.evaluate('()=>[160,480].map(x=>[...clones[0].getContext("2d").getImageData(x,180,1,1).data].slice(0,3))')
    assert close(out[0],a[0]) and close(out[1],a[1]),(out,a)
    output.close()
    page.locator('.rd-nav [data-screen=prepare]').click();page.evaluate('setPlaybackRange(null);setColourGrade(glassLook);setColourClock(0,false)');assert page.evaluate('()=>colourPipeline.prepare(currentColourGrade,0)')
    recording=work/'glass.webm'
    def upload(route):recording.write_bytes(route.request.post_data_buffer);route.fulfill(status=200,content_type='application/json',body=json.dumps({'ok':True,'filename':'glass-fixture.mp4'}))
    page.route('**/api/convert',upload)
    page.evaluate('video.play();setColourClock(0,true);startRecording()');page.wait_for_timeout(1700)
    with page.expect_response('**/api/convert'):page.evaluate('finalizeRecording()')
    for time,expected in [('0.2',a),('1.2',b)]:
        path=work/('frame-'+time+'.png');subprocess.run([ffmpeg,'-v','error','-y','-ss',time,'-i',str(recording),'-frames:v','1',str(path)],check=True)
        image=Image.open(path).convert('RGB');values=[image.getpixel((image.width//4,image.height//2)),image.getpixel((image.width*3//4,image.height//2))]
        assert all(close(v,e,8)for v,e in zip(values,expected)),(time,values,expected)
    page.evaluate('video.pause()');page.wait_for_function('!colourClock.playing');assert page.evaluate(async_seek,.2)
    gpu=pixels(page);page.evaluate("window.restore=colourPipeline.gl.getExtension('WEBGL_lose_context');restore.loseContext()")
    page.wait_for_function('colourPipeline.gl===null');assert all(close(x,y)for x,y in zip(gpu,pixels(page)))
    page.evaluate('restore.restoreContext()');page.wait_for_function('colourPipeline.gl!==null')
    page.evaluate('()=>{const g=ColourSettings.clone(glassLook);g.source.filename="missing-donor.mp4";setColourGrade(g)}')
    assert not page.evaluate('()=>colourPipeline.prepare(currentColourGrade,.2)')
    neutral=pixels(page);assert all(max(p)-min(p)<3 for p in neutral),neutral
    assert page.evaluate('colourPipeline.status.includes("unavailable")')
    page.evaluate('setColourGrade({...glassLook,enabled:false})')
    assert page.evaluate('colourPipeline.fieldVideo.filename')==''
    assert all(close(x,y)for x,y in zip(original,pixels(page)))
    page.evaluate('setColourGrade(glassLook)');assert page.evaluate(async_seek,.2)
    for width,height in [(1440,1050),(834,1194),(390,844)]:
        page.set_viewport_size({'width':width,'height':height});page.evaluate('document.body.classList.add("rd-controls-open")')
        page.locator('#colourPalettePanel').evaluate('e=>[...e.querySelectorAll("details")].find(d=>d.querySelector("summary").textContent.includes("Borrow colours")).open=true')
        page.locator('#colourDonor').click();box=picker.bounding_box();assert box['x']>=0 and box['x']+box['width']<=width+1,(width,box)
        assert box['y']>=0 and box['y']+box['height']<=height+1,(height,box)
        page.keyboard.press('Escape')
    assert not errors,errors
    browser.close();print('PASS thumbnail picker/search/selection/Escape/responsive bounds; actual donor frames, spatially distinct colours with source detail, framing, persistence, timeline, output, recording and software fallback.',json.dumps({'frameA':a,'frameB':b}),'Artifacts:',work)
finally:httpd.shutdown();httpd.server_close()
