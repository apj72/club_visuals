"""Editable manual masks and cancellable, offline RGB/matte preparation.

Projects and successful renders are separate revisions: a failed replacement
never destroys the last playable asset. No model runs in the live player.
"""
import copy
import filecmp
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import threading
import time
import uuid


class CutoutConflict(ValueError):
    pass


def number(value, low, high, label):
    if type(value) not in (int, float) or not math.isfinite(value) or not low <= value <= high:
        raise ValueError(f'{label} must be between {low} and {high}')
    return value


def filename(value):
    if not isinstance(value, str) or len(value) > 255 or not value or re.search(r'[/\\\x00]', value) or not value.lower().endswith('.mp4'):
        raise ValueError('Choose an MP4 video from the library')
    return value


def validate_project(value):
    if not isinstance(value, dict) or value.get('version') != 1 or type(value.get('version')) is not int:
        raise ValueError('Unsupported cutout project version')
    name = value.get('name')
    if not isinstance(name, str) or not 1 <= len(name.strip()) <= 80:
        raise ValueError('Give the cutout a name (up to 80 characters)')
    source = value.get('source')
    if not isinstance(source, dict):
        raise ValueError('Choose a source video')
    start = number(source.get('in'), 0, 86400, 'Source In')
    end = number(source.get('out'), 0, 86400, 'Source Out')
    if not .1 - 1e-9 <= end - start <= 90 + 1e-9:
        raise ValueError('Prepare a range between 0.1 and 90 seconds')
    mask = value.get('mask')
    if not isinstance(mask, dict) or mask.get('type') not in ('rectangle', 'ellipse', 'polygon'):
        raise ValueError('Choose a rectangle, ellipse or polygon mask')
    frames = mask.get('keyframes')
    if not isinstance(frames, list) or not 1 <= len(frames) <= 300:
        raise ValueError('Use 1–300 mask keyframes')
    clean, previous, count = [], -1, None
    for frame in frames:
        if not isinstance(frame, dict):
            raise ValueError('Invalid mask keyframe')
        at = number(frame.get('at'), 0, end - start, 'Keyframe time')
        points = frame.get('points')
        if (not isinstance(points, list) or not (3 <= len(points) <= 32 if mask['type'] == 'polygon' else len(points) == 2)
                or (count is not None and count != len(points)) or at <= previous):
            raise ValueError('Keyframes need increasing times and the same number of mask points')
        positions = []
        for p in points:
            if not isinstance(p, list) or len(p) != 2:
                raise ValueError('Invalid mask point')
            positions.append([number(p[0], 0, 1, 'Point X'), number(p[1], 0, 1, 'Point Y')])
        clean.append({'at': at, 'points': positions, 'opacity': number(frame.get('opacity', 1), 0, 1, 'Mask opacity')})
        previous, count = at, len(points)
    if clean[0]['at'] != 0:
        raise ValueError('The first mask keyframe must start at zero')
    background = value.get('background')
    if background is not None:
        background = filename(background)
    return {'version': 1, 'name': name.strip(), 'source': {'filename': filename(source.get('filename')), 'in': start, 'out': end},
            'mask': {'type': mask['type'], 'feather': number(mask.get('feather', 0), 0, .05, 'Mask feather'), 'keyframes': clean}, 'background': background}


def mask_at(mask, seconds):
    frames = mask['keyframes']
    a = frames[0]
    for b in frames[1:]:
        if seconds < b['at']:
            mix = max(0, min(1, (seconds - a['at']) / (b['at'] - a['at'])))
            return {'points': [[x + (u - x) * mix, y + (v - y) * mix] for (x, y), (u, v) in zip(a['points'], b['points'])],
                    'opacity': a['opacity'] + (b['opacity'] - a['opacity']) * mix}
        a = b
    return copy.deepcopy(a)


def raster_mask(mask, seconds, width, height):
    from PIL import Image, ImageDraw, ImageFilter
    scale = 2
    image = Image.new('L', (width * scale, height * scale))
    state = mask_at(mask, seconds)
    points = [(round(x * width * scale), round(y * height * scale)) for x, y in state['points']]
    draw = ImageDraw.Draw(image)
    fill = round(255 * state['opacity'])
    if mask['type'] == 'polygon':
        draw.polygon(points, fill=fill)
    else:
        a, b = points
        bounds = (min(a[0], b[0]), min(a[1], b[1]), max(a[0], b[0]), max(a[1], b[1]))
        (draw.ellipse if mask['type'] == 'ellipse' else draw.rectangle)(bounds, fill=fill)
    if mask['feather']:
        image = image.filter(ImageFilter.GaussianBlur(mask['feather'] * min(width, height) * scale))
    return image.resize((width, height), Image.Resampling.LANCZOS)


def atomic_json(path, value):
    temp = path.with_name(path.name + '.' + uuid.uuid4().hex + '.tmp')
    try:
        with temp.open('w') as out:
            json.dump(value, out, indent=2); out.flush(); os.fsync(out.fileno())
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)


class CutoutAssets:
    def __init__(self, directory, resolve, ffmpeg):
        self.directory = Path(directory)
        self.resolve = resolve
        self.ffmpeg = ffmpeg
        self.lock = threading.RLock()
        self.encoder = threading.Semaphore(1)
        self.jobs = {}

    def folder(self, ident):
        if not isinstance(ident, str) or not re.fullmatch(r'[a-f0-9]{32}', ident):
            raise ValueError('Invalid cutout ID')
        folder = self.directory / ident
        if folder.is_symlink():
            raise ValueError('Invalid cutout folder')
        return folder

    def media(self, name):
        path = Path(self.resolve(filename(name)))
        if not path.is_file():
            raise FileNotFoundError('Source or background video is missing from the library')
        return path

    def probe(self, name):
        path = self.media(name)
        ffmpeg = self.ffmpeg()
        if not ffmpeg:
            raise ValueError('FFmpeg is required for cutouts')
        # The ffprobe beside the working FFmpeg understands the same codecs.
        sibling = Path(shutil.which(ffmpeg) or ffmpeg).with_name('ffprobe')
        probe = str(sibling) if sibling.is_file() else 'ffprobe'
        try:
            result = subprocess.run([probe, '-v', 'error', '-select_streams', 'v:0', '-show_entries',
                'stream=width,height,duration:stream_side_data=rotation:format=duration', '-of', 'json', str(path)], capture_output=True, timeout=15)
        except (subprocess.TimeoutExpired, OSError):
            raise ValueError('Could not probe this video. Check that FFmpeg and ffprobe are installed.') from None
        try:
            data = json.loads(result.stdout); stream = data['streams'][0]
            duration = float(stream.get('duration', data.get('format', {}).get('duration', 0)))
            w, h = int(stream['width']), int(stream['height'])
            rotation = next((float(x['rotation']) for x in stream.get('side_data_list', []) if 'rotation' in x), 0)
            if round(rotation / 90) % 2:
                w, h = h, w
            if result.returncode or not math.isfinite(duration) or not 0 < duration <= 86400 or min(w, h) < 2:
                raise ValueError()
        except (ValueError, KeyError, IndexError, TypeError):
            raise ValueError('Could not read the video dimensions and duration') from None
        stat = path.stat()
        return {'duration': duration, 'width': w, 'height': h,
                'fingerprint': hashlib.sha256(f'{path.resolve()}:{stat.st_size}:{stat.st_mtime_ns}'.encode()).hexdigest()}

    def read(self, ident):
        with self.lock:
            path = self.folder(ident) / 'project.json'
            if not path.is_file():
                raise FileNotFoundError('Cutout project not found')
            return json.loads(path.read_text())

    def list(self):
        with self.lock:
            result = []
            for path in self.directory.glob('*/project.json'):
                if path.parent.is_symlink() or not re.fullmatch(r'[a-f0-9]{32}', path.parent.name):
                    continue
                try:
                    value = self.read(path.parent.name)
                    result.append({'id': value['id'], 'name': value['name'], 'revision': value['revision'], 'updated': value['updated'],
                                   'source': value['source'], 'prepared': value.get('prepared'), 'job': self.status(value['id']),
                                   'tracking': self.track_status(value['id'])})
                except (ValueError, OSError, KeyError):
                    continue
            return sorted(result, key=lambda x: x['updated'], reverse=True)

    def rename(self, ident, name):
        if not isinstance(name, str) or not 1 <= len(name.strip()) <= 80:
            raise ValueError('Give the cutout a name (up to 80 characters)')
        with self.lock:
            project = self.read(ident)
            project['name'] = name.strip()
            project['revision'] += 1
            project['updated'] = time.time()
            if project.get('prepared'):
                project['prepared']['revision'] = project['revision']
            atomic_json(self.folder(ident) / 'project.json', project)
            return project

    def delete(self, ident):
        with self.lock:
            folder = self.folder(ident)
            project = self.read(ident)
            job = self.jobs.get(ident)
            if job and job['state'].get('status') in ('queued', 'running', 'cancelling'):
                raise CutoutConflict('Cancel the active preparation before deleting this cutout.')
            track = self.track_status(ident)
            if track.get('status') in ('queued', 'running', 'loading', 'tracking'):
                raise CutoutConflict('Wait for subject tracking to finish before deleting this cutout.')
            shutil.rmtree(folder)
            self.jobs.pop(ident, None)
            return {'id': project['id'], 'deleted': True}

    def save(self, payload):
        value = validate_project(payload)
        with self.lock:
            ident = payload.get('id')
            if ident:
                previous = self.read(ident)
                if type(payload.get('revision')) is not int or payload['revision'] != previous['revision']:
                    raise CutoutConflict('This cutout changed on another screen. Reload the saved project before saving.')
            else:
                ident, previous = uuid.uuid4().hex, {'revision': 0}
            value.update(id=ident, revision=previous['revision'] + 1, updated=time.time())
            if previous.get('prepared'):
                value['prepared'] = previous['prepared']
            folder = self.folder(ident); folder.mkdir(parents=True, exist_ok=True)
            atomic_json(folder / 'project.json', value)
            return value

    def status(self, ident):
        with self.lock:
            job = self.jobs.get(ident)
            if job:
                return copy.deepcopy(job['state'])
            path = self.folder(ident) / 'job.json'
            if not path.is_file():
                return {'status': 'idle', 'progress': 0}
            state = json.loads(path.read_text())
            if state['status'] in ('queued', 'running', 'cancelling'):
                state.update(status='interrupted', message='Preparation was interrupted. Prepare again from the saved mask.')
            return state

    def track_status(self, ident):
        path=self.folder(ident)/'tracking'/'status.json'
        if not path.is_file():return {'status':'idle','progress':0,'message':'Draw a loose loop around the subject to start.'}
        return json.loads(path.read_text())

    def save_tracking_prompts(self,ident,payload):
        project=self.read(ident);prompts=payload.get('prompts')
        if not isinstance(prompts,list) or len(prompts)>120:raise ValueError('Use up to 120 person-selection/correction clicks')
        clean=[]
        for prompt in prompts:
            if not isinstance(prompt,dict):raise ValueError('Invalid person-selection prompt')
            at=number(prompt.get('time'),0,project['source']['out']-project['source']['in'],'Click time')
            points=[]
            raw_points=prompt.get('points',[])
            if not isinstance(raw_points,list):raise ValueError('Invalid click corrections')
            for point in raw_points:
                if not isinstance(point,dict) or point.get('label') not in (0,1):raise ValueError('Use positive person clicks or negative background clicks')
                points.append({'x':number(point.get('x'),0,1,'Click X'),'y':number(point.get('y'),0,1,'Click Y'),'label':point['label']})
            raw_outline=prompt.get('outline')
            outline=None
            if raw_outline is not None:
                if not isinstance(raw_outline,list) or not 3<=len(raw_outline)<=256:raise ValueError('Draw an outline with 3–256 points')
                outline=[]
                for point in raw_outline:
                    if not isinstance(point,list) or len(point)!=2:raise ValueError('Invalid outline point')
                    outline.append([number(point[0],0,1,'Outline X'),number(point[1],0,1,'Outline Y')])
            if not points and outline is None:raise ValueError('Draw an outline or add a Keep/Remove correction click')
            entry={'time':at,'points':points}
            if outline is not None:entry['outline']=outline
            clean.append(entry)
        if clean and not any(p['label']==1 for prompt in clean for p in prompt['points']) and not any(prompt.get('outline') for prompt in clean):raise ValueError('Draw around the subject or add a positive Keep click')
        meta=self.probe(project['source']['filename']);start,end=project['source']['in'],project['source']['out']
        root=self.folder(ident)/'tracking';root.mkdir(parents=True,exist_ok=True)
        atomic_json(root/'prompts.json',{'sourceFingerprint':meta['fingerprint'],'sourceIn':start,'sourceOut':end,'prompts':clean,'anchor':number(payload.get('anchor',0),0,end-start,'Anchor time')})
        if not clean:
            state={'status':'idle','progress':0,'message':'Selection and correction points cleared. Add a new positive click to begin.'}
        else:
            state={'status':'stale','progress':0,'message':'Selection prompts changed. Track the subject again to update its mask.'}
        atomic_json(root/'status.json',state)
        return project,meta,clean

    def track(self, ident, payload):
        if not isinstance(payload.get('prompts'),list) or not payload['prompts']:
            raise ValueError('Draw an outline around the subject before tracking')
        project,meta,clean=self.save_tracking_prompts(ident,payload)
        start,end=project['source']['in'],project['source']['out']
        count=max(2,round((end-start)*30));scale=min(1,1280/max(meta['width'],meta['height']));w=max(2,round(meta['width']*scale));h=max(2,round(meta['height']*scale))
        if w%2:w-=1
        if h%2:h-=1
        anchor=number(payload.get('anchor',0),0,end-start,'Anchor time')
        root=self.folder(ident)/'tracking';root.mkdir(parents=True,exist_ok=True)
        state={'status':'queued','progress':0,'message':'Waiting for the local MLX worker…','frames':count,'width':w,'height':h,'updated':time.time()}
        saved=json.loads((root/'prompts.json').read_text());saved['anchor']=anchor;atomic_json(root/'prompts.json',saved);atomic_json(root/'status.json',state)
        threading.Thread(target=self._track_work,args=(ident,project,meta,clean,anchor,w,h,count),daemon=True).start()
        return state

    def _track_work(self,ident,project,meta,prompts,anchor,w,h,count):
        root=self.folder(ident)/'tracking';temp=root/('pending-'+uuid.uuid4().hex);temp.mkdir();frame_dir=temp/'frames';frame_dir.mkdir()
        def update(**changes):
            state=self.track_status(ident);state.update(changes,updated=time.time());atomic_json(root/'status.json',state)
        try:
            update(status='running',progress=0,message='Preparing a working copy of the selected range…')
            source=self.media(project['source']['filename']);clip=temp/'source.mp4';log=temp/'extract.log'
            ffmpeg=self.ffmpeg()
            clip_duration=project['source']['out']-project['source']['in']
            result=subprocess.run([ffmpeg,'-nostdin','-y','-v','error','-ss',str(project['source']['in']),'-i',str(source),'-t',str(clip_duration),'-vf',f'fps=30,scale={w}:{h},setsar=1','-an','-c:v','libx264','-preset','ultrafast','-crf','18','-pix_fmt','yuv420p',str(clip)],capture_output=True,timeout=max(90,min(1800,clip_duration*6+60)))
            if result.returncode:raise ValueError('Could not prepare the tracking clip: '+result.stderr.decode(errors='replace')[-300:])
            outline_dir=temp/'outlines';outline_dir.mkdir()
            request={'source':str(clip),'output':str(frame_dir),'outlineOutput':str(outline_dir),'status':str(temp/'worker-status.json'),'prompts':prompts,'anchor':anchor,'frames':count,'width':w,'height':h,'fps':30}
            request_path=temp/'request.json';atomic_json(request_path,request)
            configured=os.environ.get('CLUB_MLX_SAM_PYTHON')
            candidates=[Path(configured)] if configured else []
            candidates.extend([Path(__file__).resolve().parent/'.runtime/cutout-mlx/bin/python',Path('/private/tmp/club-mlx-sam-env/bin/python')])
            py=next((str(candidate) for candidate in candidates if candidate.is_file()),None)
            if not py:raise ValueError('Install the isolated mlx-sam worker from requirements-cutout-mlx.txt using Python 3.14.')
            env=os.environ.copy();env['HF_HOME']=os.environ.get('CLUB_MLX_SAM_CACHE','/private/tmp/club-cutout-model-cache');env['TOKENIZERS_PARALLELISM']='false'
            worker_log=temp/'worker.log'
            with worker_log.open('wb') as stderr_log:
                process=subprocess.Popen([py,str(Path(__file__).with_name('cutout_mlx_worker.py')),str(request_path)],stdout=subprocess.DEVNULL,stderr=stderr_log,env=env)
            deadline=time.monotonic()+1800
            while process.poll() is None:
                time.sleep(.5)
                try:
                    worker=json.loads((temp/'worker-status.json').read_text());update(**{k:worker[k] for k in ('status','progress','message') if k in worker})
                except (OSError,ValueError):pass
                if time.monotonic()>deadline:
                    process.terminate();raise ValueError('Person tracking took too long. Try a shorter range.')
            if process.returncode:
                error=worker_log.read_text(errors='replace')[-900:];raise ValueError('SAM 2.1 could not track this video: '+error)
            worker=json.loads((temp/'worker-status.json').read_text())
            if worker.get('status')!='complete':raise ValueError(worker.get('message','SAM tracking did not complete'))
            actual=len(list(frame_dir.glob('*.png')))
            if actual<count:raise ValueError(f'Tracking returned {actual} of {count} frames. Add correction clicks and retry.')
            if len(list(outline_dir.glob('*.png')))<count:raise ValueError('The mask outlines are incomplete. Track the subject again.')
            if self.probe(project['source']['filename'])['fingerprint']!=meta['fingerprint']:raise ValueError('The source video changed during tracking.')
            previous=root/'masks';backup=root/('previous-'+uuid.uuid4().hex)
            previous_outlines=root/'outlines';backup_outlines=root/('previous-outlines-'+uuid.uuid4().hex)
            if previous.exists():previous.replace(backup)
            if previous_outlines.exists():previous_outlines.replace(backup_outlines)
            frame_dir.replace(previous)
            outline_dir.replace(previous_outlines)
            atomic_json(root/'tracking.json',{'sourceFingerprint':meta['fingerprint'],'sourceIn':project['source']['in'],'sourceOut':project['source']['out'],'prompts':prompts,'anchor':anchor,'frames':count,'width':w,'height':h,'updated':time.time()})
            if backup.exists():shutil.rmtree(backup)
            if backup_outlines.exists():shutil.rmtree(backup_outlines)
            update(status='complete',progress=1,frames=actual,width=w,height=h,message=f'Subject outline ready across {actual} frames.')
        except Exception as error:
            update(status='failed',message=str(error))
        finally:
            if temp.exists():shutil.rmtree(temp)

    def tracked_mask(self,ident,index):
        if type(index) is not int or index<0 or index>2700:raise ValueError('Invalid frame index')
        root=self.folder(ident)/'tracking';state=self.track_status(ident)
        if state.get('status')!='complete':raise FileNotFoundError('Track the subject before using the mask')
        manifest=json.loads((root/'tracking.json').read_text());index=min(index,manifest['frames']-1)
        path=root/'masks'/f'{index:06d}.png'
        if not path.is_file():raise FileNotFoundError('Subject mask frame is not ready')
        return path

    def tracked_outline(self,ident,index):
        if type(index) is not int or index<0 or index>2700:raise ValueError('Invalid frame index')
        root=self.folder(ident)/'tracking';state=self.track_status(ident)
        if state.get('status')!='complete':raise FileNotFoundError('Track the subject before reviewing the outline')
        manifest=json.loads((root/'tracking.json').read_text());index=min(index,manifest['frames']-1)
        path=root/'outlines'/f'{index:06d}.png'
        if not path.is_file():
            try:
                from PIL import Image, ImageChops, ImageFilter
                with Image.open(root/'masks'/f'{index:06d}.png') as source:
                    alpha=source.getchannel('A') if 'A' in source.getbands() else source.convert('L')
                    binary=alpha.point(lambda value:255 if value>=128 else 0)
                edge=ImageChops.difference(binary.filter(ImageFilter.MaxFilter(3)),binary.filter(ImageFilter.MinFilter(3)))
                outline=Image.new('RGBA',binary.size,(105,255,85,0));outline.putalpha(edge)
                path.parent.mkdir(parents=True,exist_ok=True);temporary=path.with_name(path.stem+'.'+uuid.uuid4().hex+'.tmp.png');outline.save(temporary);temporary.replace(path)
            except (ImportError,OSError):
                raise FileNotFoundError('Subject outline frame is not ready') from None
        return path

    def update(self, ident, job, **changes):
        with self.lock:
            job['state'].update(changes)
            atomic_json(self.folder(ident) / 'job.json', job['state'])

    def prepare(self, ident, revision):
        with self.lock:
            project = self.read(ident)
            if type(revision) is not int or project['revision'] != revision:
                raise CutoutConflict('Save the latest mask before preparing it')
            if ident in self.jobs and self.jobs[ident]['state']['status'] in ('queued', 'running', 'cancelling'):
                raise CutoutConflict('This cutout is already being prepared')
            # Validate references before starting the background work.
            self.media(project['source']['filename'])
            if project['background']:
                self.media(project['background'])
            job = {'cancel': threading.Event(), 'process': None, 'state': {'status': 'queued', 'progress': 0,
                'revision': revision, 'renderId': uuid.uuid4().hex, 'message': 'Waiting for the preparation worker…'}}
            self.jobs[ident] = job; self.update(ident, job)
            threading.Thread(target=self._work, args=(project, job), daemon=True).start()
            return copy.deepcopy(job['state'])

    def cancel(self, ident):
        with self.lock:
            job = self.jobs.get(ident)
            if job and job['state']['status'] in ('queued', 'running', 'cancelling'):
                job['cancel'].set(); self.update(ident, job, status='cancelling', message='Cancelling preparation…')
            return self.status(ident)

    def command(self, ident, job, args, progress, span, frames):
        log = self.folder(ident) / ('ffmpeg-' + job['state']['renderId'] + '.log')
        progress_file = log.with_suffix('.progress')
        executable = self.ffmpeg()
        if not executable:
            raise ValueError('FFmpeg is required for cutout preparation')
        with log.open('wb') as output:
            process = subprocess.Popen([executable, '-nostdin', '-y', '-v', 'error', '-progress', str(progress_file), *args], stdout=output, stderr=output)
            with self.lock:
                job['process'] = process
            try:
                deadline = time.monotonic() + 600
                while process.poll() is None:
                    if job['cancel'].wait(.1):
                        raise InterruptedError()
                    if time.monotonic() > deadline:
                        raise ValueError('Video preparation took too long. Try a shorter clip.')
                    try:
                        done = re.findall(r'^frame=(\d+)', progress_file.read_text(), re.M)
                        if done:
                            self.update(ident, job, progress=min(progress + span, progress + span * int(done[-1]) / frames))
                    except OSError:
                        pass
                if process.returncode:
                    raise ValueError('Video preparation failed: ' + log.read_text(errors='replace')[-500:])
            finally:
                if process.poll() is None:
                    process.terminate()
                    try:
                        process.wait(timeout=3)
                    except subprocess.TimeoutExpired:
                        process.kill(); process.wait()
                with self.lock:
                    job['process'] = None
                progress_file.unlink(missing_ok=True)

    def _work(self, project, job):
        ident = project['id']; staging = None; acquired = False
        try:
            try:
                from PIL import Image
            except ImportError:
                raise ValueError('Mask preparation needs Pillow. Install requirements-cutouts.txt using the Python that runs the server.') from None
            while not acquired:
                if job['cancel'].is_set():
                    raise InterruptedError()
                acquired = self.encoder.acquire(timeout=.2)
            self.update(ident, job, status='running', message='Checking source video…')
            meta = self.probe(project['source']['filename'])
            start, end = project['source']['in'], project['source']['out']
            if end > meta['duration'] + .02:
                raise ValueError('Source Out is past the end of the video')
            bg_meta = self.probe(project['background']) if project['background'] else None
            scale = min(1, 1280 / max(meta['width'], meta['height']))
            w, h = max(2, int(meta['width'] * scale) // 2 * 2), max(2, int(meta['height'] * scale) // 2 * 2)
            count = max(3, round((end - start) * 30))
            render_id = job['state']['renderId']; folder = self.folder(ident)
            staging = folder / ('pending-' + render_id); staging.mkdir(); masks = staging / 'masks'; masks.mkdir()
            self.update(ident, job, message='Generating frame-aligned masks…')
            tracked=self.track_status(ident)
            track_manifest=folder/'tracking'/'tracking.json'
            if tracked.get('status')=='complete' and track_manifest.is_file():
                info=json.loads(track_manifest.read_text())
                if (info['sourceFingerprint']==meta['fingerprint'] and info['sourceIn']==start and info['sourceOut']==end
                        and info['frames']>=count and info['width']==w and info['height']==h):
                    for index in range(count):
                        if job['cancel'].is_set():raise InterruptedError()
                        shutil.copyfile(folder/'tracking'/'masks'/f'{index:06d}.png',masks/f'{index:06d}.png')
                        if index%30==0:self.update(ident,job,progress=.25*index/count)
                else:
                    raise ValueError('The subject mask does not match this source range. Track the subject again.')
            else:
                for index in range(count):
                    if job['cancel'].is_set():raise InterruptedError()
                    raster_mask(project['mask'],index/30,w,h).save(masks/f'{index:06d}.png')
                    if index%15==0:self.update(ident,job,progress=.25*index/count)
            source = self.media(project['source']['filename'])
            video_filter = f'fps=30,scale={w}:{h},setsar=1,tpad=stop_mode=clone:stop_duration=1,trim=end_frame={count},setpts=PTS-STARTPTS'
            self.update(ident, job, message='Preparing synchronised colour and matte…', progress=.25)
            self.command(ident, job, ['-ss', str(start), '-i', str(source), '-framerate', '30', '-i', str(masks / '%06d.png'),
                '-filter_complex', f'[0:v]{video_filter}[rgb];[1:v]format=rgb24[mask];[rgb][mask]hstack=inputs=2[p]', '-map', '[p]',
                '-frames:v', str(count), '-an', '-c:v', 'libx264', '-preset', 'fast', '-crf', '16', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', str(staging / 'packed.mp4')], .25, .35, count)
            # Keep the tracked subject as a real alpha asset for live layering.
            # VP9 alpha is decoded by Chromium based browsers and keeps the
            # original pixels separate from any background or base video.
            alpha_graph = f'[0:v]{video_filter}[rgb];[1:v]format=gray[mask];[rgb][mask]alphamerge,format=yuva420p[out]'
            self.command(ident, job, ['-ss', str(start), '-i', str(source), '-framerate', '30', '-i', str(masks / '%06d.png'), '-filter_complex', alpha_graph, '-map', '[out]', '-frames:v', str(count),
                '-an', '-c:v', 'libvpx-vp9', '-deadline', 'good', '-cpu-used', '2', '-crf', '24', '-b:v', '0', '-pix_fmt', 'yuva420p',
                '-auto-alt-ref', '0', '-metadata:s:v:0', 'alpha_mode=1', str(staging / 'foreground.webm')], .6, .18, count)
            self.update(ident, job, message='Rendering the optional background mix…', progress=.78)
            bg = ['-stream_loop', '-1', '-i', str(self.media(project['background']))] if bg_meta else ['-f', 'lavfi', '-i', f'color=c=black:s={w}x{h}:r=30']
            graph = (f'[0:v]split[c][m];[c]crop={w}:{h}:0:0,format=rgb24[crop];[m]crop={w}:{h}:{w}:0,format=gray[mask];'
                     f'[crop][mask]alphamerge[fg];[1:v]fps=30,scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},setsar=1,setpts=PTS-STARTPTS[bg];'
                     '[bg][fg]overlay=shortest=1:format=auto,format=yuv420p[out]')
            self.command(ident, job, ['-i', str(staging / 'packed.mp4'), *bg, '-filter_complex', graph, '-map', '[out]', '-frames:v', str(count),
                '-an', '-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', str(staging / 'mixed.mp4')], .78, .17, count)
            self.command(ident, job, ['-i', str(staging / 'packed.mp4'), '-vf', f'crop={w}:{h}:0:0', '-frames:v', '1', str(staging / 'thumbnail.png')], .95, .02, 1)
            with Image.open(staging / 'thumbnail.png') as frame:
                thumb = frame.convert('RGBA'); thumb.putalpha(Image.open(masks/'000000.png').convert('L')); thumb.thumbnail((320, 320)); thumb.save(staging / 'thumbnail.png')
            # Replacing a source during preparation invalidates the whole render.
            if self.probe(project['source']['filename'])['fingerprint'] != meta['fingerprint'] or (bg_meta and self.probe(project['background'])['fingerprint'] != bg_meta['fingerprint']):
                raise ValueError('A source video changed during preparation. Prepare it again.')
            if job['cancel'].is_set():
                raise InterruptedError()
            prepared = {'renderId': render_id, 'revision': project['revision'], 'width': w, 'height': h, 'fps': 30, 'frames': count,
                        'duration': count / 30, 'sourceFingerprint': meta['fingerprint'], 'backgroundFingerprint': bg_meta['fingerprint'] if bg_meta else None,
                        'background': project['background'], 'updated': time.time()}
            atomic_json(staging / 'manifest.json', {'project': project, **prepared})
            with self.lock:
                # Cancellation and publication share the same lock.
                if job['cancel'].is_set():
                    raise InterruptedError()
                final = folder / render_id; staging.replace(final); staging = None
                latest = self.read(ident); latest['prepared'] = prepared; atomic_json(folder / 'project.json', latest)
                self.update(ident, job, status='complete', progress=1, message='Cutout and mixed video are ready.', prepared=prepared)
        except InterruptedError:
            self.update(ident, job, status='cancelled', message='Preparation cancelled. Saved mask and previous render retained.')
        except Exception as error:
            self.update(ident, job, status='failed', message=str(error))
        finally:
            if staging and staging.is_dir():
                shutil.rmtree(staging)
            if acquired:
                self.encoder.release()

    def asset(self, ident, render_id, name):
        if not re.fullmatch(r'[a-f0-9]{32}', render_id or '') or name not in ('packed.mp4', 'mixed.mp4', 'foreground.webm', 'thumbnail.png'):
            raise ValueError('Invalid cutout asset')
        folder = self.folder(ident); render = folder / render_id
        path = render / name
        if render.is_symlink() or path.is_symlink() or not path.is_file() or not (render / 'manifest.json').is_file():
            raise FileNotFoundError('Prepared cutout not found')
        return path

    def overlays(self):
        """List successfully prepared transparent cutout foregrounds."""
        result = []
        if not self.directory.is_dir():
            return result
        for folder in self.directory.iterdir():
            if folder.is_symlink() or not folder.is_dir() or not re.fullmatch(r'[a-f0-9]{32}', folder.name):
                continue
            try:
                project = json.loads((folder / 'project.json').read_text())
                prepared = project.get('prepared') or {}
                if prepared and self.asset(folder.name, prepared.get('renderId'), 'foreground.webm').is_file():
                    result.append({'id': folder.name, 'name': project['name'], 'renderId': prepared['renderId'],
                                   'duration': prepared['duration'], 'width': prepared['width'], 'height': prepared['height']})
            except (OSError, ValueError, KeyError, TypeError):
                continue
        return sorted(result, key=lambda item: item['name'].casefold())

    def import_mix(self, ident, render_id, library):
        with self.lock:
            source = self.asset(ident, render_id, 'mixed.mp4')
            directory = Path(library); directory.mkdir(parents=True, exist_ok=True)
            target = directory / f'cutout_{ident}_{render_id}.mp4'
            if target.exists() or target.is_symlink():
                if not target.is_symlink() and target.is_file() and filecmp.cmp(target, source, shallow=False):
                    return {'filename': target.name, 'added': False}
                raise CutoutConflict('A different library video already has this name')
            temp = directory / ('.cutout-' + uuid.uuid4().hex)
            try:
                with source.open('rb') as src, temp.open('xb') as dst:
                    shutil.copyfileobj(src, dst); dst.flush(); os.fsync(dst.fileno())
                os.link(temp, target)  # atomic create; never overwrite media
            finally:
                temp.unlink(missing_ok=True)
            return {'filename': target.name, 'added': True}
