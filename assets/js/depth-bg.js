/*!
 * W OPTICS — Depth Background (volumetric light-field)
 * Самодостаточный объёмный фон для блоков и карточек категорий.
 * Чистый WebGL1 без внешних зависимостей (~12,5 КБ gzip): глубина резкости (bokeh),
 * световые нити, поток частиц, объёмное свечение (bloom), параллакс курсора и скролла.
 *
 * Использование:
 *   <link rel="stylesheet" href="assets/css/depth-bg.css">
 *   <section class="depth-bg" data-depth-bg data-focus="right">
 *     <div class="container">...контент...</div>
 *   </section>
 *   <script src="assets/js/depth-bg.js" defer></script>
 */
(function (window, document) {
    'use strict';

    var HDR_SCALE = 0.5;
    var TAN_HALF = Math.tan((42 * Math.PI / 180) * 0.5);
    var MAX_LIVE_CONTEXTS = 8;

    var THEMES = {
        optics: {
            cyan: [0.10, 0.72, 1.00],
            cyanHi: [0.48, 0.94, 1.00],
            warm: [1.00, 0.76, 0.44],
            warmRatio: 0.16,
            shaft: [0.16, 0.52, 0.58],
            haze: [0.020, 0.028, 0.012],
            mist: [0.10, 0.72, 0.85]
        },
        ice: {
            cyan: [0.16, 0.62, 1.00],
            cyanHi: [0.62, 0.90, 1.00],
            warm: [0.55, 0.82, 1.00],
            warmRatio: 0.06,
            shaft: [0.14, 0.44, 0.68],
            haze: [0.008, 0.018, 0.032],
            mist: [0.12, 0.62, 0.95]
        },
        violet: {
            cyan: [0.18, 0.72, 1.00],
            cyanHi: [0.66, 0.80, 1.00],
            warm: [0.68, 0.36, 1.00],
            warmRatio: 0.30,
            shaft: [0.30, 0.24, 0.64],
            haze: [0.028, 0.012, 0.045],
            mist: [0.28, 0.42, 0.95]
        }
    };

    // --- GLSL: общие функции сцены ---
    var COMMON_GLSL = [
        'uniform float uTime;',
        'uniform vec3 uCamPos;',
        'uniform vec3 uCamRight;',
        'uniform vec3 uCamUp;',
        'uniform vec3 uCamFwd;',
        'uniform float uTanHalf;',
        'uniform float uAspect;',
        'uniform float uFocusDist;',
        'uniform vec3 uHotspot;',
        'uniform vec3 uColCyan;',
        'uniform vec3 uColCyanHi;',
        'uniform vec3 uColWarm;',
        'uniform float uWarmRatio;',
        'float ridgeZ(float x, float t) {',
        '    float dx = x - 2.2;',
        '    return -0.5 - dx * 0.30 + 0.85 * sin(dx * 0.32 - t * 0.22) + 0.30 * sin(x * 0.71 + t * 0.15);',
        '}',
        'vec2 waveY(float x, float z, float t) {',
        '    float d = z - ridgeZ(x, t);',
        '    float crest = exp(-d * d * 0.45);',
        '    float ripples = 0.14 * sin(x * 0.9 + z * 1.3 - t * 0.9) + 0.08 * sin(x * 1.7 - z * 0.8 + t * 0.7);',
        '    float slope = (x - 2.2) * 0.075;',
        '    return vec2(crest * (0.65 + ripples) + slope - 0.25, crest);',
        '}',
        'vec3 projectWorld(vec3 p, out float vz) {',
        '    vec3 rel = p - uCamPos;',
        '    vz = dot(rel, uCamFwd);',
        '    float zSafe = max(vz, 0.15);',
        '    float nx = dot(rel, uCamRight) / (zSafe * uTanHalf * uAspect);',
        '    float ny = dot(rel, uCamUp) / (zSafe * uTanHalf);',
        '    return vec3(nx, ny, step(0.6, vz));',
        '}'
    ].join('\n');

    // --- Полноэкранный треугольник ---
    var QUAD_VS = [
        'attribute vec2 aPos;',
        'varying vec2 vUv;',
        'void main() {',
        '    vUv = aPos * 0.5 + 0.5;',
        '    gl_Position = vec4(aPos, 0.0, 1.0);',
        '}'
    ].join('\n');

    // --- Атмосфера: дальние световые столбы, дымка у слияния потока ---
    var BG_FS = [
        '#ifdef GL_FRAGMENT_PRECISION_HIGH',
        'precision highp float;',
        '#else',
        'precision mediump float;',
        '#endif',
        COMMON_GLSL,
        'uniform vec3 uColShaft;',
        'uniform vec3 uColHaze;',
        'uniform vec3 uColMist;',
        'uniform float uHdrScale;',
        'varying vec2 vUv;',
        'void main() {',
        '    vec2 ndc = vUv * 2.0 - 1.0;',
        '    vec3 rd = normalize(ndc.x * uTanHalf * uAspect * uCamRight + ndc.y * uTanHalf * uCamUp + uCamFwd);',
        '    vec3 col = vec3(0.004, 0.009, 0.014);',
        '    float denom = min(rd.z, -0.001);',
        '    float tPlane = (-5.5 - uCamPos.z) / denom;',
        '    vec3 hit = uCamPos + rd * tPlane;',
        '    float shafts = 0.0;',
        '    for (int i = 0; i < 7; i++) {',
        '        float fi = float(i);',
        '        float h1 = fract(sin(fi * 12.9898 + 4.1) * 43758.5453);',
        '        float h2 = fract(sin(fi * 78.233 + 1.7) * 43758.5453);',
        '        float h3 = fract(sin(fi * 39.425 + 9.2) * 43758.5453);',
        '        float fx = -6.0 + h1 * 13.5;',
        '        float fw = 0.14 + h2 * 0.42;',
        '        float inten = 0.2 + h3 * 0.8;',
        '        float sx = (hit.x - fx - 0.12 * sin(hit.y * 0.35 + fi + uTime * 0.04)) / fw;',
        '        shafts += inten * exp(-sx * sx);',
        '    }',
        '    float hy = (hit.y - 3.6) / 4.8;',
        '    float vmask = exp(-hy * hy);',
        '    col += shafts * vmask * 0.024 * uColShaft;',
        '    vec2 hd = vec2((hit.x - 2.4) / 3.2, (hit.y - 3.2) / 2.4);',
        '    col += exp(-dot(hd, hd)) * uColHaze;',
        '    vec3 oc = uHotspot - uCamPos;',
        '    float tca = dot(oc, rd);',
        '    float d2 = max(0.0, dot(oc, oc) - tca * tca);',
        '    float mist = exp(-d2 * 0.75) * 0.10 + exp(-d2 * 0.14) * 0.035;',
        '    col += mist * uColMist;',
        '    float down = clamp((-rd.y - 0.22) * 2.2, 0.0, 0.75);',
        '    col *= 1.0 - down;',
        '    gl_FragColor = vec4(col * uHdrScale, 1.0);',
        '}'
    ].join('\n');

    // --- Световые нити (GL_LINES) ---
    var LINES_VS = [
        'precision highp float;',
        COMMON_GLSL,
        'attribute vec4 aSeed;',
        'attribute float aT;',
        'uniform float uIntensity;',
        'varying vec3 vColor;',
        'varying float vAlpha;',
        'void main() {',
        '    float bx = -1.2 + pow(aSeed.x, 0.85) * 8.0;',
        '    float bz = -4.8 + aSeed.y * 5.6;',
        '    float by = waveY(bx, bz, uTime).x;',
        '    float len = 1.6 + aSeed.z * 8.8;',
        '    float tipY = by + 0.35 + mod(aSeed.w * len - uTime * (0.10 + aSeed.y * 0.22), len);',
        '    float h = pow(aT, 1.25) * 14.0;',
        '    float y = tipY + h;',
        '    float x = bx + sin(y * 0.4 + aSeed.x * 6.2831 + uTime * 0.3) * 0.05 * aT;',
        '    float vz;',
        '    vec3 clip = projectWorld(vec3(x, y, bz), vz);',
        '    gl_Position = vec4(clip.xy, 0.0, 1.0);',
        '    float warm = step(1.0 - uWarmRatio - 0.10, aSeed.w);',
        '    vColor = mix(uColCyanHi * vec3(0.9, 0.94, 1.0), uColWarm, warm);',
        '    float fadeTip = smoothstep(0.0, 0.06, mod(aSeed.w * len - uTime * (0.10 + aSeed.y * 0.22), len) / len + 0.06);',
        '    float fadeTop = pow(1.0 - aT, 1.7);',
        '    float fog = exp(-max(0.0, vz - uFocusDist) * 0.06);',
        '    vAlpha = (0.10 + 0.22 * aSeed.z) * (0.6 + 0.4 * aSeed.y) * fadeTop * fog * uIntensity * fadeTip;',
        '}'
    ].join('\n');

    var LINES_FS = [
        'precision mediump float;',
        'uniform float uHdrScale;',
        'varying vec3 vColor;',
        'varying float vAlpha;',
        'void main() {',
        '    gl_FragColor = vec4(vColor * vAlpha * uHdrScale, 1.0);',
        '}'
    ].join('\n');

    // --- Частицы: поток (0), капли на нитях (1), парящие боке-мошки (2) ---
    var POINTS_VS = [
        'precision highp float;',
        COMMON_GLSL,
        'attribute vec4 aSeed;',
        'attribute float aKind;',
        'uniform float uProjScale;',
        'uniform float uIntensity;',
        'varying vec3 vColor;',
        'varying float vAlpha;',
        'varying float vBokeh;',
        'varying float vCoreRatio;',
        'void main() {',
        '    vec3 pos;',
        '    float worldR;',
        '        float alpha = 1.0;',
        '    float aperture = 0.052;',
        '    bool warm = false;',
        '    if (aKind < 0.5) {',
        '        float x = mod(aSeed.x * 30.0 + uTime * (0.25 + 0.3 * aSeed.y), 30.0) - 15.0;',
        '        float rz = ridgeZ(x, uTime);',
        '        float nearCrest = step(aSeed.w, 0.58);',
        '        float gauss = aSeed.y + aSeed.z - 1.0;',
        '        float z = mix((aSeed.z * 2.0 - 1.0) * 7.5 + rz * 0.3, rz + gauss * 0.95, nearCrest);',
        '        vec2 wy = waveY(x, z, uTime);',
        '        float y = wy.x + (aSeed.y - 0.5) * 0.20 + wy.y * aSeed.w * 0.32;',
        '        pos = vec3(x, y, z);',
        '        worldR = aSeed.y > 0.90 ? (0.055 + 0.04 * aSeed.z) : (0.018 + 0.034 * pow(aSeed.x, 2.5));',
        '        vec2 hs = vec2(x - uHotspot.x, z - uHotspot.z);',
        '        float boost = 0.55 + 1.15 * wy.y + 2.0 * exp(-dot(hs, hs) * 0.35);',
        '        alpha = boost * (0.40 + 0.60 * aSeed.y);',
        '        warm = (aSeed.w >= 0.70 && aSeed.w < 0.70 + uWarmRatio);',
        '    } else if (aKind < 1.5) {',
        '        float bx = -1.2 + pow(aSeed.x, 0.85) * 8.0;',
        '        float bz = -4.8 + aSeed.y * 5.6;',
        '        float by = waveY(bx, bz, uTime).x;',
        '        float len = 1.6 + aSeed.z * 8.8;',
        '        float ph = mod(aSeed.w * len - uTime * (0.10 + aSeed.y * 0.22), len);',
        '        float tipY = by + 0.35 + ph;',
        '        pos = vec3(bx, tipY, bz);',
        '        worldR = 0.048 + 0.018 * aSeed.z;',
        '        aperture = 0.042;',
        '        float edgeFade = smoothstep(0.0, 0.08, ph / len) * smoothstep(1.0, 0.9, ph / len);',
        '        alpha = 1.45 * (0.7 + 0.6 * aSeed.x) * edgeFade;',
        '        warm = aSeed.w < uWarmRatio + 0.10;',
        '    } else {',
        '        float x = (aSeed.x * 2.0 - 1.0) * 9.0 + 1.0 + 0.25 * sin(uTime * 0.2 + aSeed.z * 6.2831);',
        '        float y = 0.1 + aSeed.y * 4.2 + 0.2 * sin(uTime * 0.3 + aSeed.w * 6.2831);',
        '        float z = -5.0 + aSeed.z * 10.5;',
        '        pos = vec3(x, y, z);',
        '        worldR = 0.035 + 0.045 * aSeed.w;',
        '        aperture = 0.055;',
        '        alpha = 0.40 + 0.60 * aSeed.x;',
        '        warm = aSeed.w < uWarmRatio * 2.6;',
        '    }',
        '    float vz;',
        '    vec3 clip = projectWorld(pos, vz);',
        '    if (clip.z < 0.5) {',
        '        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);',
        '        gl_PointSize = 0.0;',
        '        vColor = vec3(0.0); vAlpha = 0.0; vBokeh = 0.0; vCoreRatio = 1.0;',
        '        return;',
        '    }',
        '    gl_Position = vec4(clip.xy, 0.0, 1.0);',
        '    float coc = abs(vz - uFocusDist) * aperture;',
        '    float blurR = max(worldR, coc);',
        '    float sharpPx = worldR * uProjScale / vz;',
        '    float radPx = blurR * uProjScale / vz;',
        '    float clampedPx = clamp(radPx, 1.2, 40.0);',
        '    gl_PointSize = clampedPx * 2.0;',
        '    vBokeh = clamp((blurR - worldR * 1.3) / (worldR * 3.5 + 0.0001), 0.0, 1.0);',
        '    vCoreRatio = clamp(sharpPx / clampedPx, 0.08, 1.0);',
        '    float energy = pow(worldR / blurR, 1.45) * (radPx / clampedPx);',
        '    float fog = exp(-max(0.0, vz - uFocusDist) * 0.07);',
        '    vAlpha = min(1.5, energy * 2.3) * fog * alpha * uIntensity;',
        '    vec3 cool = mix(uColCyan, uColCyanHi, aSeed.x);',
        '    if (aKind > 0.5 && aKind < 1.5) {',
        '        cool = uColCyanHi;',
        '        vAlpha = min(1.5, pow(worldR / blurR, 1.35) * (radPx / clampedPx) * 1.35) * fog * alpha * uIntensity;',
        '    } else if (aKind > 1.5) {',
        '        vAlpha = min(1.2, pow(worldR / blurR, 1.3) * (radPx / clampedPx)) * fog * alpha * uIntensity;',
        '    }',
        '    vColor = warm ? uColWarm : cool;',
        '}'
    ].join('\n');

    var POINTS_FS = [
        'precision mediump float;',
        'uniform float uHdrScale;',
        'varying vec3 vColor;',
        'varying float vAlpha;',
        'varying float vBokeh;',
        'varying float vCoreRatio;',
        'void main() {',
        '    vec2 q = gl_PointCoord * 2.0 - 1.0;',
        '    float d = length(q);',
        '    if (d > 1.0) discard;',
        '    float cr = max(vCoreRatio, 0.12);',
        '    float sharpCore = exp(-pow(d / (cr * 0.75), 2.0));',
        '    float halo = exp(-d * d * 4.0) * 0.15;',
        '    float disc = (1.0 - smoothstep(0.78, 1.0, d)) * (0.72 + 0.38 * smoothstep(0.55, 0.90, d));',
        '    float shape = mix(sharpCore + halo, disc * 0.55, vBokeh);',
        '    float whiteMix = (1.0 - vBokeh) * sharpCore * sharpCore * 0.55;',
        '    vec3 col = mix(vColor, vec3(1.0), whiteMix);',
        '    gl_FragColor = vec4(col * shape * vAlpha * uHdrScale, 1.0);',
        '}'
    ].join('\n');

    // --- Bloom: выделение яркого + размытие + тонмаппинг ---
    var BRIGHT_FS = [
        'precision mediump float;',
        'uniform sampler2D uTex;',
        'uniform vec2 uTexel;',
        'varying vec2 vUv;',
        'void main() {',
        '    vec3 c = texture2D(uTex, vUv + uTexel * vec2(-0.5, -0.5)).rgb;',
        '    c += texture2D(uTex, vUv + uTexel * vec2(0.5, -0.5)).rgb;',
        '    c += texture2D(uTex, vUv + uTexel * vec2(-0.5, 0.5)).rgb;',
        '    c += texture2D(uTex, vUv + uTexel * vec2(0.5, 0.5)).rgb;',
        '    c *= 0.25;',
        '    gl_FragColor = vec4(max(c - 0.11, 0.0) * 1.35, 1.0);',
        '}'
    ].join('\n');

    var BLUR_FS = [
        'precision mediump float;',
        'uniform sampler2D uTex;',
        'uniform vec2 uDir;',
        'varying vec2 vUv;',
        'void main() {',
        '    vec3 c = texture2D(uTex, vUv).rgb * 0.2270270270;',
        '    c += texture2D(uTex, vUv + uDir * 1.3846153846).rgb * 0.3162162162;',
        '    c += texture2D(uTex, vUv - uDir * 1.3846153846).rgb * 0.3162162162;',
        '    c += texture2D(uTex, vUv + uDir * 3.2307692308).rgb * 0.0702702703;',
        '    c += texture2D(uTex, vUv - uDir * 3.2307692308).rgb * 0.0702702703;',
        '    gl_FragColor = vec4(c, 1.0);',
        '}'
    ].join('\n');

    var COMPOSITE_FS = [
        '#ifdef GL_FRAGMENT_PRECISION_HIGH',
        'precision highp float;',
        '#else',
        'precision mediump float;',
        '#endif',
        'uniform sampler2D uScene;',
        'uniform sampler2D uBloom;',
        'uniform float uHdrScale;',
        'uniform float uBloomStrength;',
        'uniform float uExposure;',
        'varying vec2 vUv;',
        'float hash12(vec2 p) {',
        '    vec3 p3 = fract(vec3(p.xyx) * 0.1031);',
        '    p3 += dot(p3, p3.yzx + 33.33);',
        '    return fract((p3.x + p3.y) * p3.z);',
        '}',
        'void main() {',
        '    vec3 scene = texture2D(uScene, vUv).rgb / uHdrScale;',
        '    vec3 bloom = texture2D(uBloom, vUv).rgb / uHdrScale;',
        '    vec3 hdr = scene + bloom * uBloomStrength;',
        '    vec3 col = vec3(1.0) - exp(-hdr * uExposure);',
        '    vec2 v = vUv - 0.5;',
        '    col *= 1.0 - 0.76 * dot(v, v);',
        '    col = pow(max(col, 0.0), vec3(0.96));',
        '    col += (hash12(gl_FragCoord.xy) - 0.5) / 255.0;',
        '    gl_FragColor = vec4(col, 1.0);',
        '}'
    ].join('\n');

    // --- Детерминированный PRNG (одинаковая картина при каждом заходе) ---
    function mulberry32(a) {
        return function () {
            a |= 0; a = (a + 0x6D2B79F5) | 0;
            var t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

    function normalize3(v) {
        var l = Math.hypot(v[0], v[1], v[2]) || 1;
        return [v[0] / l, v[1] / l, v[2] / l];
    }

    function cross3(a, b) {
        return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    }

    // --- Глобальный цикл и реестр ---
    var instances = [];
    var rafId = 0;
    var lastTick = 0;
    var liveContexts = 0;
    var motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

    function anyAnimating() {
        for (var i = 0; i < instances.length; i++) {
            if (instances[i].shouldAnimate()) return true;
        }
        return false;
    }

    function requestLoop() {
        if (!rafId && anyAnimating() && !document.hidden) {
            lastTick = 0;
            rafId = window.requestAnimationFrame(tick);
        }
    }

    function tick(now) {
        rafId = 0;
        if (document.hidden) return;
        var dt = lastTick ? Math.min(0.05, (now - lastTick) / 1000) : 0.016;
        lastTick = now;
        for (var i = 0; i < instances.length; i++) {
            instances[i].frame(now, dt);
        }
        requestLoop();
    }

    // --- Экземпляр фона ---
    function DepthInstance(host, overrides) {
        this.host = host;
        this.opts = this.readOptions(overrides || {});
        this.canvas = null;
        this.gl = null;
        this.ready = false;
        this.failed = false;
        this.nearViewport = false;
        this.paused = false;
        this.time = 14.0;
        this.lastFrameAt = 0;
        this.pointer = { x: 0, y: 0, tx: 0, ty: 0 };
        this.scroll = { v: 0, tv: 0 };
        this.renderScale = 1;
        this.perf = { frames: 0, accum: 0, steps: 0 };
        this.cssW = 0;
        this.cssH = 0;
        this.seed = this.opts.seed;

        host.classList.add('depth-bg');
        host.setAttribute('data-depth-theme', this.opts.theme);
        host.setAttribute('data-depth-focus', this.opts.focus);
        if (this.opts.edge) host.style.setProperty('--depth-edge', this.opts.edge);
        if (!host.querySelector(':scope > .depth-bg__veil')) {
            var veil = document.createElement('div');
            veil.className = 'depth-bg__veil';
            veil.setAttribute('aria-hidden', 'true');
            this.ownVeil = veil;
            host.insertBefore(veil, host.firstChild);
        }

        this.onPointerMove = this.handlePointer.bind(this);
        this.onPointerLeave = this.resetPointer.bind(this);
        this.onContextLost = this.handleContextLost.bind(this);
        this.onContextRestored = this.handleContextRestored.bind(this);

        var self = this;
        if ('IntersectionObserver' in window) {
            this.io = new IntersectionObserver(function (entries) {
                for (var i = 0; i < entries.length; i++) {
                    self.nearViewport = entries[i].isIntersecting;
                }
                if (self.nearViewport) self.wake();
            }, { rootMargin: '240px 0px', threshold: 0 });
            this.io.observe(host);
        } else {
            this.nearViewport = true;
            this.wake();
        }

        if ('ResizeObserver' in window) {
            this.ro = new ResizeObserver(function () {
                if (self.ready) self.resize();
            });
            this.ro.observe(host);
        }
    }

    DepthInstance.prototype.readOptions = function (overrides) {
        var d = this.host.dataset;
        var isCard = this.host.classList.contains('depth-bg--card') ||
            this.host.classList.contains('poleznoe-card') ||
            this.host.classList.contains('review-card');
        var theme = overrides.theme || d.theme || 'optics';
        if (!THEMES[theme]) theme = 'optics';
        var focus = overrides.focus || d.focus || 'right';
        if (focus !== 'left' && focus !== 'center' && focus !== 'right') focus = 'right';
        var defIntensity = isCard ? 0.72 : 1.0;
        var intensity = parseFloat(overrides.intensity != null ? overrides.intensity : d.intensity);
        var parallax = parseFloat(overrides.parallax != null ? overrides.parallax : d.parallax);
        var fps = parseInt(overrides.fps || d.fps || '60', 10);
        var seed = parseInt(overrides.seed || d.seed || '7', 10);
        var quality = overrides.quality || d.quality || 'auto';
        return {
            theme: theme,
            focus: focus,
            edge: overrides.edge || d.edge || '',
            intensity: isNaN(intensity) ? defIntensity : clamp(intensity, 0.15, 1.6),
            parallax: isNaN(parallax) ? 1 : clamp(parallax, 0, 2),
            fps: fps === 30 ? 30 : 60,
            seed: isNaN(seed) ? 7 : seed,
            quality: quality,
            forceStatic: !!overrides.forceStatic || ('static' in d && d.static !== 'false'),
            forceLive: !!overrides.forceLive || d.force === 'live'
        };
    };

    DepthInstance.prototype.canUseWebGL = function () {
        if (this.opts.forceStatic) return false;
        var conn = navigator.connection || {};
        if (!this.opts.forceLive && (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || ''))) return false;
        if (liveContexts >= MAX_LIVE_CONTEXTS) return false;
        return true;
    };

    DepthInstance.prototype.wake = function () {
        if (!this.nearViewport || this.failed) return;
        if (!this.canvas && !this.opts.forceStatic) {
            if (!this.canUseWebGL()) {
                this.host.classList.add('depth-bg--static');
                return;
            }
            this.initGL();
        }
        if (this.ready) {
            this.bindPointer();
            this.updateScrollTarget();
            if (!this.shouldAnimate()) this.renderFrame(0);
            requestLoop();
        }
    };

    DepthInstance.prototype.shouldAnimate = function () {
        return !!(this.ready && !this.paused && this.nearViewport && !motionQuery.matches);
    };

    DepthInstance.prototype.bindPointer = function () {
        if (this.pointerBound || motionQuery.matches || this.opts.parallax <= 0) return;
        if (window.matchMedia && window.matchMedia('(hover: none)').matches && this.opts.parallax <= 1) {
            // На тач-экранах оставляем мягкий скролл-параллакс без обработчиков курсора
        }
        this.host.addEventListener('pointermove', this.onPointerMove, { passive: true });
        this.host.addEventListener('pointerleave', this.onPointerLeave, { passive: true });
        this.pointerBound = true;
    };

    DepthInstance.prototype.unbindPointer = function () {
        if (!this.pointerBound) return;
        this.host.removeEventListener('pointermove', this.onPointerMove);
        this.host.removeEventListener('pointerleave', this.onPointerLeave);
        this.pointerBound = false;
        this.resetPointer();
    };

    DepthInstance.prototype.handlePointer = function (e) {
        if (e.pointerType === 'touch') return;
        var r = this.host.getBoundingClientRect();
        if (!r.width || !r.height) return;
        this.pointer.tx = clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1, 1);
        this.pointer.ty = clamp(-(((e.clientY - r.top) / r.height) * 2 - 1), -1, 1);
    };

    DepthInstance.prototype.resetPointer = function () {
        this.pointer.tx = 0;
        this.pointer.ty = 0;
    };

    DepthInstance.prototype.updateScrollTarget = function () {
        if (this.opts.parallax <= 0) { this.scroll.tv = 0; return; }
        var r = this.host.getBoundingClientRect();
        var vh = window.innerHeight || 1;
        var center = r.top + r.height * 0.5;
        this.scroll.tv = clamp((vh * 0.5 - center) / (vh * 0.5 + r.height * 0.5), -1, 1);
    };

    // --- WebGL инициализация ---
    DepthInstance.prototype.initGL = function () {
        var canvas = document.createElement('canvas');
        canvas.className = 'depth-bg__canvas';
        canvas.setAttribute('aria-hidden', 'true');
        var attrs = { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, powerPreference: 'low-power' };
        var gl = null;
        try {
            gl = canvas.getContext('webgl', attrs) || canvas.getContext('experimental-webgl', attrs);
        } catch (e) {
            gl = null;
        }
        if (!gl) {
            this.failed = true;
            this.host.classList.add('depth-bg--static');
            return;
        }

        this.canvas = canvas;
        this.gl = gl;
        liveContexts++;
        canvas.addEventListener('webglcontextlost', this.onContextLost, false);
        canvas.addEventListener('webglcontextrestored', this.onContextRestored, false);
        this.host.insertBefore(canvas, this.host.firstChild);

        try {
            this.buildPrograms();
            this.buildGeometry();
            this.resize();
            gl.disable(gl.DEPTH_TEST);
            gl.disable(gl.CULL_FACE);
            this.ready = true;
            this.renderFrame(0);
            this.host.classList.add('depth-bg--webgl');
        } catch (err) {
            if (window.console && console.warn) console.warn('[DepthBg] WebGL init failed, using static fallback:', err);
            this.destroyGL();
            this.failed = true;
            this.host.classList.add('depth-bg--static');
        }
    };

    DepthInstance.prototype.compile = function (type, src) {
        var gl = this.gl;
        var sh = gl.createShader(type);
        gl.shaderSource(sh, src);
        gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
            var log = gl.getShaderInfoLog(sh);
            gl.deleteShader(sh);
            throw new Error('Shader compile error: ' + log);
        }
        return sh;
    };

    DepthInstance.prototype.program = function (vsSrc, fsSrc, attribs, uniforms) {
        var gl = this.gl;
        var vs = this.compile(gl.VERTEX_SHADER, vsSrc);
        var fs = this.compile(gl.FRAGMENT_SHADER, fsSrc);
        var p = gl.createProgram();
        gl.attachShader(p, vs);
        gl.attachShader(p, fs);
        gl.linkProgram(p);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
            var log = gl.getProgramInfoLog(p);
            gl.deleteProgram(p);
            throw new Error('Program link error: ' + log);
        }
        var obj = { id: p, a: {}, u: {} };
        for (var i = 0; i < attribs.length; i++) obj.a[attribs[i]] = gl.getAttribLocation(p, attribs[i]);
        for (var j = 0; j < uniforms.length; j++) obj.u[uniforms[j]] = gl.getUniformLocation(p, uniforms[j]);
        return obj;
    };

    DepthInstance.prototype.buildPrograms = function () {
        var sceneUniforms = [
            'uTime', 'uCamPos', 'uCamRight', 'uCamUp', 'uCamFwd', 'uTanHalf', 'uAspect',
            'uFocusDist', 'uHotspot', 'uColCyan', 'uColCyanHi', 'uColWarm', 'uWarmRatio', 'uHdrScale'
        ];
        this.progBg = this.program(QUAD_VS, BG_FS, ['aPos'], sceneUniforms.concat(['uColShaft', 'uColHaze', 'uColMist']));
        this.progLines = this.program(LINES_VS, LINES_FS, ['aSeed', 'aT'], sceneUniforms.concat(['uIntensity']));
        this.progPoints = this.program(POINTS_VS, POINTS_FS, ['aSeed', 'aKind'], sceneUniforms.concat(['uProjScale', 'uIntensity']));
        this.progBright = this.program(QUAD_VS, BRIGHT_FS, ['aPos'], ['uTex', 'uTexel']);
        this.progBlur = this.program(QUAD_VS, BLUR_FS, ['aPos'], ['uTex', 'uDir']);
        this.progComposite = this.program(QUAD_VS, COMPOSITE_FS, ['aPos'], ['uScene', 'uBloom', 'uHdrScale', 'uBloomStrength', 'uExposure']);
    };

    DepthInstance.prototype.buildGeometry = function () {
        var gl = this.gl;
        var isSmall = Math.min(window.innerWidth || 1024, window.innerHeight || 768) < 768 ||
            (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4);
        var low = this.opts.quality === 'low' || (this.opts.quality === 'auto' && isSmall);

        this.quadBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

        var rand = mulberry32(this.seed);
        var nFibers = low ? 105 : 190;
        var segs = 5;
        var lineVerts = nFibers * segs * 2;
        var lineData = new Float32Array(lineVerts * 5);
        var k = 0;
        for (var i = 0; i < nFibers; i++) {
            var s0 = rand(), s1 = rand(), s2 = rand(), s3 = rand();
            for (var s = 0; s < segs; s++) {
                var t0 = s / segs, t1 = (s + 1) / segs;
                lineData[k++] = s0; lineData[k++] = s1; lineData[k++] = s2; lineData[k++] = s3; lineData[k++] = t0;
                lineData[k++] = s0; lineData[k++] = s1; lineData[k++] = s2; lineData[k++] = s3; lineData[k++] = t1;
            }
        }
        this.lineCount = lineVerts;
        this.lineBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf);
        gl.bufferData(gl.ARRAY_BUFFER, lineData, gl.STATIC_DRAW);

        // Частицы: поток + капли нитей + парящие боке-мошки.
        // ВАЖНО: у нитей используем те же seeds, что у линий, чтобы капли сидели строго на своих нитях.
        var nWave = low ? 4200 : 8500;
        var nMotes = low ? 120 : 220;
        var totalPts = nWave + nFibers + nMotes;
        var ptData = new Float32Array(totalPts * 5);
        var p = 0;
        for (var w = 0; w < nWave; w++) {
            ptData[p++] = rand(); ptData[p++] = rand(); ptData[p++] = rand(); ptData[p++] = rand(); ptData[p++] = 0;
        }
        for (var f = 0; f < nFibers; f++) {
            var base = f * segs * 2 * 5;
            ptData[p++] = lineData[base]; ptData[p++] = lineData[base + 1];
            ptData[p++] = lineData[base + 2]; ptData[p++] = lineData[base + 3]; ptData[p++] = 1;
        }
        for (var m = 0; m < nMotes; m++) {
            ptData[p++] = rand(); ptData[p++] = rand(); ptData[p++] = rand(); ptData[p++] = rand(); ptData[p++] = 2;
        }
        this.pointCount = totalPts;
        this.pointBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.pointBuf);
        gl.bufferData(gl.ARRAY_BUFFER, ptData, gl.STATIC_DRAW);
    };

    DepthInstance.prototype.makeTarget = function (w, h) {
        var gl = this.gl;
        var tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        var fbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        var ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        if (!ok) throw new Error('Incomplete framebuffer');
        return { tex: tex, fbo: fbo, w: w, h: h };
    };

    DepthInstance.prototype.createTargets = function (w, h) {
        var self = this;
        ['rtScene', 'rtBloomA', 'rtBloomB'].forEach(function (key) {
            if (self[key]) {
                self.gl.deleteTexture(self[key].tex);
                self.gl.deleteFramebuffer(self[key].fbo);
                self[key] = null;
            }
        });
        var bw = Math.max(2, Math.round(w / 4));
        var bh = Math.max(2, Math.round(h / 4));
        this.rtScene = this.makeTarget(w, h);
        this.rtBloomA = this.makeTarget(bw, bh);
        this.rtBloomB = this.makeTarget(bw, bh);
    };

    DepthInstance.prototype.resize = function () {
        if (!this.gl || !this.canvas) return;
        var rect = this.host.getBoundingClientRect();
        var w = Math.max(2, Math.round(rect.width));
        var h = Math.max(2, Math.round(rect.height));
        this.cssW = w;
        this.cssH = h;
        var dprCap = (this.opts.quality === 'low') ? 1.0 : (w < 768 ? 1.5 : 1.75);
        if (this.opts.quality === 'high') dprCap = 2.0;
        var dpr = Math.min(window.devicePixelRatio || 1, dprCap) * this.renderScale;
        // Ограничение общего числа пикселей для очень широких секций
        var maxPixels = 2400000;
        var pixels = w * h * dpr * dpr;
        if (pixels > maxPixels) dpr *= Math.sqrt(maxPixels / pixels);
        var bw = Math.max(2, Math.round(w * dpr));
        var bh = Math.max(2, Math.round(h * dpr));
        if (this.canvas.width !== bw || this.canvas.height !== bh || !this.rtScene) {
            this.canvas.width = bw;
            this.canvas.height = bh;
            this.createTargets(bw, bh);
            if (motionQuery.matches || this.paused) this.renderFrame(0);
        }
    };

    DepthInstance.prototype.disableAttribs = function () {
        var gl = this.gl;
        for (var i = 0; i < 4; i++) gl.disableVertexAttribArray(i);
    };

    DepthInstance.prototype.bindQuad = function (prog) {
        var gl = this.gl;
        this.disableAttribs();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
        var loc = prog.a.aPos;
        if (loc >= 0) {
            gl.enableVertexAttribArray(loc);
            gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
        }
    };

    DepthInstance.prototype.setSceneUniforms = function (prog, cam) {
        var gl = this.gl;
        var u = prog.u;
        var th = THEMES[this.opts.theme] || THEMES.optics;
        gl.uniform1f(u.uTime, this.time);
        gl.uniform3fv(u.uCamPos, cam.pos);
        gl.uniform3fv(u.uCamRight, cam.right);
        gl.uniform3fv(u.uCamUp, cam.up);
        gl.uniform3fv(u.uCamFwd, cam.fwd);
        gl.uniform1f(u.uTanHalf, TAN_HALF);
        gl.uniform1f(u.uAspect, cam.aspect);
        gl.uniform1f(u.uFocusDist, cam.focusDist);
        gl.uniform3f(u.uHotspot, 2.2, 0.45, -0.5);
        gl.uniform3fv(u.uColCyan, th.cyan);
        gl.uniform3fv(u.uColCyanHi, th.cyanHi);
        gl.uniform3fv(u.uColWarm, th.warm);
        gl.uniform1f(u.uWarmRatio, th.warmRatio);
        if (u.uHdrScale) gl.uniform1f(u.uHdrScale, HDR_SCALE);
    };

    DepthInstance.prototype.computeCamera = function () {
        var aspect = Math.max(0.2, this.cssW / Math.max(1, this.cssH));
        var px = this.pointer.x * this.opts.parallax;
        var py = this.pointer.y * this.opts.parallax;
        var sc = this.scroll.v * this.opts.parallax;
        var ndcFocus = this.opts.focus === 'right' ? 0.44 : (this.opts.focus === 'left' ? -0.44 : 0.0);
        // На узких карточках слегка смещаем фокус ближе к центру, чтобы свечение не уходило за край
        if (aspect < 0.9) ndcFocus *= 0.72;
        var shiftX = 2.2 - ndcFocus * TAN_HALF * aspect * 9.4;
        // Подъём точки взгляда: поток остаётся ниже текста на широких баннерах,
        // центрированных CTA и низких широких карточках.
        var wideLift = aspect > 2.2 ? (aspect - 2.2) * 0.18 : 0;
        var centerLift = this.opts.focus === 'center' ? 0.50 : 0;
        var shortLift = (this.cssH < 340 && aspect > 1.7) ? 0.38 : 0;
        var lift = wideLift + centerLift + shortLift;
        var pos = [shiftX + px * 0.50, 2.45 + py * 0.20 + sc * 0.30 + lift * 0.35, 8.6];
        var target = [shiftX + px * 0.12, 1.45 + py * 0.05 + sc * 0.12 + lift, -0.8];
        var fwd = normalize3([target[0] - pos[0], target[1] - pos[1], target[2] - pos[2]]);
        var right = normalize3(cross3(fwd, [0, 1, 0]));
        var up = cross3(right, fwd);
        var hsRel = [2.2 - pos[0], 0.45 - pos[1], -0.5 - pos[2]];
        var focusDist = hsRel[0] * fwd[0] + hsRel[1] * fwd[1] + hsRel[2] * fwd[2];
        return { pos: pos, right: right, up: up, fwd: fwd, aspect: aspect, focusDist: focusDist };
    };

    DepthInstance.prototype.renderFrame = function () {
        if (!this.ready || !this.gl) return;
        if (!this.cssW || !this.cssH) this.resize();
        var gl = this.gl;
        var cam = this.computeCamera();
        var th = THEMES[this.opts.theme] || THEMES.optics;
        var inten = this.opts.intensity;

        // 1. Сцена в HDR-буфер (масштабированный RGBA8)
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtScene.fbo);
        gl.viewport(0, 0, this.rtScene.w, this.rtScene.h);
        gl.disable(gl.BLEND);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);

        gl.useProgram(this.progBg.id);
        this.bindQuad(this.progBg);
        this.setSceneUniforms(this.progBg, cam);
        gl.uniform3fv(this.progBg.u.uColShaft, th.shaft);
        gl.uniform3fv(this.progBg.u.uColHaze, th.haze);
        gl.uniform3fv(this.progBg.u.uColMist, th.mist);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);

        // Нити
        gl.useProgram(this.progLines.id);
        this.disableAttribs();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf);
        var lSeed = this.progLines.a.aSeed, lT = this.progLines.a.aT;
        gl.enableVertexAttribArray(lSeed);
        gl.vertexAttribPointer(lSeed, 4, gl.FLOAT, false, 20, 0);
        gl.enableVertexAttribArray(lT);
        gl.vertexAttribPointer(lT, 1, gl.FLOAT, false, 20, 16);
        this.setSceneUniforms(this.progLines, cam);
        gl.uniform1f(this.progLines.u.uIntensity, inten);
        gl.drawArrays(gl.LINES, 0, this.lineCount);

        // Частицы и боке
        gl.useProgram(this.progPoints.id);
        this.disableAttribs();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.pointBuf);
        var pSeed = this.progPoints.a.aSeed, pKind = this.progPoints.a.aKind;
        gl.enableVertexAttribArray(pSeed);
        gl.vertexAttribPointer(pSeed, 4, gl.FLOAT, false, 20, 0);
        gl.enableVertexAttribArray(pKind);
        gl.vertexAttribPointer(pKind, 1, gl.FLOAT, false, 20, 16);
        this.setSceneUniforms(this.progPoints, cam);
        gl.uniform1f(this.progPoints.u.uProjScale, (this.rtScene.h * 0.5) / TAN_HALF);
        gl.uniform1f(this.progPoints.u.uIntensity, inten);
        gl.drawArrays(gl.POINTS, 0, this.pointCount);
        gl.disable(gl.BLEND);

        // 2. Bloom (1/4 разрешения, 2 прохода Гаусса)
        var bw = this.rtBloomA.w, bh = this.rtBloomA.h;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtBloomA.fbo);
        gl.viewport(0, 0, bw, bh);
        gl.useProgram(this.progBright.id);
        this.bindQuad(this.progBright);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.rtScene.tex);
        gl.uniform1i(this.progBright.u.uTex, 0);
        gl.uniform2f(this.progBright.u.uTexel, 1 / this.rtScene.w, 1 / this.rtScene.h);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        gl.useProgram(this.progBlur.id);
        this.bindQuad(this.progBlur);
        gl.uniform1i(this.progBlur.u.uTex, 0);
        for (var pass = 0; pass < 2; pass++) {
            var spread = pass === 0 ? 1.0 : 2.2;
            gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtBloomB.fbo);
            gl.bindTexture(gl.TEXTURE_2D, this.rtBloomA.tex);
            gl.uniform2f(this.progBlur.u.uDir, spread / bw, 0);
            gl.drawArrays(gl.TRIANGLES, 0, 3);

            gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtBloomA.fbo);
            gl.bindTexture(gl.TEXTURE_2D, this.rtBloomB.tex);
            gl.uniform2f(this.progBlur.u.uDir, 0, spread / bh);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
        }

        // 3. Композитинг на экран: тонмаппинг + виньетка + дизеринг
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, this.canvas.width, this.canvas.height);
        gl.useProgram(this.progComposite.id);
        this.bindQuad(this.progComposite);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.rtScene.tex);
        gl.uniform1i(this.progComposite.u.uScene, 0);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.rtBloomA.tex);
        gl.uniform1i(this.progComposite.u.uBloom, 1);
        gl.uniform1f(this.progComposite.u.uHdrScale, HDR_SCALE);
        gl.uniform1f(this.progComposite.u.uBloomStrength, 1.45 * Math.min(1.2, inten));
        gl.uniform1f(this.progComposite.u.uExposure, 1.35);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.activeTexture(gl.TEXTURE0);
    };

    DepthInstance.prototype.frame = function (now, dt) {
        if (!this.ready) return;
        if (!this.nearViewport || this.paused || motionQuery.matches) {
            this.unbindPointer();
            return;
        }
        var minInterval = this.opts.fps === 30 ? 33 : 15;
        if (this.lastFrameAt && now - this.lastFrameAt < minInterval) return;
        var stepDt = this.lastFrameAt ? Math.min(0.06, (now - this.lastFrameAt) / 1000) : dt;
        this.lastFrameAt = now;
        this.time += stepDt;

        this.updateScrollTarget();
        var ease = 1 - Math.pow(0.001, stepDt);
        this.pointer.x += (this.pointer.tx - this.pointer.x) * ease;
        this.pointer.y += (this.pointer.ty - this.pointer.y) * ease;
        this.scroll.v += (this.scroll.tv - this.scroll.v) * (ease * 0.6);

        var t0 = performance.now();
        this.renderFrame();
        var cost = performance.now() - t0;
        this.adaptQuality(stepDt, cost);
    };

    DepthInstance.prototype.adaptQuality = function (dt, cpuCost) {
        if (this.opts.quality !== 'auto' || this.perf.steps >= 2) return;
        // Первые кадры после появления пропускаем (компиляция шейдеров/прогрев)
        if (this.time > 14.0 && this.time < 15.2) return;
        this.perf.frames++;
        this.perf.accum += Math.max(dt * 1000, cpuCost);
        if (this.perf.frames >= 75) {
            var avg = this.perf.accum / this.perf.frames;
            this.perf.frames = 0;
            this.perf.accum = 0;
            if (avg > 29) {
                this.perf.steps++;
                this.renderScale = this.perf.steps === 1 ? 0.8 : 0.62;
                this.resize();
            }
        }
    };

    DepthInstance.prototype.handleContextLost = function (e) {
        e.preventDefault();
        this.ready = false;
        this.host.classList.remove('depth-bg--webgl');
        this.host.classList.add('depth-bg--static');
    };

    DepthInstance.prototype.handleContextRestored = function () {
        if (!this.gl) return;
        try {
            this.buildPrograms();
            this.buildGeometry();
            this.rtScene = this.rtBloomA = this.rtBloomB = null;
            this.resize();
            this.gl.disable(this.gl.DEPTH_TEST);
            this.gl.disable(this.gl.CULL_FACE);
            this.ready = true;
            this.host.classList.remove('depth-bg--static');
            this.host.classList.add('depth-bg--webgl');
            this.renderFrame();
            requestLoop();
        } catch (err) {
            this.failed = true;
        }
    };

    DepthInstance.prototype.setOptions = function (next) {
        var prevQuality = this.opts.quality;
        var prevSeed = this.opts.seed;
        this.opts = this.readOptions(Object.assign({}, this.opts, next || {}));
        this.host.setAttribute('data-depth-theme', this.opts.theme);
        this.host.setAttribute('data-depth-focus', this.opts.focus);
        if (this.opts.edge) this.host.style.setProperty('--depth-edge', this.opts.edge);
        if (this.opts.forceStatic && this.canvas) {
            this.destroyGL();
            this.host.classList.add('depth-bg--static');
            return;
        }
        if (!this.opts.forceStatic && !this.canvas && this.nearViewport) {
            this.host.classList.remove('depth-bg--static');
            this.wake();
            return;
        }
        if (this.ready) {
            if (this.opts.seed !== prevSeed) this.buildGeometry();
            if (this.opts.quality !== prevQuality) { this.perf.steps = 0; this.renderScale = 1; }
            this.resize();
            this.renderFrame();
            if (this.shouldAnimate()) this.bindPointer(); else this.unbindPointer();
            requestLoop();
        }
    };

    DepthInstance.prototype.destroyGL = function () {
        this.unbindPointer();
        if (!this.gl) return;
        var gl = this.gl;
        this.ready = false;
        [this.progBg, this.progLines, this.progPoints, this.progBright, this.progBlur, this.progComposite].forEach(function (p) {
            if (p) gl.deleteProgram(p.id);
        });
        [this.quadBuf, this.lineBuf, this.pointBuf].forEach(function (b) { if (b) gl.deleteBuffer(b); });
        var self = this;
        ['rtScene', 'rtBloomA', 'rtBloomB'].forEach(function (key) {
            if (self[key]) {
                gl.deleteTexture(self[key].tex);
                gl.deleteFramebuffer(self[key].fbo);
                self[key] = null;
            }
        });
        if (this.canvas) {
            this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
            this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
            if (this.canvas.parentNode) this.canvas.parentNode.removeChild(this.canvas);
        }
        var lose = gl.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext();
        this.canvas = null;
        this.gl = null;
        liveContexts = Math.max(0, liveContexts - 1);
        this.host.classList.remove('depth-bg--webgl');
    };

    DepthInstance.prototype.destroy = function () {
        this.destroyGL();
        if (this.io) this.io.disconnect();
        if (this.ro) this.ro.disconnect();
        if (this.ownVeil && this.ownVeil.parentNode) this.ownVeil.parentNode.removeChild(this.ownVeil);
        delete this.host.__depthBg;
        var idx = instances.indexOf(this);
        if (idx >= 0) instances.splice(idx, 1);
    };

    // --- Публичный API ---
    function create(el, opts) {
        if (typeof el === 'string') el = document.querySelector(el);
        if (!el) return null;
        if (el.__depthBg) {
            if (opts) el.__depthBg.setOptions(opts);
            return el.__depthBg;
        }
        var inst = new DepthInstance(el, opts);
        el.__depthBg = inst;
        instances.push(inst);
        return inst;
    }

    function init(root) {
        var scope = root || document;
        var els = [];
        if (scope.matches && scope.matches('[data-depth-bg]')) els.push(scope);
        var found = scope.querySelectorAll ? scope.querySelectorAll('[data-depth-bg]') : [];
        for (var i = 0; i < found.length; i++) els.push(found[i]);
        return els.map(function (el) { return create(el); });
    }

    function onMotionChange() {
        for (var i = 0; i < instances.length; i++) {
            var inst = instances[i];
            if (!inst.ready) continue;
            if (motionQuery.matches) {
                inst.unbindPointer();
                inst.pointer.x = inst.pointer.y = inst.pointer.tx = inst.pointer.ty = 0;
                inst.scroll.v = inst.scroll.tv = 0;
                inst.renderFrame();
            } else {
                inst.bindPointer();
            }
        }
        requestLoop();
    }

    if (motionQuery.addEventListener) motionQuery.addEventListener('change', onMotionChange);
    else if (motionQuery.addListener) motionQuery.addListener(onMotionChange);

    document.addEventListener('visibilitychange', function () {
        if (!document.hidden) {
            for (var i = 0; i < instances.length; i++) instances[i].lastFrameAt = 0;
            requestLoop();
        }
    });

    window.DepthBg = {
        version: '1.0.0',
        init: init,
        create: create,
        destroy: function (el) {
            if (typeof el === 'string') el = document.querySelector(el);
            if (el && el.__depthBg) el.__depthBg.destroy();
        },
        pause: function (el) {
            if (el && el.__depthBg) { el.__depthBg.paused = true; el.__depthBg.unbindPointer(); }
        },
        resume: function (el) {
            if (el && el.__depthBg) { el.__depthBg.paused = false; el.__depthBg.wake(); }
        },
        setOptions: function (el, opts) {
            if (typeof el === 'string') el = document.querySelector(el);
            if (el) create(el, opts);
        },
        instances: instances
    };

    function boot() {
        init(document);
        if ('MutationObserver' in window && document.body) {
            var mo = new MutationObserver(function (mutations) {
                for (var i = 0; i < mutations.length; i++) {
                    var added = mutations[i].addedNodes;
                    for (var j = 0; j < added.length; j++) {
                        var n = added[j];
                        if (n.nodeType === 1 && (n.hasAttribute('data-depth-bg') || (n.querySelector && n.querySelector('[data-depth-bg]')))) {
                            init(n);
                        }
                    }
                }
            });
            mo.observe(document.body, { childList: true, subtree: true });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot, { once: true });
    } else {
        boot();
    }
})(window, document);
