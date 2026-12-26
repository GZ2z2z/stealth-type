import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

for (const side of ['left','right']) {
  test(side+' hand has a complete rig and normalized weights within the mesh budget', async ()=>{
    const bytes=readFileSync(new URL('../public/models/'+side+'.glb',import.meta.url));
    const {scene}=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'');
    const meshes=[];
    scene.traverse(o=>{if(o.isSkinnedMesh) meshes.push(o);});
    assert.equal(meshes.length,1);
    const {geometry,skeleton}=meshes[0];
    const {position,normal,skinWeight,skinIndex,_detail}=geometry.attributes;
    assert.ok(geometry.index.count/3<10000);
    assert.equal(_detail.itemSize,4);
    assert.equal(_detail.count,position.count);
    assert.ok(_detail.array.every(Number.isFinite));
    assert.ok(normal.array.every(Number.isFinite));
    assert.ok(geometry.index.array.every(i=>i<position.count));
    for (const slot of ['thumb','pinky-finger','ring-finger','middle-finger','index-finger']){
      for (const suffix of ['metacarpal','phalanx-proximal','phalanx-distal','tip']){
        assert.ok(skeleton.getBoneByName(slot+'-'+suffix));
      }
      if(slot!=='thumb') assert.ok(skeleton.getBoneByName(slot+'-phalanx-intermediate'));
    }
    for(let i=0;i<position.count;i++){
      let sum=0;
      for(let j=0;j<4;j++){
        assert.ok(skinIndex.getComponent(i,j)<skeleton.bones.length);
        sum+=skinWeight.getComponent(i,j);
      }
      assert.ok(Math.abs(sum-1)<1e-5);
    }
  });
}
