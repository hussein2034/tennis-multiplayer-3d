import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/* ============ ICONIC TENNIS — 3D multiplayer ============ */
const $ = id => document.getElementById(id);
const clamp = (v,a,b)=>Math.max(a,Math.min(b,v));
const lerp = (a,b,t)=>a+(b-a)*t;
const rand = (a,b)=>a+Math.random()*(b-a);

// Court dims (metres, singles)
const COURT = { halfW:4.115, halfL:11.885, service:6.4, netH:0.914, doublesW:5.485 };
const GRAV = 17.5;

let quality = 'High', muted = false, timeScale = 1;
const isTouch = matchMedia('(pointer:coarse)').matches;

/* ---------- Renderer / scene ---------- */
const renderer = new THREE.WebGLRenderer({ canvas:$('game'), antialias:true });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fd3f2);
scene.fog = new THREE.Fog(0xc4e2f4, 72, 175);
// Sky gradient dome + soft clouds (no black void, no spectators)
{
  const sky=new THREE.Mesh(new THREE.SphereGeometry(220,24,14),new THREE.ShaderMaterial({
    side:THREE.BackSide,depthWrite:false,fog:false,
    vertexShader:'varying vec3 vP; void main(){vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader:`varying vec3 vP; void main(){ float h=clamp(normalize(vP).y*1.6+0.18,0.0,1.0);
      vec3 horizon=vec3(0.86,0.93,0.98); vec3 zenith=vec3(0.30,0.62,0.95);
      gl_FragColor=vec4(mix(horizon,zenith,pow(h,0.75)),1.0); }`}));
  scene.add(sky);
  const cloudMat=new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:0.82,fog:false});
  for(let i=0;i<9;i++){
    const cl=new THREE.Group();
    for(let j=0;j<5;j++){
      const puff=new THREE.Mesh(new THREE.SphereGeometry(rand(3.2,6.5),12,8),cloudMat);
      puff.position.set(j*rand(3,5)-8,rand(-0.8,0.8),rand(-2,2)); puff.scale.y=0.42; cl.add(puff);
    }
    const a=i/9*Math.PI*2+0.4;
    cl.position.set(Math.cos(a)*rand(95,140),rand(34,55),Math.sin(a)*rand(95,140));
    scene.add(cl);
  }
}
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 300);

const hemi = new THREE.HemisphereLight(0xdff1ff, 0x3f995e, 1.05); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff3da, 3.1);
sun.position.set(16, 28, 9); sun.castShadow = true;
sun.shadow.mapSize.set(2048,2048);
sun.shadow.camera.left=-17; sun.shadow.camera.right=17; sun.shadow.camera.top=22; sun.shadow.camera.bottom=-22;
sun.shadow.camera.far=80; sun.shadow.bias=-0.0002; sun.shadow.normalBias=0.025; sun.shadow.radius=4;
scene.add(sun);
const fill = new THREE.DirectionalLight(0xcfe6ff, 0.75); fill.position.set(-14,18,-16); scene.add(fill);
try{ const pmrem=new THREE.PMREMGenerator(renderer);
  scene.environment=pmrem.fromScene(new RoomEnvironment(),0.04).texture; }catch(e){}

function canvasTex(w,h,draw){
  const c=document.createElement('canvas'); c.width=w; c.height=h;
  draw(c.getContext('2d'),w,h);
  const t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace; t.anisotropy=4; return t;
}
const mat = (color,rough=0.85,extra={})=>new THREE.MeshStandardMaterial({color,roughness:rough,metalness:0.02,...extra});

/* ---------- Stadium / court ---------- */
function buildCourt(){
  const g = new THREE.Group();
  // Surround + playing surface (hard court: blue inner, green outer)
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(46,64), mat(0x2e7d4f,1));
  outer.rotation.x=-Math.PI/2; outer.position.y=-0.02; outer.receiveShadow=true; g.add(outer);
  const inner = new THREE.Mesh(new THREE.PlaneGeometry(15.5,30.5), mat(0x2764b8,0.92));
  inner.rotation.x=-Math.PI/2; inner.receiveShadow=true; g.add(inner);
  // subtle surface noise
  const noise = canvasTex(256,256,(x,w,h)=>{ x.fillStyle='rgba(255,255,255,0.05)';
    for(let i=0;i<2600;i++) x.fillRect(Math.random()*w,Math.random()*h,2,2); });
  noise.wrapS=noise.wrapT=THREE.RepeatWrapping; noise.repeat.set(8,16);
  const sheen = new THREE.Mesh(new THREE.PlaneGeometry(15.5,30.5),
    new THREE.MeshBasicMaterial({map:noise,transparent:true,opacity:0.5,depthWrite:false}));
  sheen.rotation.x=-Math.PI/2; sheen.position.y=0.004; g.add(sheen);

  const lineMat = mat(0xffffff,0.6);
  const line=(w,l,x,z)=>{ const m=new THREE.Mesh(new THREE.PlaneGeometry(w,l),lineMat);
    m.rotation.x=-Math.PI/2; m.position.set(x,0.012,z); m.receiveShadow=true; g.add(m); };
  const W=COURT.halfW, L=COURT.halfL, D=COURT.doublesW, S=COURT.service, lw=0.09;
  line(D*2+lw,lw,0,-L); line(D*2+lw,lw,0,L);                 // baselines
  line(lw,L*2,-W,0); line(lw,L*2,W,0);                        // singles sidelines
  line(lw,L*2,-D,0); line(lw,L*2,D,0);                        // doubles sidelines
  line(W*2,lw,0,-S); line(W*2,lw,0,S);                        // service lines
  line(lw,S*2,0,0);                                           // centre service
  line(lw,0.35,0,-L+0.17); line(lw,0.35,0,L-0.17);            // centre marks

  // Net
  const netTex = canvasTex(512,64,(x,w,h)=>{ x.clearRect(0,0,w,h);
    x.strokeStyle='rgba(20,30,40,0.9)'; x.lineWidth=2;
    for(let i=0;i<=w;i+=16){x.beginPath();x.moveTo(i,0);x.lineTo(i,h);x.stroke();}
    for(let j=0;j<=h;j+=16){x.beginPath();x.moveTo(0,j);x.lineTo(w,j);x.stroke();} });
  netTex.wrapS=THREE.RepeatWrapping; netTex.repeat.set(3,1);
  const net = new THREE.Mesh(new THREE.PlaneGeometry(D*2+1.6,0.95),
    new THREE.MeshBasicMaterial({map:netTex,transparent:true,side:THREE.DoubleSide,alphaTest:0.08}));
  net.position.y=0.52; g.add(net);
  const tape = new THREE.Mesh(new THREE.BoxGeometry(D*2+1.6,0.07,0.05), mat(0xffffff,0.5));
  tape.position.y=1.0; tape.castShadow=true; g.add(tape);
  [-1,1].forEach(s=>{ const post=new THREE.Mesh(new THREE.CylinderGeometry(0.06,0.06,1.15,12),mat(0x1c2b3a,0.4));
    post.position.set(s*(D+0.8),0.57,0); post.castShadow=true; g.add(post); });
  const strap=new THREE.Mesh(new THREE.BoxGeometry(0.05,0.95,0.03),mat(0xffffff,0.6));
  strap.position.set(0,0.48,0); g.add(strap);

  // Advertising boards
  const boardTex = (txt,bg,fg)=>canvasTex(1024,96,(x,w,h)=>{ x.fillStyle=bg;x.fillRect(0,0,w,h);
    x.fillStyle=fg;x.font='900 58px Arial';x.textAlign='center';x.textBaseline='middle';
    x.fillText(txt,w/2,h/2+2); });
  const boards=[['ICONIC TENNIS','#0a2a4a','#d7f651'],['ICONIC KREATION','#101820','#ffffff'],
                ['PLAY · SHARE · WIN','#7a1030','#ffffff'],['ICONIC TENNIS','#0a2a4a','#d7f651']];
  boards.forEach(([t,bg,fg],i)=>{
    const m=new THREE.Mesh(new THREE.BoxGeometry(13,1.05,0.18),
      [mat(0x222222),mat(0x222222),mat(0x222222),mat(0x222222),
       new THREE.MeshStandardMaterial({map:boardTex(t,bg,fg),roughness:0.7}),mat(0x222222)]);
    if(i<2){ m.position.set(i?7.6:-7.6,0.53,-17.5); }
    else { m.position.set(i===2?-11.5:11.5,0.53,0); m.rotation.y=i===2?Math.PI/2:-Math.PI/2; }
    m.castShadow=true; g.add(m);
  });
  // back boards near camera (low, behind baseline)
  [-7.6,7.6].forEach(x=>{ const m=new THREE.Mesh(new THREE.BoxGeometry(13,1.05,0.18),
    new THREE.MeshStandardMaterial({map:boardTex('ICONIC TENNIS','#0a2a4a','#d7f651'),roughness:0.7}));
    m.position.set(x,0.53,17.5); m.rotation.y=Math.PI; g.add(m); });

  // No stands / no spectators — open court

  // Floodlights
  [[-14,-19],[14,-19],[-14,19],[14,19]].forEach(([x,z])=>{
    const pole=new THREE.Mesh(new THREE.CylinderGeometry(0.14,0.2,13,10),mat(0x33475c,0.4));
    pole.position.set(x,6.5,z); pole.castShadow=true; g.add(pole);
    const head=new THREE.Mesh(new THREE.BoxGeometry(2.2,1.1,0.25),mat(0x1c2b3a,0.4));
    head.position.set(x,13.2,z); head.lookAt(0,0,0); g.add(head);
    const lamps=new THREE.Mesh(new THREE.PlaneGeometry(2,0.9),
      new THREE.MeshBasicMaterial({color:0xfff6cf}));
    lamps.position.copy(head.position); lamps.lookAt(0,0,0); lamps.translateZ(0.14); g.add(lamps);
  });

  // Umpire chair
  const chair=new THREE.Group();
  const cm=mat(0x14532d,0.5);
  [[-0.4,-0.4],[0.4,-0.4],[-0.4,0.4],[0.4,0.4]].forEach(([x,z])=>{
    const leg=new THREE.Mesh(new THREE.CylinderGeometry(0.05,0.05,2.6,8),cm);
    leg.position.set(x,1.3,z); chair.add(leg); });
  const seat=new THREE.Mesh(new THREE.BoxGeometry(1.1,0.12,1.1),cm); seat.position.y=2.65; chair.add(seat);
  const back=new THREE.Mesh(new THREE.BoxGeometry(1.1,1,0.1),cm); back.position.set(0,3.2,-0.5); chair.add(back);
  const shade=new THREE.Mesh(new THREE.ConeGeometry(1.15,0.5,8),mat(0xd7f651,0.8));
  shade.position.y=4.15; shade.castShadow=true; chair.add(shade);
  chair.position.set(-(COURT.doublesW+2.1),0,0); chair.rotation.y=Math.PI/2;
  chair.traverse(o=>{o.castShadow=true;}); g.add(chair);

  // Trees / skyline silhouettes
  for(let i=0;i<26;i++){
    const a=(i/26)*Math.PI*2, r=rand(46,62);
    const tree=new THREE.Group();
    const trunk=new THREE.Mesh(new THREE.CylinderGeometry(0.25,0.4,3,7),mat(0x5a4030,1));
    trunk.position.y=1.5; tree.add(trunk);
    const top=new THREE.Mesh(new THREE.SphereGeometry(rand(2.2,3.6),10,8),mat(0x2c6e3e,1));
    top.position.y=rand(4.4,5.6); top.scale.y=1.25; tree.add(top);
    tree.position.set(Math.cos(a)*r,0,Math.sin(a)*r); g.add(tree);
  }
  scene.add(g);
}
/* court GLB loaded below; buildCourt() is the no-spectator fallback */

/* ---------- Player character (procedural, dressed kit + racket) ---------- */
function buildPlayer(kit){
  const root=new THREE.Group();          // at feet, faces -Z when rotation 0? we face +Z via lookAt logic
  const body=new THREE.Group(); root.add(body);
  const skin=mat(kit.skin,0.65), shirt=mat(kit.shirt,0.8), shortsM=mat(kit.shorts,0.85),
        shoeM=mat(kit.shoes,0.55), hairM=mat(kit.hair,0.9), accent=mat(kit.accent,0.7);

  const hips=new THREE.Group(); hips.position.y=0.98; body.add(hips);
  const pelvis=new THREE.Mesh(new THREE.CapsuleGeometry(0.21,0.16,6,14),shortsM);
  pelvis.scale.set(1.15,0.85,0.85); pelvis.position.y=0.02; hips.add(pelvis);
  if(kit.skirt){
    const skirt=new THREE.Mesh(new THREE.CylinderGeometry(0.24,0.42,0.34,18,1,true),shirt);
    skirt.position.y=-0.1; hips.add(skirt);
  }
  const torso=new THREE.Group(); torso.position.y=0.14; hips.add(torso);
  const chest=new THREE.Mesh(new THREE.CapsuleGeometry(0.235,0.42,8,16),shirt);
  chest.scale.set(1.18,1,0.78); chest.position.y=0.34; torso.add(chest);
  const stripe=new THREE.Mesh(new THREE.TorusGeometry(0.27,0.035,8,24),accent);
  stripe.rotation.x=Math.PI/2; stripe.scale.set(1.12,0.8,1); stripe.position.y=0.18; torso.add(stripe);
  const collar=new THREE.Mesh(new THREE.TorusGeometry(0.13,0.04,8,18),accent);
  collar.rotation.x=Math.PI/2.3; collar.position.y=0.66; torso.add(collar);

  const headG=new THREE.Group(); headG.position.y=0.82; torso.add(headG);
  const head=new THREE.Mesh(new THREE.SphereGeometry(0.165,20,16),skin);
  head.scale.y=1.12; head.position.y=0.1; headG.add(head);
  const hair=new THREE.Mesh(new THREE.SphereGeometry(0.172,20,14,0,Math.PI*2,0,Math.PI*0.55),hairM);
  hair.scale.y=1.1; hair.position.set(0,0.13,-0.015); headG.add(hair);
  if(kit.cap){
    const cap=new THREE.Mesh(new THREE.SphereGeometry(0.18,20,12,0,Math.PI*2,0,Math.PI*0.42),accent);
    cap.position.y=0.16; headG.add(cap);
    const brim=new THREE.Mesh(new THREE.CircleGeometry(0.17,18,0,Math.PI),accent);
    brim.rotation.x=-Math.PI/2+0.25; brim.rotation.z=Math.PI; brim.position.set(0,0.2,0.2); headG.add(brim);
  }
  if(kit.ponytail){
    const tail=new THREE.Mesh(new THREE.CapsuleGeometry(0.055,0.34,6,10),hairM);
    tail.position.set(0,0.05,-0.2); tail.rotation.x=0.5; headG.add(tail);
  }
  // eyes
  [-0.06,0.06].forEach(x=>{ const e=new THREE.Mesh(new THREE.SphereGeometry(0.018,8,8),mat(0x1a1a1a,0.3));
    e.position.set(x,0.12,0.155); headG.add(e); });

  function arm(side){ // side +1 right
    const sh=new THREE.Group(); sh.position.set(side*0.31,0.58,0); torso.add(sh);
    const sleeve=new THREE.Mesh(new THREE.CapsuleGeometry(0.095,0.12,6,12),shirt);
    sleeve.position.y=-0.1; sh.add(sleeve);
    const upper=new THREE.Mesh(new THREE.CapsuleGeometry(0.07,0.2,6,12),skin);
    upper.position.y=-0.24; sh.add(upper);
    const el=new THREE.Group(); el.position.y=-0.42; sh.add(el);
    const fore=new THREE.Mesh(new THREE.CapsuleGeometry(0.058,0.2,6,12),skin);
    fore.position.y=-0.17; el.add(fore);
    const band=new THREE.Mesh(new THREE.CylinderGeometry(0.07,0.07,0.09,12),accent);
    band.position.y=-0.3; el.add(band);
    const hand=new THREE.Group(); hand.position.y=-0.38; el.add(hand);
    const palm=new THREE.Mesh(new THREE.SphereGeometry(0.07,10,8),skin); hand.add(palm);
    return {sh,el,hand};
  }
  const armR=arm(1), armL=arm(-1);

  // Racket in right hand
  const racket=new THREE.Group();
  const handle=new THREE.Mesh(new THREE.CylinderGeometry(0.028,0.032,0.34,10),mat(0x2b2b2b,0.7));
  handle.position.y=0.17; racket.add(handle);
  const grip=new THREE.Mesh(new THREE.CylinderGeometry(0.036,0.036,0.2,10),accent);
  grip.position.y=0.1; racket.add(grip);
  const throatL=new THREE.Mesh(new THREE.CylinderGeometry(0.016,0.016,0.24,8),mat(0x222831,0.35));
  throatL.position.set(-0.07,0.42,0); throatL.rotation.z=0.35; racket.add(throatL);
  const throatR=throatL.clone(); throatR.position.x=0.07; throatR.rotation.z=-0.35; racket.add(throatR);
  const rim=new THREE.Mesh(new THREE.TorusGeometry(0.24,0.022,10,36),mat(kit.racket,0.3,{metalness:0.45}));
  rim.scale.y=1.28; rim.position.y=0.78; racket.add(rim);
  const stringTex=canvasTex(128,160,(x,w,h)=>{ x.clearRect(0,0,w,h);
    x.strokeStyle='rgba(255,255,255,0.85)'; x.lineWidth=1.6;
    for(let i=0;i<=w;i+=11){x.beginPath();x.moveTo(i,0);x.lineTo(i,h);x.stroke();}
    for(let j=0;j<=h;j+=11){x.beginPath();x.moveTo(0,j);x.lineTo(w,j);x.stroke();} });
  const strings=new THREE.Mesh(new THREE.CircleGeometry(0.235,28),
    new THREE.MeshBasicMaterial({map:stringTex,transparent:true,side:THREE.DoubleSide,alphaTest:0.05,opacity:0.9}));
  strings.scale.y=1.28; strings.position.y=0.78; racket.add(strings);
  racket.rotation.x=Math.PI/2.15; racket.position.set(0,-0.02,0.05);
  armR.hand.add(racket);

  function leg(side){
    const hip=new THREE.Group(); hip.position.set(side*0.14,-0.08,0); hips.add(hip);
    const shortLeg=new THREE.Mesh(new THREE.CylinderGeometry(0.115,0.13,0.3,12),shortsM);
    shortLeg.position.y=-0.14; hip.add(shortLeg);
    const thigh=new THREE.Mesh(new THREE.CapsuleGeometry(0.09,0.26,6,12),skin);
    thigh.position.y=-0.32; hip.add(thigh);
    const knee=new THREE.Group(); knee.position.y=-0.52; hip.add(knee);
    const shin=new THREE.Mesh(new THREE.CapsuleGeometry(0.065,0.28,6,12),skin);
    shin.position.y=-0.22; knee.add(shin);
    const sock=new THREE.Mesh(new THREE.CylinderGeometry(0.07,0.075,0.13,12),mat(0xffffff,0.9));
    sock.position.y=-0.4; knee.add(sock);
    const shoe=new THREE.Group(); shoe.position.set(0,-0.5,0.05); knee.add(shoe);
    const shoeBody=new THREE.Mesh(new THREE.BoxGeometry(0.13,0.09,0.32),shoeM);
    shoeBody.position.y=0.02; shoe.add(shoeBody);
    const toe=new THREE.Mesh(new THREE.SphereGeometry(0.075,12,10),shoeM);
    toe.scale.set(0.9,0.6,1.1); toe.position.set(0,0.01,0.16); shoe.add(toe);
    const sole=new THREE.Mesh(new THREE.BoxGeometry(0.14,0.035,0.34),mat(0xffffff,0.7));
    sole.position.y=-0.035; shoe.add(sole);
    return {hip,knee,shoe};
  }
  const legR=leg(1), legL=leg(-1);
  root.traverse(o=>{ if(o.isMesh){ o.castShadow=true; } });
  scene.add(root);
  return { root, body, hips, torso, headG, armR, armL, legR, legL, racket,
           pos:new THREE.Vector3(), vel:new THREE.Vector3(), face:0, runPhase:0,
           swingT:-1, swingKind:'fore', tossT:-1, celebrateT:-1, speedVis:0 };
}

const KITS=[
  { skin:0x8d5524, shirt:0xd7f651, shorts:0x10243e, shoes:0xffffff, hair:0x14100c, accent:0x10243e, racket:0xd7f651, cap:true },
  { skin:0xf2c9a0, shirt:0xff5d8f, shorts:0xffffff, shoes:0xffd76b, hair:0x3a2410, accent:0xffffff, racket:0xff5d8f, skirt:true, ponytail:true },
];
const players=[buildPlayer(KITS[0]), buildPlayer(KITS[1])];
players[0].pos.set(0,0,12.6); players[1].pos.set(0,0,-12.6);
// soft contact shadows (ground the players even where shadow map is soft)
players.forEach(p=>{
  const blob=new THREE.Mesh(new THREE.CircleGeometry(0.34,24),
    new THREE.MeshBasicMaterial({color:0x06240f,transparent:true,opacity:0.13,depthWrite:false}));
  blob.rotation.x=-Math.PI/2; blob.position.y=0.045; blob.scale.set(1,1.35,1);
  scene.add(blob); p.blob=blob;
});

/* ---------- Ball + trail + landing ring ---------- */
const ballMesh=new THREE.Group(); scene.add(ballMesh);
const ballFallback=new THREE.Mesh(new THREE.SphereGeometry(0.11,20,16),
  mat(0xd7f651,0.55,{emissive:0x445500,emissiveIntensity:0.35}));
ballFallback.castShadow=true; ballMesh.add(ballFallback);
const seam=new THREE.Mesh(new THREE.TorusGeometry(0.11,0.012,6,28),mat(0xffffff,0.6));
ballFallback.add(seam);
const ballShadow=new THREE.Mesh(new THREE.CircleGeometry(0.13,18),
  new THREE.MeshBasicMaterial({color:0x000000,transparent:true,opacity:0.35,depthWrite:false}));
ballShadow.rotation.x=-Math.PI/2; ballShadow.position.y=0.045; scene.add(ballShadow);

const TRAIL_N=26, trailPos=new Float32Array(TRAIL_N*3), trailHist=[];
const trailGeo=new THREE.BufferGeometry();
trailGeo.setAttribute('position',new THREE.BufferAttribute(trailPos,3));
const trail=new THREE.Line(trailGeo,new THREE.LineBasicMaterial({color:0xeaff8a,transparent:true,opacity:0.75}));
trail.frustumCulled=false; scene.add(trail);

const ring=new THREE.Mesh(new THREE.RingGeometry(0.34,0.46,32),
  new THREE.MeshBasicMaterial({color:0xffd76b,transparent:true,opacity:0.95,side:THREE.DoubleSide,depthWrite:false}));
ring.rotation.x=-Math.PI/2; ring.position.y=0.05; ring.visible=false; scene.add(ring);

/* ---------- Blender GLB assets (court / ball / rigged players) ---------- */
const gltfLoader=new GLTFLoader();
try{ const draco=new DRACOLoader();
  draco.setDecoderPath('vendor/draco/'); draco.setWorkerLimit(4);
  gltfLoader.setDRACOLoader(draco); }catch(e){}
function prepModel(root,{cast=true,receive=false}={}){
  root.traverse(o=>{ if(o.isMesh){ o.castShadow=cast; o.receiveShadow=receive;
    if(o.material){ o.material.envMapIntensity=0.28; } } });
  return root;
}
function playAction(p,name,{once=false,dur=null,fade=0.10,startAt=0}={}){
  if(!p.actions||!p.actions[name]) return;
  if(p.currentAction===name&&!once) return;
  const next=p.actions[name];
  next.reset(); next.enabled=true; next.time=startAt;
  next.setLoop(once?THREE.LoopOnce:THREE.LoopRepeat, once?1:Infinity);
  next.clampWhenFinished=once;
  const clipDur=next.getClip().duration;
  next.timeScale=dur?clipDur/dur:1;
  if(p.activeAction&&p.activeAction!==next) next.crossFadeFrom(p.activeAction,fade,false);
  next.play(); p.activeAction=next; p.currentAction=name;
}
let assetsReady=false;
async function loadBlenderAssets(){
  const load=u=>new Promise((res,rej)=>gltfLoader.load(u,res,undefined,rej));
  // parallel: sequential Draco decode was a visible loading stall
  const courtP=load('assets/court.glb'), ballP=load('assets/ball.glb');
  const playerP=[load('assets/player_male.glb'),load('assets/player_female.glb')];
  [courtP,ballP,...playerP].forEach(p=>p.catch(()=>{}));
  try{
    const court=await courtP;
    const cm=prepModel(court.scene,{cast:false,receive:true});
    // Bright daylight hard-court palette (US Open direction): blue inner, green outer.
    const surfTex=(base,speck,rx,ry)=>{ const t=canvasTex(256,256,(x,w,h)=>{
        x.fillStyle=base; x.fillRect(0,0,w,h); x.fillStyle=speck;
        for(let i=0;i<5200;i++){ x.globalAlpha=Math.random()*0.10; x.fillRect(Math.random()*w,Math.random()*h,2,2); }
        x.globalAlpha=1; });
      t.wrapS=t.wrapT=THREE.RepeatWrapping; t.repeat.set(rx,ry); t.anisotropy=8; return t; };
    const surfMat=(base,speck,rx,ry)=>new THREE.MeshStandardMaterial(
      {map:surfTex(base,speck,rx,ry),roughness:0.94,metalness:0});
    const palette={
      InnerCourt:surfMat('#1c66c9','#bcd9ff',4,9),
      OuterCourt:surfMat('#1e8a4e','#c9f2d4',6,11),
      Apron:surfMat('#2b9957','#d8f5cf',26,30),
      FenceBack:new THREE.MeshStandardMaterial({color:0x14616f,roughness:0.95}),
      FenceSide:new THREE.MeshStandardMaterial({color:0x176b52,roughness:0.95}),
      Hedge:new THREE.MeshStandardMaterial({color:0x2c8a4c,roughness:1,flatShading:true}),
    };
    let canopyI=0;
    cm.traverse(o=>{
      if(!o.isMesh) return;
      if(/Net|Post|Tape|Chair|Bench|CenterStrap|KitBag/.test(o.name)) o.castShadow=true;
      for(const k in palette) if(o.name.startsWith(k)) o.material=palette[k];
      if(o.name.startsWith('InnerCourt')) o.scale.set(0.87,1,0.95); // green runback visible
      if(o.name.startsWith('Canopy')) o.scale.y*=0.86;
      if(o.name.startsWith('Canopy')){
        o.material=new THREE.MeshStandardMaterial({color:[0x12512a,0x186335,0x0f4524,0x1d703a][canopyI++%4],
          roughness:1,flatShading:true});
        o.castShadow=true;
      }
      if(o.name.startsWith('Building')) o.visible=false; // grey slabs killed the sky
      if(o.name.startsWith('Flood')||o.name.startsWith('Lamp')) o.visible=false;    // black heads cropped in frame
      if(o.name==='Net'){ o.material.transparent=true; o.material.opacity=0.62;
        o.material.side=THREE.DoubleSide; o.material.depthWrite=false; }
      if(o.name.startsWith('Trunk')) o.material=new THREE.MeshStandardMaterial({color:0x6b4a33,roughness:1});
    });
    scene.add(cm);
  }catch(e){ console.warn('court GLB failed, fallback court',e); buildCourt(); }
  try{
    const ball=await ballP;
    ballMesh.remove(ballFallback);
    const bm=prepModel(ball.scene);
    bm.traverse(o=>{ if(o.isMesh&&o.material&&o.material.emissive){ o.material.emissive=new THREE.Color(0x3a4d00); o.material.emissiveIntensity=0.55; } });
    bm.scale.setScalar(1.15); ballMesh.add(bm);
  }catch(e){ console.warn('ball GLB failed',e); }
  const files=['assets/player_male.glb','assets/player_female.glb'];
  for(let i=0;i<2;i++){
    try{
      const gltf=await playerP[i];
      const model=prepModel(gltf.scene);
      model.rotation.y=Math.PI; // Blender +Y facing -> Three +Z facing
      model.scale.setScalar(1.14); // Tennis-Clash readability: larger on court
      players[i].body.visible=false;
      players[i].root.add(model);
      players[i].model=model;
      players[i].mixer=new THREE.AnimationMixer(model);
      players[i].actions={};
      gltf.animations.forEach(clip=>{
        players[i].actions[clip.name]=players[i].mixer.clipAction(clip);
      });
      playAction(players[i],'Ready',{fade:0});
    }catch(e){ console.warn('player GLB failed',files[i],e); }
  }
  assetsReady=true;
}
loadBlenderAssets();


/* ---------- Particles ---------- */
const particles=[];
const pGeo=new THREE.SphereGeometry(0.045,8,6);
function burst(pos,color,n=16,speed=3.2,life=0.55,grav=-6){
  if(quality==='Low') n=Math.ceil(n/2);
  for(let i=0;i<n;i++){
    const m=new THREE.Mesh(pGeo,new THREE.MeshBasicMaterial({color,transparent:true}));
    m.position.copy(pos);
    const v=new THREE.Vector3(rand(-1,1),rand(0.1,1.2),rand(-1,1)).normalize().multiplyScalar(speed*rand(0.4,1));
    scene.add(m); particles.push({m,v,life:life*rand(0.6,1.15),t:0,grav});
  }
}
function updateParticles(dt){
  for(let i=particles.length-1;i>=0;i--){ const p=particles[i]; p.t+=dt;
    if(p.t>=p.life){ scene.remove(p.m); p.m.material.dispose(); particles.splice(i,1); continue; }
    p.v.y+=p.grav*dt; p.m.position.addScaledVector(p.v,dt);
    p.m.material.opacity=1-p.t/p.life; const s=1-p.t/p.life*0.6; p.m.scale.setScalar(s);
  }
}

/* ---------- Audio (synthesized) ---------- */
let AC=null, masterGain=null;
function audio(){
  if(!AC){ AC=new (window.AudioContext||window.webkitAudioContext)();
    masterGain=AC.createGain(); masterGain.gain.value=muted?0:0.85; masterGain.connect(AC.destination); }
  if(AC.state==='suspended') AC.resume();
  return AC;
}
function tone(freq,dur,type='sine',vol=0.3,slideTo=null,delay=0){
  if(muted) return; const ac=audio(), t=ac.currentTime+delay;
  const o=ac.createOscillator(), g=ac.createGain();
  o.type=type; o.frequency.setValueAtTime(freq,t);
  if(slideTo) o.frequency.exponentialRampToValueAtTime(slideTo,t+dur);
  g.gain.setValueAtTime(vol,t); g.gain.exponentialRampToValueAtTime(0.001,t+dur);
  o.connect(g); g.connect(masterGain); o.start(t); o.stop(t+dur+0.02);
}
function noise(dur,vol=0.3,freq=1200,delay=0,q=0.8){
  if(muted) return; const ac=audio(), t=ac.currentTime+delay;
  const len=Math.max(1,ac.sampleRate*dur), buf=ac.createBuffer(1,len,ac.sampleRate);
  const d=buf.getChannelData(0); for(let i=0;i<len;i++) d[i]=(Math.random()*2-1)*(1-i/len);
  const src=ac.createBufferSource(); src.buffer=buf;
  const f=ac.createBiquadFilter(); f.type='bandpass'; f.frequency.value=freq; f.Q.value=q;
  const g=ac.createGain(); g.gain.setValueAtTime(vol,t); g.gain.exponentialRampToValueAtTime(0.001,t+dur);
  src.connect(f); f.connect(g); g.connect(masterGain); src.start(t);
}
const SFX={
  hit(p=0.6){ noise(0.09,0.25+p*0.35,1900); tone(150+p*90,0.09,'triangle',0.32,70); },
  bounce(){ noise(0.07,0.16,650); tone(105,0.08,'sine',0.2,60); },
  net(){ noise(0.22,0.22,420,0,2); },
  fault(){ tone(220,0.22,'square',0.08,180); },
  point(win){ if(win){ [523,659,784].forEach((f,i)=>tone(f,0.22,'triangle',0.22,null,i*0.1)); }
              else tone(330,0.35,'triangle',0.16,220); },
  
  click(){ tone(760,0.06,'triangle',0.14,520); },
  count(final){ tone(final?990:620,final?0.4:0.16,'sine',0.25); },
  toss(){ noise(0.12,0.06,2400); },
};

/* ---------- Game state ---------- */
const G={
  mode:'menu',          // menu | solo | host | guest
  phase:'menu',         // menu lobby countdown serve toss rally pointEnd matchEnd
  paused:false,
  myIndex:0,            // which player I control
  names:['YOU','RIVAL'],
  server:0, serveSide:1, faults:0,
  points:[0,0], games:[0,0], sets:[0,0], setHistory:[], tiebreak:false,
  rally:0, lastHitter:-1, bounces:0, bounceSide:0, serveInPlay:false,
  phaseT:0, countdownN:3, pointWinner:-1, matchWinner:-1,
  ball:{ pos:new THREE.Vector3(0,1,12.4), vel:new THREE.Vector3(), live:false, heldBy:0, spin:0 },
  ai:{ target:new THREE.Vector3(0,0,-12.4), react:0, err:0.55, swingCd:0 },
  rematchVotes:[false,false],
  shake:0,
};
const isHostSim = ()=> G.mode==='solo'||G.mode==='host';
const other = i=>1-i;
const sideSign = i=> i===0?1:-1;   // player0 near (+z), player1 far (-z)

function toast(msg,ms=2600){ const t=$('toast'); t.textContent=msg; t.classList.add('show');
  clearTimeout(t._h); t._h=setTimeout(()=>t.classList.remove('show'),ms); }
let msgTimer=null;
function showMessage(main,sub='',ms=1700){
  $('message').textContent=main; $('message').classList.add('show');
  $('submessage').textContent=sub; $('submessage').classList.toggle('show',!!sub);
  clearTimeout(msgTimer);
  msgTimer=setTimeout(()=>{ $('message').classList.remove('show'); $('submessage').classList.remove('show'); },ms);
}
function setHint(t){ $('hint').textContent=t||''; }

/* ---------- Scoring ---------- */
const PTS=['0','15','30','40'];
function pointLabel(i){
  if(G.tiebreak) return String(G.points[i]);
  const a=G.points[i], b=G.points[other(i)];
  if(a>=3&&b>=3){ if(a===b) return '40'; return a>b?'AD':'40'; }
  return PTS[Math.min(a,3)];
}
function updateHUD(){
  for(let i=0;i<2;i++){
    $('name-p'+(i+1)).textContent=G.names[i].toUpperCase();
    $('points-p'+(i+1)).textContent=pointLabel(i);
    $('games-p'+(i+1)).textContent=G.games[i];
    $('sets-p'+(i+1)).textContent=G.setHistory.map(s=>s[i]).join(' ');
    $('serve-p'+(i+1)).classList.toggle('hidden',G.server!==i||G.phase==='matchEnd');
  }
  $('rally-n').textContent=G.rally;
  $('rally').classList.toggle('hidden',G.phase!=='rally'||G.rally<2);
}
function scorePoint(winner,reason){
  if(G.phase==='pointEnd'||G.phase==='matchEnd') return;
  G.pointWinner=winner; G.ball.live=false;
  const me=G.myIndex;
  const iWon=winner===me;
  if(G.tiebreak){
    G.points[winner]++;
    if(G.points[winner]>=7&&G.points[winner]-G.points[other(winner)]>=2){ winSet(winner); return; }
  } else {
    G.points[winner]++;
    const a=G.points[winner],b=G.points[other(winner)];
    if(a>=4&&a-b>=2){ winGame(winner,reason); return; }
  }
  endPointUI(winner,reason,iWon);
  G.phase='pointEnd'; G.phaseT=0;
  updateHUD(); sendState(true);
}
function winGame(winner,reason){
  G.games[winner]++; G.points=[0,0];
  G.server=other(G.server);
  const g=G.games[winner],o=G.games[other(winner)];
  if(g===6&&o===6){ G.tiebreak=true; showMessage('TIEBREAK','First to 7, win by 2',2200);  }
  else if(g>=6&&g-o>=2){ winSet(winner); return; }
  else {
    const mine=winner===G.myIndex;
    showMessage(mine?'GAME — YOU!':'GAME — '+G.names[winner].toUpperCase(),
      reason+'  ·  Games '+G.games[0]+'–'+G.games[1],2100);
    SFX.point(mine); 
    if(mine) players[winner].celebrateT=0;
  }
  G.phase='pointEnd'; G.phaseT=0; updateHUD(); sendState(true);
}
function winSet(winner){
  G.setHistory.push([G.games[0],G.games[1]]);
  G.sets[winner]++; G.games=[0,0]; G.points=[0,0]; G.tiebreak=false;
  if(G.sets[winner]>=2){ winMatch(winner); return; }
  const mine=winner===G.myIndex;
  showMessage(mine?'SET — YOU! 🎾':'SET — '+G.names[winner].toUpperCase(),
    'Sets '+G.sets[0]+'–'+G.sets[1]+' · first to 2 sets',2600);
  SFX.point(mine); SFX.point(true);
  players[winner].celebrateT=0;
  G.phase='pointEnd'; G.phaseT=0; updateHUD(); sendState(true);
}
function winMatch(winner){
  G.matchWinner=winner; G.phase='matchEnd'; G.ball.live=false;
  const mine=winner===G.myIndex;
  $('end-title').textContent=mine?'🏆 You win the match!':G.names[winner]+' wins';
  $('end-score').textContent='Sets '+G.setHistory.map(s=>s.join('–')).join('  ·  ')+
    '   ('+G.names[0]+' vs '+G.names[1]+')';
  $('end-status').textContent='';
  $('btn-rematch').disabled=false;
  setTimeout(()=>{ $('end').classList.remove('hidden'); },900);
  SFX.point(true); if(mine){ SFX.point(true);
    for(let i=0;i<5;i++) setTimeout(()=>burst(
      new THREE.Vector3(rand(-4,4),rand(2.5,4.5),sideSign(G.myIndex)*rand(6,11)),
      [0xd7f651,0xff5d8f,0x5db9ff,0xffd76b][i%4],26,4.2,1.1,-4),i*220);
  }
  players[winner].celebrateT=0;
  updateHUD(); sendState(true);
}
function endPointUI(winner,reason,iWon){
  const titles={ 'Winner!':'Winner!', 'Ace!':'ACE! 🔥', 'Out':'Out!', 'Into the net':'Into the net',
    'Double fault':'Double fault', 'Too good':'Too good!' };
  showMessage(titles[reason]||reason,
    (iWon?'Point to you':'Point to '+G.names[winner])+'  ·  '+pointLabel(0)+'–'+pointLabel(1),1550);
  SFX.point(iWon);
}

/* ---------- Point setup ---------- */
function resetMatch(){
  G.points=[0,0]; G.games=[0,0]; G.sets=[0,0]; G.setHistory=[]; G.tiebreak=false;
  G.server=Math.random()<0.5?0:1; G.matchWinner=-1; G.rematchVotes=[false,false];
  $('end').classList.add('hidden');
  setupPoint(); updateHUD();
}
function setupPoint(){
  G.faults=0; G.rally=0; G.lastHitter=-1; G.bounces=0; G.serveInPlay=false;
  const totalPoints=G.points[0]+G.points[1];
  G.serveSide=(totalPoints%2===0)?1:-1;   // deuce court first
  placeForServe();
  G.phase='serve'; G.phaseT=0;
  G.ball.live=false; G.ball.heldBy=G.server; G.ball.vel.set(0,0,0);
  updateHUD(); updateServeHint();
}
function placeForServe(){
  const s=G.server, r=other(s), ss=sideSign(s);
  players[s].pos.set(G.serveSide*1.15,0,ss*(COURT.halfL+0.55));
  players[s].vel.set(0,0,0);
  players[r].pos.set(-G.serveSide*1.7,0,-ss*(COURT.halfL+0.9));
  players[r].vel.set(0,0,0);
}
function updateServeHint(){
  if(G.phase!=='serve'&&G.phase!=='toss') return;
  if(G.server===G.myIndex)
    setHint(isTouch?'Swipe up to serve — direction aims, speed is power':'SPACE to toss · SPACE again at the top to serve');
  else setHint(isTouch?'Ball coming — swipe the direction you want to return it':'Get ready to return…');
}

/* ---------- Ball physics & hitting (host authoritative) ---------- */
function predictLanding(){
  // simulate until y<=ball radius, return {x,z,t} or null
  const p=G.ball.pos.clone(), v=G.ball.vel.clone(), dt=1/90;
  for(let i=0;i<360;i++){
    v.y-=GRAV*dt; p.addScaledVector(v,dt);
    if(p.y<=0.11&&v.y<0) return {x:p.x,z:p.z,t:i*dt};
  }
  return null;
}
function launchBall(from,target,flightTime,clearNet=true){
  const T=Math.max(0.32,flightTime);
  const vx=(target.x-from.x)/T, vz=(target.z-from.z)/T;
  let vy=(target.y-from.y+0.5*GRAV*T*T)/T;
  if(clearNet){
    // ensure clearance over net plane z=0 if crossing
    if((from.z>0)!==(target.z>0)&&vz!==0){
      const tNet=(0-from.z)/vz;
      if(tNet>0&&tNet<T){
        const yNet=from.y+vy*tNet-0.5*GRAV*tNet*tNet;
        const need=1.18;
        if(yNet<need) vy+=(need-yNet)/tNet;
      }
    }
  }
  G.ball.pos.copy(from); G.ball.vel.set(vx,vy,vz);
  G.ball.live=true; G.ball.heldBy=-1; G.bounces=0; trailHist.length=0;
}
function trySwing(idx,aimX,power,opts={}){
  const p=players[idx];
  if(G.phase==='serve'&&G.server===idx){ startToss(idx); return; }
  if(G.phase==='toss'&&G.server===idx){ strikeServe(idx,aimX,power); return; }
  if(G.phase!=='rally'||!G.ball.live) { p.swingT=0; p.swingKind='fore'; return; }
  if(G.lastHitter===idx){ p.swingT=0; return; }
  const b=G.ball.pos;
  const dx=b.x-p.pos.x, dz=b.z-p.pos.z;
  const dist=Math.hypot(dx,dz);
  const mySide=sideSign(idx);
  const reach=2.35;
  p.swingT=0;
  p.swingKind=(dx*mySide>0.25)?'back':'fore'; // rough fore/back by side
  if(dist>reach||b.y>2.75||b.y<0.12) return;               // whiff
  if(Math.sign(b.z)!==mySide&&Math.abs(b.z)>0.6) return;   // ball not on my side yet
  if(G.bounces===0&&Math.abs(b.z)>COURT.halfL+1.2&&idx!==G.server) {
    // volleying a ball that's flying long — allowed, player's choice
  }
  // Quality: ideal contact ~1.05m away, ball height ~1m
  const distErr=Math.abs(dist-1.05), hErr=Math.abs(b.y-1.0);
  const timingQ=opts.timingQ==null?1:clamp(opts.timingQ,0.25,1);
  const qualityHit=clamp((1-(distErr*0.55+hErr*0.4))*timingQ,0.12,1);
  const pow=clamp(power,0.25,1.08);
  const speed=lerp(13.5,24.5,clamp(pow,0,1)*0.65+qualityHit*0.35);
  // Target: aimX across court (>|1| = aiming beyond the line: out risk),
  // opts.depth 0..1 = drop shot .. deep baseline (swipe down .. swipe up)
  const wild=Math.max(0,Math.abs(aimX)-0.92)+Math.max(0,pow-0.94)*1.6+
             Math.max(0,(opts.depth==null?0.65:opts.depth)-0.97)*1.4;
  const err=(1-qualityHit)*rand(-1,1)*2.4 + wild*rand(-1,1)*2.0;
  const tx=clamp(aimX*(COURT.halfW-0.3)+err,-COURT.halfW-2.4,COURT.halfW+2.4);
  const depth=(opts.depth==null
      ? lerp(6.2,COURT.halfL-0.25,clamp(pow,0,1))
      : lerp(3.1,COURT.halfL-0.15,clamp(opts.depth,0,1)))
    + (1-qualityHit)*rand(-1,2.2) + wild*rand(0,1.6);
  const tz=-mySide*clamp(depth,2.5,COURT.halfL+2.4);
  const from=new THREE.Vector3(p.pos.x+dx*0.55,Math.max(b.y,0.55),p.pos.z+dz*0.55);
  const distT=Math.hypot(tx-from.x,tz-from.z);
  launchBall(from,new THREE.Vector3(tx,0.11,tz),distT/speed);
  G.lastHitter=idx; G.serveInPlay=false; G.rally++;
  SFX.hit(pow); burst(from,0xeaff8a,10,2.4,0.35,-2);
  if(pow>0.85) G.shake=Math.max(G.shake,0.12);
  updateHUD(); sendState(true);
}
function startToss(idx){
  G.phase='toss'; G.phaseT=0;
  players[idx].tossT=0;
  const ss=sideSign(idx), p=players[idx];
  G.ball.heldBy=-1; G.ball.live=false;
  G.ball.pos.set(p.pos.x+0.25,1.55,p.pos.z-ss*0.35);
  G.ball.vel.set(0,5.9,0);
  SFX.toss(); updateServeHint(); sendState(true);
}
function strikeServe(idx,aimX,power){
  const p=players[idx], ss=sideSign(idx);
  p.swingT=0; p.swingKind='serve';
  const b=G.ball.pos;
  const heightErr=Math.abs(b.y-2.85);
  const qualityHit=clamp(1-heightErr*0.62,0.05,1);
  const pow=clamp(power,0.3,1.05);
  // target service box: opposite diagonal
  const boxX=-G.serveSide*(COURT.halfW*0.52);
  const errX=(1-qualityHit)*rand(-1,1)*2.6 + aimX*1.1;
  const errZ=(1-qualityHit)*rand(-1,1)*2.0 + (pow>0.93?rand(0,1.6):0);
  const tx=boxX+errX, tz=-ss*(COURT.service*0.62)+errZ*-ss;
  const speed=lerp(19,30,pow*0.6+qualityHit*0.4);
  const from=new THREE.Vector3(b.x,Math.max(b.y,1.9),b.z);
  const distT=Math.hypot(tx-from.x,tz-from.z);
  launchBall(from,new THREE.Vector3(tx,0.11,tz),distT/speed);
  G.phase='rally'; G.lastHitter=idx; G.serveInPlay=true; G.rally=0;
  SFX.hit(0.65+pow*0.35); burst(from,0xffffff,12,2.6,0.35,-2);
  setHint(''); updateHUD(); sendState(true);
}
function fault(){
  G.faults++; G.ball.live=false;
  if(G.faults>=2){ scorePoint(other(G.server),'Double fault'); return; }
  showMessage('FAULT','Second serve',1200); SFX.fault();
  G.phase='pointEnd'; G.phaseT=0; G.pointWinner=-2; // -2 = fault, re-serve same point
  sendState(true);
}
function stepBall(dt){
  const b=G.ball;
  if(G.phase==='toss'){
    b.vel.y-=GRAV*0.6*dt; b.pos.addScaledVector(b.vel,dt);
    if(b.pos.y<0.55&&b.vel.y<0){ // toss dropped — retry, no fault
      G.phase='serve'; b.heldBy=G.server; updateServeHint(); sendState(true);
    }
    return;
  }
  if(!b.live) return;
  const prevZ=b.pos.z, prevY=b.pos.y;
  b.vel.y-=GRAV*dt;
  b.vel.multiplyScalar(1-0.055*dt); // light drag
  b.pos.addScaledVector(b.vel,dt);
  b.spin+=dt*14;
  // Net collision
  if(Math.sign(prevZ)!==Math.sign(b.pos.z)&&Math.abs(b.pos.x)<COURT.doublesW+0.8){
    const t=prevZ/(prevZ-b.pos.z), yAt=lerp(prevY,b.pos.y,t);
    if(yAt<1.02){
      b.pos.z=prevZ*0.4; b.vel.z*=-0.14; b.vel.x*=0.4; b.vel.y=Math.min(b.vel.y,0.4);
      SFX.net(); burst(new THREE.Vector3(b.pos.x,0.95,0),0xffffff,8,1.4,0.4,-3);
      if(G.serveInPlay){ /* let it drop, fault on bounce */ b.vel.z=sideSign(G.server)*0.4; }
    }
  }
  // Bounce
  if(b.pos.y<=0.11&&b.vel.y<0){
    b.pos.y=0.11;
    const speedIn=Math.abs(b.vel.y);
    b.vel.y=speedIn*0.74; b.vel.x*=0.92; b.vel.z*=0.92;
    SFX.bounce(); burst(new THREE.Vector3(b.pos.x,0.12,b.pos.z),0xcfd8dc,6,1.1,0.4,-4);
    onBounce();
    if(!b.live) return;
  }
  // Ball lost far away
  if(Math.abs(b.pos.z)>26||Math.abs(b.pos.x)>20||b.pos.y<-2){
    if(G.serveInPlay) fault();
    else if(G.lastHitter>=0) scorePoint(other(G.lastHitter),'Out');
  }
}
function onBounce(){
  const b=G.ball, x=b.pos.x, z=b.pos.z;
  const bounceSide=z>0?0:1; // player index whose side it bounced on
  if(G.serveInPlay){
    const ss=sideSign(G.server);
    const inBox=Math.abs(x)<=COURT.halfW&&Math.sign(z)===-ss&&
      Math.abs(z)<=COURT.service&&Math.sign(x)===-G.serveSide|| (Math.abs(x)<0.001);
    const correctBox=Math.abs(x)<=COURT.halfW&&Math.abs(z)<=COURT.service&&
      Math.sign(z)===-ss&&(Math.sign(x)===-G.serveSide||Math.abs(x)<0.05);
    if(correctBox){ G.serveInPlay=false; G.bounces=1; G.bounceSide=bounceSide; }
    else fault();
    return;
  }
  if(G.lastHitter<0) return;
  const hitterSide=G.lastHitter;
  if(bounceSide===hitterSide){
    // bounced on hitter's own side (net / didn't cross)
    scorePoint(other(hitterSide),'Into the net'); return;
  }
  G.bounces++;
  if(G.bounces===1){
    const inCourt=Math.abs(x)<=COURT.halfW&&Math.abs(z)<=COURT.halfL;
    if(!inCourt){ scorePoint(other(hitterSide),'Out'); return; }
    G.bounceSide=bounceSide;
  } else if(G.bounces>=2){
    const wasServe=G.rally===0;
    scorePoint(hitterSide,wasServe?'Ace!':'Winner!');
  }
}

/* ---------- Input ---------- */
const keys={};
let charging=false, chargeStart=0, chargePower=0;
addEventListener('keydown',e=>{
  if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(e.key)) e.preventDefault();
  if(e.repeat) return; keys[e.key.toLowerCase()]=true;
  if(e.key===' '||e.key.toLowerCase()==='j') startCharge();
  if(e.key==='Escape'&&inMatch()) togglePause();
});
addEventListener('keyup',e=>{
  keys[e.key.toLowerCase()]=false;
  if(e.key===' '||e.key.toLowerCase()==='j') releaseCharge();
});
function inMatch(){ return ['countdown','serve','toss','rally','pointEnd'].includes(G.phase); }
function localAim(){
  let a=0;
  if(keys['a']||keys['arrowleft']) a-=1;
  if(keys['d']||keys['arrowright']) a+=1;
  // guest view is flipped: screen-left = court +x
  return G.myIndex===1?-a:a;
}
function startCharge(){
  if(!inMatch()||G.paused) return;
  audio();
  if((G.phase==='serve'||G.phase==='toss')&&G.server===G.myIndex){
    doSwing(localAim(),0.75); return; // serve: tap toss, tap strike
  }
  charging=true; chargeStart=performance.now();
  $('charge-wrap').classList.remove('hidden');
}
function releaseCharge(){
  if(!charging) return; charging=false;
  $('charge-wrap').classList.add('hidden');
  const held=(performance.now()-chargeStart)/650;
  const power=clamp(0.35+held*0.75,0.35,1);
  doSwing(localAim(),power);
}
function doSwing(aimX,power){
  if(G.mode==='guest'){ sendToHost({t:'swing',aimX,power}); players[G.myIndex].swingT=0; }
  else trySwing(G.myIndex,aimX,power);
}
// Mouse swing (desktop): hold/release anywhere on canvas
$('game').addEventListener('mousedown',e=>{ if(!isTouch) startCharge(); });
addEventListener('mouseup',()=>{ if(!isTouch) releaseCharge(); });

/* ---------- Mobile control: eFootball-penalty style swipe-draw ----------
   No joystick, no swing button, NO line/trail drawn on screen.
   The player character auto-runs to intercept the ball; the user simply
   swipes in the direction they want to play the ball (like drawing the
   shot). Swipe left/right = aim, swipe up = deep/power, swipe down/short
   = drop shot, swipe speed/length = power. Swiping early queues the shot
   intent; the character strikes when the ball arrives. Identical for
   host and guest: screen direction is converted to court direction from
   each player's own camera view (guest view is flipped), so swipe-left
   always plays to the left of YOUR screen. */
let queuedShot=null;        // my shot intent {aimX,power,depth,at,forRally}
let queuedServe=null;       // my serve intent after swipe-up toss
let guestShot=null;         // host-side: guest's queued intent (same system)
let guestServe=null;        // host-side: guest's queued serve intent
let swipeHintTimer=null;
function showSwipeHint(ms=2600){
  if(!isTouch) return;
  const el=$('swipe-hint'); el.classList.remove('hidden');
  clearTimeout(swipeHintTimer);
  swipeHintTimer=setTimeout(()=>el.classList.add('hidden'),ms);
}
function hideSwipeHint(){ $('swipe-hint').classList.add('hidden'); }
// Screen swipe vector -> shot intent in COURT coordinates for player idx.
// idx0 camera looks toward -z (screen right = court +x);
// idx1 camera looks toward +z (screen right = court -x). Swipe up is
// always "forward/deep" for the player swiping, on both sides.
function swipeToShot(idx,dx,dy,dist,dtMs){
  const screenAim=clamp(dx/(innerWidth*0.45),-1.3,1.3);
  const aimX=idx===1?-screenAim:screenAim;
  const forward=clamp(-dy/(innerHeight*0.30),-1,1);   // up = +, down = -
  const depth=clamp(0.62+forward*0.46,0.05,1.1);
  const speed=dist/Math.max(60,dtMs);                  // px per ms
  let power=clamp(0.32+speed*0.38+dist/1400,0.35,1.08);
  if(forward<-0.2) power*=0.68;   // swipe down = soft drop shot, not a blast
  return {aimX,power,depth};
}
function queueShotIntent(shot){
  // Timing quality: swiping as the ball is about to pass you is rushed.
  let timingQ=1;
  if(G.phase==='rally'&&G.ball.live&&G.lastHitter!==G.myIndex){
    const me=players[G.myIndex];
    const d=Math.hypot(G.ball.pos.x-me.pos.x,G.ball.pos.z-me.pos.z);
    if(d<1.1) timingQ=0.72; else if(d<1.9) timingQ=0.9;
  }
  shot.timingQ=timingQ; shot.at=performance.now();
  hideSwipeHint();
  if(G.mode==='guest'){
    queuedShot=shot;                       // local copy for expiry/hint only
    sendToHost({t:'shot',aimX:shot.aimX,power:shot.power,depth:shot.depth,timingQ});
  } else queuedShot=shot;
}
function handleMobileGesture(dx,dy,dist,dtMs){
  if(!inMatch()||G.paused) return;
  audio();
  const isTap=dist<26;
  if(G.server===G.myIndex&&(G.phase==='serve'||G.phase==='toss')){
    if(G.phase==='toss'){
      // swipe (or tap) during toss = strike now, direction aims
      const shot=isTap?{aimX:0,power:0.72,depth:0.7}
                      :swipeToShot(G.myIndex,dx,dy,dist,dtMs);
      queuedServe=null;
      if(G.mode==='guest') sendToHost({t:'serveStrike',aimX:shot.aimX,power:shot.power});
      else strikeServe(G.myIndex,shot.aimX,shot.power);
      return;
    }
    // phase 'serve': swipe up/forward tosses and queues the strike
    if(isTap){ // tap = toss only, then swipe to strike
      if(G.mode==='guest') sendToHost({t:'toss'});
      else startToss(G.myIndex);
      setHint('Now swipe up to strike — direction aims');
      return;
    }
    if(dy>-24){ setHint('Swipe UP to serve'); return; }
    const shot=swipeToShot(G.myIndex,dx,dy,dist,dtMs);
    hideSwipeHint();
    if(G.mode==='guest'){
      queuedServe=shot;
      sendToHost({t:'serve',aimX:shot.aimX,power:shot.power});
    } else {
      queuedServe=shot;
      startToss(G.myIndex);
    }
    return;
  }
  // Rally / return of serve: draw the shot direction
  if(isTap) queueShotIntent({aimX:0,power:0.52,depth:0.62});  // safe block back
  else queueShotIntent(swipeToShot(G.myIndex,dx,dy,dist,dtMs));
}
// Silent touch capture: vector only, nothing rendered, no scroll/pull-refresh
let touchStart=null;
addEventListener('touchstart',e=>{
  if(!isTouch||!inMatch()) return;
  if(e.target.closest&&e.target.closest('button,input,.overlay')) return;
  const t=e.changedTouches[0];
  touchStart={id:t.identifier,x:t.clientX,y:t.clientY,t:performance.now()};
  e.preventDefault();
},{passive:false});
addEventListener('touchmove',e=>{
  if(touchStart&&inMatch()) e.preventDefault();   // capture silently, draw nothing
},{passive:false});
addEventListener('touchend',e=>{
  if(!touchStart) return;
  for(const t of e.changedTouches){
    if(t.identifier!==touchStart.id) continue;
    const dx=t.clientX-touchStart.x, dy=t.clientY-touchStart.y;
    const dist=Math.hypot(dx,dy), dtMs=performance.now()-touchStart.t;
    touchStart=null;
    if(dtMs>900&&dist<26) return;                // long press: ignore
    handleMobileGesture(dx,dy,dist,dtMs);
  }
},{passive:true});
addEventListener('touchcancel',()=>{ touchStart=null; },{passive:true});

/* Auto-positioning (mobile): character runs to intercept; also used to
   mirror the same flow for the AI opponent's movement. Returns a COURT
   -coordinate movement vector for player idx. */
function predictIntercept(idx){
  const ss=sideSign(idx), me=players[idx];
  const p=G.ball.pos.clone(), v=G.ball.vel.clone(), dt=1/60;
  let bounces=G.bounces, last=null;
  for(let i=1;i<=180;i++){
    v.y-=GRAV*dt; v.multiplyScalar(1-0.055*dt); p.addScaledVector(v,dt);
    if(p.y<=0.11&&v.y<0){ p.y=0.11; v.y=-v.y*0.74; v.x*=0.92; v.z*=0.92; bounces++;
      if(bounces>=2) break; }
    if(Math.sign(p.z)!==ss) continue;
    if(p.y<0.35||p.y>1.85) continue;
    if(Math.abs(p.z)>COURT.halfL+2.6||Math.abs(p.x)>8) continue;
    const t=i*dt;
    const cand={x:p.x,z:p.z,t};
    last=cand;
    const travel=Math.hypot(p.x-me.pos.x,(p.z+ss*0.8)-me.pos.z)/7.6;
    if(travel<=t+0.12) return cand;   // reachable in time: take it
  }
  return last;
}
function autoTarget(idx){
  const ss=sideSign(idx), me=players[idx];
  const home={x:0,z:ss*(COURT.halfL+0.9)};
  if(G.phase==='serve'||G.phase==='toss'){
    if(G.server===idx) return {x:G.serveSide*1.15,z:ss*(COURT.halfL+0.55)};
    return {x:-G.serveSide*1.7,z:ss*(COURT.halfL+0.9)};   // ready to return
  }
  if(G.phase==='rally'&&G.ball.live){
    if(G.lastHitter!==idx&&G.lastHitter>=0){
      // Ball coming to me: simulate trajectory (incl. bounce) and run to
      // the earliest comfortable intercept the player can actually reach
      const hit=predictIntercept(idx);
      if(hit) return {x:clamp(hit.x,-6.9,6.9),
        z:clamp(hit.z+ss*0.8,ss>0?1.0:-15.0,ss>0?15.0:-1.0)};
      const land=predictLanding();
      if(land&&Math.sign(land.z)===ss)
        return {x:clamp(land.x,-6.9,6.9),z:clamp(land.z+ss*0.95,ss>0?1.0:-15.0,ss>0?15.0:-1.0)};
      if(Math.sign(G.ball.pos.z)===ss||Math.abs(G.ball.pos.z)<2)
        return {x:clamp(G.ball.pos.x,-6.9,6.9),
                z:clamp(G.ball.pos.z+ss*0.85,ss>0?1.0:-15.0,ss>0?15.0:-1.0)};
      return {x:clamp(G.ball.pos.x*0.7,-6,6),z:home.z};
    }
    // My shot is away: recover toward middle of baseline
    return {x:clamp(me.pos.x*0.35,-3,3),z:home.z};
  }
  return home;
}
function autoMoveVector(idx){
  const me=players[idx], target=autoTarget(idx);
  const dx=target.x-me.pos.x, dz=target.z-me.pos.z, d=Math.hypot(dx,dz);
  if(d<0.12) return {x:0,z:0};
  const k=Math.min(1,d/1.5);
  return {x:dx/d*k,z:dz/d*k};
}
function inputVector(){
  if(isTouch) return autoMoveVector(G.myIndex);   // mobile: auto-run, swipe to hit
  let x=0,z=0;
  if(keys['a']||keys['arrowleft']) x-=1;
  if(keys['d']||keys['arrowright']) x+=1;
  if(keys['w']||keys['arrowup']) z-=1;    // toward net (screen up)
  if(keys['s']||keys['arrowdown']) z+=1;
  const m=Math.hypot(x,z); if(m>1){x/=m;z/=m;}
  if(G.myIndex===1){ x=-x; z=-z; }        // guest camera flipped
  return {x,z};
}
/* Execute queued swipe intents when the ball reaches the player.
   Host/solo authoritative; guest intents arrive via 'shot'/'serve'. */
function shotWindowOpen(idx){
  if(G.phase!=='rally'||!G.ball.live||G.lastHitter===idx||G.lastHitter<0) return false;
  const p=players[idx], b=G.ball.pos, ss=sideSign(idx);
  if(Math.sign(b.z)!==ss&&Math.abs(b.z)>0.7) return false;   // not on my side yet
  const d=Math.hypot(b.x-p.pos.x,b.z-p.pos.z);
  if(b.y<0.18||b.y>2.7) return false;
  if(d<2.05) return true;
  // last chance: ball passing the player toward the back fence
  const passing=(b.z-p.pos.z)*ss>0.4&&Math.abs(G.ball.vel.z)>0.5&&
                Math.sign(G.ball.vel.z)===ss;
  return passing&&d<2.4;
}
function runQueuedShots(){
  const now=performance.now();
  // my serve (host/solo) + guest serve, struck at top of toss
  if(G.phase==='toss'&&G.ball.pos.y>2.45&&G.ball.vel.y<2.0){
    if(queuedServe&&G.server===G.myIndex&&G.mode!=='guest'){
      const q=queuedServe; queuedServe=null;
      strikeServe(G.myIndex,q.aimX,q.power); return;
    }
    if(guestServe&&G.server===1){
      const q=guestServe; guestServe=null;
      strikeServe(1,q.aimX,q.power); return;
    }
  }
  if(G.phase!=='rally'){
    if(G.phase==='serve'||G.phase==='countdown'){ /* keep pre-drawn intent */ }
    else { queuedShot=null; guestShot=null; }
    return;
  }
  if(queuedShot&&G.mode!=='guest'){
    if(now-queuedShot.at>6000) queuedShot=null;
    else if(shotWindowOpen(G.myIndex)){
      const q=queuedShot; queuedShot=null;
      trySwing(G.myIndex,q.aimX,q.power,{depth:q.depth,timingQ:q.timingQ});
      return;
    }
  }
  if(guestShot){
    if(now-guestShot.at>6000) guestShot=null;
    else if(shotWindowOpen(1)){
      const q=guestShot; guestShot=null;
      trySwing(1,q.aimX,q.power,{depth:q.depth,timingQ:q.timingQ});
    }
  }
}

/* ---------- Movement + AI ---------- */
function movePlayer(idx,vec,dt,speed=7.4){
  const p=players[idx], ss=sideSign(idx);
  const tx=vec.x*speed, tz=vec.z*speed;
  const accel=1-Math.exp(-dt*10);
  p.vel.x=lerp(p.vel.x,tx,accel); p.vel.z=lerp(p.vel.z,tz,accel);
  p.pos.x=clamp(p.pos.x+p.vel.x*dt,-7.6,7.6);
  // stay on own side (allow slight net approach)
  if(ss>0) p.pos.z=clamp(p.pos.z,0.85,15.2); else p.pos.z=clamp(p.pos.z,-15.2,-0.85);
  p.speedVis=Math.hypot(p.vel.x,p.vel.z);
}
function aiThink(dt){
  const ai=1, p=players[ai], b=G.ball;
  G.ai.swingCd-=dt; G.ai.react-=dt;
  // AI mirrors the mobile swipe system: auto-run to intercept (same
  // autoTarget), then "draws" a shot direction — aim away from the human,
  // depth/power varied like a swipe — executed in the same contact window.
  if(G.phase==='serve'||G.phase==='toss'){
    if(G.server===ai){
      if(G.phase==='serve'&&G.phaseT>0.9) startToss(ai);
      else if(G.phase==='toss'&&b.pos.y>2.55&&b.vel.y<1.2)
        strikeServe(ai,rand(-0.5,0.5),rand(0.62,0.95));
    }
  } else if(G.phase==='rally'&&b.live&&G.lastHitter===0){
    if(G.ai.swingCd<=0&&shotWindowOpen(ai)){
      G.ai.swingCd=0.7;
      const aim=clamp((players[0].pos.x>0?-1:1)*rand(0.35,0.95)+rand(-0.25,0.25),-1,1);
      const depth=Math.random()<0.16?rand(0.1,0.35):rand(0.55,0.98); // occasional drop shot
      trySwing(ai,aim,rand(0.55,0.92),{depth,timingQ:rand(0.85,1)});
    }
  }
  movePlayer(ai,autoMoveVector(ai),dt,6.9); // slightly slower than human: beatable
}

/* ---------- Animation ---------- */
function animatePlayer(p,idx,t,dt){
  const ss=sideSign(idx);
  p.root.position.copy(p.pos);
  if(p.blob){ p.blob.position.x=p.pos.x; p.blob.position.z=p.pos.z;
    const bs=1+clamp(p.speedVis/8,0,0.35); p.blob.scale.set(bs,1.35*bs,1); }
  // Face net / movement blend
  let targetFace=Math.atan2(0-p.pos.x*0.35, -ss*10); // toward net
  if(p.speedVis>1.2){
    const moveFace=Math.atan2(p.vel.x,p.vel.z);
    // blend: mostly net-facing, lean into movement (broadcast look)
    let diff=moveFace-targetFace;
    while(diff>Math.PI)diff-=Math.PI*2; while(diff<-Math.PI)diff+=Math.PI*2;
    targetFace+=diff*0.45;
  }
  let fd=targetFace-p.face;
  while(fd>Math.PI)fd-=Math.PI*2; while(fd<-Math.PI)fd+=Math.PI*2;
  p.face+=fd*Math.min(1,dt*10);
  p.root.rotation.y=p.face;
  if(p.mixer){
    // Blender rig: state-driven clips with crossfades
    let oneShot=false;
    if(p.celebrateT>=0){ p.celebrateT+=dt;
      if(p.currentAction!=='Celebrate') playAction(p,'Celebrate',{once:true,dur:1.5});
      if(p.celebrateT>1.6) p.celebrateT=-1; oneShot=true; }
    else if(p.swingT>=0){ p.swingT+=dt;
      const dur=p.swingKind==='serve'?0.62:0.52;
      if(p.swingT<dt*1.5){
        // start mid-backswing so racket contact lands ~70ms after ball launch
        if(p.swingKind==='serve'){ if(p.currentAction!=='Serve') playAction(p,'Serve',{once:true,dur:0.62,fade:0.05,startAt:0.42}); }
        else playAction(p,p.swingKind==='back'?'Backhand':'Forehand',{once:true,dur:0.52,fade:0.05,startAt:0.14});
      }
      if(p.swingT>=dur){ p.swingT=-1; p.tossT=-1; }
      oneShot=true; }
    else if(p.tossT>=0){ p.tossT+=dt;
      if(p.currentAction!=='Serve') playAction(p,'Serve',{once:true,dur:1.05,fade:0.08,startAt:0.05});
      if(p.tossT>1.7) p.tossT=-1; oneShot=true; }
    if(!oneShot){
      if(p.speedVis>1.05){ playAction(p,'Run',{fade:0.08});
        // stride matched to ground speed: ~2.9m per cycle at 1x (0.67s clip)
        if(p.actions.Run) p.actions.Run.timeScale=clamp(p.speedVis/4.35,0.72,2.0); }
      else if(G.phase==='menu') playAction(p,'Idle',{fade:0.16});
      else { playAction(p,'Ready',{fade:0.12});
        // split-step bounce as the ball approaches
        const incoming=G.phase==='rally'&&G.ball.live&&G.lastHitter!==idx&&G.lastHitter>=0;
        if(p.actions.Ready) p.actions.Ready.timeScale=incoming?1.7:1.15; }
    }
    // procedural overlay: lean into acceleration/direction, no floating
    if(p.model){
      const runK=clamp(p.speedVis/8,0,1);
      const lat=(p.vel.x*Math.cos(p.face)-p.vel.z*Math.sin(p.face));
      p.model.rotation.x=runK*0.05;
      p.model.rotation.z=clamp(-lat*0.012,-0.08,0.08);
      p.model.position.y=oneShot?0:Math.abs(Math.sin(t*(7+runK*7)+idx*2))*0.018*runK;
    }
    p.mixer.update(dt);
    return;
  }

  const run=clamp(p.speedVis/7.4,0,1);
  p.runPhase+=dt*(4+run*9);
  const ph=p.runPhase;
  const idle=Math.sin(t*3.2+idx*2)*0.035;
  p.body.position.y=idle*(1-run)+Math.abs(Math.sin(ph))*0.09*run;
  p.body.rotation.x=run*0.16;
  p.hips.rotation.y=Math.sin(ph)*0.22*run;
  const legSwing=Math.sin(ph)*0.85*run, legSwing2=Math.sin(ph+Math.PI)*0.85*run;
  p.legR.hip.rotation.x=legSwing-0.06; p.legL.hip.rotation.x=legSwing2-0.06;
  p.legR.knee.rotation.x=Math.max(0,-Math.cos(ph))*1.15*run+0.1;
  p.legL.knee.rotation.x=Math.max(0,Math.cos(ph))*1.15*run+0.1;
  p.torso.rotation.y=Math.sin(ph)*0.14*run;

  // Arms: ready position default (racket up front, both hands-ish)
  let rSh={x:-0.85,z:-0.25}, rEl=-0.85, lSh={x:-0.7,z:0.35}, lEl=-0.95;
  // run arm pump
  rSh.x+=Math.sin(ph+Math.PI)*0.5*run; lSh.x+=Math.sin(ph)*0.5*run;
  if(p.tossT>=0){
    p.tossT+=dt;
    const k=Math.min(1,p.tossT/0.45);
    lSh={x:lerp(-0.7,-3.0,k),z:0.15}; lEl=lerp(-0.95,-0.1,k);
    rSh={x:lerp(-0.85,-2.4,k),z:-0.5}; rEl=lerp(-0.85,-1.7,k);
    p.body.position.y-=Math.sin(k*Math.PI)*0.07;
    if(p.tossT>1.6) p.tossT=-1;
  }
  if(p.swingT>=0){
    p.swingT+=dt;
    const dur=p.swingKind==='serve'?0.5:0.42, k=p.swingT/dur;
    if(k>=1){ p.swingT=-1; p.tossT=-1; }
    else{
      const ease=k<0.35? (k/0.35)*(k/0.35) : 1-Math.pow(1-(k-0.35)/0.65,3);
      if(p.swingKind==='serve'){
        rSh={x:lerp(-2.9,0.5,ease),z:-0.35}; rEl=lerp(-0.25,-0.5,ease);
        p.body.position.y+=Math.sin(k*Math.PI)*0.16;
        p.torso.rotation.x=Math.sin(k*Math.PI)*0.28;
      }else if(p.swingKind==='back'){
        const sweep=lerp(1.25,-1.5,ease);
        rSh={x:-1.25,z:sweep}; rEl=lerp(-0.35,-1.15,ease);
        p.torso.rotation.y=lerp(0.85,-0.65,ease);
        lSh={x:-0.4,z:lerp(0.2,1.1,ease)};
      }else{
        const sweep=lerp(-1.55,1.35,ease);
        rSh={x:-1.3,z:sweep}; rEl=lerp(-1.2,-0.4,ease);
        p.torso.rotation.y=lerp(-0.9,0.7,ease);
        lSh={x:-0.5,z:lerp(-0.5,0.9,ease)};
      }
    }
  }
  if(p.celebrateT>=0){
    p.celebrateT+=dt; const k=p.celebrateT;
    p.body.position.y+=Math.abs(Math.sin(k*7))*0.22;
    rSh={x:-3.05,z:-0.3}; lSh={x:-3.05,z:0.3}; rEl=-0.2; lEl=-0.2;
    if(k>1.8) p.celebrateT=-1;
  }
  const lerpA=(cur,target)=>lerp(cur,target,Math.min(1,dt*22));
  p.armR.sh.rotation.x=lerpA(p.armR.sh.rotation.x,rSh.x);
  p.armR.sh.rotation.z=lerpA(p.armR.sh.rotation.z,rSh.z);
  p.armR.el.rotation.x=lerpA(p.armR.el.rotation.x,rEl);
  p.armL.sh.rotation.x=lerpA(p.armL.sh.rotation.x,lSh.x);
  p.armL.sh.rotation.z=lerpA(p.armL.sh.rotation.z,lSh.z);
  p.armL.el.rotation.x=lerpA(p.armL.el.rotation.x,lEl);
  p.headG.rotation.y=clamp((G.ball.pos.x-p.pos.x)*0.06,-0.5,0.5);
}

/* ---------- Networking: relay-first, direct P2P backup ----------
   Root-cause fixes (26 Dec): the old guest join timers only recognised a
   PeerJS welcome, so a match joined via the Supabase relay was torn down
   by cleanupPeer() 22s after joining. Now both transports share one
   joined/session state, the relay starts immediately (PeerJS/NAT is the
   unreliable path on mobile), critical intents are acked + retried +
   deduped, and a heartbeat watchdog fails over / reconnects instead of
   freezing. Host remains authoritative for ball/score. */
let peer=null, conn=null, roomCode='', netTimer=0, guestInput={x:0,z:0};
let guestTouch=false, matchStarted=false, joined=false, leaving=false;
let mySession='', peerSession=null, transport=null;   // 'relay' | 'peer'
let relayWs=null, relayReady=false, relaySendFn=null, peerSendFn=null;
let relayTimers=[], joinTimers=[], watchdogTimer=null;
let lastRecvAt=0, reconnecting=false, relayRetry=0, peerRetryTimer=null;
let netSeq=0, lastStateSeq=-1, intentSeq=0;
const pendingAcks=new Map(), seenIntents=new Set();
const CRITICAL=new Set(['welcome','shot','serve','serveStrike','toss','swing','rematch','leave']);
const CODE_CHARS='ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function makeCode(){ let c=''; for(let i=0;i<5;i++) c+=CODE_CHARS[(Math.random()*CODE_CHARS.length)|0]; return c; }
function newSession(){ return Math.random().toString(36).slice(2,10)+Date.now().toString(36).slice(-4); }
const peerIdFor=code=>'iconic-tennis-'+code.toLowerCase();
const PEER_OPTS={ debug:0, config:{ iceServers:[
  {urls:'stun:stun.l.google.com:19302'},{urls:'stun:stun1.l.google.com:19302'},
  {urls:'stun:global.stun.twilio.com:3478'} ] } };
const _ps=new URLSearchParams(location.search).get('peerserver');
if(_ps){ const [h,pt]=_ps.split(':'); PEER_OPTS.host=h; PEER_OPTS.port=+pt||9000; PEER_OPTS.path='/'; PEER_OPTS.secure=false; PEER_OPTS.config={iceServers:[]}; }
const SUPA_URL='https://xbtmjzxntwhgdunojifd.supabase.co';
const SUPA_KEY='sb_publishable_5VhcQ6HaQoI21JOkx8-YtA_7tSa6QL_';

function netChip(){
  const el=$('net-chip'); if(!el) return;
  if(!joined){ el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  el.textContent=reconnecting?'● Reconnecting…':(transport==='peer'?'● Direct':'● Relay');
  el.classList.toggle('bad',reconnecting);
}
function setTransport(t){
  if(transport!==t){ transport=t; }
  reconnecting=false; lastRecvAt=performance.now(); netChip();
  // flush anything queued while no transport was up
  pendingAcks.forEach(p=>{ if(!p.sent) sendPending(p); });
}
function rawSend(via,obj){
  try{
    if(via==='relay'&&relaySendFn) return relaySendFn(obj);
    if(via==='peer'&&peerSendFn) return peerSendFn(obj);
  }catch(e){}
  return false;
}
function sendPending(p){
  p.sent=rawSend(transport,p.obj)||rawSend(transport==='relay'?'peer':'relay',p.obj);
  p.tries++;
}
function connSend(obj){
  obj.from=mySession; obj.seq=++netSeq;
  if(CRITICAL.has(obj.t)){
    obj.id=mySession+':'+(++intentSeq);
    const p={obj,tries:0,sent:false,timer:null};
    pendingAcks.set(obj.id,p);
    sendPending(p);
    p.timer=setInterval(()=>{
      if(!pendingAcks.has(obj.id)){ clearInterval(p.timer); return; }
      if(p.tries>14){ clearInterval(p.timer); pendingAcks.delete(obj.id); return; }
      sendPending(p);
    },450);
    return;
  }
  if(!rawSend(transport,obj)) rawSend(transport==='relay'?'peer':'relay',obj);
}
function sendToHost(obj){ connSend(obj); }
function sendLeaveBoth(){
  const o={t:'leave',from:mySession,seq:++netSeq};
  rawSend('relay',o); rawSend('peer',o);
}
function cleanupPeer(){
  joinTimers.forEach(clearTimeout); joinTimers=[];
  relayTimers.forEach(clearInterval); relayTimers=[];
  if(watchdogTimer){ clearInterval(watchdogTimer); watchdogTimer=null; }
  if(peerRetryTimer){ clearTimeout(peerRetryTimer); peerRetryTimer=null; }
  pendingAcks.forEach(p=>clearInterval(p.timer)); pendingAcks.clear();
  seenIntents.clear();
  try{conn&&conn.close();}catch(e){} try{peer&&peer.destroy();}catch(e){}
  try{relayWs&&relayWs.close();}catch(e){}
  peer=null; conn=null; relayWs=null; relayReady=false;
  relaySendFn=null; peerSendFn=null; transport=null;
  matchStarted=false; joined=false; peerSession=null; reconnecting=false;
  relayRetry=0; lastStateSeq=-1; netChip();
}
function startWatchdog(){
  if(watchdogTimer) clearInterval(watchdogTimer);
  let pingN=0;
  watchdogTimer=setInterval(()=>{
    if(!joined||leaving) return;
    pingN++;
    if(pingN%2===0) connSend({t:'ping'});
    const silent=performance.now()-lastRecvAt;
    if(silent>3500&&!reconnecting){
      reconnecting=true; netChip();
      toast('Connection hiccup — reconnecting…',3000);
      // probe the other transport / re-hello so the peer can re-welcome us
      const otherT=transport==='relay'?'peer':'relay';
      rawSend(otherT,{t:'ping',from:mySession,seq:++netSeq});
      if(G.mode==='guest'){
        const hello={t:'hello',name:G.names[1],touch:isTouch,from:mySession,seq:++netSeq};
        rawSend('relay',hello); rawSend('peer',hello);
        if(!relayWs) startRelay('guest',roomCode);
        if(!conn||!conn.open) startPeerGuest(roomCode);
      } else if(G.mode==='host'){
        if(!relayWs) startRelay('host',roomCode);
        connSend({t:'welcome',hostName:G.names[0]});
        sendState(true);
      }
    }
    if(silent>20000){ opponentLeft(); }
  },1000);
}
function handleNetMessage(d,via){
  if(!d||typeof d!=='object'||!d.t) return;
  if(d.to&&d.to!==mySession) return;
  // Session gate: host accepts one guest session; guest accepts one host.
  if(G.mode==='host'&&peerSession&&d.from!==peerSession){
    if(d.t==='hello') rawSend(via,{t:'full',from:mySession,to:d.from,seq:++netSeq});
    return;
  }
  if(G.mode==='guest'&&peerSession&&d.from!==peerSession) return;
  if(!joined||via===transport||reconnecting) lastRecvAt=performance.now();
  if(d.t==='ack'){ const p=pendingAcks.get(d.ackId);
    if(p){ clearInterval(p.timer); pendingAcks.delete(d.ackId); } return; }
  if(CRITICAL.has(d.t)&&d.id){
    rawSend(via,{t:'ack',ackId:d.id,from:mySession,seq:++netSeq});
    if(seenIntents.has(d.id)) return;      // retry duplicate: ack, don't re-apply
    seenIntents.add(d.id);
    if(seenIntents.size>400) seenIntents.clear();
  }
  if(d.t==='ping'){ rawSend(via,{t:'pong',from:mySession,seq:++netSeq});
    if(reconnecting&&joined) setTransport(via); return; }
  if(d.t==='pong'){ if(reconnecting&&joined) setTransport(via); return; }
  if(G.mode==='host'){
    if(d.t==='hello'){
      const isNew=!peerSession;
      peerSession=d.from; guestTouch=!!d.touch;
      G.names[1]=(d.name||'RIVAL').slice(0,14);
      if(isNew){
        joined=true; matchStarted=true; setTransport(via);
        connSend({t:'welcome',hostName:G.names[0]});
        startMatch(); startWatchdog(); sendState(true);
      } else {
        // reconnect / duplicate hello: re-welcome, never restart the match
        if(reconnecting||!transport) setTransport(via);
        connSend({t:'welcome',hostName:G.names[0]});
        sendState(true);
      }
      return;
    }
    if(!joined) return;
    if(d.t==='input'){ guestInput={x:clamp(d.x,-1,1),z:clamp(d.z,-1,1)}; }
    else if(d.t==='swing'){ if(inMatch()&&!G.paused) trySwing(1,clamp(d.aimX,-1,1),clamp(d.power,0.2,1)); }
    else if(d.t==='shot'){ if(inMatch()&&!G.paused) guestShot={aimX:clamp(d.aimX,-1.3,1.3),power:clamp(d.power,0.2,1.08),depth:clamp(d.depth==null?0.65:d.depth,0,1.1),timingQ:clamp(d.timingQ==null?1:d.timingQ,0.25,1),at:performance.now()}; }
    else if(d.t==='serve'){ if(inMatch()&&!G.paused&&G.server===1&&G.phase==='serve'){ guestServe={aimX:clamp(d.aimX,-1.3,1.3),power:clamp(d.power,0.2,1.05)}; startToss(1); } }
    else if(d.t==='toss'){ if(inMatch()&&!G.paused&&G.server===1&&G.phase==='serve') startToss(1); }
    else if(d.t==='serveStrike'){ if(inMatch()&&!G.paused&&G.server===1&&G.phase==='toss'){ guestServe=null; strikeServe(1,clamp(d.aimX,-1.3,1.3),clamp(d.power,0.2,1.05)); } }
    else if(d.t==='rematch'){ G.rematchVotes[1]=true; checkRematch(); sendState(true); }
    else if(d.t==='leave'){ opponentLeft(); }
  } else if(G.mode==='guest'){
    if(d.t==='welcome'){
      peerSession=d.from;
      G.names[0]=(d.hostName||'HOST').slice(0,14);
      if(!joined){
        joined=true; matchStarted=true;
        joinTimers.forEach(clearTimeout); joinTimers=[];
        setTransport(via); startMatch(); startWatchdog();
      } else if(reconnecting||!transport){ setTransport(via); toast('Reconnected ✓'); }
      return;
    }
    if(d.t==='full'&&!joined){
      $('menu-status').textContent='That room already has two players.';
      cleanupPeer(); G.mode='menu'; return;
    }
    if(!joined) return;
    if(d.t==='state') applyState(d);
    else if(d.t==='leave') opponentLeft();
  }
}

/* Relay transport: Supabase Realtime broadcast (public channel, publishable
   key). Verified join+broadcast against the live project. Relay-first
   because PeerJS WebRTC has no TURN here and mobile NAT/CGNAT blocks it. */
function startRelay(role,code){
  if(relayWs&&(relayWs.readyState===0||relayWs.readyState===1)) return;
  const devRelay=new URLSearchParams(location.search).get('relay');
  const topic='realtime:iconic-tennis-'+code.toLowerCase();
  let ref=0, joinOk=false;
  const wsUrl=devRelay||(SUPA_URL.replace('https://','wss://')+'/realtime/v1/websocket?apikey='+SUPA_KEY+'&vsn=1.0.0');
  let ws; try{ ws=new WebSocket(wsUrl); }catch(e){ scheduleRelayRetry(role,code); return; }
  relayWs=ws;
  const sendRaw=o=>{ if(ws.readyState===1){ ws.send(JSON.stringify(o)); return true; } return false; };
  relaySendFn=o=>{
    if(devRelay) return sendRaw({room:code,from:role,data:o});
    return sendRaw({topic,event:'broadcast',payload:{type:'broadcast',event:'msg',
      payload:{from:role,data:o}},ref:String(++ref)});
  };
  ws.onopen=()=>{
    if(devRelay){ sendRaw({room:code,from:role,data:{t:'__join'}}); onRelayReady(); }
    else sendRaw({topic,event:'phx_join',payload:{config:{broadcast:{self:false,ack:false},
      presence:{key:role+'-'+mySession},private:false}},ref:String(++ref)});
  };
  function onRelayReady(){
    joinOk=true; relayReady=true; relayRetry=0;
    if(role==='host'&&!joined)
      $('lobby-status').textContent='Waiting for opponent to join… (room is live)';
    if(role==='guest'&&!joined){
      $('menu-status').textContent='Searching for host in room '+code+'…';
      const hello=()=>{ if(!joined) rawSend('relay',
        {t:'hello',name:G.names[1],touch:isTouch,from:mySession,seq:++netSeq}); };
      hello();
      const iv=setInterval(()=>{ if(joined){ clearInterval(iv); return; } hello(); },1500);
      relayTimers.push(iv);
    }
    if(joined&&reconnecting&&role==='guest')
      rawSend('relay',{t:'hello',name:G.names[1],touch:isTouch,from:mySession,seq:++netSeq});
    if(joined&&reconnecting&&role==='host'){ connSend({t:'welcome',hostName:G.names[0]}); sendState(true); }
  }
  ws.onmessage=ev=>{
    let m; try{ m=JSON.parse(ev.data); }catch(e){ return; }
    if(!devRelay){
      if(m.event==='phx_reply'){
        if(m.payload&&m.payload.status==='ok'&&!joinOk) onRelayReady();
        else if(m.payload&&m.payload.status!=='ok'&&!joinOk){
          if(role==='host'&&!joined) $('lobby-status').textContent='Relay refused — retrying…';
          try{ws.close();}catch(e){}
        }
        return;
      }
      if(m.event!=='broadcast'||!m.payload||m.payload.event!=='msg') return;
      m=m.payload.payload;
    }
    if(!m||m.from===role) return;
    if(m.data) handleNetMessage(m.data,'relay');
  };
  ws.onclose=()=>{
    if(relayWs===ws){ relayWs=null; relayReady=false; relaySendFn=null; }
    if(transport==='relay') transport=null;
    if(leaving||G.mode==='menu') return;
    if(joined&&!reconnecting){ reconnecting=true; netChip(); }
    scheduleRelayRetry(role,code);
  };
  ws.onerror=()=>{ try{ws.close();}catch(e){} };
  setTimeout(()=>{ if(!joinOk&&relayWs===ws){ try{ws.close();}catch(e){} } },9000);
  if(!devRelay){
    const hb=setInterval(()=>{ if(ws.readyState!==1){ clearInterval(hb); return; }
      sendRaw({topic:'phoenix',event:'heartbeat',payload:{},ref:String(++ref)}); },25000);
    relayTimers.push(hb);
  }
}
function scheduleRelayRetry(role,code){
  if(leaving||G.mode==='menu'||roomCode!==code) return;
  relayRetry++;
  const wait=Math.min(8000,800*Math.pow(1.7,Math.min(relayRetry,5)));
  const t=setTimeout(()=>{ if(roomCode===code&&G.mode!=='menu') startRelay(role,code); },wait);
  relayTimers.push(t);
}

/* Direct transport: PeerJS WebRTC, raced in parallel, used if it wins or
   as failover. No TURN, so it is never the only path. */
function wirePeerConn(role){
  conn.on('open',()=>{
    peerSendFn=o=>{ if(conn&&conn.open){ conn.send(o); return true; } return false; };
    if(role==='guest'&&!joined){
      const hello=()=>{ if(!joined&&conn&&conn.open) conn.send(
        {t:'hello',name:G.names[1],touch:isTouch,from:mySession,seq:++netSeq}); };
      hello();
      const iv=setInterval(()=>{ if(joined||!conn||!conn.open){ clearInterval(iv); return; } hello(); },1500);
      relayTimers.push(iv);
    }
    if(role==='guest'&&joined&&reconnecting&&conn&&conn.open)
      conn.send({t:'hello',name:G.names[1],touch:isTouch,from:mySession,seq:++netSeq});
  });
  conn.on('data',d=>handleNetMessage(d,'peer'));
  conn.on('close',()=>{
    peerSendFn=null;
    if(transport==='peer'){ transport=null; if(joined&&!leaving){ reconnecting=true; netChip(); } }
  });
  conn.on('error',()=>{});
}
function startPeerHost(code){
  try{ peer=new Peer(peerIdFor(code),PEER_OPTS); }catch(e){ return; }
  peer.on('connection',c=>{
    if(conn&&conn.open&&joined){ c.on('open',()=>c.send({t:'full',from:mySession,seq:++netSeq})); return; }
    conn=c; wirePeerConn('host');
  });
  peer.on('error',err=>{
    if(err&&err.type==='unavailable-id'&&!joined&&performance.now()-roomCreatedAt<4000){
      createRoom(); return;   // code collision before anyone could join: new code
    }
    if(!joined) $('lobby-status').textContent=relayReady?'Waiting for opponent to join… (room is live)':'Opening room… retrying connection';
  });
  peer.on('disconnected',()=>{ try{peer.reconnect();}catch(e){} });
}
function startPeerGuest(code){
  if(peer&&!peer.destroyed&&conn&&(conn.open||conn.peerConnection)) return;
  try{ if(peer) peer.destroy(); }catch(e){}
  try{ peer=new Peer(undefined,PEER_OPTS); }catch(e){ return; }
  peer.on('open',()=>{
    conn=peer.connect(peerIdFor(code),{reliable:true});
    wirePeerConn('guest');
  });
  peer.on('error',()=>{
    if(!joined) $('menu-status').textContent='Searching for host in room '+code+'…';
    if(peerRetryTimer) clearTimeout(peerRetryTimer);
    peerRetryTimer=setTimeout(()=>{ if(roomCode===code&&G.mode==='guest'&&(!joined||reconnecting)) startPeerGuest(code); },6000);
  });
  peer.on('disconnected',()=>{ try{peer.reconnect();}catch(e){} });
}

let roomCreatedAt=0;
function createRoom(){
  audio(); cleanupPeer(); leaving=false;
  mySession=newSession();
  G.mode='host'; G.myIndex=0;
  G.names[0]=myName(); G.names[1]='RIVAL';
  roomCode=makeCode(); roomCreatedAt=performance.now();
  $('menu').classList.add('hidden'); $('lobby').classList.remove('hidden');
  $('lobby-title').textContent='Room created';
  $('lobby-sub').textContent='Share this code or the invite link with your opponent';
  $('big-code').textContent=roomCode;
  $('lobby-status').textContent='Opening room…';
  startRelay('host',roomCode);          // relay first: works through mobile NAT
  startPeerHost(roomCode);              // direct raced in parallel
}
function joinRoom(code){
  audio(); cleanupPeer(); leaving=false;
  code=(code||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  if(code.length<4){ $('menu-status').textContent='Enter the room code first.'; return; }
  mySession=newSession();
  G.mode='guest'; G.myIndex=1; roomCode=code;
  G.names[1]=myName(); G.names[0]='HOST';
  $('menu-status').textContent='Connecting to room '+code+'…';
  startRelay('guest',code);             // relay first
  joinTimers.push(setTimeout(()=>startPeerGuest(code),500));
  joinTimers.push(setTimeout(()=>{
    if(!joined){
      $('menu-status').textContent='Could not reach that room. Check the code & that the host is still waiting, then retry.';
      cleanupPeer(); G.mode='menu';
    }
  },30000));
}
function opponentLeft(){
  if(G.phase==='menu'||leaving) return;
  leaving=true;
  showMessage('Opponent left','',2000); toast('Opponent disconnected');
  setTimeout(()=>toMenu(),1600);
}
function checkRematch(){
  if(G.rematchVotes[0]&&G.rematchVotes[1]){
    $('end').classList.add('hidden'); resetMatch(); startCountdown();
  } else $('end-status').textContent='Waiting for opponent to accept rematch…';
}

/* State sync: host -> guest @20Hz, sequenced, stale packets dropped */
function snapshot(){
  return { t:'state', phase:G.phase, server:G.server, serveSide:G.serveSide, faults:G.faults,
    points:G.points, games:G.games, sets:G.sets, setHistory:G.setHistory, tiebreak:G.tiebreak,
    rally:G.rally, lastHitter:G.lastHitter, bounces:G.bounces, serveInPlay:G.serveInPlay,
    names:G.names, matchWinner:G.matchWinner, countdownN:G.countdownN,
    rematchVotes:G.rematchVotes,
    ball:{p:G.ball.pos.toArray(),v:G.ball.vel.toArray(),live:G.ball.live,heldBy:G.ball.heldBy},
    players:players.map(p=>({p:p.pos.toArray(),v:[p.vel.x,p.vel.z],sw:p.swingT,sk:p.swingKind,
      to:p.tossT,ce:p.celebrateT})) };
}
function sendState(force=false){
  if(G.mode!=='host'||!joined) return;
  connSend(snapshot());
}
let guestBallTarget=null, guestPlayerTargets=[null,null];
function applyState(s){
  if(typeof s.seq==='number'){ if(s.seq<=lastStateSeq) return; lastStateSeq=s.seq; }
  const prevPhase=G.phase;
  Object.assign(G,{phase:s.phase,server:s.server,serveSide:s.serveSide,faults:s.faults,
    points:s.points,games:s.games,sets:s.sets,setHistory:s.setHistory,tiebreak:s.tiebreak,
    rally:s.rally,lastHitter:s.lastHitter,bounces:s.bounces,serveInPlay:s.serveInPlay,
    names:s.names,matchWinner:s.matchWinner,countdownN:s.countdownN,
    rematchVotes:s.rematchVotes||G.rematchVotes});
  guestBallTarget={p:new THREE.Vector3().fromArray(s.ball.p),v:new THREE.Vector3().fromArray(s.ball.v)};
  G.ball.live=s.ball.live; G.ball.heldBy=s.ball.heldBy;
  s.players.forEach((sp,i)=>{
    guestPlayerTargets[i]=new THREE.Vector3().fromArray(sp.p);
    players[i].vel.x=sp.v[0]; players[i].vel.z=sp.v[1];
    if(sp.sw>=0&&players[i].swingT<0){ players[i].swingT=0; players[i].swingKind=sp.sk; }
    if(sp.to>=0&&players[i].tossT<0) players[i].tossT=0;
    if(sp.ce>=0&&players[i].celebrateT<0) players[i].celebrateT=0;
  });
  if(G.phase==='countdown') showMessage(String(Math.max(1,G.countdownN)),'Get ready',700);
  if(prevPhase!==G.phase){
    if(G.phase==='serve') updateServeHint();
    if(G.phase==='rally') setHint('');
    if(G.phase==='matchEnd'&&G.matchWinner>=0){
      const mine=G.matchWinner===G.myIndex;
      $('end-title').textContent=mine?'🏆 You win the match!':G.names[G.matchWinner]+' wins';
      $('end-score').textContent='Sets '+G.setHistory.map(x=>x.join('–')).join('  ·  ');
      setTimeout(()=>$('end').classList.remove('hidden'),900);
      if(mine) SFX.point(true);
    }
    if(G.phase==='serve'||G.phase==='countdown') $('end').classList.add('hidden');
  }
  if(G.phase==='matchEnd')
    $('end-status').textContent=(G.rematchVotes[0]&&!G.rematchVotes[1])
      ?'Host wants a rematch — tap Rematch to accept'
      :(G.rematchVotes[1]&&!G.rematchVotes[0])?'Rematch requested — waiting for host…':'';
  updateHUD();
}

/* ---------- Match flow ---------- */
function myName(){ return ($('player-name').value.trim()||'PLAYER').slice(0,14); }
function startMatch(){
  $('menu').classList.add('hidden'); $('lobby').classList.add('hidden');
  $('end').classList.add('hidden'); $('pause').classList.add('hidden');
  $('hud').classList.remove('hidden');
  if(isTouch){ showSwipeHint(3200); setHint('Swipe the direction you want to play the ball — your player runs to it'); }
  if(roomCode){ $('room-chip').classList.remove('hidden'); $('room-code-chip').textContent=roomCode; }
  else $('room-chip').classList.add('hidden');
  G.paused=false;
  if(isHostSim()){ resetMatch(); startCountdown(); }
  else { G.phase='countdown'; showMessage('Connected!','Match starting…',1400); }
  updateHUD();
}
function startCountdown(){
  G.phase='countdown'; G.phaseT=0; G.countdownN=3;
  showMessage('3','First to 2 sets · good luck!',800); SFX.count(false);
  sendState(true);
}
function toMenu(){
  leaving=false;
  G.phase='menu'; G.mode='menu'; G.paused=false; cleanupPeer(); roomCode='';
  $('hud').classList.add('hidden'); hideSwipeHint(); queuedShot=null; queuedServe=null; guestShot=null; guestServe=null;
  $('pause').classList.add('hidden'); $('end').classList.add('hidden');
  $('lobby').classList.add('hidden'); $('menu').classList.remove('hidden');
  $('menu-status').textContent='';
  players[0].pos.set(0,0,12.6); players[1].pos.set(0,0,-12.6);
  G.ball.pos.set(0,1,12.4); G.ball.live=false;
}

/* ---------- Camera ---------- */
const camPos=new THREE.Vector3(0,7,24), camLook=new THREE.Vector3();
function updateCamera(dt,t){
  const portrait=innerHeight>innerWidth;
  const mySide=sideSign(G.myIndex);
  let targetPos,targetLook;
  if(G.phase==='menu'||G.phase==='lobby'){
    const a=t*0.07;
    targetPos=new THREE.Vector3(Math.sin(a)*13.5,5.2,Math.cos(a)*15.5);
    targetLook=new THREE.Vector3(0,1,0);
  }else{
    const me=players[G.myIndex];
    // close chase camera (Tennis Clash direction): player large in lower
    // third, opponent + far baseline still readable
    const back=portrait?6.4:7.6, height=portrait?5.4:5.9;
    targetPos=new THREE.Vector3(me.pos.x*0.55,height,me.pos.z+mySide*back);
    targetLook=new THREE.Vector3(
      lerp(me.pos.x,G.ball.pos.x,0.30)*0.72, 1.05,
      mySide*lerp(3.2,-2.6,clamp(Math.abs(G.ball.pos.z)/14,0,1)));
    if(G.phase==='matchEnd'){
      const w=players[Math.max(0,G.matchWinner)];
      targetPos=new THREE.Vector3(w.pos.x+Math.sin(t*0.6)*6,3.2,w.pos.z+sideSign(Math.max(0,G.matchWinner))*6);
      targetLook=w.pos.clone().setY(1.2);
    }
  }
  const k=1-Math.exp(-dt*(G.phase==='menu'?1.6:4.2));
  camPos.lerp(targetPos,k); camLook.lerp(targetLook,k);
  camera.position.copy(camPos);
  if(G.shake>0){ camera.position.x+=rand(-1,1)*G.shake; camera.position.y+=rand(-1,1)*G.shake;
    G.shake=Math.max(0,G.shake-dt*0.5); }
  camera.lookAt(camLook);
  const targetFov=portrait?57:46;
  if(Math.abs(camera.fov-targetFov)>0.1){ camera.fov=lerp(camera.fov,targetFov,dt*5); camera.updateProjectionMatrix(); }
}

/* ---------- Main loop ---------- */
let lastT=performance.now(), elapsed=0;
function frame(now){
  requestAnimationFrame(frame);
  let dt=Math.min(0.05,(now-lastT)/1000)*timeScale; lastT=now;
  if(G.paused){ renderer.render(scene,camera); return; }
  elapsed+=dt; const t=elapsed;
  G.phaseT+=dt;

  if(charging){
    const held=(performance.now()-chargeStart)/650;
    $('charge').style.width=(clamp(0.35+held*0.75,0,1)*100)+'%';
  }

  if(isHostSim()&&inMatch()){
    // local player
    if(G.phase!=='countdown') movePlayer(G.myIndex,inputVector(),dt,isTouch?8.5:7.4);
    if(G.mode==='solo') aiThink(dt);
    else movePlayer(1,guestTouch?autoMoveVector(1):guestInput,dt,8.5);
    runQueuedShots();
    stepBall(dt);
    if(G.phase==='countdown'){
      const n=3-Math.floor(G.phaseT/0.75);
      if(n!==G.countdownN&&n>=1){ G.countdownN=n; showMessage(String(n),'',700); SFX.count(false); sendState(true); }
      if(G.phaseT>=2.25){ showMessage('PLAY!','',800); SFX.count(true); setupPoint(); sendState(true); }
    }
    if(G.phase==='pointEnd'&&G.phaseT>1.9){
      if(G.pointWinner===-2){ // fault: re-serve
        G.phase='serve'; G.ball.heldBy=G.server; placeForServe(); updateServeHint();
      } else setupPoint();
      sendState(true);
    }
    // held ball follows server hand (bounce idle)
    if(G.phase==='serve'&&G.ball.heldBy>=0){
      const s=players[G.ball.heldBy], ss=sideSign(G.ball.heldBy);
      G.ball.pos.set(s.pos.x+0.32,0.62+Math.abs(Math.sin(t*4.4))*0.5,s.pos.z-ss*0.42);
    }
    netTimer+=dt;
    if(netTimer>0.05){ netTimer=0; sendState(); }
  }
  if(G.mode==='guest'&&inMatch()){
    // local prediction for my player, host authoritative for ball/opponent
    if(G.phase!=='countdown') movePlayer(G.myIndex,inputVector(),dt,isTouch?8.5:7.4);
    netTimer+=dt;
    if(netTimer>0.05){ netTimer=0; if(!isTouch){ const v=inputVector(); sendToHost({t:'input',x:v.x,z:v.z}); } }
    if(guestBallTarget){
      if(G.ball.live){ // extrapolate + correct
        G.ball.pos.addScaledVector(guestBallTarget.v,dt);
        G.ball.pos.lerp(guestBallTarget.p,Math.min(1,dt*14));
      } else G.ball.pos.lerp(guestBallTarget.p,Math.min(1,dt*18));
    }
    guestPlayerTargets.forEach((tp,i)=>{
      if(!tp) return;
      if(i===G.myIndex) players[i].pos.lerp(tp,Math.min(1,dt*7)); // host-authoritative correction
      else { players[i].pos.lerp(tp,Math.min(1,dt*16));
        players[i].speedVis=Math.hypot(players[i].vel.x,players[i].vel.z); }
    });
    if(G.phase==='serve'&&G.ball.heldBy>=0&&guestBallTarget)
      G.ball.pos.lerp(guestBallTarget.p,Math.min(1,dt*20));
  }

  // Ball visuals
  ballMesh.position.copy(G.ball.pos);
  ballMesh.rotation.x+=dt*(G.ball.live?16:2); ballMesh.rotation.z+=dt*6;
  ballShadow.position.x=G.ball.pos.x; ballShadow.position.z=G.ball.pos.z;
  const shScale=clamp(1.5-G.ball.pos.y*0.16,0.45,1.5);
  ballShadow.scale.setScalar(shScale);
  ballShadow.material.opacity=clamp(0.42-G.ball.pos.y*0.045,0.1,0.42);
  trailHist.unshift(G.ball.pos.clone());
  if(trailHist.length>TRAIL_N) trailHist.pop();
  for(let i=0;i<TRAIL_N;i++){ const p=trailHist[Math.min(i,trailHist.length-1)]||G.ball.pos;
    trailPos[i*3]=p.x; trailPos[i*3+1]=p.y; trailPos[i*3+2]=p.z; }
  trailGeo.attributes.position.needsUpdate=true;
  trail.visible=G.ball.live&&quality!=='Low';

  // Landing ring for receiver
  let showRing=false;
  if(G.ball.live&&G.phase==='rally'&&G.lastHitter!==G.myIndex&&G.lastHitter>=0){
    const land=predictLanding();
    if(land&&Math.sign(land.z)===sideSign(G.myIndex)){
      ring.position.x=land.x; ring.position.z=land.z;
      const s=1+Math.sin(t*9)*0.13; ring.scale.setScalar(s);
      ring.material.color.setHex(Math.abs(land.x)<=COURT.halfW&&Math.abs(land.z)<=COURT.halfL?0xd7f651:0xff5d5d);
      showRing=true;
    }
  }
  ring.visible=showRing;

  players.forEach((p,i)=>animatePlayer(p,i,t,dt));
  updateParticles(dt);
  updateCamera(dt,t);
  renderer.render(scene,camera);
}

/* ---------- Resize / quality ---------- */
function resize(){
  const w=innerWidth,h=innerHeight;
  renderer.setSize(w,h);
  const dpr=quality==='High'?Math.min(devicePixelRatio,2):quality==='Medium'?Math.min(devicePixelRatio,1.5):1;
  renderer.setPixelRatio(dpr);
  camera.aspect=w/h; camera.updateProjectionMatrix();
}
addEventListener('resize',resize); resize();

/* ---------- UI wiring ---------- */
function togglePause(){
  if(G.mode!=='solo'&&G.mode!=='host'&&G.mode!=='guest') return;
  if(G.mode!=='solo'){ toast('Pause is solo-only — match continues'); return; }
  G.paused=!G.paused;
  $('pause').classList.toggle('hidden',!G.paused);
}
$('btn-solo').onclick=()=>{ audio(); SFX.click(); cleanupPeer(); leaving=false; roomCode='';
  G.mode='solo'; G.myIndex=0; G.names=[myName(),'ACE (AI)']; startMatch(); };
$('btn-create').onclick=()=>{ SFX.click(); createRoom(); };
$('btn-join').onclick=()=>{ SFX.click(); joinRoom($('join-code').value); };
$('join-code').addEventListener('keydown',e=>{ if(e.key==='Enter') joinRoom($('join-code').value); });
$('btn-lobby-cancel').onclick=()=>{ leaving=true; sendLeaveBoth(); cleanupPeer(); toMenu(); };
$('btn-copy').onclick=async()=>{ try{ await navigator.clipboard.writeText(roomCode); toast('Code copied: '+roomCode); }
  catch(e){ toast('Room code: '+roomCode); } };
$('btn-share').onclick=async()=>{
  const invite=location.origin+location.pathname+'?room='+roomCode;
  const text='Play me at Iconic Tennis 🎾 Room code: '+roomCode+' — '+invite;
  if(navigator.share){ try{ await navigator.share({title:'Iconic Tennis',text,url:invite}); }catch(e){} }
  else { try{ await navigator.clipboard.writeText(text); toast('Invite copied — paste it to your opponent'); }catch(e){ toast(text,4000); } }
};
$('btn-how').onclick=()=>$('how').classList.remove('hidden');
$('btn-how-close').onclick=()=>$('how').classList.add('hidden');
$('btn-quality').onclick=e=>{ quality=quality==='High'?'Medium':quality==='Medium'?'Low':'High';
  e.target.textContent='Quality: '+quality;
  sun.castShadow=quality!=='Low'; resize(); };
function setMute(m){ muted=m; if(masterGain) masterGain.gain.value=m?0:0.85;
  $('btn-mute').textContent=m?'🔇':'🔊'; $('btn-mute2').textContent='Sound: '+(m?'Off':'On'); }
$('btn-mute').onclick=()=>setMute(!muted);
$('btn-mute2').onclick=()=>setMute(!muted);
$('btn-pause').onclick=togglePause;
$('btn-resume').onclick=togglePause;
$('btn-restart').onclick=()=>{ G.paused=false; $('pause').classList.add('hidden');
  if(isHostSim()){ resetMatch(); startCountdown(); } };
$('btn-quit').onclick=()=>{ leaving=true; sendLeaveBoth(); setTimeout(toMenu,180); };
$('btn-end-menu').onclick=()=>{ leaving=true; sendLeaveBoth(); setTimeout(toMenu,180); };
$('btn-rematch').onclick=()=>{
  if(G.mode==='solo'){ $('end').classList.add('hidden'); resetMatch(); startCountdown(); return; }
  if(G.mode==='host'){ G.rematchVotes[0]=true; $('end-status').textContent='Waiting for opponent…'; checkRematch(); }
  if(G.mode==='guest'){ sendToHost({t:'rematch'}); $('end-status').textContent='Rematch requested — waiting for host…'; }
};
addEventListener('beforeunload',()=>{ sendLeaveBoth(); });
addEventListener('pagehide',()=>{ sendLeaveBoth(); });

// Deep link ?room=CODE
const urlRoom=new URLSearchParams(location.search).get('room');
if(urlRoom) $('join-code').value=urlRoom.toUpperCase().slice(0,6);

updateHUD();
requestAnimationFrame(frame);
setTimeout(()=>{ const l=$('loading'); l.style.opacity='0';
  setTimeout(()=>l.remove(),550); },450);
window.ICONIC={G,players,renderer,setTimeScale:v=>{timeScale=v},get assetsReady(){return assetsReady},swipeToShot,autoTarget,queueShotIntent,handleMobileGesture,createRoom,joinRoom,get queuedShot(){return queuedShot},get queuedServe(){return queuedServe},get peer(){return peer},get conn(){return conn},net:()=>({transport,joined,matchStarted,roomCode,relayReady,reconnecting,guestTouch,lastRecvAge:Math.round(performance.now()-lastRecvAt)})};
