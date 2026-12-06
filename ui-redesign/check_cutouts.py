"""Isolated manual mask editing, real offline encoding and library reuse."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import time
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parent.parent
sys.path.insert(0,str(ROOT/'showcase'))
from runtime import fixture
from cutout_assets import CutoutAssets

v,httpd,origin,work=fixture();media=work/'media';media.mkdir()
v.CONFIG_FILE.write_text(json.dumps({'download_dir':str(media)}))
v.CUTOUTS=CutoutAssets(work/'cutouts',v.resolve_video_path,v.find_working_ffmpeg)
ffmpeg=v.find_working_ffmpeg()
for name,colour in [('subject.mp4','red'),('background.mp4','blue')]:
    subprocess.run([ffmpeg,'-v','error','-y','-f','lavfi','-i',f'color=c={colour}:s=320x180:r=30:d=2','-c:v','libx264','-pix_fmt','yuv420p',str(media/name)],check=True)
before={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in media.glob('*.mp4')}
errors=[]
def drag(page,start,end):
    box=page.locator('#stage').bounding_box()
    def position(p):return box['x']+p[0]*box['width'],box['y']+p[1]*box['height']
    page.mouse.move(*position(start));page.mouse.down();page.mouse.move(*position(end),steps=8);page.mouse.up()
def points(page):return page.evaluate('CutoutStudio.project.mask.keyframes')
def pixels(page):return page.locator('#stage').evaluate('c=>[80,240].map(x=>[...c.getContext("2d").getImageData(x,90,1,1).data].slice(0,3))')
def red(p):return p[0]>200 and p[2]<20
def blue(p):return p[2]>200 and p[0]<20
try:
 with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,executable_path='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
    page=browser.new_page(viewport={'width':1440,'height':1050});page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
    page.goto(origin+'/#library',wait_until='domcontentloaded');page.locator('#cutoutStudioAccess').click();page.wait_for_url('**/cutouts')
    page.locator('#source').click();page.wait_for_selector('#videoGrid button');assert page.locator('#videoGrid img').count()==2
    page.locator('#videoSearch').fill('no-match');assert page.locator('#videoGrid button').count()==0
    page.locator('#videoSearch').fill('');page.locator('#videoGrid [data-filename="subject.mp4"]').click()
    page.wait_for_function('CutoutStudio.project?.source.filename==="subject.mp4"&&!document.getElementById("prepare").disabled')
    page.locator('#sourceOut').fill('2');page.locator('#sourceOut').press('Tab')
    page.locator('#shape').select_option('polygon');assert len(points(page)[0]['points'])==6
    # Insert a vertex along the top edge at every keyframe, then remove it.
    box=page.locator('#stage').bounding_box();page.mouse.dblclick(box['x']+.5*box['width'],box['y']+.1*box['height'])
    assert len(points(page)[0]['points'])==7
    page.keyboard.press('Delete');assert len(points(page)[0]['points'])==6
    page.locator('#shape').select_option('rectangle')
    drag(page,(.25,.1),(.1,.2));drag(page,(.75,.9),(.4,.8))
    first=points(page)[0];assert abs(first['points'][0][0]-.1)<.01,first
    page.evaluate('CutoutStudio.seek(1)');drag(page,(.1,.2),(.6,.2));drag(page,(.4,.8),(.9,.8))
    assert len(points(page))==2,points(page)
    page.locator('#undo').click();assert points(page)[1]['points'][1][0]<.5
    page.locator('#redo').click();assert points(page)[1]['points'][1][0]>.85
    page.locator('#background').click();page.locator('#videoGrid [data-filename="background.mp4"]').click()
    page.locator('#showHandles').uncheck();page.evaluate('CutoutStudio.seek(0)');page.wait_for_timeout(200)
    a=pixels(page);assert red(a[0]) and blue(a[1]),a
    page.evaluate('CutoutStudio.seek(1)');page.wait_for_timeout(200);b=pixels(page);assert blue(b[0]) and red(b[1]),b
    page.locator('#name').fill('Travelling dancer');page.locator('#name').press('Tab');page.locator('#save').click()
    page.wait_for_function('CutoutStudio.project?.revision===1');ident=page.evaluate('CutoutStudio.project.id')
    assert not v.STATE_SNAPSHOT
    page.locator('#prepare').click();page.wait_for_function('CutoutStudio.job?.status==="complete"||CutoutStudio.job?.status==="failed"',timeout=90000)
    assert page.evaluate('CutoutStudio.job.status')=='complete',page.locator('#jobStatus').inner_text()
    prepared=v.CUTOUTS.read(ident)['prepared'];assert prepared['frames']==60,prepared
    for at,test in [('0.0',lambda a,b:red(a) and blue(b)),('1.0',lambda a,b:blue(a) and red(b))]:
        output=work/('frame-'+at+'.png');subprocess.run([ffmpeg,'-v','error','-y','-ss',at,'-i',str(v.CUTOUTS.asset(ident,prepared['renderId'],'mixed.mp4')),'-frames:v','1',str(output)],check=True)
        image=Image.open(output).convert('RGB');assert test(image.getpixel((80,90)),image.getpixel((240,90))),at
    thumb=Image.open(v.CUTOUTS.asset(ident,prepared['renderId'],'thumbnail.png'));assert thumb.mode=='RGBA';assert thumb.getpixel((0,0))[3]==0
    # Reload the exact editable mask, rather than just its baked preview.
    page.reload(wait_until='domcontentloaded');page.locator('#projects [data-project="'+ident+'"]').click()
    page.wait_for_function('CutoutStudio.project?.id==="'+ident+'"&&!document.getElementById("prepare").disabled')
    assert len(points(page))==2;assert page.locator('#name').input_value()=='Travelling dancer'
    page.locator('#importMix').click();page.wait_for_function('document.getElementById("message").textContent.includes("Mixed video added")')
    imported=list(media.glob('cutout_*.mp4'));assert len(imported)==1
    page.locator('#importMix').click();page.wait_for_function('document.getElementById("message").textContent.includes("already in the library")');assert len(list(media.glob('cutout_*.mp4')))==1
    # A failed replacement preserves the previous playable render.
    (media/'background.mp4').rename(media/'background-away.mp4')
    result=page.request.post(origin+'/api/cutouts/'+ident+'/prepare',data={'revision':1});assert result.status==404
    assert v.CUTOUTS.read(ident)['prepared']==prepared
    (media/'background-away.mp4').rename(media/'background.mp4')
    # Queue/cancel a replacement through the real API.
    v.CUTOUTS.encoder.acquire()
    try:
        result=page.request.post(origin+'/api/cutouts/'+ident+'/prepare',data={'revision':1});assert result.ok
        assert page.request.post(origin+'/api/cutouts/'+ident+'/cancel',data={}).ok
        deadline=time.monotonic()+4
        while v.CUTOUTS.status(ident)['status']!='cancelled' and time.monotonic()<deadline:time.sleep(.05)
        assert v.CUTOUTS.status(ident)['status']=='cancelled'
    finally:v.CUTOUTS.encoder.release()
    assert v.CUTOUTS.read(ident)['prepared']==prepared
    assert page.request.get(origin+'/api/cutouts/not-an-id').status==400
    assert page.request.get(origin+'/api/cutouts/%2e%2e').status in (400,404)
    assert page.request.get(origin+'/cutout-asset/'+ident+'/bad/mixed.mp4').status==400
    assert not v.STATE_SNAPSHOT
    for name,digest in before.items():assert hashlib.sha256((media/name).read_bytes()).hexdigest()==digest
    for width,height in [(1440,1050),(834,1194),(390,844)]:
        page.set_viewport_size({'width':width,'height':height});page.wait_for_timeout(100)
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),width
        page.locator('#source').click();page.locator('#videoGrid button').first.wait_for();box=page.locator('#videoPicker').bounding_box()
        assert box['x']>=0 and box['x']+box['width']<=width+1,(width,box)
        page.keyboard.press('Escape')
    page.set_viewport_size({'width':1440,'height':1050});page.evaluate('CutoutStudio.seek(.5)');page.locator('#showHandles').check();page.wait_for_timeout(200)
    page.evaluate('window.scrollTo(0,0)');page.screenshot(path=str(work/'cutout-studio.png'))
    assert not errors,errors
    browser.close();print('PASS mask drawing/keyframes/undo/polygon points; composition review, saved/reloaded projects, actual packed/mixed encoding, transparent thumbnail, safe library import, cancel/failure retention and responsive UI. Artifacts:',work)
finally:httpd.shutdown();httpd.server_close()
