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
varying vec2 vGrain;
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
  vGrain=vec2(position.x+.32*position.z,position.y-.38*position.z)*1000.;
  vNormal=normalize(transformedNormal);
  vDetail=_detail;
  vPose=vec2(mvPosition.y, dot(aFingerW0,uActiveWeights0)+aFingerW1*uActiveWeights1);
}
`;
const fragmentShader = `
uniform int uFinish;
uniform float uPresence, uWristFadeLo, uWristFadeHi, uNatural, uDark;
uniform vec3 uBase, uRim, uAccent;
varying vec3 vNormal;
varying vec2 vGrain;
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
  // The grain follows the original unposed surface through every finger bend.
  vec2 grain=vGrain;
  if(uFinish==1){
    vec2 weave=sin(grain*2.1);
    rgb*=.89+.18*weave.x*weave.y;
    rgb+=uRim*.13*max(weave.x,weave.y);
  }else if(uFinish==2){
    float contour=sin(grain.x*.15+grain.y*.25+sin(grain.x*.24)*1.65+cos(grain.y*.12)*2.8);
    rgb=mix(rgb,uRim,.68*(1.-smoothstep(.02,.24,abs(contour))));
  }else if(uFinish==3){
    // The gap between the two closest cell sites draws a fine gold seam.
    vec2 p=grain*.076;
    vec2 d2=vec2(9.);
    for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
      vec2 cell=vec2(float(i),float(j));
      vec2 seed=floor(p)+cell;
      vec2 v=cell+.5+.34*sin(mat2(31.5,21.1,16.3,73.5)*seed)-fract(p);
      float r=dot(v,v);
      d2=vec2(min(d2.x,r),min(d2.y,max(d2.x,r)));
    }
    rgb=mix(rgb,uRim,(1.-smoothstep(.015,.092,d2.y-d2.x))*.97);
  }else if(uFinish==4){
    float band=smoothstep(.15,.86,sin(vPose.x));
    alpha*=.42+.52*band;
    rgb+=uRim*(.18*band+.34*rim);
  }else if(uFinish==5){
    vec2 p=grain*.43;
    float dust=fract(sin(dot(floor(p),vec2(34.31,96.11)))*15391.27);
    float spark=step(.79,dust)*(1.-smoothstep(.05,.32,length(fract(p)-.5)));
    rgb+=uRim*spark*(.7+broad);
  }else if(uFinish==6){
    vec2 f=mat2(.42,.42,-.42,.42)*grain;
    float thread=mod(floor(f.x)+floor(f.y),2.)>.5?f.x:f.y;
    rgb*=.68+.36*sin(thread*6.283);
    rgb+=uRim*(.06+.04*cos(thread*18.85))*(.5+broad);
  }else if(uFinish==7){
    vec3 pearl=.54+.46*cos(vec3(.4,2.5,4.7)+facing*7.+n.x*3.+sin(grain.y*.2));
    rgb=mix(rgb,pearl,.48*(1.-guidance));
  }
  gl_FragColor=vec4(rgb,clamp(alpha,0.,1.)*wrist*uPresence);
  #include <colorspace_fragment>
}
`;

const finishes: string[]=["linen","topo","kintsugi","scan","lapis","carbon","opal"];
const looks:Record<string,[string,string,string]>={
  linen:['#c7ae8a','#fff0d1','#ff963d'],
  topo:['#118979','#9af4c0','#ff963d'],
  kintsugi:['#24747b','#ffd067','#ff963d'],
  scan:['#2482c9','#6effff','#ff963d'],
  lapis:['#42419b','#ffce66','#ff963d'],
  carbon:['#323948','#f36c46','#ff4040'],
  opal:['#8864d6','#ffac78','#ff963d'],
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
    uFinish:{value:0},uNatural:{value:1},uDark:{value:0}
  };
  const material=new THREE.ShaderMaterial({vertexShader,fragmentShader,uniforms,
    transparent:true,depthWrite:false,depthFunc:THREE.LessEqualDepth});
  const applyLook=(theme:'light'|'dark',id:string)=>{
    const [base,rim,accent]=looks[id]??looks.frost;
    uniforms.uBase.value.set(base);
    uniforms.uRim.value.set(id==='frost'&&theme==='dark'?'#ddf6ff':rim);
    uniforms.uAccent.value.set(accent);
    uniforms.uFinish.value=finishes.indexOf(id)+1;
    uniforms.uNatural.value=id==='natural'?1:0;
    uniforms.uDark.value=theme==='dark'?1:0;
  };
  return {material,uniforms,applyLook};
}
