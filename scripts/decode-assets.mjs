// Binary assets (GLB, Draco wasm) are stored base64 in git so they can be
// pushed through text-only tooling; Vercel build decodes them in place.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
const pairs = [
  ['assets/court.glb.b64','assets/court.glb'],
  ['assets/ball.glb.b64','assets/ball.glb'],
  ['assets/player_male.glb.b64','assets/player_male.glb'],
  ['assets/player_female.glb.b64','assets/player_female.glb'],
  ['vendor/draco/draco_decoder.wasm.b64','vendor/draco/draco_decoder.wasm'],
];
for (const [src,dst] of pairs) {
  if (!existsSync(src)) { console.warn('missing',src); continue; }
  writeFileSync(dst, Buffer.from(readFileSync(src,'utf8').replace(/\s/g,''),'base64'));
  console.log('decoded',dst);
}
