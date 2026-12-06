#!/usr/bin/env node
/**
 * Сборка переносимой версии объёмного фона для сторонних сайтов:
 *   docs/embed/depth-bg-snippet.html    — всё в одном блоке (CSS + HTML + JS + постер base64)
 *   docs/embed/depth-bg-standalone.js   — один JS-файл (сам добавляет <style> с постером)
 *
 * Запуск: node scripts/build-depth-embed.mjs [путь-к-компактному-постеру.webp]
 * Если компактный постер не передан, используется assets/images/depth-bg-fallback.webp.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const posterPath = process.argv[2] || path.join(root, 'assets/images/depth-bg-fallback.webp');
const outDir = path.join(root, 'docs/embed');
fs.mkdirSync(outDir, { recursive: true });

const posterB64 = fs.readFileSync(posterPath).toString('base64');
const posterDataUri = `data:image/webp;base64,${posterB64}`;

const siteCss = fs.readFileSync(path.join(root, 'assets/css/depth-bg.css'), 'utf8');
const wopticsMarker = '/* Уважение к существующим карточкам сайта';
const mediaMarker = '@media (max-width: 768px)';
const cutStart = siteCss.indexOf(wopticsMarker);
const cutEnd = siteCss.indexOf(mediaMarker);
if (cutStart < 0 || cutEnd < 0) throw new Error('CSS markers not found — check assets/css/depth-bg.css');

let css = (siteCss.slice(0, cutStart) + siteCss.slice(cutEnd))
    .replace("url('../images/depth-bg-fallback.webp')", `var(--depth-poster, url("${posterDataUri}"))`);

css += `
/* --- Standalone extras: безопасные отступы и системная типографика для любого сайта --- */
.depth-bg {
    box-sizing: border-box;
    min-height: var(--depth-min-h, 260px);
    color: #e0e6ed;
    font-family: system-ui, -apple-system, 'Segoe UI', Roboto, Inter, Arial, sans-serif;
    line-height: 1.6;
}
.depth-bg *, .depth-bg *::before, .depth-bg *::after { box-sizing: border-box; }
.depth-bg__content {
    width: 100%;
    max-width: var(--depth-container, 1200px);
    margin: 0 auto;
    padding: clamp(32px, 6vw, 84px) 24px;
}
.depth-bg--card .depth-bg__content {
    max-width: none;
    margin: 0;
    padding: 26px;
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
}
.depth-bg-ui-tag {
    display: inline-block;
    font: 500 12px/1.2 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    letter-spacing: .08em;
    text-transform: uppercase;
    color: #00f2ff;
    background: rgba(0, 242, 255, .08);
    border: 1px solid rgba(0, 242, 255, .28);
    border-radius: 999px;
    padding: 5px 12px;
    margin: 0 0 16px;
}
.depth-bg--card .depth-bg-ui-tag { align-self: flex-start; margin-bottom: auto; }
.depth-bg-ui-title {
    margin: 0 0 14px;
    color: #fff;
    font-size: clamp(26px, 4vw, 44px);
    font-weight: 700;
    line-height: 1.18;
    letter-spacing: -0.01em;
    max-width: 640px;
}
.depth-bg--card .depth-bg-ui-title { font-size: 22px; margin-top: 18px; }
.depth-bg-ui-text {
    margin: 0 0 24px;
    color: #c6cede;
    font-size: clamp(15px, 1.4vw, 18px);
    line-height: 1.6;
    max-width: 560px;
}
.depth-bg--card .depth-bg-ui-text { font-size: 15px; margin-bottom: 16px; }
.depth-bg-ui-btn {
    display: inline-block;
    padding: 14px 26px;
    border-radius: 8px;
    background: #00f2ff;
    color: #051015 !important;
    font-weight: 700;
    font-size: 15px;
    text-decoration: none !important;
    border: 1px solid #00f2ff;
    transition: box-shadow .25s ease, transform .25s ease;
}
.depth-bg-ui-btn:hover { box-shadow: 0 6px 24px rgba(0, 242, 255, .28); }
.depth-bg-ui-link {
    display: inline-block;
    color: #00f2ff !important;
    font-weight: 600;
    font-size: 15px;
    text-decoration: none;
    margin-top: auto;
    padding-top: 8px;
}
`;

const jsRaw = fs.readFileSync(path.join(root, 'assets/js/depth-bg.js'), 'utf8');
// Удаляем только целые строки комментариев // вне шейдеров (строки GLSL начинаются с кавычки ').
const jsCompact = jsRaw
    .replace(/\/\*![\s\S]*?\*\//, '/*! Depth Background v1.0 — self-contained WebGL1 (no external dependencies) */')
    .split('\n')
    .filter(line => !/^\s*\/\/(?![/@])/.test(line))
    .join('\n');

if (jsCompact.includes('</script')) throw new Error('JS contains </script> — escape before inlining');

const guardOpen = `(function () {
    if (typeof window === 'undefined') return;
    var styleNodes = document.querySelectorAll('style#depth-bg-style');
    for (var si = 1; si < styleNodes.length; si++) {
        if (styleNodes[si].parentNode) styleNodes[si].parentNode.removeChild(styleNodes[si]);
    }
    if (window.DepthBg && window.DepthBg.standalone) {
        var bootExisting = function () { window.DepthBg.init(document); };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootExisting, { once: true });
        else bootExisting();
        return;
    }
`;
const guardClose = `
    window.DepthBg.standalone = true;
})();
`;

const standaloneJs = `/*! Depth Background v1.0 — standalone (CSS + WebP poster embedded) */
${guardOpen}    if (!document.getElementById('depth-bg-style')) {
        var st = document.createElement('style');
        st.id = 'depth-bg-style';
        st.textContent = ${JSON.stringify(css)};
        (document.head || document.documentElement).appendChild(st);
    }
${jsCompact}
${guardClose}`;

const defaultBlock = `<div class="depth-bg depth-bg--seamless"
     data-depth-bg
     data-focus="right"
     data-theme="optics"
     data-intensity="1"
     data-parallax="1"
     data-edge="#08090d"
     style="--depth-min-h: 480px;">
    <!-- Замените содержимое .depth-bg__content на свой текст, заголовки и кнопки -->
    <div class="depth-bg__content">
        <span class="depth-bg-ui-tag">Категория или преимущество</span>
        <h2 class="depth-bg-ui-title">Заголовок блока поверх объёмного фона</h2>
        <p class="depth-bg-ui-text">Опишите здесь предложение: слева остаётся спокойная тёмная зона для текста, а справа мягко светятся нити и частицы с глубиной резкости.</p>
        <a class="depth-bg-ui-btn" href="#order">Перейти к заказу</a>
    </div>
</div>`;

const snippetHtml = `<!-- ============ Depth Background v1.0 · самодостаточный блок (внешние файлы не нужны) ============ -->
<style id="depth-bg-style">
${css.trim()}
</style>

<!-- DB:BLOCK_START -->
${defaultBlock}
<!-- DB:BLOCK_END -->

<script>
${guardOpen}${jsCompact}
${guardClose}</script>
<!-- ============ /Depth Background ============ -->
`;

fs.writeFileSync(path.join(outDir, 'depth-bg-standalone.js'), standaloneJs, 'utf8');
fs.writeFileSync(path.join(outDir, 'depth-bg-snippet.html'), snippetHtml, 'utf8');

console.log('Built:');
console.log('  docs/embed/depth-bg-standalone.js  ', (standaloneJs.length / 1024).toFixed(1), 'KB');
console.log('  docs/embed/depth-bg-snippet.html   ', (snippetHtml.length / 1024).toFixed(1), 'KB');
