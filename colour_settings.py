"""Validation and atomic storage for copied video colour palettes."""
import json
import math
from pathlib import Path
import re
import threading
from show_library import LibraryConflict

PRESET_IDS = set('red orange amber yellow lime green emerald mint teal turquoise cyan sky blue navy indigo violet purple magenta pink rose brown gold silver copper bronze rose-gold white ivory grey black'.split())


def number(value, low, high, name):
    if type(value) not in (int, float) or not math.isfinite(value) or not low <= value <= high:
        raise ValueError(f'{name} must be between {low} and {high}')
    return value


def validate_clock(value):
    if not isinstance(value, dict) or type(value.get('playing')) is not bool:
        raise ValueError('Invalid colour clock')
    return {'time': number(value.get('time'), 0, 86400, 'Colour time'),
            'startedAt': number(value.get('startedAt'), 0, 1e15, 'Colour clock timestamp'),
            'playing': value['playing']}


def validate_palette(value):
    if not isinstance(value, dict) or not isinstance(value.get('name'), str) or not 1 <= len(value['name'].strip()) <= 80:
        raise ValueError('Palette needs a name up to 80 characters')
    stops = value.get('stops')
    if not isinstance(stops, list) or not 2 <= len(stops) <= 8:
        raise ValueError('Use 2–8 colour stops')
    result, previous = [], -1
    for stop in stops:
        if not isinstance(stop, dict):
            raise ValueError('Invalid colour stop')
        at = number(stop.get('at'), 0, 1, 'Stop position')
        colour = stop.get('colour')
        if at <= previous or not isinstance(colour, str) or not re.fullmatch(r'#[0-9a-fA-F]{6}', colour):
            raise ValueError('Use ordered colour stops with six-digit RGB colours')
        result.append({'at': at, 'colour': colour.lower()})
        previous = at
    if result[0]['at'] != 0 or result[-1]['at'] != 1:
        raise ValueError('The first and last stops must be at 0% and 100%')
    return {'name': value['name'].strip(), 'stops': result}


def validate_grade(value):
    if not isinstance(value, dict) or type(value.get('version')) is not int or value['version'] != 1:
        raise ValueError('Unsupported colour settings version')
    if value.get('mode') not in ('palette', 'colour-field') or type(value.get('enabled')) is not bool or type(value.get('protectBlack')) is not bool:
        raise ValueError('Invalid colour mapping mode or switch')
    result = {k: value[k] for k in ('version', 'mode', 'enabled', 'protectBlack')}
    result['palette'] = validate_palette(value.get('palette'))
    for key, low, high in [('strength', 0, 1), ('blackPoint', 0, .98), ('whitePoint', .02, 1), ('gamma', .25, 4)]:
        result[key] = number(value.get(key), low, high, key)
    if result['whitePoint'] - result['blackPoint'] < .02 - 1e-9:
        raise ValueError('White point must be at least 2% above black point')
    source = value.get('source', {'kind': 'custom'})
    if not isinstance(source, dict) or source.get('kind') not in ('preset', 'custom', 'video-frame', 'video-summary', 'video-palette', 'video-field'):
        raise ValueError('Unsupported palette source')
    if (value['mode'] == 'colour-field') != (source['kind'] == 'video-field'):
        raise ValueError('Moving colour glass needs a donor video')
    if value['mode'] == 'colour-field':
        field = value.get('field', {})
        if not isinstance(field, dict):
            raise ValueError('Invalid moving colour controls')
        result['field'] = {key: number(field.get(key, fallback), low, high, 'Donor ' + key)
                           for key, low, high, fallback in [('zoom', .25, 4, 1), ('panX', -1, 1, 0), ('panY', -1, 1, 0), ('rotation', -180, 180, 0), ('softness', 0, 1, 0), ('chroma', 0, 2, 1)]}
    result['source'] = {'kind': source['kind']}
    if source['kind'] == 'preset':
        if source.get('id') not in PRESET_IDS:
            raise ValueError('Unknown colour preset')
        result['source']['id'] = source['id']
    if source['kind'] == 'custom' and 'base' in source:
        if not isinstance(source['base'], str) or not re.fullmatch(r'#[0-9a-fA-F]{6}', source['base']):
            raise ValueError('Invalid base colour')
        result['source']['base'] = source['base'].lower()
    if source['kind'] in ('video-frame', 'video-summary', 'video-palette', 'video-field'):
        filename = source.get('filename')
        if not isinstance(filename, str) or not 1 <= len(filename) <= 255 or re.search(r'[\\/\x00]', filename) or not filename.lower().endswith('.mp4'):
            raise ValueError('Invalid donor video')
        result['source']['filename'] = filename
        if source['kind'] == 'video-frame':
            result['source']['at'] = number(source.get('at'), 0, 86400, 'Donor frame time')
        else:
            bounds = source.get('range')
            if not isinstance(bounds, dict):
                raise ValueError('Choose a donor range')
            start = number(bounds.get('start'), 0, 86400, 'Donor In')
            end = number(bounds.get('end'), 0, 86400, 'Donor Out')
            if not .05 - 1e-9 <= end - start <= (86400 if source['kind'] == 'video-field' else 120) + 1e-9:
                raise ValueError('Choose a valid donor range (analysis supports up to 120 seconds)')
            result['source']['range'] = {'start': start, 'end': end}
        if source['kind'] == 'video-palette':
            track = validate_track(source.get('track'))
            if abs(track['duration'] - (end - start)) >= .001:
                raise ValueError('Palette track must match its donor range')
            if type(source.get('loop')) is not bool:
                raise ValueError('Invalid palette loop switch')
            if type(source.get('seam', False)) is not bool:
                raise ValueError('Invalid palette loop blend')
            result['source'].update(track=track, offset=number(source.get('offset'), 0, track['duration'], 'Palette offset'),
                                    rate=number(source.get('rate'), .25, 4, 'Palette speed'),
                                    smoothing=number(source.get('smoothing'), 0, 2, 'Palette smoothing'), loop=source['loop'], seam=source.get('seam', False))
        if source['kind'] == 'video-field':
            if type(source.get('loop')) is not bool:
                raise ValueError('Invalid donor loop switch')
            result['source'].update(offset=number(source.get('offset'), 0, end - start, 'Donor offset'),
                                    rate=number(source.get('rate'), .25, 4, 'Donor speed'), loop=source['loop'])
    return result


def validate_track(value):
    if not isinstance(value, dict) or type(value.get('version')) is not int or value['version'] != 1:
        raise ValueError('Unsupported palette track version')
    duration = number(value.get('duration'), .05, 120, 'Palette track length')
    frames = value.get('frames')
    if not isinstance(frames, list) or not 2 <= len(frames) <= 121:
        raise ValueError('Use 2–121 palette samples')
    result, previous = [], -1
    for frame in frames:
        if not isinstance(frame, dict):
            raise ValueError('Invalid palette sample')
        at = number(frame.get('at'), 0, duration, 'Palette sample time')
        colours = frame.get('colours')
        if at <= previous or not isinstance(colours, list) or len(colours) != 5 or any(not isinstance(c, str) or not re.fullmatch(r'#[0-9a-fA-F]{6}', c) for c in colours):
            raise ValueError('Use ordered palette samples with five RGB colours')
        result.append({'at': at, 'colours': [c.lower() for c in colours]})
        previous = at
    if result[0]['at'] != 0 or abs(result[-1]['at'] - duration) >= 1e-6:
        raise ValueError('Palette samples must cover the complete range')
    return {'version': 1, 'duration': duration, 'frames': result}


def validate_entry_colours(entry, duration=86400):
    if entry.get('colourGrade') is not None:
        entry['colourGrade'] = validate_grade(entry['colourGrade'])
    cues = entry.get('colourCues', [])
    if not isinstance(cues, list) or len(cues) > 100:
        raise ValueError('Use up to 100 colour changes per clip')
    times = set()
    for cue in cues:
        if not isinstance(cue, dict):
            raise ValueError('Invalid colour change')
        at = number(cue.get('at'), .001, min(86400, duration - .001), 'Colour change time')
        if at in times:
            raise ValueError('Colour changes cannot share a time')
        times.add(at)
        cue['grade'] = validate_grade(cue.get('grade'))


class ColourPalettes:
    def __init__(self, path):
        self.path = Path(path)
        self.lock = threading.Lock()

    def _read(self):
        return json.loads(self.path.read_text()) if self.path.exists() else {'revision': 0, 'palettes': []}

    def read(self):
        with self.lock:
            return self._read()

    def save(self, payload):
        palettes = payload.get('palettes')
        if not isinstance(palettes, list) or len(palettes) > 200:
            raise ValueError('Keep up to 200 saved palettes')
        validated, ids = [], set()
        for palette in palettes:
            item = validate_palette(palette)
            palette_id = palette.get('id')
            if not isinstance(palette_id, str) or not 1 <= len(palette_id) <= 80 or palette_id in ids:
                raise ValueError('Saved palettes need unique IDs up to 80 characters')
            ids.add(palette_id)
            validated.append({'id': palette_id, **item})
        with self.lock:
            previous = self._read()
            if type(payload.get('revision')) is not int or payload['revision'] != previous['revision']:
                raise LibraryConflict('Palettes changed on another screen. Reload saved palettes before saving again.')
            result = {'revision': previous['revision'] + 1, 'palettes': validated}
            self.path.parent.mkdir(parents=True, exist_ok=True)
            temporary = self.path.with_suffix('.json.tmp')
            temporary.write_text(json.dumps(result, indent=2, ensure_ascii=False))
            temporary.replace(self.path)
            return result
