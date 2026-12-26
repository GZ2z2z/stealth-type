// Run node scripts/refine-hands.mjs after changing the MIT WebXR source rigs.
// Bake once, offline. The app only uploads one indexed mesh per hand.
import fs from 'node:fs';
import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

for (const side of ['left', 'right']) {
  const raw = fs.readFileSync(new URL('./hands/'+side+'.glb', import.meta.url));
  const doc = JSON.parse(raw.subarray(20,20+raw.readUInt32LE(12)));
  const gltf = await new GLTFLoader().parseAsync(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.length),'');
  gltf.scene.updateMatrixWorld(true);
  let mesh;
  gltf.scene.traverse(obj => { if (obj.isSkinnedMesh) mesh = obj; });
  const {position, skinWeight, skinIndex} = mesh.geometry.attributes;
  const points = [], remap = [], weld = new Map();
  // The stock UV seams share positions but not indices. Stitch them before smoothing.
  for (let i=0;i<position.count;i++) {
    const p = new Vector3().fromBufferAttribute(position,i);
    const key = p.toArray().map(x=>Math.round(x*1e6)).join(',');
    if (!weld.has(key)) {
      weld.set(key,points.length);
      const weights = new Map();
      for(let k=0;k<4;k++){
        const w=skinWeight.getComponent(i,k);
        if(w>0) weights.set(skinIndex.getComponent(i,k),w);
      }
      points.push({p,weights,adj:new Set()});
    }
    remap.push(weld.get(key));
  }
  const edges=new Map(), faces=[];
  function edge(i,j,k){
    const key=Math.min(i,j)*points.length+Math.max(i,j);
    points[i].adj.add(j);
    points[j].adj.add(i);
    if(!edges.has(key)) edges.set(key,{i,j,idx:points.length+edges.size,opposite:[]});
    const e=edges.get(key);
    e.opposite.push(k);
    return e.idx;
  }
  const src=mesh.geometry.index.array;
  for(let t=0;t<src.length;t+=3){
    const a=remap[src[t]],b=remap[src[t+1]],c=remap[src[t+2]];
    if(a===b||b===c||a===c) continue;
    const u=edge(a,b,c),v=edge(b,c,a),w=edge(c,a,b);
    faces.push(a,u,w, u,b,v, w,v,c, u,v,w);
  }
  const xyz=[],joints=[],weights=[],details=[];
  const bones=mesh.skeleton.bones;
  const local=bones.map(b=>b.matrixWorld.clone().invert());
  function add(blend){
    const p=new Vector3(), mix=new Map();
    for(const [i,a] of blend){
      p.addScaledVector(points[i].p,a);
      for(const [j,w] of points[i].weights) mix.set(j,(mix.get(j)??0)+w*a);
    }
    const four=[...mix].sort((a,b)=>b[1]-a[1]).slice(0,4);
    const sum=four.reduce((s,x)=>s+x[1],0);
    for(let k=0;k<4;k++){
      joints.push(four[k]?.[0]??0);
      weights.push((four[k]?.[1]??0)/sum);
    }
    const name=bones[four[0][0]].name;
    const prefix=name.split(/-phalanx|-tip|-metacarpal/)[0];
    const distal=bones.findIndex(b=>b.name===prefix+'-phalanx-distal');
    if(distal<0) details.push(0,-5,-3,0);
    else {
      // Anatomical coordinates in the bind pose, independent of finger curl.
      const d=p.clone().applyMatrix4(local[distal]).multiplyScalar(1000);
      const thumb=prefix==='thumb', pinky=prefix==='pinky-finger';
      const width=thumb?6.45:pinky?3.92:5.16;
      const long=(-d.z-(thumb?13:12))/(thumb?7.8:pinky?5.65:6.55);
      let crease=0;
      for(const b of bones){
        if(!b.name.startsWith(prefix+'-phalanx')) continue;
        const v=p.clone().applyMatrix4(local[bones.indexOf(b)]).multiplyScalar(1000);
        if(v.y>0) crease=Math.max(crease,Math.exp(-(v.z*v.z+v.x*v.x*.08)/19));
      }
      // Taper the tip around the nail bed. Round the boxy fingertip end caps.
      if(d.z<0 && d.length()<32){
        const taper=Math.min(1,-d.z/21);
        d.x*=1-.082*taper;
        d.z+=Math.max(0,-d.z-14)*Math.min(.42,(d.x*d.x+d.y*d.y)/155);
        p.copy(d).multiplyScalar(.001).applyMatrix4(bones[distal].matrixWorld);
      }
      details.push(d.x/width,Math.max(-5,long),d.y/6,crease);
    }
    // Shallow extensor ridges converge from each knuckle toward the wrist.
    // Sculpt in millimetres in bind space so they follow the skinned surface.
    const sign=side==='left'?-1:1;
    const height=sign*p.x*1000;
    if(height>25 && p.y>-.056 && p.y<.058){
      const y=p.y*1000,z=p.z*1000;
      let relief=0;
      for (const finger of ['index','middle','ring','pinky']){
        const knuckle=bones.find(b=>b.name===finger+'-finger-phalanx-proximal').position;
        const dy=y-knuckle.y*1000;
        const dz=z-knuckle.z*1000;
        const centre=knuckle.z*1000+(8-knuckle.z*1000)*dy*.007;
        const t=z-centre;
        relief+=2.05*Math.exp(-dy*dy/125-dz*dz/88);
        if(dy>0) relief+=1.25*Math.sin(Math.min(1,dy/88)*Math.PI)*Math.exp(-t*t/29);
      }
      p.x+=sign*.001*relief*Math.min(1,(height-25)/12);
    }
    xyz.push(...p.toArray());
  }
  // A relaxed Loop subdivision retains the knuckle volume of the low-poly rig.
  points.forEach(({adj},i)=>{
    const k=adj.size, w=k===3?3/16:3/(8*k);
    add([[i,1-k*w],...[...adj].map(j=>[j,w])]);
  });
  for(const {i,j,opposite:o} of edges.values()){
    add(o.length===2?[[i,.375],[j,.375],[o[0],.125],[o[1],.125]]:[[i,.5],[j,.5]]);
  }
  const geom=new BufferGeometry();
  geom.setAttribute('position',new Float32BufferAttribute(xyz,3));
  geom.setIndex(faces);
  geom.computeVertexNormals();
  geom.computeBoundingBox();
  const arrays=[geom.attributes.position.array,geom.attributes.normal.array,new Float32Array(details),
    new Uint8Array(joints),new Float32Array(weights),new Uint16Array(faces),
    new Float32Array(mesh.skeleton.boneInverses.flatMap(m=>m.toArray()))];
  const attrs=doc.meshes[0].primitives[0].attributes;
  delete attrs.TEXCOORD_0;
  attrs._DETAIL=2;
  doc.accessors[2].type='VEC4';
  doc.accessors[0].min=geom.boundingBox.min.toArray();
  doc.accessors[0].max=geom.boundingBox.max.toArray();
  const blocks=[];
  let cursor=0;
  for(const [i,a] of arrays.entries()){
    const acc=doc.accessors[i],view=doc.bufferViews[acc.bufferView];
    acc.count=a.length/({VEC3:3,VEC4:4,SCALAR:1,MAT4:16}[acc.type]);
    acc.byteOffset=0;
    view.byteOffset=cursor;
    view.byteLength=a.byteLength;
    const pad=(4-a.byteLength%4)%4;
    blocks.push(Buffer.from(a.buffer),Buffer.alloc(pad));
    cursor+=a.byteLength+pad;
  }
  doc.buffers[0].byteLength=cursor;
  doc.asset.generator='StealthType / WebXR hand refinement';
  const json=Buffer.from(JSON.stringify(doc));
  const length=Math.ceil(json.length/4)*4;
  const header=Buffer.alloc(28+length,32);
  header.write('glTF');
  header.writeUInt32LE(2,4);
  header.writeUInt32LE(header.length+cursor,8);
  header.writeUInt32LE(length,12);
  header.write('JSON',16);
  json.copy(header,20);
  header.writeUInt32LE(cursor,20+length);
  header.write('BIN\0',24+length);
  const result=Buffer.concat([header,...blocks]);
  await new GLTFLoader().parseAsync(result.buffer.slice(result.byteOffset,result.byteOffset+result.byteLength),'');
  fs.writeFileSync(new URL('../public/models/'+side+'.glb',import.meta.url),result);
  console.log(side,xyz.length/3,'vertices',faces.length/3,'faces');
}
