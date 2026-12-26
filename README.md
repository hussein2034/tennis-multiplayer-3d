# 🎾 Iconic Tennis — Multiplayer 3D

Live 3D tennis in the browser. Create a room, share the 5-letter code, and play a friend
phone-vs-PC in real time — or rally solo against the AI.

![Menu](docs/menu-desktop.png)
![Match — desktop](docs/match-desktop.png)
![Match — mobile portrait](docs/match-mobile.png)
![Blender court](docs/blender-court-preview.png)
![Rig poses](docs/blender-poses-sheet.png)

**▶ Live: https://iconic-tennis.vercel.app**

## Play

- **Solo vs AI** — instant match against ACE.
- **Create room** — you get a room code (e.g. `K7QX2`). Share it / the invite link.
- **Join** — enter your friend's code. The guest's camera flips so both players
  play from the near baseline, like a broadcast match.

## Controls

| | Move | Swing | Aim / power |
|---|---|---|---|
| **PC** | WASD / arrow keys | Hold + release **Space** or **J** (or mouse hold) | A/D aims, hold longer = more power |
| **Mobile portrait** | Automatic — your player runs to intercept the ball | **Swipe in the direction you want to play the ball** (eFootball-penalty style; no joystick, no button, no line drawn) | Swipe left/right aims, swipe up = deep/power, swipe down/short = drop shot, faster swipe = more power |

**Serve (mobile):** swipe up — direction aims, speed is power. You can swipe
early while the ball is coming; your player strikes when it arrives. A tap
plays a safe shot back. Identical control for both players (host and guest),
with swipe direction always relative to your own screen.
**Serve (PC):** press swing to toss, press again at the top of the toss.
**Scoring:** real tennis — 15/30/40, deuce & advantage, games to 6 (win by 2),
tiebreak at 6–6, best of 3 sets, two faults loses the point.

## Tech / architecture

- **Blender-modelled assets** (`blender/build_assets.py`, exported GLB in `assets/`) —
  hard court with textured acrylic surface, sagging net, windscreens, ad boards, umpire
  chair, benches, floodlights, trees and skyline — **no spectators**. Felt-seamed ball.
  Two rigged players (armature + skinning; lime/navy kit + cap, pink/white kit + skirt +
  ponytail, strung rackets) with keyframed clips: Ready, Idle, Run, Forehand, Backhand,
  Serve, Celebrate — blended in Three.js via AnimationMixer, synced to gameplay state.
  Procedural Three.js court/players remain as fallback if a GLB fails to load.
- **Host-authoritative simulation** — ball physics, scoring, out/net/fault detection run on
  the host; state syncs at 20 Hz with guest-side interpolation + local movement prediction.
- **Transport** — relay-first: Supabase Realtime broadcast keyed by room code starts
  immediately (works through mobile NAT/CGNAT), PeerJS WebRTC is raced in parallel as a
  direct/backup path. One shared session state across both transports, acked + retried +
  deduped shot/serve/rematch intents, heartbeat watchdog with failover and relay
  auto-reconnect. HUD chip shows Relay / Direct / Reconnecting. No game server to run.
- **Audio** — fully synthesized WebAudio: racket hit, bounce, net, UI.
- Vanilla JS, no build step. Static hosting anywhere.

## Run locally

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

Dev transport overrides: `?peerserver=host:port` (self-hosted PeerServer),
`?relay=ws://host:port` (plain WebSocket relay), `?room=CODE` (prefill join code).

## Known limits

- WebRTC P2P has no TURN server, so strict NATs use the relay (slightly higher latency);
  the relay is the primary path for that reason.
- Host leaving ends the match (host is the authority).
- Best of 3 sets is a full match; use Rematch / Leave freely for casual games.

Built for Iconic Kreation. Original code and assets; inspired by the feel of
Tennis Clash, Virtua Tennis and Top Spin.
