"""Palette validation/storage contracts, including parity with the JS schema."""
import copy
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from colour_settings import ColourPalettes, validate_grade, validate_entry_colours, validate_clock
from show_library import LibraryConflict


class ColourSettingsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        root=Path(__file__).resolve().parent
        cls.grades=json.loads(subprocess.check_output(['node','-e',"const C=require('./colour_settings');const g=C.normalise({...C.preset('gold'),source:{kind:'video-palette',filename:'donor.mp4',range:{start:3,end:5},track:{version:1,duration:2,frames:[{at:0,colours:C.preset('red').palette.stops.map(s=>s.colour)},{at:2,colours:C.preset('blue').palette.stops.map(s=>s.colour)}]},rate:1,offset:0,smoothing:.5,loop:true}});process.stdout.write(JSON.stringify([...C.presets.map(p=>C.preset(p.id)),C.custom('#63bf42'),g,{...C.preset('gold'),source:{kind:'video-summary',filename:'donor.mp4',range:{start:3,end:5}}}]))"],cwd=root))

    def test_all_js_palettes_roundtrip_on_server(self):
        for grade in self.grades:
            with self.subTest(name=grade['palette']['name']):
                self.assertEqual(validate_grade(grade),grade)

    def test_reject_invalid_grade_without_modifying_saved_values(self):
        for field,value in [('version',2),('version',True),('strength',float('nan')),('gamma',float('inf')),('enabled',1),('whitePoint',0)]:
            grade=copy.deepcopy(self.grades[0]);grade[field]=value
            with self.subTest(field=field,value=value), self.assertRaises(ValueError):validate_grade(grade)
        grade=copy.deepcopy(self.grades[0]);grade['palette']['stops'][1]['at']=0
        with self.assertRaises(ValueError):validate_grade(grade)
        grade=copy.deepcopy(self.grades[0]);grade['source']={'kind':'video-frame','filename':'../donor.mp4','at':0}
        with self.assertRaises(ValueError):validate_grade(grade)

    def test_frozen_donor_can_be_absent_because_colours_are_embedded(self):
        grade=copy.deepcopy(self.grades[0]);grade['source']={'kind':'video-frame','filename':'removed-donor.mp4','at':3}
        self.assertEqual(validate_grade(grade),grade)

    def test_cues_reject_duplicate_and_outside_clip_times(self):
        entry={'colourCues':[{'at':2,'grade':self.grades[0]}]}
        validate_entry_colours(entry,4)
        with self.assertRaises(ValueError):validate_entry_colours(entry,2)
        entry['colourCues'].append(copy.deepcopy(entry['colourCues'][0]))
        with self.assertRaises(ValueError):validate_entry_colours(entry,4)
        validate_entry_colours({},4)

    def test_tracks_and_clock_reject_invalid_data(self):
        animated=next(g for g in self.grades if g['source']['kind']=='video-palette')
        for edit in [lambda g:g['source']['track'].update(version=2),lambda g:g['source'].update(rate=0),lambda g:g['source'].update(loop=1),lambda g:g['source']['track']['frames'][0].update(at=.1),lambda g:g['source']['track']['frames'][0].update(colours=['#000000']),lambda g:g['source']['range'].update(end=6)]:
            grade=copy.deepcopy(animated);edit(grade)
            with self.assertRaises(ValueError):validate_grade(grade)
        value={'time':1.5,'startedAt':1000,'playing':False}
        self.assertEqual(validate_clock(value),value)
        for edit in [{'time':float('nan')},{'playing':1},{'startedAt':float('inf')},{'time':-1}]:
            with self.assertRaises(ValueError):validate_clock({**value,**edit})

    def test_live_glass_js_server_parity_and_invalid_settings(self):
        script="const C=require('./colour_settings');let g=C.colourField('donor.mp4',3,603);g.field={zoom:.5,panX:-.6,panY:.4,rotation:45,softness:.5,chroma:1.5};g.source.offset=3;g.source.rate=.5;g.source.loop=false;process.stdout.write(JSON.stringify(g))"
        grade=json.loads(subprocess.check_output(['node','-e',script],cwd=Path(__file__).resolve().parent))
        self.assertEqual(validate_grade(grade),grade)
        validate_entry_colours({'colourGrade':grade,'colourCues':[{'at':1,'grade':grade}]},4)
        for edit in [lambda g:g.update(mode='palette'),lambda g:g['source'].update(kind='video-summary'),lambda g:g.update(field=None),lambda g:g.update(field=[]),lambda g:g['field'].update(zoom=.1),lambda g:g['field'].update(panX=2),lambda g:g['field'].update(rotation=181),lambda g:g['field'].update(softness=float('nan')),lambda g:g['field'].update(chroma=3),lambda g:g['source'].update(offset=601),lambda g:g['source'].update(rate=0),lambda g:g['source'].update(loop=1)]:
            bad=copy.deepcopy(grade);edit(bad)
            with self.assertRaises(ValueError):validate_grade(bad)

    def test_atomic_store_conflicts_and_snapshot_independence(self):
        with tempfile.TemporaryDirectory() as folder:
            store=ColourPalettes(Path(folder)/'palettes.json')
            original={'id':'gold-copy',**copy.deepcopy(self.grades[0]['palette'])}
            first=store.save({'revision':0,'palettes':[original]})
            self.assertEqual(first,store.read())
            original['stops'][1]['colour']='#ffffff'
            self.assertNotEqual(original['stops'],store.read()['palettes'][0]['stops'])
            with self.assertRaises(LibraryConflict):store.save({'revision':0,'palettes':[]})
            invalid=copy.deepcopy(first);invalid['palettes'][0]['stops'][0]['at']=.1
            with self.assertRaises(ValueError):store.save(invalid)
            self.assertEqual(first,store.read())


if __name__=='__main__':unittest.main()
