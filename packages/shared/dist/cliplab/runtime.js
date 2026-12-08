// ClipLab runtime adapted for Pilibala; geometry/animation model remain upstream.
// See PROVENANCE.md and LICENSE.
import { CharacterRenderer } from './renderer.js';
import { sampleDefinition, animationDuration, faceLayers, mixFaceLayers, mixPose } from './model.js';
import { centeredGaze, easeGaze, pointerGaze } from './gaze.js';
/** One renderer; no frame callbacks or pointer listeners while hidden. */
export function createCharacter(target, definition, options = {}) {
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:pan-y;';
    canvas.setAttribute('aria-hidden', 'true');
    const renderer = new CharacterRenderer(canvas, { width: target.clientWidth || 256, height: target.clientHeight || 256, displaySize: options.displaySize, framing: 'character' });
    target.appendChild(canvas);
    let animation = options.animation ?? 'idle', elapsed = 0, last = 0, raf = 0;
    let visible = false, destroyed = false, playing = true, tracking = false;
    let gaze = centeredGaze(), goal = centeredGaze();
    const region = options.trackingScope === 'page' ? target.ownerDocument.documentElement : options.trackingRegion ?? target;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const coarse = window.matchMedia('(pointer: coarse)');
    // Looping animations are ambient (breathing, blinking) — rendering them at the
    // display's full rate costs the whole pipeline (vertex rewrite, face texture
    // re-upload, draw calls) for motion the eye cannot distinguish at ~30fps.
    // One-shots keep the full rate so moments (success, onboarding sequences)
    // stay crisp and their completion timing stays exact.
    const LOOP_FRAME_INTERVAL = 1000 / 30;
    const canRun = () => !destroyed && visible && !document.hidden && !reduced.matches;
    let transition;
    function currentSample() {
        const next = sampleDefinition(definition, animation, elapsed);
        if (!transition)
            return next;
        if (elapsed >= transition.seconds || reduced.matches) {
            transition = undefined;
            return next;
        }
        const { from, seconds } = transition;
        const progress = elapsed / seconds;
        const t = progress * progress * (3 - 2 * progress);
        return {
            ...next,
            pose: mixPose(from.pose, next.pose, t),
            faceLayers: mixFaceLayers(from.faceLayers ?? faceLayers(from.pose), next.faceLayers ?? faceLayers(next.pose), t),
            blink: from.blink + (next.blink - from.blink) * t,
            bob: from.bob + (next.bob - from.bob) * t,
            breathe: from.breathe + (next.breathe - from.breathe) * t,
        };
    }
    const render = () => renderer.render({ ...definition.character, followCursor: options.followCursor !== false, followRotation: options.followRotation !== false }, currentSample(), { cursor: gaze, reducedMotion: reduced.matches }, gaze);
    const pointer = (event) => { if (event.pointerType !== 'touch')
        goal = pointerGaze(event, target.getBoundingClientRect()); };
    const leave = () => { goal = centeredGaze(); };
    function track(enabled) {
        if (tracking === enabled)
            return;
        tracking = enabled;
        if (enabled) {
            region.addEventListener('pointermove', pointer, { passive: true });
            region.addEventListener('pointerleave', leave);
        }
        else {
            region.removeEventListener('pointermove', pointer);
            region.removeEventListener('pointerleave', leave);
            goal = centeredGaze();
        }
    }
    function sync() {
        cancelAnimationFrame(raf);
        raf = 0;
        track(canRun() && !coarse.matches && (options.followCursor !== false || options.followRotation !== false));
        if (canRun() && playing) {
            last = performance.now();
            raf = requestAnimationFrame(frame);
        }
    }
    function frame(now) {
        if (!canRun()) {
            sync();
            return;
        }
        const selected = definition.animations.find(a => a.id === animation);
        const dt = now - last;
        if ((selected?.loop ?? true) && dt < LOOP_FRAME_INTERVAL) {
            raf = requestAnimationFrame(frame);
            return;
        }
        const seconds = Math.min(dt / 1000, .1);
        last = now;
        elapsed += seconds;
        gaze = easeGaze(gaze, goal, seconds, false);
        try {
            render();
        }
        catch {
            playing = false;
            sync();
            options.onError?.();
            return;
        }
        if (selected && !selected.loop && elapsed * definition.character.speed >= animationDuration(selected)) {
            animation = 'idle';
            elapsed = 0;
            options.onComplete?.();
        }
        raf = requestAnimationFrame(frame);
    }
    function renderSafely() {
        if (destroyed)
            return;
        try {
            render();
        }
        catch {
            playing = false;
            sync();
            options.onError?.();
        }
    }
    // Both observers are constructed inside the guarded block below: the renderer
    // and its canvas already exist by then, so a missing observer must release
    // them through destroy() rather than leak a WebGL context behind a fallback.
    let resize = null, intersection = null;
    const contextLost = (event) => { event.preventDefault(); playing = false; sync(); options.onError?.(); };
    function destroy() {
        if (destroyed)
            return;
        destroyed = true;
        sync();
        resize?.disconnect();
        intersection?.disconnect();
        document.removeEventListener('visibilitychange', sync);
        reduced.removeEventListener('change', sync);
        coarse.removeEventListener('change', sync);
        canvas.removeEventListener('webglcontextlost', contextLost);
        renderer.dispose();
        canvas.remove();
    }
    try {
        resize = new ResizeObserver(() => {
            try {
                renderer.resize(target.clientWidth || 256, target.clientHeight || 256, options.displaySize);
                if (visible)
                    renderSafely();
            }
            catch {
                playing = false;
                sync();
                options.onError?.();
            }
        });
        intersection = new IntersectionObserver(entries => { visible = entries[0]?.isIntersecting ?? false; sync(); });
        resize.observe(target);
        intersection.observe(target);
        document.addEventListener('visibilitychange', sync);
        reduced.addEventListener('change', sync);
        coarse.addEventListener('change', sync);
        canvas.addEventListener('webglcontextlost', contextLost);
        render();
    }
    catch (error) {
        destroy();
        throw error;
    }
    return {
        setAnimation(id, transitionSeconds = 0) {
            if (animation === id)
                return;
            transition = transitionSeconds > 0 && playing && canRun()
                ? { from: currentSample(), seconds: transitionSeconds }
                : undefined;
            animation = id;
            elapsed = 0;
            renderSafely();
        },
        setDefinition(value) { definition = value; renderSafely(); },
        seek(seconds) { elapsed = Math.max(0, seconds); renderSafely(); },
        pause() { playing = false; sync(); },
        play() { playing = true; sync(); },
        destroy,
    };
}
//# sourceMappingURL=runtime.js.map