/**
 * The festival journey as a 3D film strip: a curved strip of frames (for
 * each event a title card, its b-roll and stills), printed through the
 * halftone pass. It is a sideways carousel, not pinned to the page scroll
 * (Oct 2026: people wanted to skip through it): drag or swipe sideways,
 * trackpad sideways, the arrow buttons, the event tabs or the keyboard move
 * it, and it comes to rest on the nearest picture (Dec 2026: it used to snap
 * back to the event's title card, so single pictures couldn't be looked at).
 * Vertical scrolling just passes.
 * As an event reaches the centre the stage re-inks in that event's colours
 * (data-theme on the stage, not <body>: re-theming the whole page restyled
 * every element each frame of the colour fade and stuttered on mid-range
 * phones), and the HTML overlay shows the event. Moving fast makes the dots
 * chunkier and the plates slip out of register, and tilts the strip a little
 * (clamped, so a hard fling never throws it sideways).
 */
import {
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  type Camera,
  type Material,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { createHalftonePass, createRenderer, ease, frameLoop, releaseRenderer, setInk, clamp01 } from './post';
import { coverFit, filmFrameTexture, loadMediaTexture, placeholderTexture, titleCardTexture } from './textures';
import type { SceneHandle } from './scene';

export interface StripEvent {
  id: string;
  theme: string;
  name: string;
  date: string;
}

export interface StripFrame {
  event: number;
  kind: 'title' | 'media';
  label?: string;
  type?: 'image' | 'video';
  src?: string | null;
}

export interface StripData {
  events: StripEvent[];
  frames: StripFrame[];
}

const SPACING = 2.0; // frame pitch along the strip (frames touch: continuous film)
const PICTURE_ASPECT = 1.6 / 1.2;


/**
 * How the strip is printed. classic: render, then halftone the whole screen.
 * solid (EXPERIMENT, stripSolidLook.ts): each surface prints its own dots.
 */
export interface StripLook {
  ink: Color;
  key: Color;
  antialias?: boolean;
  borderMaterial(tex: Texture): Material;
  pictureMaterial(aspect: number): Material;
  setPictureMap(mat: Material, tex: Texture): void;
  update(speed: number, t: number, dpr: number): void;
  setSize(width: number, height: number, dpr: number): void;
  render(renderer: WebGLRenderer, scene: Scene, camera: Camera): void;
  dispose(): void;
}

/** The original look: screen-space halftone post-pass over the whole strip. */
function classicLook(renderer: WebGLRenderer, dpr: number, lite: boolean): StripLook {
  const BASE_DOT = lite ? 5 : 4.5;
  const pass = createHalftonePass(renderer, dpr, { dotSize: BASE_DOT, keyStrength: 0.55 });
  const { uniforms } = pass;
  return {
    ink: uniforms.uInk.value,
    key: uniforms.uKey.value,
    borderMaterial: (tex) => new MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.5, side: DoubleSide }),
    pictureMaterial: () => new MeshBasicMaterial({ color: 0xffffff, side: DoubleSide }),
    setPictureMap(mat, tex) {
      (mat as MeshBasicMaterial).map = tex;
      mat.needsUpdate = true;
    },
    update(speed, t, dpr) {
      uniforms.uDotSize.value = BASE_DOT * dpr * (1 + speed * 0.9);
      uniforms.uMisregister.value.set((1.5 + speed * 9) * dpr, (-1 - speed * 6) * dpr);
      uniforms.uTime.value = t;
    },
    setSize: (width, height, dpr) => pass.setSize(width, height, dpr),
    render: (_, scene, camera) => pass.render(scene, camera),
    dispose: () => pass.dispose(),
  };
}

export async function mountFilmStrip(
  host: HTMLElement,
  data: StripData,
  { lite = false, look: lookName = 'classic', maxDpr: dprCap }: { lite?: boolean; look?: string; maxDpr?: number } = {},
): Promise<SceneHandle> {
  const stage = (host.querySelector('[data-strip-stage]') as HTMLElement) ?? host;
  const solidLook = lookName === 'solid' ? (await import('./stripSolidLook')).createSolidLook() : undefined;
  // Full device resolution (up to 2x) so it's crisp on retina; drops if frames run slow.
  // Phones/tablets (lite) start lower and use slightly bigger dots.
  const { renderer, canvas, dpr: maxDpr } = createRenderer(stage, { maxDpr: dprCap ?? (lite ? 1.25 : 2), antialias: !!solidLook });
  let dpr = maxDpr;
  const look: StripLook = (solidLook as StripLook | undefined) ?? classicLook(renderer, dpr, lite);

  const scene = new Scene();
  const strip = new Group();
  // Sits in the top two-thirds, leaving the bottom for the event panel.
  strip.position.y = 0.72;
  scene.add(strip);
  const camera = new PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(0, 0.25, 5.4);

  // ---- Frames ----
  const borderTex = filmFrameTexture();
  const borderGeo = new PlaneGeometry(2.0, 1.62);
  const pictureGeo = new PlaneGeometry(1.6, 1.2);
  const borderMat = look.borderMaterial(borderTex);
  const textures: Texture[] = [borderTex];
  const videos: HTMLVideoElement[] = [];
  // Built a couple of frames at a time, yielding in between: drawing all the
  // canvas textures in one go froze scrolling for ~180 ms on mid-range phones.
  const yieldToBrowser = () => new Promise<void>((r) => setTimeout(r, 0));
  const frames: { group: Group; index: number; event: number }[] = [];
  for (const [i, f] of data.frames.entries()) {
    if (i % 2 === 1) await yieldToBrowser();
    const g = new Group();
    const pictureMat = look.pictureMaterial(PICTURE_ASPECT);
    const picture = new Mesh(pictureGeo, pictureMat);
    picture.position.z = -0.004;
    g.add(picture, new Mesh(borderGeo, borderMat));
    strip.add(g);

    const ev = data.events[f.event];
    const setMap = (t: Texture) => {
      look.setPictureMap(pictureMat, t);
      textures.push(t);
      // Upload now rather than on the frame it first scrolls into view.
      renderer.initTexture(t);
    };
    if (f.kind === 'title') {
      setMap(titleCardTexture({ number: f.event + 1, total: data.events.length, name: ev.name, date: ev.date }));
    } else {
      setMap(placeholderTexture(f.label ?? ''));
      if (f.src) {
        loadMediaTexture(f.src, f.type ?? 'image')
          .then(({ texture, video, aspect }) => {
            coverFit(texture, aspect, PICTURE_ASPECT);
            setMap(texture);
            if (video) {
              videos.push(video);
              if (active) video.play().catch(() => {});
            }
          })
          .catch((err) => console.warn('[film-strip]', err));
      }
    }
    frames.push({ group: g, index: i, event: f.event });
  }

  // Ink colours per event, read from the theme CSS.
  const probe = document.createElement('span');
  probe.hidden = true;
  host.append(probe);
  const inks = data.events.map((e) => {
    probe.dataset.theme = e.theme;
    const cs = getComputedStyle(probe);
    const ink = new Color();
    const key = new Color();
    setInk(ink, cs.getPropertyValue('--c-primary').trim());
    setInk(key, cs.getPropertyValue('--c-dark').trim());
    return { ink, key };
  });
  probe.remove();
  look.ink.copy(inks[0].ink);
  look.key.copy(inks[0].key);

  // ---- HUD (HTML overlay) ----
  const panels = [...host.querySelectorAll<HTMLElement>('[data-strip-panel]')];
  const segments = [...host.querySelectorAll<HTMLElement>('[data-strip-seg]')];
  const timecode = host.querySelector<HTMLElement>('[data-strip-timecode]');
  // Last values written to the HUD: rewriting unchanged text still forces a layout.
  let lastTimecode = '';
  const lastFill: string[] = [];
  const eventFrames = data.events.map((_, i) => data.frames.map((fr, idx) => (fr.event === i ? idx : -1)).filter((x) => x >= 0));
  let currentEvent = -1;

  // While pinned, the stage fills the screen, so only it (and the custom
  // cursor on top) needs the event's colours. Outside the pin they inherit
  // the page theme again.
  const themed = () => [stage];
  let stageTheme: string | undefined;
  const setStageTheme = (theme: string | undefined) => {
    if (theme === stageTheme) return;
    stageTheme = theme;
    themed().forEach((el) => (theme ? (el.dataset.theme = theme) : delete el.dataset.theme));
  };

  const showEvent = (e: number, pinned: boolean) => {
    setStageTheme(pinned ? data.events[e].theme : undefined);
    if (e === currentEvent) return;
    currentEvent = e;
    panels.forEach((p, i) => p.classList.toggle('is-current', i === e));
  };

  // Pixels of drag per frame: one frame per ~third of the stage width (set on resize).
  let pxPerFrame = 400;
  const resize = () => {
    const { width, height } = stage.getBoundingClientRect();
    if (!width || !height) return;
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    look.setSize(width, height, dpr);
    camera.aspect = width / height;
    pxPerFrame = Math.max(160, width * 0.32);
    // Keep roughly the same strip width on narrow (tablet) screens.
    camera.position.z = camera.aspect < 1.2 ? 7.2 : 5.4;
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(stage);
  resize();

  const last = frames.length - 1;
  // Where each event starts (its title card): the strip rests on these.
  const starts = eventFrames.map((own) => own[0] ?? 0);
  const eventAt = (frame: number) => data.frames[Math.min(last, Math.max(0, Math.round(frame)))].event;

  // ---- Sideways navigation ----
  let target = 0; // frame index the strip eases to
  let offset = 0;
  let velocity = 0;
  let active = false;
  let interacted = false;
  const start = performance.now();
  const markInteracted = () => {
    if (interacted) return;
    interacted = true;
    host.classList.add('has-interacted');
  };
  const goTo = (e: number) => {
    target = starts[Math.max(0, Math.min(starts.length - 1, e))];
    wake();
  };
  /** Rest on a single picture (drag, swipe, trackpad, arrows). */
  const goToFrame = (f: number) => {
    target = Math.max(0, Math.min(last, Math.round(f)));
    wake();
  };
  const prevBtn = host.querySelector<HTMLButtonElement>('[data-strip-prev]');
  const nextBtn = host.querySelector<HTMLButtonElement>('[data-strip-next]');
  // Arrows step one picture; the event tabs jump between events.
  const onPrev = () => (markInteracted(), goToFrame(Math.round(target) - 1));
  const onNext = () => (markInteracted(), goToFrame(Math.round(target) + 1));
  prevBtn?.addEventListener('click', onPrev);
  nextBtn?.addEventListener('click', onNext);
  const segButtons = segments.map((seg, i) => {
    const btn = seg.querySelector('button');
    const go = () => (markInteracted(), goTo(i));
    btn?.addEventListener('click', go);
    return { btn, go };
  });

  // Drag / swipe. touch-action: pan-y (CSS) keeps vertical swipes scrolling the page.
  let drag: { id: number; x: number; from: number; moved: boolean; lastX: number; lastT: number; vx: number } | undefined;
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 || (e.target as Element).closest('a, button')) return;
    drag = { id: e.pointerId, x: e.clientX, from: target, moved: false, lastX: e.clientX, lastT: e.timeStamp, vx: 0 };
  };
  const onMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) > 6) {
      drag.moved = true;
      stage.setPointerCapture(e.pointerId);
      host.classList.add('is-dragging');
      markInteracted();
    }
    if (!drag.moved) return;
    const dt = Math.max(1, e.timeStamp - drag.lastT);
    drag.vx = (e.clientX - drag.lastX) / dt; // px per ms
    drag.lastX = e.clientX;
    drag.lastT = e.timeStamp;
    // A little give past either end.
    target = Math.max(-0.6, Math.min(last + 0.6, drag.from - dx / pxPerFrame));
    wake();
  };
  const settleDrag = () => {
    if (!drag) return;
    const { moved, vx } = drag;
    drag = undefined;
    host.classList.remove('is-dragging');
    if (!moved) return;
    // Fling: throw the target on by the release speed (at most two pictures),
    // then rest on the nearest picture.
    const fling = Math.max(-2, Math.min(2, (vx * 220) / pxPerFrame));
    goToFrame(target - fling);
  };
  // iPhone: once a drag has gone sideways, the page must not start scrolling
  // up or down halfway through it (touch-action alone let diagonal swipes do that).
  const onTouchMove = (e: TouchEvent) => {
    if (drag?.moved && e.cancelable) e.preventDefault();
  };
  // A drag that moved must not click the link under it.
  const onClick = (e: MouseEvent) => {
    if (host.classList.contains('is-dragging')) e.preventDefault();
  };
  // Trackpads: sideways two-finger swipes move it too (vertical ones scroll the page).
  // The direction is decided once per gesture: a sideways swipe is never perfectly
  // flat, and passing its small vertical wobbles on made the page jump up and
  // down mid-swipe in Safari. stopPropagation keeps Lenis (on window) out of it.
  let wheelTimer = 0;
  let wheelAxis: 'x' | 'y' | '' = '';
  let wheelLast = 0;
  const onWheel = (e: WheelEvent) => {
    const now = e.timeStamp;
    if (now - wheelLast > 350) wheelAxis = '';
    wheelLast = now;
    if (!wheelAxis) {
      if (Math.abs(e.deltaX) < 1 && Math.abs(e.deltaY) < 1) return;
      wheelAxis = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? 'x' : 'y';
    }
    if (wheelAxis === 'y') return;
    e.preventDefault();
    e.stopPropagation();
    markInteracted();
    target = Math.max(-0.6, Math.min(last + 0.6, target + e.deltaX / pxPerFrame));
    wake();
    clearTimeout(wheelTimer);
    // Rest on the nearest picture once the swipe (and its momentum) ends.
    wheelTimer = window.setTimeout(() => goToFrame(target), 200);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') onNext();
    else if (e.key === 'ArrowLeft') onPrev();
    else return;
    e.preventDefault();
  };
  stage.addEventListener('pointerdown', onDown);
  stage.addEventListener('pointermove', onMove);
  stage.addEventListener('pointerup', settleDrag);
  stage.addEventListener('pointercancel', settleDrag);
  stage.addEventListener('click', onClick, true);
  stage.addEventListener('wheel', onWheel, { passive: false });
  stage.addEventListener('touchmove', onTouchMove, { passive: false });
  stage.addEventListener('keydown', onKey);

  // Until someone touches it: one gentle nudge to show it moves sideways.
  let nudged = false;
  const nudgeAt = 1.6;
  const MAX_TILT = 0.06; // radians: a fling tilts it a touch, never "miring"

  const render = (dt = 1000 / 60) => {
    const t = (performance.now() - start) / 1000;
    let aim = target;
    if (!interacted && !nudged) {
      const n = t - nudgeAt;
      if (n > 0 && n < 1.4) aim = target + Math.sin((n / 1.4) * Math.PI) * 0.45;
      else if (n >= 1.4) nudged = true;
    }
    const prev = offset;
    offset += (aim - offset) * ease(drag?.moved ? 0.35 : 0.12, dt);
    // Velocity per 60 fps frame, so the bend/tilt is the same at any frame rate.
    const step = (offset - prev) * (1000 / 60 / Math.max(dt, 1));
    velocity += (step - velocity) * ease(0.08, dt);
    const speed = Math.min(Math.abs(velocity) * 10, 0.8);

    // Strip bends a little tighter and tilts with speed (both capped).
    const radius = 6.2 - speed * 1.2;
    const tilt = Math.max(-MAX_TILT, Math.min(MAX_TILT, velocity * 0.9));
    strip.rotation.set(0.16, 0, -0.05 - tilt);
    for (const f of frames) {
      const theta = ((f.index - offset) * SPACING) / radius;
      const visible = Math.abs(theta) < 1.45;
      f.group.visible = visible;
      if (!visible) continue;
      f.group.position.set(
        Math.sin(theta) * radius,
        Math.sin(theta * 1.6 + t * 0.6) * 0.12,
        (Math.cos(theta) - 1) * radius,
      );
      f.group.rotation.set(0, theta, Math.sin(theta * 2 + t * 0.4) * 0.03);
    }

    // Which event is at the centre, and re-ink towards it.
    const ev = eventAt(offset);
    showEvent(ev, true);
    if (prevBtn) prevBtn.disabled = target <= 0;
    if (nextBtn) nextBtn.disabled = target >= last;
    look.ink.lerp(inks[ev].ink, ease(0.08, dt));
    look.key.lerp(inks[ev].key, ease(0.08, dt));
    look.update(speed, t, dpr);

    // HUD: per-event progress bars and a running timecode (24 fps).
    segments.forEach((seg, i) => {
      const own = eventFrames[i];
      const fill = (own.length ? clamp01((offset - own[0] + 0.5) / own.length) : 0).toFixed(3);
      if (fill !== lastFill[i]) seg.style.setProperty('--fill', (lastFill[i] = fill));
    });
    if (timecode) {
      const total = Math.floor(offset * 48);
      const ff = total % 24;
      const ss = Math.floor(total / 24) % 60;
      const mm = Math.floor(total / 1440);
      const text = `00:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}:${String(ff).padStart(2, '0')}`;
      if (text !== lastTimecode) timecode.textContent = lastTimecode = text;
    }

    look.render(renderer, scene, camera);
  };
  // Re-render on demand if the loop is paused (not visible yet) when a control is used.
  function wake() {
    if (!active) render();
  }

  // 60 fps cap; adaptive resolution: if frames keep running slow, step the pixel ratio down.
  const loop = frameLoop(render, {
    onSlow() {
      if (dpr <= 1) return;
      dpr = Math.max(1, dpr - 0.5);
      resize();
    },
  });
  // Compile shaders and upload the frame border now, not mid-scroll.
  renderer.compile(scene, camera);
  renderer.initTexture(borderTex);
  render();

  return {
    setActive(next) {
      if (next === active) return;
      active = next;
      videos.forEach((v) => (active ? v.play().catch(() => {}) : v.pause()));
      if (active) loop.start();
      else {
        loop.stop();
        setStageTheme(undefined);
      }
    },
    refreshColours() {
      // Inks follow the event at the centre, not the surrounding theme.
    },
    dispose() {
      active = false;
      loop.stop();
      ro.disconnect();
      clearTimeout(wheelTimer);
      prevBtn?.removeEventListener('click', onPrev);
      nextBtn?.removeEventListener('click', onNext);
      segButtons.forEach(({ btn, go }) => btn?.removeEventListener('click', go));
      stage.removeEventListener('pointerdown', onDown);
      stage.removeEventListener('pointermove', onMove);
      stage.removeEventListener('pointerup', settleDrag);
      stage.removeEventListener('pointercancel', settleDrag);
      stage.removeEventListener('click', onClick, true);
      stage.removeEventListener('wheel', onWheel);
      stage.removeEventListener('touchmove', onTouchMove);
      stage.removeEventListener('keydown', onKey);
      videos.forEach((v) => {
        v.pause();
        v.removeAttribute('src');
        v.load();
      });
      textures.forEach((t) => t.dispose());
      frames.forEach((f) => ((f.group.children[0] as Mesh).material as Material).dispose());
      borderMat.dispose();
      borderGeo.dispose();
      pictureGeo.dispose();
      look.dispose();
      releaseRenderer(renderer, canvas);
      setStageTheme(undefined);
    },
  };
}
