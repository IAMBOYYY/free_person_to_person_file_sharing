/**
 * DIDDY TRANSFER — landing scene controller.
 *
 * Purely additive/decorative: only exists on index.html, never imports
 * from ../shared/*, ../send/main.ts, or ../receive/main.ts. Navigation
 * (#sign-send / #sign-receive) is real HTML that works with zero JS —
 * this script only animates the walk scene inside #world and handles
 * the background music. If it throws or never runs, the page is still
 * a normal, fully usable scrolling page.
 */

import walkSpriteUrl from "./sprites/girl_walk.png";
import idleSpriteUrl from "./sprites/girl_idle.png";

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

initWalkScene();
initMusic();
initSwipeChoice();

// ===================================================================
// Walk scene: decorative parallax + scroll-driven walk-cycle stepping
// inside #world. Never gates navigation — .scene-fork is always
// visible regardless of whether any of this runs.
// ===================================================================
function initWalkScene() {
  const world = document.getElementById("world");
  const character = document.getElementById("character");
  const pathEl = document.getElementById("path-trapezoid");
  const decorLayers = Array.from(document.querySelectorAll<HTMLElement>(".decor .prop"));
  const sparksHost = document.querySelector<HTMLElement>(".sparks");
  const scrollHint = document.getElementById("scroll-hint");

  document.body.classList.add("js-ready");

  if (reduceMotion || !world || !character || !pathEl) return;

  if (sparksHost) {
    for (let i = 0; i < 10; i++) {
      const s = document.createElement("div");
      s.className = "spark";
      s.style.left = `${Math.random() * 100}%`;
      s.style.top = `${20 + Math.random() * 55}%`;
      s.style.animationDelay = `${(Math.random() * 5).toFixed(2)}s`;
      s.style.animationDuration = `${(4 + Math.random() * 3).toFixed(2)}s`;
      sparksHost.appendChild(s);
    }
  }

  const WALK_FRAME_COUNT = 4;
  const PX_PER_FRAME = 26;

  let lastScrollY = window.scrollY;
  let walkFrame = 0;
  let accumPx = 0;
  let idleTimer: number | undefined;
  let ticking = false;
  let hintHidden = false;

  // Single source of truth for the sprite frame, always — no CSS
  // @keyframes competing with this for the same property. Two systems
  // fighting over background-position during the idle<->walk handoff is
  // what caused the doubled/torn character frame.
  function showIdleFrame() {
    const el = character as HTMLElement;
    el.style.backgroundImage = `url(${idleSpriteUrl})`;
    el.style.backgroundSize = "200% 100%";
    el.style.backgroundPositionX = "0%";
  }
  function showWalkFrame(i: number) {
    const el = character as HTMLElement;
    el.style.backgroundImage = `url(${walkSpriteUrl})`;
    el.style.backgroundSize = `${WALK_FRAME_COUNT * 100}% 100%`;
    el.style.backgroundPositionX = `${(i * 100) / (WALK_FRAME_COUNT - 1)}%`;
  }
  showIdleFrame();

  function worldProgress(): number {
    const rect = (world as HTMLElement).getBoundingClientRect();
    const total = rect.height - window.innerHeight;
    if (total <= 0) return 1;
    const scrolledIntoWorld = -rect.top;
    return Math.min(1, Math.max(0, scrolledIntoWorld / total));
  }

  function render() {
    ticking = false;
    const p = worldProgress();

    (pathEl as HTMLElement).style.backgroundPositionY = `${p * 1400}px`;

    for (const el of decorLayers) {
      const d = parseFloat(el.style.getPropertyValue("--d") || "0.3");
      el.style.transform = `translateY(${p * (40 + d * 90)}px)`;
    }

    const dy = window.scrollY - lastScrollY;
    lastScrollY = window.scrollY;
    if (Math.abs(dy) > 0.5) {
      if (!hintHidden && scrollHint) {
        hintHidden = true;
        scrollHint.style.opacity = "0";
      }
      accumPx += Math.abs(dy);
      while (accumPx >= PX_PER_FRAME) {
        accumPx -= PX_PER_FRAME;
        walkFrame = (walkFrame + 1) % WALK_FRAME_COUNT;
        showWalkFrame(walkFrame);
      }
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => {
        showIdleFrame();
      }, 220);
    }
  }

  function onScroll() {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(render);
    }
  }

  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll);
  render();
}

// ===================================================================
// Background music. Browsers block unmuted autoplay before any user
// gesture — there is no way around that, it's a platform policy, not
// a bug. So: try immediately (works only if this tab already has
// "media engagement" from a prior visit), and otherwise start on the
// very first scroll/tap/key, which for this page is generally
// milliseconds after load anyway since scrolling IS the interaction.
// ===================================================================
function initMusic() {
  const bgm = document.getElementById("bgm") as HTMLAudioElement | null;
  const toggle = document.getElementById("music-toggle");
  if (!bgm) return; // no <audio> in the DOM — nothing to do

  bgm.loop = true;
  bgm.volume = 0.55;

  function updateToggleState() {
    if (!toggle) return;
    const playing = !bgm!.paused;
    toggle.classList.toggle("is-muted", !playing);
    toggle.setAttribute("aria-pressed", String(playing));
    toggle.setAttribute("aria-label", playing ? "Mute music" : "Play music");
  }

  let userPaused = false;

  function tryPlay() {
    if (userPaused) return;
    bgm!.play().then(updateToggleState).catch(() => {
      /* blocked until a user gesture — the one-time listeners below handle that */
    });
  }

  tryPlay();

  const gestureEvents: (keyof WindowEventMap)[] = ["scroll", "pointerdown", "keydown", "touchstart"];
  function onFirstGesture() {
    tryPlay();
    gestureEvents.forEach((evt) => window.removeEventListener(evt, onFirstGesture));
  }
  gestureEvents.forEach((evt) => window.addEventListener(evt, onFirstGesture, { passive: true, once: true }));

  if (toggle) {
    toggle.addEventListener("click", () => {
      if (bgm.paused) {
        userPaused = false;
        bgm.play().then(updateToggleState).catch(() => {});
      } else {
        userPaused = true;
        bgm.pause();
        updateToggleState();
      }
    });
  }

  updateToggleState();
}

// ===================================================================
// Swipe choice: drag the fork left/right to commit to Send/Receive,
// Temple-Run style. Purely additive — #sign-send/#sign-receive are
// real <a href> tags that already work by themselves (tap, click,
// keyboard, screen reader). This only adds a drag layer on top, and
// never calls preventDefault() until a drag has clearly started, so a
// plain tap always still falls through to the normal link click.
// ===================================================================
function initSwipeChoice() {
  if (reduceMotion) return;
  const fork = document.getElementById("fork");
  const sendPost = document.getElementById("sign-send") as HTMLAnchorElement | null;
  const receivePost = document.getElementById("sign-receive") as HTMLAnchorElement | null;
  if (!fork || !sendPost || !receivePost) return;

  const DRAG_THRESHOLD = 90; // px of horizontal drag to commit
  const MOVE_THRESHOLD = 8; // px before we consider it a drag rather than a tap

  let active = false;
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let pointerId: number | null = null;

  function setDrag(dx: number) {
    const clamped = Math.max(-160, Math.min(160, dx));
    fork!.style.transform = `translateX(${clamped * 0.5}px)`;
    sendPost!.style.transform = clamped < 0 ? `scale(${1 + Math.min(0.15, -clamped / 600)})` : "";
    receivePost!.style.transform = clamped > 0 ? `scale(${1 + Math.min(0.15, clamped / 600)})` : "";
    fork!.classList.toggle("swiping-send", clamped < -20);
    fork!.classList.toggle("swiping-receive", clamped > 20);
  }

  function resetDrag() {
    fork!.style.transform = "";
    sendPost!.style.transform = "";
    receivePost!.style.transform = "";
    fork!.classList.remove("swiping-send", "swiping-receive");
  }

  fork.addEventListener("pointerdown", (e) => {
    const pe = e as PointerEvent;
    active = true;
    dragging = false;
    startX = pe.clientX;
    startY = pe.clientY;
    pointerId = pe.pointerId;
  });

  fork.addEventListener("pointermove", (e) => {
    if (!active) return;
    const pe = e as PointerEvent;
    const dx = pe.clientX - startX;
    const dy = pe.clientY - startY;

    if (!dragging) {
      if (Math.abs(dx) < MOVE_THRESHOLD && Math.abs(dy) < MOVE_THRESHOLD) return;
      // once we know it's a horizontal drag (not a vertical scroll attempt),
      // take over the gesture; otherwise let the browser scroll normally
      if (Math.abs(dx) <= Math.abs(dy)) return;
      dragging = true;
      fork!.classList.add("is-dragging");
      try { (e.target as Element).setPointerCapture?.(pointerId!); } catch {}
    }

    e.preventDefault();
    setDrag(dx);
  });

  function finish(e: PointerEvent) {
    if (!active) return;
    active = false;
    if (!dragging) return; // was a tap — let the <a> handle it natively
    dragging = false;
    fork!.classList.remove("is-dragging");

    const dx = e.clientX - startX;
    if (dx <= -DRAG_THRESHOLD) {
      window.location.href = sendPost!.href;
    } else if (dx >= DRAG_THRESHOLD) {
      window.location.href = receivePost!.href;
    } else {
      resetDrag();
    }
  }

  fork.addEventListener("pointerup", (e) => finish(e as PointerEvent));
  fork.addEventListener("pointercancel", () => {
    active = false;
    dragging = false;
    fork!.classList.remove("is-dragging");
    resetDrag();
  });
}
