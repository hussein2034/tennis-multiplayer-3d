#!/usr/bin/env python3
"""Gameplay capture: serve + rally, mobile portrait + desktop.
Usage: capture.py <tag> [port]  -> docs/cap-<tag>-{mobile,desktop}-NN.png + video webm
Uses motion-design venv playwright + local chromium."""
import sys, os, time, subprocess, signal, json
from playwright.sync_api import sync_playwright

TAG = sys.argv[1] if len(sys.argv) > 1 else "v1"
PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 8899
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCS = os.path.join(ROOT, "docs"); os.makedirs(DOCS, exist_ok=True)

server = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT)],
                          cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1.2)

def swipe(page, x0, y0, x1, y1, steps=8, dur=0.16):
    page.evaluate("""([x0,y0,x1,y1,steps])=>{
      const mk=(type,x,y)=>{ const t=new Touch({identifier:7,target:document.body,
        clientX:x,clientY:y,pageX:x,pageY:y});
        window.dispatchEvent(new TouchEvent(type,{touches:type==='touchend'?[]:[t],
          changedTouches:[t],bubbles:true,cancelable:true})); };
      mk('touchstart',x0,y0);
      for(let i=1;i<=steps;i++) mk('touchmove',x0+(x1-x0)*i/steps,y0+(y1-y0)*i/steps);
      mk('touchend',x1,y1);
    }""", [x0, y0, x1, y1, steps])

def run(pw, name, viewport, touch, is_mobile):
    browser = pw.chromium.launch(args=["--use-gl=swiftshader", "--enable-unsafe-swiftshader",
                                       "--autoplay-policy=no-user-gesture-required"])
    ctx = browser.new_context(viewport=viewport, has_touch=touch, is_mobile=is_mobile,
                              device_scale_factor=1,
                              record_video_dir=os.path.join(DOCS, "video"),
                              record_video_size=viewport)
    page = ctx.new_page(); page.set_default_timeout(120000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.goto(f"http://localhost:{PORT}/")
    page.wait_for_function("window.ICONIC && ICONIC.assetsReady", timeout=120000)
    page.wait_for_timeout(1200)
    page.screenshot(path=os.path.join(DOCS, f"cap-{TAG}-{name}-00-menu.png"))
    page.click("#btn-solo"); page.evaluate("ICONIC.setTimeScale(6)")
    # countdown 2.25s then serve phase; player serves first? check state
    shots = []
    def shot(label):
        p = os.path.join(DOCS, f"cap-{TAG}-{name}-{len(shots)+1:02d}-{label}.png")
        page.screenshot(path=p); shots.append(p)
    state = lambda: page.evaluate("""()=>{const G=ICONIC.G;return {phase:G.phase,server:G.server,
      rally:G.rally,ball:{x:G.ball.pos.x,y:G.ball.pos.y,z:G.ball.pos.z,live:G.ball.live},
      me:{x:ICONIC.players[0].pos.x,z:ICONIC.players[0].pos.z,sp:ICONIC.players[0].speedVis,
          act:ICONIC.players[0].currentAction},
      ai:{x:ICONIC.players[1].pos.x,z:ICONIC.players[1].pos.z,sp:ICONIC.players[1].speedVis,
          act:ICONIC.players[1].currentAction},
      points:G.points,games:G.games}}""")
    W, H = viewport["width"], viewport["height"]
    # wait for serve phase
    for _ in range(60):
        if state()["phase"] in ("serve", "rally", "toss"): break
        page.wait_for_timeout(250)
    shot("ready")
    log = []
    t0 = time.time()
    served = False
    last_shot = 0
    while time.time() - t0 < 22:
        s = state(); log.append((round(time.time()-t0,2), s))
        if s["phase"] == "serve" and s["server"] == 0:
            if is_mobile:
                swipe(page, W*0.5, H*0.78, W*0.42, H*0.42)  # swipe up-left serve
            else:
                page.keyboard.press("Space"); page.wait_for_timeout(650); page.keyboard.press("Space")
            served = True
            page.wait_for_timeout(350); shot("serve")
        elif s["phase"] == "rally" and s["ball"]["live"] and s["ball"]["z"] > -6:
            # ball coming to me: swipe return alternating direction
            d = 1 if (s["rally"] % 2 == 0) else -1
            if is_mobile:
                swipe(page, W*0.5, H*0.8, W*(0.5+0.28*d), H*0.45)
            else:
                page.keyboard.down("d" if d > 0 else "a")
                page.keyboard.press("Space"); page.keyboard.up("d" if d > 0 else "a")
            page.wait_for_timeout(300); shot(f"rally{s['rally']}")
        if time.time() - last_shot > 2.6:
            shot("play"); last_shot = time.time()
        page.wait_for_timeout(220)
    shot("end")
    print(name, "final", json.dumps(state()))
    print(name, "errors", errors[:5])
    ctx.close(); browser.close()
    # rename video
    vids = sorted([os.path.join(DOCS,"video",f) for f in os.listdir(os.path.join(DOCS,"video"))],
                  key=os.path.getmtime)
    if vids:
        dst = os.path.join(DOCS, f"cap-{TAG}-{name}.webm")
        os.replace(vids[-1], dst); print(name, "video", dst)

try:
    with sync_playwright() as pw:
        only=os.environ.get("ONLY","")
        if only!="desktop": run(pw, "mobile", {"width":390,"height":844}, True, True)
        if only!="mobile": run(pw, "desktop", {"width":1024,"height":640}, False, False)
finally:
    server.terminate()
print("CAPTURE DONE", TAG)
