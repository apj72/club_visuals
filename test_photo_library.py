"""Photo copies, immutable crops, import status and local API contracts."""
import hashlib
import io
import json
from pathlib import Path
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from unittest.mock import patch
from PIL import Image
import server
from photo_library import PhotoLibrary, PhotoSceneConflict, crop_rect


class PhotoLibraryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.store = PhotoLibrary(self.root / 'photos')
        image = Image.new('RGB', (400, 300), 'red')
        image.paste('blue', (200, 0, 400, 300))
        stream = io.BytesIO(); image.save(stream, 'PNG'); self.data = stream.getvalue()

    def tearDown(self):
        self.temp.cleanup()

    def test_copies_original_and_saves_reusable_immutable_crops(self):
        photo = self.store.ingest(self.data, 'art <b>.png')
        self.assertEqual(photo['name'], 'art <b>.png')
        self.assertEqual(self.store.folder(photo['id']).joinpath('imported-original').read_bytes(), self.data)
        full = photo['crops'][0]
        full_hash = hashlib.sha256(self.store.asset(photo['id'], 'source.jpg').read_bytes()).digest()
        before_files = set(self.store.folder(photo['id']).iterdir())
        right = self.store.save_crop(photo['id'], {'name': 'Blue detail', 'rect': {'x':.5,'y':0,'width':.5,'height':1}})
        self.assertEqual(set(self.store.folder(photo['id']).iterdir()),before_files)
        metadata=json.loads((self.store.folder(photo['id'])/'photo.json').read_text())
        self.assertNotIn('crops',metadata)
        self.assertEqual(len(metadata['selections']),2)
        self.assertEqual(metadata['selections'][-1]['sourceUrl'],photo['url'])
        with Image.open(io.BytesIO(self.store.asset_bytes(photo['id'], right['id'] + '.jpg'))) as crop:
            self.assertEqual(crop.size, (200, 300))
            r, g, b = crop.getpixel((100,150)); self.assertGreater(b, r + 200)
        self.assertEqual(hashlib.sha256(self.store.asset(photo['id'], 'source.jpg').read_bytes()).digest(), full_hash)
        again = self.store.ingest(self.data, 'duplicate.png')
        self.assertEqual(len(again['crops']), 2)
        self.assertEqual(len(self.store.list()['photos']), 1)
        self.assertEqual(PhotoLibrary(self.store.directory).read(photo['id'])['crops'][1], right)

    def test_orientation_is_applied_before_cropping(self):
        image = Image.new('RGB',(120,80),'white'); exif = image.getexif(); exif[274] = 6
        stream = io.BytesIO(); image.save(stream, 'JPEG', exif=exif)
        photo = self.store.ingest(stream.getvalue(), 'rotated.jpg')
        self.assertEqual((photo['width'],photo['height']), (80,120))

    def test_new_shapes_and_small_selection_thumbnails(self):
        photo=self.store.ingest(self.data,'Shapes.png')
        selection=photo['selections'][0]
        before=set(self.store.folder(photo['id']).iterdir())
        for geometry in ('torus','cylinder','capsule'):
            saved=self.store.save_scene({'name':geometry,'scene':{'objects':[{'id':'object','geometry':geometry,'photoSource':selection}]}})
            self.assertEqual(saved['scene']['objects'][0]['geometry'],geometry)
        with Image.open(io.BytesIO(self.store.asset_bytes(photo['id'],selection['id']+'.jpg',160))) as image:
            self.assertLessEqual(max(image.size),160)
        self.assertEqual(set(self.store.folder(photo['id']).iterdir()),before)

    def test_legacy_selection_ids_render_from_the_original_without_derivative_files(self):
        photo=self.store.ingest(self.data,'Legacy photo.png')
        selection=self.store.save_crop(photo['id'],{'name':'Old detail','rect':{'x':.5,'y':0,'width':.5,'height':1}})
        folder=self.store.folder(photo['id']);metadata=json.loads((folder/'photo.json').read_text())
        metadata['crops']=metadata.pop('selections')
        (folder/'photo.json').write_text(json.dumps(metadata))
        restored=self.store.read(photo['id'])
        self.assertEqual(restored['selections'][-1]['id'],selection['id'])
        self.assertEqual(restored['selections'][-1]['rect'],selection['rect'])
        self.assertFalse((folder/(selection['id']+'.jpg')).exists())
        with Image.open(io.BytesIO(self.store.asset_bytes(photo['id'],selection['id']+'.jpg'))) as image:
            self.assertEqual(image.size,(200,300))
            r,g,b=image.getpixel((100,150));self.assertGreater(b,r+200)

    def test_scenes_keep_distinct_materials_sizes_and_reject_stale_saves(self):
        photo = self.store.ingest(self.data, 'art.png')
        detail = self.store.save_crop(photo['id'], {'name':'Detail','rect':{'x':.5,'y':0,'width':.5,'height':1}})
        objects = [{'id':'sphere','geometry':'sphere','size':.12,'photoSource':photo['crops'][0]},
                   {'id':'cube','geometry':'box','size':.24,'photoSource':detail}]
        payload = {'name':'Graff mix','scene':{'objects':objects,'enabled':True,'speed':1.4,'seed':10}}
        saved = self.store.save_scene(payload)
        self.assertEqual(saved['revision'],1)
        restored = PhotoLibrary(self.store.directory).scenes()['scenes'][0]
        self.assertEqual([o['size'] for o in restored['scene']['objects']],[.12,.24])
        self.assertNotEqual(restored['scene']['objects'][0]['photoSource']['url'],restored['scene']['objects'][1]['photoSource']['url'])
        updated = self.store.save_scene({**payload,'id':saved['id'],'revision':1})
        self.assertEqual(updated['revision'],2)
        with self.assertRaises(PhotoSceneConflict): self.store.save_scene({**payload,'id':saved['id'],'revision':1})
        self.assertEqual(self.store.scenes()['scenes'][0]['revision'],2)
        for invalid in ([],objects*13,[{**objects[0],'photoSource':{'url':'/etc/passwd'}}],
                        [{**objects[0],'size':float('nan')}],[objects[0],objects[0]]):
            with self.assertRaises(ValueError): self.store.save_scene({'name':'Invalid','scene':{'objects':invalid}})

    def test_crop_rejects_outside_nonfinite_and_tiny_selections(self):
        photo = self.store.ingest(self.data, 'art.png')
        for value in (None, {}, {'x':float('nan'),'y':0,'width':1,'height':1},
                      {'x':-.1,'y':0,'width':1,'height':1}, {'x':.5,'y':0,'width':1,'height':1},
                      {'x':False,'y':0,'width':1,'height':1}):
            with self.subTest(value=value), self.assertRaises(ValueError): crop_rect(value)
        with self.assertRaises(ValueError):
            self.store.save_crop(photo['id'], {'rect':{'x':0,'y':0,'width':.001,'height':1}})
        for ident, name in (('../outside','source.jpg'), (photo['id'],'../photo.json'), (photo['id'],'photo.json')):
            with self.assertRaises(ValueError): self.store.asset(ident, name)
        with self.assertRaises(ValueError): self.store.ingest(b'not an image','bad.png')

    def test_graff_import_exports_copies_and_reuses_them(self):
        def exported(command, **kwargs):
            self.assertEqual(command[0], '/usr/bin/osascript')
            self.assertTrue(command[1].endswith('export_graff.applescript'))
            (Path(command[2])/'art.png').write_bytes(self.data)
            (Path(command[2])/'movie.mov').write_bytes(b'not a photo')
            return type('Result', (), {'returncode':0})()
        with patch('photo_library.subprocess.run', side_effect=exported):
            self.store._import_graff(); self.store._import_graff()
        self.assertEqual(self.store.import_job['state'], 'complete')
        self.assertEqual(self.store.import_job['imported'], 1)
        self.assertEqual(self.store.import_job['skipped'], 1)
        self.assertEqual(self.store.list()['photos'][0]['origin'], 'Apple Photos · Graff')
        self.assertEqual(len(self.store.list()['photos']),1)


class PhotoRoutesTests(PhotoLibraryTests):
    def setUp(self):
        super().setUp()
        self.photo_patch = patch.object(server, 'PHOTOS', self.store); self.photo_patch.start()
        self.addCleanup(self.photo_patch.stop)
        self.httpd = server.ThreadedHTTPServer(('127.0.0.1',0), server.Handler)
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        self.origin = f'http://127.0.0.1:{self.httpd.server_port}'

    def tearDown(self):
        self.httpd.shutdown(); self.httpd.server_close(); super().tearDown()

    def test_upload_crop_asset_roundtrip_and_bad_payload(self):
        request = urllib.request.Request(self.origin+'/api/photos/upload',data=self.data,headers={'X-Photo-Name':'graff.png'})
        with urllib.request.urlopen(request) as response: photo=json.load(response)
        payload = {'name':'Detail','rect':{'x':.5,'y':0,'width':.5,'height':1}}
        request = urllib.request.Request(self.origin+'/api/photos/'+photo['id']+'/crops',data=json.dumps(payload).encode())
        with urllib.request.urlopen(request) as response: crop=json.load(response)
        with urllib.request.urlopen(self.origin+crop['url']) as response:
            self.assertEqual(response.headers['Content-Type'],'image/jpeg')
            self.assertEqual(Image.open(io.BytesIO(response.read())).size,(200,300))
        with urllib.request.urlopen(self.origin+'/api/photos') as response:
            self.assertEqual(json.load(response)['photos'][0]['crops'][-1],crop)
        request = urllib.request.Request(self.origin+'/api/photos/'+photo['id']+'/crops',data=b'[]')
        with self.assertRaises(urllib.error.HTTPError) as caught: urllib.request.urlopen(request)
        self.assertEqual(caught.exception.code,400)


if __name__ == '__main__': unittest.main()
