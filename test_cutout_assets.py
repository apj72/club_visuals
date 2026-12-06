"""Mask geometry, project revision and offline publication contracts."""
import copy
import json
from pathlib import Path
import subprocess
import tempfile
import threading
import time
import unittest
from cutout_assets import CutoutAssets, CutoutConflict, mask_at, raster_mask, validate_project


def project():
    return {'version':1,'name':'Dancer','source':{'filename':'subject.mp4','in':0,'out':2},'background':'background.mp4',
            'mask':{'type':'rectangle','feather':0,'keyframes':[
                {'at':0,'points':[[.1,.2],[.4,.8]],'opacity':1},
                {'at':1,'points':[[.6,.2],[.9,.8]],'opacity':1}]}}


class MaskTests(unittest.TestCase):
    def test_interpolation_matches_javascript_and_is_repeatable(self):
        mask=project()['mask'];samples=[0,.25,.5,1,1.9]
        expected=[mask_at(mask,t) for t in samples]
        result=json.loads(subprocess.check_output(['node','-e',"const C=require('./cutout_settings');const data=JSON.parse(process.argv[1]);process.stdout.write(JSON.stringify(data.times.map(t=>C.at(data.mask,t))))",json.dumps({'mask':mask,'times':samples})],cwd=Path(__file__).parent))
        self.assertEqual(expected,result);self.assertEqual(mask_at(mask,.5)['points'],[[.35,.2],[.65,.8]])
        for shape in ['rectangle','ellipse','polygon']:
            current=copy.deepcopy(mask);current['type']=shape
            if shape=='polygon':
                current['keyframes']=[{'at':0,'points':[[.2,.2],[.8,.2],[.5,.8]],'opacity':1}]
            image=raster_mask(current,.5,100,100)
            self.assertEqual(image.getpixel((50,40)),255);self.assertEqual(image.getpixel((0,0)),0)

    def test_feather_and_hidden_frames_retain_valid_alpha(self):
        mask=project()['mask'];mask['feather']=.03
        image=raster_mask(mask,0,100,100)
        self.assertGreater(image.getpixel((10,50)),0);self.assertLess(image.getpixel((10,50)),255)
        mask['keyframes'][0]['opacity']=0
        self.assertEqual(raster_mask(mask,0,100,100).getextrema(),(0,0))

    def test_reject_invalid_or_ambiguous_projects(self):
        for edit in [lambda g:g.update(version=True),lambda g:g['source'].update(filename='../file.mp4'),lambda g:g['source'].update(out=90.01),lambda g:g['mask'].update(type='person'),lambda g:g['mask'].update(feather=float('nan')),lambda g:g['mask']['keyframes'][0].update(at=.1),lambda g:g['mask']['keyframes'][1].update(at=0),lambda g:g['mask']['keyframes'][1].update(points=[[.1,.1]]),lambda g:g['mask']['keyframes'][0]['points'][0].__setitem__(0,2),lambda g:g.update(background='/tmp/bg.mp4')]:
            value=project();edit(value)
            with self.assertRaises(ValueError):validate_project(value)

    def test_source_range_accepts_the_ninety_second_limit(self):
        value=project();value['source']['out']=90
        self.assertEqual(validate_project(value)['source']['out'],90)

    def test_atomic_revisions_keep_previous_prepared_asset_and_saved_state(self):
        with tempfile.TemporaryDirectory() as directory:
            store=CutoutAssets(Path(directory)/'cutouts',lambda n:Path(directory)/n,lambda:'ffmpeg')
            first=store.save(project());stale=copy.deepcopy(first)
            first['name']='Changed';saved=store.save(first)
            with self.assertRaises(CutoutConflict):store.save(stale)
            self.assertEqual(store.read(saved['id'])['name'],'Changed')
            self.assertEqual(store.list()[0]['revision'],2)
            with self.assertRaises(ValueError):store.read('../outside')
            with self.assertRaises(FileNotFoundError):store.asset(saved['id'],'a'*32,'mixed.mp4')
            with self.assertRaises(ValueError):store.asset(saved['id'],'../bad','mixed.mp4')
            with self.assertRaises(ValueError):store.asset(saved['id'],'a'*32,'../project.json')

    def test_queued_cancel_and_restart_leave_saved_mask(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory);(root/'subject.mp4').write_bytes(b'fixture');(root/'background.mp4').write_bytes(b'fixture')
            store=CutoutAssets(root/'cutouts',lambda n:root/n,lambda:'ffmpeg')
            saved=store.save(project());store.encoder.acquire()
            state=store.prepare(saved['id'],saved['revision']);self.assertEqual(state['status'],'queued')
            store.cancel(saved['id'])
            deadline=time.monotonic()+3
            while store.status(saved['id'])['status']!='cancelled' and time.monotonic()<deadline:time.sleep(.02)
            store.encoder.release();self.assertEqual(store.status(saved['id'])['status'],'cancelled')
            self.assertEqual(store.read(saved['id'])['mask'],saved['mask'])
            path=store.folder(saved['id'])/'job.json';path.write_text(json.dumps({'status':'running','progress':.5}))
            other=CutoutAssets(root/'cutouts',lambda n:root/n,lambda:'ffmpeg')
            self.assertEqual(other.status(saved['id'])['status'],'interrupted')


if __name__=='__main__':unittest.main()
