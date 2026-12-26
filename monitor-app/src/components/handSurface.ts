import * as THREE from 'three';

// Approximate a broad key light, warm bounce and narrow edge light in one pass.
// _detail.xy contains nail coordinates, z the dorsal height, w the joint relief.
const vertexShader = `
#include <common>
#include <skinning_pars_vertex>
attribute vec4 _detail;
attribute vec4 aFingerW0;
attribute float aFingerW1;
uniform vec4 uActiveWeights0;
uniform float uActiveWeights1;
varying vec3 vNormal;
varying vec4 vDetail;
varying vec2 vPose;
void main(){
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  #include <project_vertex>
  vNormal=normalize(transformedNormal);
  vDetail=_detail;
  vPose=vec2(mvPosition.y, dot(aFingerW0,uActiveWeights0)+aFingerW1*uActiveWeights1);
}
`;
const fragmentShader = `
uniform float uPresence, uWristFadeLo, uWristFadeHi, uNatural, uDark;
uniform vec3 uBase, uRim, uAccent;
varying vec3 vNormal;
varying vec4 vDetail;
varying vec2 vPose;
void main(){
  vec3 n=normalize(vNormal);
  float facing=clamp(n.z,0.,1.);
  float rim=pow(1.-facing,2.);
  float light=clamp(dot(n,vec3(-.68,.38,.61))*.83+.20,0.,1.);
  float broad=pow(max(0.,dot(n,vec3(-.35,.2,.915))),9.);
  float side=pow(max(0.,dot(n,vec3(.83,.44,.34))),6.);
  float guidance=smoothstep(.33,.99,vPose.y);
  float joint=vDetail.w;
  float cuticle=smoothstep(.2,.69,vDetail.z);
  vec2 nailUV=vDetail.xy;
  nailUV.x+=.065*nailUV.y;
  vec2 q=abs(nailUV);
  float d=length(max(q-vec2(.46,.52),0.))-.48;
  float nail=(1.-smoothstep(-.09,.065,d))*cuticle;
  float groove=(1.-smoothstep(.0,.18,abs(d-.04)))*cuticle;
  float tip=smoothstep(.68,.88,nailUV.y)*nail;
  float catchLight=pow(max(0.,1.-abs(nailUV.x+.37)),6.)*nail;
  float fold=(1.-smoothstep(.04,.18,abs(joint-.78)))*.105*smoothstep(-5.,-3.,vDetail.y);
  vec3 base=uBase;
  base*=1.-joint*vec3(.05,.18,.18)*uNatural;
  base=mix(base,uAccent,guidance*mix(.7,.37,uNatural));
  vec3 varnish=mix(base*.86+uRim*.28,vec3(1.,.63,.55),uNatural);
  base=mix(base,varnish,nail*.88);
  vec3 bounce=mix(base*.27,vec3(.145,.034,.017),uNatural);
  vec3 rgb=mix(bounce,base,light);
  rgb*=1.-.52*groove-fold;
  rgb+=broad*(.115+.06*nail)+tip*.23+catchLight*.16;
  rgb+=side*uRim*mix(.60,.25,uNatural);
  rgb=mix(rgb,uRim,rim*mix(.75,.12,uNatural));
  rgb+=uAccent*guidance*(.09+.3*rim);
  float wrist=smoothstep(uWristFadeLo,uWristFadeHi,vPose.x)*smoothstep(6.,80.,vPose.x);
  float alpha=mix(.70,.96,uNatural)+.25*rim+.18*nail+.25*guidance+.04*uDark;
  gl_FragColor=vec4(rgb,clamp(alpha,0.,1.)*wrist*uPresence);
  #include <colorspace_fragment>
}
`;

const looks:Record<string,[string,string,string]>={
  natural:['#efad88','#ffd3ae','#ff651e'],
  frost:['#c2d5ec','#769ac9','#ff6c23'],
  aurora:['#58c9bf','#b5fff4','#ff8441'],
  jade_glass:['#37b989','#bdfff3','#41ffb0'],
  ember:['#ee915c','#ffc564','#ff530f'],
  rose_quartz:['#f692b7','#ffebef','#ff4b8f'],
  obsidian_gold:['#423b4b','#f8cd73','#ffac24'],
  cobalt_neon:['#3462cb','#71faff','#39ddff']
};

export function handSurface(){
  const uniforms={
    uPresence:{value:1},uWristFadeLo:{value:0},uWristFadeHi:{value:90},
    uActiveWeights0:{value:new THREE.Vector4()},uActiveWeights1:{value:0},
    uBase:{value:new THREE.Color()},uRim:{value:new THREE.Color()},uAccent:{value:new THREE.Color()},
    uNatural:{value:1},uDark:{value:0}
  };
  const material=new THREE.ShaderMaterial({vertexShader,fragmentShader,uniforms,
    transparent:true,depthWrite:false,depthFunc:THREE.LessEqualDepth});
  const applyLook=(theme:'light'|'dark',id:string)=>{
    const [base,rim,accent]=looks[id]??looks.frost;
    uniforms.uBase.value.set(base);
    uniforms.uRim.value.set(id==='frost'&&theme==='dark'?'#ddf6ff':rim);
    uniforms.uAccent.value.set(accent);
    uniforms.uNatural.value=id==='natural'?1:0;
    uniforms.uDark.value=theme==='dark'?1:0;
  };
  return {material,uniforms,applyLook};
}
