const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const context=vm.createContext({window:{}});
vm.runInContext(fs.readFileSync('vfx_engine.js','utf8'),context);
const E=context.window.VfxEngine;
test('photo materials accept only immutable local crops and bound repeat settings',()=>{
  const url='/photo-asset/'+'a'.repeat(24)+'/'+'b'.repeat(24)+'.jpg';
  const material=E.normalisePhoto({url,mode:'surface',geometry:'sphere',repeat:100,name:'Face'});
  assert.equal(material.url,url);assert.equal(material.mode,'surface');assert.equal(material.geometry,'sphere');assert.equal(material.repeat,8);
  for(const geometry of ['torus','cylinder','capsule'])assert.equal(E.normalisePhoto({url,geometry}).geometry,geometry);
  for(const url of ['https://example.com/image.jpg','data:image/jpeg;base64,abc','/photo-asset/../source.jpg','/photo-asset/'+'a'.repeat(24)+'/source.jpg']){
    assert.equal(E.normalisePhoto({url}).url,'');
  }
  for(const value of [undefined,null,42,{}, {geometry:'unsafe',repeat:NaN}]){
    const photo=E.normalisePhoto(value);assert.equal(photo.url,'');assert.equal(photo.geometry,'branding');assert.equal(photo.repeat,1);
  }
});
