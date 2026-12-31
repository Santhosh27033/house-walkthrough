// Every surface is coloured by real Cycles 360-degree renders, projected from the points where they were taken.
// A distance map per render keeps colour from leaking onto things that render could not see.
import * as THREE from 'three';

export const NC = 8; // renders considered per frame; the closest three are used at full resolution
const LON = `vec2 sph(vec3 d){ return vec2(.5+atan(d.x,-d.z)/6.28318531,.5-asin(clamp(d.y,-1.,1.))/3.14159265); }`;

export class Renders {
  constructor(gl, list) {
    this.gl = gl; this.list = list; this.n = list.length; this.hi = new Map(); this.fade = new Float32Array(this.n); this.hiFade = new Float32Array(this.n);
    const blank = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1); blank.needsUpdate = true; this.blank = blank;
    this.u = { low: { value: null }, dist: { value: null }, hi0: { value: blank }, hi1: { value: blank }, hi2: { value: blank }, pos: { value: Array.from({ length: NC }, () => new THREE.Vector3()) }, layer: { value: new Float32Array(NC) }, wt: { value: new Float32Array(NC) }, hm: { value: new THREE.Vector3() }, here: { value: 0 }, alpha: { value: null } };
  }
  lowRes(bitmaps, w, h) {
    const data = new Uint8Array(w * h * 4 * this.n), c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true });
    bitmaps.forEach((b, i) => { x.drawImage(b, 0, 0, w, h); data.set(x.getImageData(0, 0, w, h).data, i * w * h * 4); b.close?.(); });
    const t = new THREE.DataArrayTexture(data, w, h, this.n); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4; t.needsUpdate = true; this.gl.initTexture(t); t.onUpdate = null; this.u.low.value = t; t.image.data = null;
  }
  material(leaf) {
    return new THREE.ShaderMaterial({
      uniforms: leaf ? { ...this.u, alpha: { value: leaf } } : this.u, side: THREE.DoubleSide, defines: leaf ? { LEAF: 1 } : {},
      vertexShader: `varying vec3 W; varying vec3 C; attribute vec3 tint; varying vec2 U; void main(){ C=tint; U=uv; vec4 w=modelMatrix*vec4(position,1.); W=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `precision highp float; precision highp sampler2DArray; varying vec3 W; varying vec3 C; varying vec2 U;
        uniform sampler2DArray low, dist; uniform sampler2D hi0,hi1,hi2,alpha; uniform vec3 pos[${NC}]; uniform float layer[${NC}]; uniform float wt[${NC}]; uniform vec3 hm; uniform float here; ${LON}
        void main(){
          #ifdef LEAF
            if(texture2D(alpha,U).a<.42) discard;
          #endif
          vec3 n=normalize(cross(dFdx(W),dFdy(W))); vec3 sum=vec3(0.); float tot=0.; vec3 loose=vec3(0.); float lt=0.;
          for(int i=0;i<${NC};i++){ if(wt[i]<=0.) continue;
            vec3 d=W-pos[i]; float l=length(d); d/=l; vec2 uv=sph(d); vec2 gx=dFdx(uv), gy=dFdy(uv); gx.x-=floor(gx.x+.5); gy.x-=floor(gy.x+.5);
            float c=abs(dot(n,d)), e=.022+l*.006/max(c,.08); vec2 t=vec2(1./2048.,1./1024.)*1.25;
            float z=min(min(texture(dist,vec3(uv+t*vec2(1.,1.),layer[i])).r,texture(dist,vec3(uv+t*vec2(-1.,1.),layer[i])).r),min(texture(dist,vec3(uv+t*vec2(1.,-1.),layer[i])).r,texture(dist,vec3(uv-t,layer[i])).r));
            float v=1.-smoothstep(e,e*1.9,l-z); bool at=i==0&&here>0.; if(at) v=mix(v,1.,here);
            if(v<=.002&&lt>0.) continue;
            vec3 k=textureGrad(low,vec3(uv,layer[i]),gx,gy).rgb;
            if(i==0&&hm.x>0.) k=mix(k,textureGrad(hi0,uv,gx,gy).rgb,hm.x); else if(i==1&&hm.y>0.) k=mix(k,textureGrad(hi1,uv,gx,gy).rgb,hm.y); else if(i==2&&hm.z>0.) k=mix(k,textureGrad(hi2,uv,gx,gy).rgb,hm.z);
            float q=v*wt[i]*(.25+.75*smoothstep(.03,.35,c)); if(at) q=mix(q,q+1e4,here*here); sum+=k*q; tot+=q; if(i==0){ loose=k; lt=1.; }
          }
          vec3 f=C; vec3 o=tot>1e-5?sum/tot:f; o=mix(f,o,smoothstep(0.,.0006,tot)); o=pow(o,vec3(.92)); o=o*1.05; gl_FragColor=vec4(min(o,1.),1.); }`
    });
  }
  // distance from each render point to whatever it sees, drawn once at start
  distances(scene, meshes, tick) {
    const gl = this.gl, H = { type: THREE.HalfFloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false };
    const rt = new THREE.WebGLArrayRenderTarget(2048, 1024, this.n, { ...H, depthBuffer: false }); rt.texture.wrapS = THREE.RepeatWrapping;
    const cube = new THREE.WebGLCubeRenderTarget(1024, H), cc = new THREE.CubeCamera(.03, 500, cube), o = { value: new THREE.Vector3() };
    const mk = a => new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { o, alpha: { value: a } }, defines: a ? { LEAF: 1 } : {}, vertexShader: 'varying vec3 W; varying vec2 U; void main(){ U=uv; vec4 w=modelMatrix*vec4(position,1.); W=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }', fragmentShader: `varying vec3 W; varying vec2 U; uniform vec3 o; uniform sampler2D alpha; void main(){
      #ifdef LEAF
        if(texture2D(alpha,U).a<.42) discard;
      #endif
      gl_FragColor=vec4(distance(W,o),0.,0.,1.); }` });
    const plain = mk(null), keep = meshes.map(m => m.material); meshes.forEach(m => m.material = m.userData.leaf ? mk(m.userData.leaf) : plain);
    const fs = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: { c: { value: cube.texture } }, depthTest: false, vertexShader: 'varying vec2 u; void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'varying vec2 u; uniform samplerCube c; void main(){ float a=(u.x-.5)*6.28318531,b=(.5-u.y)*3.14159265; vec3 d=vec3(sin(a)*cos(b),sin(b),-cos(a)*cos(b)); gl_FragColor=vec4(textureCube(c,d).r,0.,0.,1.); }' })); fs.frustumCulled = false; const s2 = new THREE.Scene(); s2.add(fs); const oc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    scene.add(cc); gl.setClearColor(0, 0);
    return (async () => {
      for (let i = 0; i < this.n; i++) { cc.position.copy(this.list[i].p); o.value.copy(cc.position); cc.updateMatrixWorld(true); cc.update(gl, scene); gl.setRenderTarget(rt, i); gl.render(s2, oc); gl.setRenderTarget(null); tick(i / this.n); await new Promise(r => setTimeout(r)); }
      scene.remove(cc); cube.dispose(); meshes.forEach((m, i) => m.material = keep[i]); this.u.dist.value = rt.texture;
    })();
  }
  // choose which renders colour this frame
  update(p, sees, dt, want, snap) {
    const L = this.list; for (const r of L) { r.d = Math.hypot(r.x - p.x, r.y - p.y); r.s = r.d + (r.d > .3 && !sees(r) ? 7 : 0); }
    const o = L.map((r, i) => i).sort((a, b) => L[a].s - L[b].s), U = this.u, top = new Set(o.slice(0, NC - 1)), k = snap ? 1 : 1 - Math.exp(-dt * 5);
    for (let i = 0; i < this.n; i++) { this.fade[i] += ((top.has(i) ? 1 : 0) - this.fade[i]) * k; const h = this.hi.get(i)?.tex; this.hiFade[i] = h ? Math.min(1, this.hiFade[i] + (snap ? 1 : dt * 2.5)) : 0; }
    for (let s = 0; s < NC; s++) { const i = o[s]; if (i === undefined) { U.wt.value[s] = 0; continue; } U.pos.value[s].copy(L[i].p); U.layer.value[s] = i; U.wt.value[s] = this.fade[i] / Math.pow(.12 + L[i].d + (L[i].s > L[i].d ? 2.5 : 0), 2.6); }
    [U.hi0, U.hi1, U.hi2].forEach((t, s) => { const h = this.hi.get(o[s])?.tex; t.value = h || this.blank; }); U.hm.value.set(...[0, 1, 2].map(s => this.hiFade[o[s]] || 0));
    U.here.value = THREE.MathUtils.smoothstep(.16 - L[o[0]].d, 0, .13); this.order = o; want(o.slice(0, 3));
  }
}
