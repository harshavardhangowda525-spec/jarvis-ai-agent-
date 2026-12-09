"use client";

import { isLite, skipFrame } from "@/lib/perf";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import type { OrbState } from "@/components/orb";

/**
 * The JARVIS orb in 3D: a sphere of ~9,000 glowing particles that breathe with simplex-noise
 * turbulence, a hot plasma core, two tilted orbit rings of particles and a slow precession.
 * It swells and ripples with your voice / JARVIS's voice (getLevel) and takes the state's colour.
 */
const COLORS: Record<OrbState, [number, number, number]> = {
  idle: [0.35, 0.8, 1.0], listening: [0.25, 1.0, 0.7], thinking: [0.7, 0.5, 1.0], speaking: [0.4, 0.85, 1.0],
  executing: [1.0, 0.75, 0.25], error: [1.0, 0.35, 0.35], offline: [0.45, 0.5, 0.6],
};

const NOISE = /* glsl */ `
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0);const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy));vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz);vec3 l=1.0-g;vec3 i1=min(g.xyz,l.zxy);vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx;vec3 x2=x0-i2+C.yyy;vec3 x3=x0-D.yyy;i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857;vec3 ns=n_*D.wyz-D.xzx;vec4 j=p-49.0*floor(p*ns.z*ns.z);
  vec4 x_=floor(j*ns.z);vec4 y_=floor(j-7.0*x_);vec4 x=x_*ns.x+ns.yyyy;vec4 y=y_*ns.x+ns.yyyy;vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy);vec4 b1=vec4(x.zw,y.zw);vec4 s0=floor(b0)*2.0+1.0;vec4 s1=floor(b1)*2.0+1.0;vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy;vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x);vec3 p1=vec3(a0.zw,h.y);vec3 p2=vec3(a1.xy,h.z);vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));p0*=norm.x;p1*=norm.y;p2*=norm.z;p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0);m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}`;

const SHELL_VERT = /* glsl */ `
uniform float uTime; uniform float uLevel; uniform float uPixel;
attribute float aSeed;
varying float vGlow;
${NOISE}
void main(){
  vec3 p = position;
  float n = snoise(p * 1.6 + vec3(uTime * 0.25));
  float n2 = snoise(p * 4.0 - vec3(uTime * 0.6));
  float push = 0.10 * n + 0.04 * n2 + uLevel * (0.28 * n2 + 0.18);
  p *= 1.0 + push;
  vGlow = 0.55 + 0.45 * n + uLevel * 0.6;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = (1.4 + 2.2 * aSeed + uLevel * 2.5) * uPixel * (3.2 / -mv.z);
}`;

const POINT_FRAG = /* glsl */ `
uniform vec3 uColor; varying float vGlow;
void main(){
  vec2 c = gl_PointCoord - 0.5; float d = length(c);
  float a = smoothstep(0.5, 0.0, d);
  gl_FragColor = vec4(uColor * (0.6 + vGlow) , a * (0.35 + 0.5 * vGlow));
}`;

const RING_VERT = /* glsl */ `
uniform float uTime; uniform float uPixel; uniform float uLevel;
attribute float aSeed; varying float vGlow;
void main(){
  vec3 p = position;
  float a = uTime * (0.25 + aSeed * 0.35);
  float c = cos(a), s = sin(a);
  p.xz = mat2(c, -s, s, c) * p.xz;
  p *= 1.0 + uLevel * 0.08 * sin(aSeed * 40.0 + uTime * 6.0);
  vGlow = 0.4 + aSeed;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = (1.0 + 2.5 * aSeed) * uPixel * (3.2 / -mv.z);
}`;

function sphere(n: number) {
  const pos = new Float32Array(n * 3), seed = new Float32Array(n);
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / (n - 1)) * 2, r = Math.sqrt(1 - y * y), t = golden * i;
    pos.set([Math.cos(t) * r, y, Math.sin(t) * r], i * 3);
    seed[i] = Math.random();
  }
  return { pos, seed };
}
function ring(n: number, radius: number, spread: number) {
  const pos = new Float32Array(n * 3), seed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, r = radius + (Math.random() - 0.5) * spread;
    pos.set([Math.cos(a) * r, (Math.random() - 0.5) * spread * 0.25, Math.sin(a) * r], i * 3);
    seed[i] = Math.random();
  }
  return { pos, seed };
}

export function PlasmaOrb({ size, state, getLevel }: { size: number; state: OrbState; getLevel: () => number }) {
  const host = useRef<HTMLDivElement>(null);
  const stateRef = useRef(state);
  const levelRef = useRef(getLevel);
  stateRef.current = state;
  levelRef.current = getLevel;

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" }); }
    catch { return; } // no WebGL: the HUD rings still show
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(size, size);
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 50);
    camera.position.set(0, 0, 4.4);

    const color = new THREE.Color(...COLORS[stateRef.current]);
    const common = { uTime: { value: 0 }, uLevel: { value: 0 }, uPixel: { value: dpr * (size / 380) }, uColor: { value: color } };
    const mat = (vertexShader: string) => new THREE.ShaderMaterial({ uniforms: common, vertexShader, fragmentShader: POINT_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });

    const group = new THREE.Group();
    scene.add(group);
    const s = sphere(9000);
    const shellGeo = new THREE.BufferGeometry();
    shellGeo.setAttribute("position", new THREE.BufferAttribute(s.pos, 3));
    shellGeo.setAttribute("aSeed", new THREE.BufferAttribute(s.seed, 1));
    group.add(new THREE.Points(shellGeo, mat(SHELL_VERT)));

    const rings: THREE.Points[] = [];
    for (const [n, r, spread, tilt] of [[1600, 1.55, 0.12, 0.42], [1100, 1.85, 0.06, -0.7]] as const) {
      const g = ring(n, r, spread), geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(g.pos, 3));
      geo.setAttribute("aSeed", new THREE.BufferAttribute(g.seed, 1));
      const pts = new THREE.Points(geo, mat(RING_VERT));
      pts.rotation.x = Math.PI / 2 + tilt; pts.rotation.z = tilt * 0.6;
      scene.add(pts); rings.push(pts);
    }

    // the hot core: a soft radial sprite
    const cv = document.createElement("canvas"); cv.width = cv.height = 128;
    const cx = cv.getContext("2d")!;
    const grad = cx.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, "rgba(255,255,255,1)"); grad.addColorStop(0.25, "rgba(255,255,255,.55)"); grad.addColorStop(1, "rgba(255,255,255,0)");
    cx.fillStyle = grad; cx.fillRect(0, 0, 128, 128);
    const coreMat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    const core = new THREE.Sprite(coreMat);
    core.scale.setScalar(1.3);
    scene.add(core);

    let raf = 0, level = 0;
    const t0 = performance.now();
    const target = new THREE.Color();
    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (document.hidden || (isLite() && skipFrame(tick))) return;
      const t = (performance.now() - t0) / 1000;
      const raw = Math.min(1, Math.max(0, levelRef.current() * 2.2));
      level += (raw - level) * 0.18;
      const st = stateRef.current;
      const think = st === "thinking" || st === "executing" ? 0.35 + 0.2 * Math.sin(t * 5) : 0;
      common.uTime.value = t * (st === "thinking" ? 2.2 : 1);
      common.uLevel.value = Math.max(level, think);
      target.setRGB(...COLORS[st]); color.lerp(target, 0.06);
      group.rotation.y = t * 0.18; group.rotation.x = Math.sin(t * 0.3) * 0.25;
      rings[0].rotation.y = t * 0.12; rings[1].rotation.y = -t * 0.08;
      core.scale.setScalar(1.15 + level * 0.9 + Math.sin(t * 2) * 0.05);
      coreMat.opacity = 0.55 + level * 0.45;
      renderer.render(scene, camera);
    };
    tick();
    return () => {
      cancelAnimationFrame(raf);
      renderer.dispose(); shellGeo.dispose(); rings.forEach((r) => r.geometry.dispose());
      el.removeChild(renderer.domElement);
    };
  }, [size]);

  return <div ref={host} style={{ width: size, height: size }} className="relative" />;
}
