"""Check saved donor tracks, deterministic colour clocks and real recordings."""
import base64
import io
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
subprocess.run([ffmpeg,'-v','error','-y','-f','lavfi','-i','color=c=gray:size=320x180:rate=20:duration=8','-c:v','libx264','-pix_fmt','yuv420p',str(media/'subject.mp4')],check=True)
subprocess.run([ffmpeg,'-v','error','-y','-f','lavfi','-i','color=c=red:size=160x90:rate=20:duration=1','-f','lavfi','-i','color=c=blue:size=160x90:rate=20:duration=1','-f','lavfi','-i','color=c=lime:size=160x90:rate=20:duration=1','-filter_complex','[0:v][1:v][2:v]concat=n=3:v=1:a=0[out]','-map','[out]','-c:v','libx264','-pix_fmt','yuv420p',str(media/'donor.mp4')],check=True)
errors=[]
def pixel(page):
    return page.evaluate('''()=>{const c=document.createElement('canvas');c.width=640;c.height=360;drawCompositeFrame(c,c.getContext('2d'),false,false,false);return [...c.getContext('2d').getImageData(320,180,1,1).data].slice(0,3)}''')
def close(a,b,tolerance=2):return max(abs(x-y)for x,y in zip(a,b))<=tolerance
try:
  with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,executable_path='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
    page=browser.new_page(viewport={'width':1440,'height':1050});page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(origin+'/#prepare',wait_until='domcontentloaded');page.wait_for_function('typeof ClubColourUI!=="undefined"&&videoListCache.length===2')
    page.evaluate("showVideo('subject.mp4',{type:'cut'},null,{paused:true})");page.wait_for_function('video.readyState>=2&&!video.seeking')
    page.locator('#colourPalettePanel').evaluate('e=>e.closest("details").open=true')
    def donor():
        page.locator('#colourPalettePanel').evaluate('e=>[...e.querySelectorAll("details")].find(d=>d.querySelector("summary").textContent.includes("Borrow colours")).open=true')
        page.locator('#colourDonor').click();page.locator('#colourDonorPicker .colour-donor-tile[data-filename="donor.mp4"]').click();page.wait_for_function('!document.getElementById("colourAnimate").disabled')
    donor();page.locator('#colourSummary').click();page.wait_for_function('currentColourGrade.source.kind==="video-summary"')
    assert page.locator('#colourPalettePanel video').get_attribute('src') is None
    summary=page.evaluate('JSON.stringify(currentColourGrade)')
    donor();page.evaluate('document.getElementById("colourAnimate").click();document.getElementById("colourCancelAnalysis").click()')
    page.wait_for_timeout(150);assert page.evaluate('JSON.stringify(currentColourGrade)')==summary
    assert page.locator('#colourPalettePanel video').get_attribute('src') is None
    donor();page.locator('#colourSmoothing').fill('0');page.locator('#colourAnimate').click()
    page.wait_for_function('currentColourGrade.source.kind==="video-palette"',timeout=20000)
    assert page.evaluate('currentColourGrade.source.track.frames.length')==7
    assert page.locator('#colourPalettePanel video').get_attribute('src') is None
    page.evaluate('window.animatedLook=ColourSettings.clone(currentColourGrade)')
    # Tiled preview must recolour once per frame, not once per panel.
    passes=page.evaluate('''async()=>{
      setColourClock(.7,true);setViewModeTo(4);
      const gl=colourPipeline.gl,draw=gl.drawArrays.bind(gl);let count=0;
      gl.drawArrays=(...args)=>{count++;return draw(...args);};
      await new Promise(resolve=>requestAnimationFrame(resolve));gl.drawArrays=draw;
      setViewModeTo(0);setColourClock(0,false);return count;
    }''')
    assert passes<=1,passes

    samples={}
    for name,time in [('red',.2),('blue',1.2),('green',2.5)]:
        page.evaluate('t=>setColourClock(t,false)',time);samples[name]=pixel(page)
    assert samples['red'][0]>samples['red'][2]+40,samples
    assert samples['blue'][2]>samples['blue'][0]+40,samples
    assert samples['green'][1]>samples['green'][0]+40,samples
    page.evaluate('setColourClock(1.2,false)');assert pixel(page)==samples['blue']
    page.locator('#colourRate').fill('2');page.locator('#colourRate').press('Tab')
    page.locator('#colourOffset').fill('.5');page.locator('#colourOffset').press('Tab')
    page.evaluate('setColourClock(1.5,false)');assert close(pixel(page),samples['red'])
    page.locator('#colourPaletteLoop').uncheck();page.evaluate('setColourClock(8,false)');assert close(pixel(page),samples['green'])
    page.locator('#colourMakeStatic').click();assert page.evaluate('currentColourGrade.source.kind')=='custom'
    assert close(pixel(page),samples['green'])
    page.evaluate('setColourGrade(animatedLook,{time:0,playing:false})')
    # Saving a video look stores the complete track, rather than a reference to the donor.
    page.evaluate("document.getElementById('videoPresetName').value='Animated test';document.getElementById('videoPresetName').dataset.manual='true';saveCurrentVideoPreset()")
    page.wait_for_function('videoPresetCache.get("subject.mp4")?.length===1')
    saved=json.loads(v.video_preset_path('subject.mp4').read_text())['presets'][0]
    assert len(saved['colourGrade']['source']['track']['frames'])==7
    (media/'donor.mp4').rename(media/'donor-moved.dat')
    page.evaluate('setColourGrade(null);applyLayoutConfiguration(videoPresetCache.get("subject.mp4")[0]);setColourClock(1.2,false)')
    assert close(pixel(page),samples['blue'])
    # The donor colour clock advances at show speed even when subject speed is 2x.
    page.evaluate('setPlaybackSpeed(2);setColourClock(0,false);video.play()')
    page.wait_for_function('colourClock.playing&&getColourTime()>.15');page.wait_for_timeout(150)
    clocks=page.evaluate('({colour:getColourTime(),subject:video.currentTime,rate:video.playbackRate})')
    assert clocks['rate']==2 and clocks['subject']>clocks['colour']*1.5,clocks
    page.evaluate('video.pause()');page.wait_for_function('!colourClock.playing');time=page.evaluate('getColourTime()');page.wait_for_timeout(120)
    assert abs(page.evaluate('getColourTime()')-time)<.01
    page.evaluate('restartVideo()');assert page.evaluate('getColourTime()')<.05
    assert not v.STATE_SNAPSHOT
    # Scrubbing with a virtual In and a faster subject reproduces the same donor colours.
    page.locator('.rd-nav [data-screen=playlist]').click()
    page.evaluate('''()=>{plPlaylist={name:'Animated colours',entries:[{video:'subject.mp4',view:'single',preset:1,zoom:1,panX:0,panY:0,loopMode:1,speed:2,sourceRange:{start:1,end:6},duration:{type:'seconds',value:8},transition:{type:'cut'},colourGrade:animatedLook}]};plNameInput.value=plPlaylist.name;renderPlaylistEntries();return setTimelinePlayhead(1.2,{transitionPreview:false});}''')
    assert close(pixel(page),samples['blue'])
    for name,time in [('green',2.5),('red',3.2),('blue',1.2)]:
        page.evaluate('t=>setTimelinePlayhead(t,{transitionPreview:false})',time);assert close(pixel(page),samples[name]),(name,pixel(page))
    still=page.evaluate('''()=>{const c=document.createElement('canvas');c.width=640;c.height=360;drawTimelineFrame(video,playlistLayoutAt(plPlaylist.entries[0],1.2),c);return [...c.getContext('2d').getImageData(320,180,1,1).data].slice(0,3)}''')
    assert close(still,samples['blue'])
    page.evaluate('()=>startPlaylist(1.2)');page.wait_for_function('plEntryReady&&getColourTime()>1.4');page.evaluate('stopPlaylist()')
    paused=page.evaluate('getColourTime()');page.wait_for_timeout(100);assert abs(page.evaluate('getColourTime()')-paused)<.01
    page.evaluate('()=>setTimelinePlayhead(1.2,{transitionPreview:false})')
    # The resident engine and a reconnected output restore the same paused track time.
    host=browser.new_page();host.on('pageerror',lambda e:errors.append(str(e)));host.goto(origin+'/?host=1',wait_until='domcontentloaded');host.wait_for_function('hostClaimed')
    host.evaluate('scene=>runMacCommand({action:"take",scene})',page.evaluate('previewScene()'))
    host.evaluate('video.pause();setColourClock(1.2,false)')
    page.wait_for_timeout(100)
    output=browser.new_page(viewport={'width':640,'height':360});output.on('pageerror',lambda e:errors.append(str(e)))
    output.goto(origin+'/output?monitor=1',wait_until='domcontentloaded');output.wait_for_function('ColourSettings.animated(currentColourGrade)&&!colourClock.playing&&video.readyState>=2&&clones.length===1&&clones[0].width>0')
    output.wait_for_timeout(100)
    out=output.evaluate('()=>[...clones[0].getContext("2d").getImageData(clones[0].width/2,clones[0].height/2,1,1).data].slice(0,3)')
    assert close(out,samples['blue']),out
    output.reload(wait_until='domcontentloaded');output.wait_for_function('ColourSettings.animated(currentColourGrade)&&video.readyState>=2&&clones.length===1&&clones[0].width>0');output.wait_for_timeout(100)
    out=output.evaluate('()=>[...clones[0].getContext("2d").getImageData(clones[0].width/2,clones[0].height/2,1,1).data].slice(0,3)');assert close(out,samples['blue'])
    host.close();output.close()
    # Capture the real recorder and inspect two different moments in its decoded video.
    page.locator('.rd-nav [data-screen=prepare]').click();page.evaluate('setPlaybackSpeed(1);setPlaybackRange(null);setColourGrade(animatedLook);setColourClock(0,false)')
    recording=work/'animated.webm'
    def upload(route):
        recording.write_bytes(route.request.post_data_buffer);route.fulfill(status=200,content_type='application/json',body=json.dumps({'ok':True,'filename':'animated-fixture.mp4'}))
    page.route('**/api/convert',upload)
    page.evaluate('video.play();setColourClock(0,true);startRecording()');page.wait_for_timeout(1700)
    with page.expect_response('**/api/convert'):page.evaluate('finalizeRecording()')
    for name,time in [('red','0.2'),('blue','1.2')]:
        filename=work/(name+'.png');subprocess.run([ffmpeg,'-v','error','-y','-ss',time,'-i',str(recording),'-frames:v','1',str(filename)],check=True)
        image=Image.open(filename).convert('RGB');value=image.getpixel((image.width//2,image.height//2));assert close(value,samples[name],8),(name,value,samples)
    page.evaluate('video.pause();setColourClock(.75,false)');gpu=pixel(page)
    page.evaluate("window.restoreColour=colourPipeline.gl.getExtension('WEBGL_lose_context');restoreColour.loseContext()")
    page.wait_for_function('colourPipeline.gl===null');assert close(pixel(page),gpu)
    page.evaluate('restoreColour.restoreContext()');page.wait_for_function('colourPipeline.gl!==null');assert close(pixel(page),gpu)
    for w,h in [(1440,1050),(834,1194),(390,844)]:
        page.set_viewport_size({'width':w,'height':h});assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),w
    assert not errors,errors
    browser.close();print('PASS stable range palette, cancellable analysis, saved animated tracks without donors, independent clocks, seeks, output/reconnect, real recording and GPU fallback.',json.dumps(samples),'Artifacts:',work)
finally:httpd.shutdown();httpd.server_close()
