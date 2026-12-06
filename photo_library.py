"""Original photo copies and named, non-destructive selection recipes."""
import hashlib
import io
import json
import math
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import threading
import uuid
from collections import OrderedDict


ROOT = Path(__file__).resolve().parent
MAX_UPLOAD = 50 * 1024 * 1024


class PhotoSceneConflict(ValueError):
    pass


def crop_rect(value):
    if not isinstance(value, dict):
        raise ValueError('Choose a crop rectangle')
    result = {}
    for key in ('x', 'y', 'width', 'height'):
        number = value.get(key)
        if isinstance(number, bool) or not isinstance(number, (int, float)) or not math.isfinite(number):
            raise ValueError('Crop coordinates must be finite numbers')
        result[key] = float(number)
    x, y, width, height = (result[key] for key in ('x', 'y', 'width', 'height'))
    if x < 0 or y < 0 or width <= 0 or height <= 0 or x + width > 1.000001 or y + height > 1.000001:
        raise ValueError('Keep the crop inside the photo')
    return result


class PhotoLibrary:
    def __init__(self, directory):
        self.directory = Path(directory)
        self.lock = threading.RLock()
        self.preview_lock = threading.Lock()
        self.preview_jobs = threading.Semaphore(2)
        self.previews = OrderedDict()
        self.preview_bytes = 0
        self.import_job = {'state': 'idle', 'message': 'Import copies from the Graff album on your Mac.'}

    def folder(self, ident):
        if not isinstance(ident, str) or not re.fullmatch(r'[a-f0-9]{24}', ident):
            raise ValueError('Invalid photo ID')
        return self.directory / ident

    def scenes(self):
        with self.lock:
            path = self.directory / 'scenes.json'
            return {'scenes': json.loads(path.read_text()) if path.is_file() else []}

    def save_scene(self, payload):
        name = payload.get('name')
        if not isinstance(name, str) or not 1 <= len(name.strip()) <= 100:
            raise ValueError('Give the scene a name up to 100 characters')
        scene = payload.get('scene')
        if not isinstance(scene, dict) or not isinstance(scene.get('objects'), list) or not 1 <= len(scene['objects']) <= 24:
            raise ValueError('A scene needs 1–24 objects')
        def number(value, default, low, high):
            value = default if value is None else value
            if isinstance(value, bool) or not isinstance(value, (int,float)) or not math.isfinite(value) or not low <= value <= high:
                raise ValueError('Scene numbers are outside their supported range')
            return value
        clean = {'enabled': True, 'speed': number(scene.get('speed'),1,.1,4),
                 'seed': int(number(scene.get('seed'),1,1,2147483647)), 'collisions': scene.get('collisions') is not False, 'objects': []}
        ids = set()
        for item in scene['objects']:
            if not isinstance(item, dict):
                raise ValueError('Invalid scene object')
            ident = item.get('id')
            if not isinstance(ident, str) or not re.fullmatch(r'[a-zA-Z0-9_-]{1,64}', ident) or ident in ids:
                raise ValueError('Scene objects need unique IDs')
            ids.add(ident)
            if item.get('geometry') not in ('sphere','box','torus','cylinder','capsule'):
                raise ValueError('Choose a supported photo shape')
            source = item.get('photoSource')
            match = re.fullmatch(r'/photo-asset/([a-f0-9]{24})/([a-f0-9]{24}\.jpg)',source.get('url','')) if isinstance(source,dict) and isinstance(source.get('url'),str) else None
            if not match:
                raise ValueError('Choose a saved photo crop for every object')
            self.asset(*match.groups())
            clean['objects'].append({'id':ident,'geometry':item['geometry'],
                'size':number(item.get('size'),.16,.04,.4), 'speed':number(item.get('speed'),1,.1,3),
                'spin':number(item.get('spin'),24,-90,90),'roughness':number(item.get('roughness'),.18,.025,.65),
                'photoSource':{'url':source['url'],'name':str(source.get('name',''))[:100],
                    'mode':'reflection' if source.get('mode')=='reflection' else 'surface', 'repeat':number(source.get('repeat'),1,.25,8)}})
        ident = payload.get('id') or uuid.uuid4().hex[:24]
        self.folder(ident)
        with self.lock:
            scenes = self.scenes()['scenes']
            existing = next((s for s in scenes if s['id']==ident),None)
            revision = payload.get('revision',0)
            if type(revision) is not int or revision != (existing['revision'] if existing else 0):
                raise PhotoSceneConflict('This scene changed in another window. Save a copy or reload the scene before updating it.')
            saved = {'id':ident,'revision':revision+1,'name':name.strip(),'scene':clean}
            if existing: scenes[scenes.index(existing)] = saved
            else:
                if len(scenes)>=200: raise ValueError('Keep up to 200 saved photo scenes')
                scenes.append(saved)
            self.directory.mkdir(parents=True,exist_ok=True)
            temp = self.directory / 'scenes.json.tmp'
            temp.write_text(json.dumps(scenes,indent=2));temp.replace(self.directory/'scenes.json')
            return saved

    def read(self, ident):
        with self.lock:
            try:
                item = json.loads((self.folder(ident) / 'photo.json').read_text())
                selections = item.get('selections', item.get('crops', []))
                for selection in selections:
                    selection['photoId'] = ident
                    selection['sourceUrl'] = item['url']
                    selection['storage'] = 'selection'
                # Keep older scenes and clients compatible with their selection IDs.
                item['selections'] = item['crops'] = selections
                return item
            except FileNotFoundError:
                raise FileNotFoundError('Photo is no longer available')

    def write(self, folder, data):
        data = dict(data)
        if 'selections' in data:
            data.pop('crops', None)
        temp = folder / 'photo.json.tmp'
        temp.write_text(json.dumps(data, indent=2))
        temp.replace(folder / 'photo.json')

    def list(self):
        with self.lock:
            photos = [self.read(p.parent.name) for p in sorted(self.directory.glob('*/photo.json'))]
            status = dict(self.import_job)
            if status['state'] == 'idle':
                imported = sum(p['origin'] == 'Apple Photos · Graff' for p in photos)
                if imported:
                    status['message'] = f'{imported} Graff photos ready. Import again to add new photos.'
            return {'photos': photos, 'import': status, 'apple_photos_available': sys.platform == 'darwin'}

    def ingest(self, data, name, origin='Uploaded photo'):
        from PIL import Image, ImageOps, UnidentifiedImageError
        if not data or len(data) > MAX_UPLOAD:
            raise ValueError('Choose a photo smaller than 50 MB')
        if not isinstance(name, str) or len(name) > 255:
            raise ValueError('Invalid photo name')
        ident = hashlib.sha256(data).hexdigest()[:24]
        folder = self.folder(ident)
        with self.lock:
            if (folder / 'photo.json').is_file():
                return self.read(ident)
            try:
                image = Image.open(io.BytesIO(data))
                if image.width * image.height > 50_000_000:
                    raise ValueError('Choose a photo with fewer than 50 million pixels')
                image = ImageOps.exif_transpose(image).convert('RGB')
                image.load()
            except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
                raise ValueError('Could not read this photo. Use JPEG, PNG or WebP, or import it from Photos.')
            folder.mkdir(parents=True, exist_ok=True)
            # Preserve the exact imported copy; crops always start from the oriented source.
            (folder / 'imported-original').write_bytes(data)
            image.save(folder / 'source.jpg', quality=95)
            width, height = image.size
            image.thumbnail((360, 280))
            image.save(folder / 'thumbnail.jpg', quality=85)
            item = {'id': ident, 'name': Path(name).name or 'Untitled photo', 'origin': origin,
                    'width': width, 'height': height, 'url': f'/photo-asset/{ident}/source.jpg',
                    'thumbnail': f'/photo-asset/{ident}/thumbnail.jpg', 'selections': []}
            self.write(folder, item)
            self.save_crop(ident, {'name': item['name'][:85] + ' · full photo',
                                   'rect': {'x': 0, 'y': 0, 'width': 1, 'height': 1}})
            return self.read(ident)

    def save_crop(self, ident, payload):
        rect = crop_rect(payload.get('rect'))
        name = payload.get('name', '')
        if not isinstance(name, str) or len(name) > 100:
            raise ValueError('Crop name must be at most 100 characters')
        with self.lock:
            item = self.read(ident)
            folder = self.folder(ident)
            width, height = item['width'], item['height']
            left, top = round(rect['x'] * width), round(rect['y'] * height)
            right = min(width, round((rect['x'] + rect['width']) * width))
            bottom = min(height, round((rect['y'] + rect['height']) * height))
            if right - left < 16 or bottom - top < 16:
                raise ValueError('Select an area at least 16 × 16 pixels')
            crop_id = uuid.uuid4().hex[:24]
            crop = {'id': crop_id, 'photoId': ident, 'name': name.strip() or f'{item["name"]} · selection {len(item["selections"]) + 1}',
                    'rect': rect, 'width': right-left, 'height': bottom-top, 'sourceUrl': item['url'],
                    'storage': 'selection', 'url': f'/photo-asset/{ident}/{crop_id}.jpg'}
            item['selections'].append(crop)
            self.write(folder, item)
            return crop

    def asset(self, ident, name):
        item = self.read(ident)
        if name not in ('source.jpg', 'thumbnail.jpg') and not re.fullmatch(r'[a-f0-9]{24}\.jpg', name):
            raise ValueError('Invalid photo asset')
        if name not in ('source.jpg', 'thumbnail.jpg'):
            if not any(s['id'] == name[:-4] for s in item['selections']):
                raise FileNotFoundError('Photo selection is no longer available')
            name = 'source.jpg'
        path = self.folder(ident) / name
        if not path.is_file():
            raise FileNotFoundError('Photo asset is no longer available')
        return path

    def asset_bytes(self, ident, name, max_size=2048):
        """Render a view from coordinates in memory; never write a selected photo."""
        path = self.asset(ident, name)
        if name in ('source.jpg', 'thumbnail.jpg'):
            return path.read_bytes()
        from PIL import Image
        item = self.read(ident)
        selection = next(s for s in item['selections'] if s['id'] == name[:-4])
        rect = crop_rect(selection['rect'])
        key = (ident, name, max_size, path.stat().st_mtime_ns, tuple(rect.values()))
        with self.preview_jobs:
            with self.preview_lock:
                if key in self.previews:
                    self.previews.move_to_end(key)
                    return self.previews[key]
            with Image.open(path) as image:
                width, height = image.size
                left, top = round(rect['x']*width), round(rect['y']*height)
                right = min(width, round((rect['x']+rect['width'])*width))
                bottom = min(height, round((rect['y']+rect['height'])*height))
                view = image.crop((left,top,right,bottom))
            view.thumbnail((max_size,max_size))
            stream = io.BytesIO(); view.save(stream, 'JPEG', quality=94)
            data = stream.getvalue()
            with self.preview_lock:
                if key not in self.previews:
                    self.previews[key] = data; self.preview_bytes += len(data)
                    while len(self.previews)>64 or self.preview_bytes>32*1024*1024:
                        _, old = self.previews.popitem(last=False); self.preview_bytes -= len(old)
            return data

    def start_import(self):
        if sys.platform != 'darwin':
            raise ValueError('Apple Photos import runs on the Mac. You can also upload image files.')
        with self.lock:
            if self.import_job['state'] == 'running':
                return dict(self.import_job)
            self.import_job = {'state': 'running', 'message': 'Exporting copies from Graff. Allow Photos automation if macOS asks.', 'imported': 0}
            threading.Thread(target=self._import_graff, daemon=True).start()
            return dict(self.import_job)

    def _import_graff(self):
        imported, skipped = 0, 0
        try:
            self.directory.mkdir(parents=True, exist_ok=True)
            with tempfile.TemporaryDirectory(prefix='.graff-import-', dir=self.directory) as staging:
                result = subprocess.run(['/usr/bin/osascript', str(ROOT / 'scripts/export_graff.applescript'), staging],
                                        capture_output=True, text=True, timeout=1800)
                if result.returncode:
                    message = result.stderr.strip()
                    if '-1743' in message:
                        raise ValueError('Photos access was denied. Allow this app to control Photos in System Settings → Privacy & Security → Automation, then retry.')
                    raise ValueError('Could not export Graff from Photos: ' + message[-450:])
                files = [p for p in Path(staging).rglob('*') if p.is_file()]
                for path in files:
                    if path.suffix.lower() not in ('.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif', '.tif', '.tiff'):
                        skipped += 1
                        continue
                    try:
                        self.ingest(path.read_bytes(), path.name, 'Apple Photos · Graff')
                        imported += 1
                    except ValueError:
                        skipped += 1
                    with self.lock:
                        self.import_job.update(imported=imported, message=f'Importing Graff: {imported} photos ready…')
            with self.lock:
                self.import_job = {'state': 'complete', 'imported': imported, 'skipped': skipped,
                                   'message': f'Graff import finished: {imported} photos ready, {skipped} files skipped. Existing copies are reused.'}
        except Exception as error:
            with self.lock:
                self.import_job = {'state': 'error', 'imported': imported, 'message': str(error)}
