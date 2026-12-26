# 🎾 Iconic Tennis — Multiplayer 3D

Live 3D tennis in the browser. Create a room, share the 5-letter code, and play a friend
phone-vs-PC in real time — or rally solo against the AI.

![Menu](docs/menu-desktop.png)
![Match — desktop](docs/match-desktop.png)
![Match — mobile portrait](docs/match-mobile.png)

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

- **Three.js** (bundled in `vendor/`) — procedural stadium, hard court, net, crowd,
  floodlights, umpire chair; dressed player characters (kit, cap/ponytail, racket with
  strings) animated procedurally: run cycle, forehand/backhand/serve swings, toss, celebrate.
- **Host-authoritative simulation** — ball physics, scoring, out/net/fault detection run on
  the host; state syncs at 20 Hz with guest-side interpolation + local movement prediction.
- **Transport** — PeerJS WebRTC data channel keyed by room code, with automatic fallback to
  Supabase Realtime broadcast if P2P is blocked by NAT/firewall. No game server to run.
- **Audio** — fully synthesized WebAudio: racket hit, bounce, net, crowd, UI.
- Vanilla JS, no build step. Static hosting anywhere.

## Run locally

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

Dev transport overrides: `?peerserver=host:port` (self-hosted PeerServer),
`?relay=ws://host:port` (plain WebSocket relay), `?room=CODE` (prefill join code).

## Known limits

- WebRTC P2P can fail on very strict NATs — the relay fallback covers most cases,
  with slightly higher latency.
- Host leaving ends the match (host is the authority).
- Best of 3 sets is a full match; use Rematch / Leave freely for casual games.

Built for Iconic Kreation. Original code and assets; inspired by the feel of
Tennis Clash, Virtua Tennis and Top Spin.
