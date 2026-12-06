# Объёмный фон (Depth Background) для блоков и категорий

Интерактивное демо с настройками и кнопкой «Скопировать HTML»: **`docs/depth-background.html`**.

Эффект повторяет настроение референса: глубокое тёмное пространство, вертикальные световые нити со светящимися каплями на концах, диагональный поток частиц внизу и оптическое боке с глубиной резкости. Слои переднего и заднего плана реагируют на курсор и прокрутку с разной амплитудой — за счёт этого возникает объёмный «эффект присутствия».

## Файлы

| Файл | Назначение | Размер |
|---|---|---|
| `assets/css/depth-bg.css` | Слои фона, вуаль для читаемости текста, режимы секции и карточки | 9,5 КБ (~2,6 КБ gzip) |
| `assets/js/depth-bg.js` | Чистый WebGL1 без внешних библиотек: шейдеры, bloom, DoF, параллакс, пауза вне экрана | 49 КБ (~12,5 КБ gzip) |
| `assets/images/depth-bg-fallback.webp` | Мгновенный постер до старта WebGL и фолбэк без WebGL / при `saveData` / без JS | 66 КБ (1600×900) |

## Быстрая вставка

### 1. Фон секции / блока (текст слева, свет справа)

```html
<!-- В <head> после site.css -->
<link rel="stylesheet" href="assets/css/depth-bg.css">

<!-- Блок -->
<section class="depth-bg depth-bg--seamless" data-depth-bg data-focus="right" data-theme="optics">
    <div class="container">
        <h2>Заголовок блока</h2>
        <p>Текст блока остаётся читаемым благодаря автоматической затемняющей вуали.</p>
        <a class="btn" href="#order">Заказать</a>
    </div>
</section>

<!-- Перед </body> -->
<script src="assets/js/depth-bg.js" defer></script>
```

Для страниц в подпапке (`blog/…`) используйте `../assets/css/depth-bg.css` и `../assets/js/depth-bg.js`. Путь к WebP-постеру прописан внутри CSS относительно самого CSS-файла, поэтому менять его не нужно.

### 2. Фон карточки категории

```html
<a class="depth-bg depth-bg--card"
   href="dlya-vozhdeniya.html"
   data-depth-bg
   data-theme="ice"
   data-focus="right"
   data-intensity="0.8"
   data-seed="42"
   style="padding:26px; text-decoration:none; color:inherit;">
    <span class="depth-cat-tag">За рулём</span>
    <h3 style="color:#fff; margin:16px 0 10px;">Очки для вождения</h3>
    <p style="color:#c6cede; margin:0;">Короткое описание категории.</p>
</a>
```

> Задавайте соседним карточкам разные `data-seed` — тогда расположение нитей и боке у них будет разным.

### 3. Существующие блоки W OPTICS

Классы `.review-card`, `.poleznoe-card`, `.price-cta` и `.offer` уже учтены в `depth-bg.css` — достаточно добавить `depth-bg` и `data-depth-bg`:

```html
<div class="price-cta depth-bg" data-depth-bg data-focus="center" data-intensity="0.65">
    …
</div>
```

## Атрибуты `data-*`

| Атрибут | Значения | По умолчанию | Описание |
|---|---|---|---|
| `data-depth-bg` | — | — | Автоматическая инициализация (в том числе для узлов, добавленных в DOM позже) |
| `data-focus` | `right` · `center` · `left` | `right` | Сторона световой завесы и слияния потока. Вуаль затемняет противоположную сторону |
| `data-theme` | `optics` · `ice` · `violet` | `optics` | `optics` — фирменный циан + тёплое золото; `ice` — холодный сине-циановый; `violet` — циан + фиолетовый |
| `data-intensity` | `0.15–1.6` | `1.0` секция / `0.72` карточка | Яркость частиц и свечения |
| `data-parallax` | `0–2` | `1` | Амплитуда реакции камеры на курсор и скролл; `0` отключает параллакс |
| `data-seed` | целое число | `7` | Детерминированный генератор узора |
| `data-quality` | `auto` · `low` · `high` | `auto` | Плотность частиц и предел DPR |
| `data-fps` | `60` · `30` | `60` | Ограничение частоты кадров |
| `data-static` | — | выкл. | Принудительный статичный WebP-постер (0 нагрузки на GPU) |
| `data-force="live"` | — | выкл. | Разрешить WebGL даже при `saveData` / 2G (для тестов) |

## Модификаторы CSS и переменные

- `.depth-bg--seamless` — плавный переход верхней и нижней кромки секции в `--depth-edge` (`#08090d`).
- `.depth-bg--card` — скругление, тонкая рамка, нижняя вуаль и подсветка при наведении.
- `.depth-bg--light-veil` — более прозрачная вуаль (для блоков с 1–2 строками крупного текста).
- CSS-переменные на блоке:
  - `--depth-radius` — скругление;
  - `--depth-edge` — цвет страницы для бесшовного перехода;
  - `--depth-veil-main`, `--depth-veil-mid`, `--depth-veil-far` — плотность затемнения под текст.

Пример:

```html
<div class="depth-bg" data-depth-bg style="--depth-radius:20px; --depth-veil-main:rgba(5,8,12,.92);">
```

## JS API (`window.DepthBg`)

```js
DepthBg.init(root);                 // найти и инициализировать [data-depth-bg] внутри root
DepthBg.create(element, options);   // создать или обновить экземпляр
DepthBg.setOptions('#promo', { theme: 'violet', intensity: 0.9, focus: 'left' });
DepthBg.pause(element);             // остановить анимацию (последний кадр остаётся)
DepthBg.resume(element);            // продолжить
DepthBg.destroy(element);           // освободить WebGL-контекст и слушатели
```

## Производительность и доступность

1. **Без внешних запросов** — Three.js для этого компонента не нужен; нет зависимости от CDN.
2. **Ленивый старт** — WebGL-контекст создаётся только когда блок приближается к viewport (`rootMargin: 240px`), одновременно поддерживается не более 8 живых контекстов.
3. **Пауза вне экрана** — `IntersectionObserver` останавливает отрисовку скрытых блоков; `visibilitychange` ставит общий `requestAnimationFrame` на паузу в фоновой вкладке.
4. **Адаптивное разрешение** — DPR ограничен (1.5 на узких экранах, 1.75 на десктопе), общий буфер — до 2.4 Мп. Если среднее время кадра выше ~29 мс, масштаб рендера плавно снижается (`1.0 → 0.8 → 0.62`).
5. **`prefers-reduced-motion: reduce`** — рендерится один статичный WebGL-кадр без цикла анимации и без слушателей курсора; при переключении системной настройки поведение меняется на лету.
6. **Экономия трафика / старые устройства / без JS** — остаётся WebP-постер с той же композицией и CSS-вуалью; для тем `ice` и `violet` постер перекрашивается через `filter: hue-rotate`.
7. **Потеря контекста GPU** — при `webglcontextlost` блок автоматически возвращается на постер и восстанавливает WebGL при `webglcontextrestored`.
8. **Читаемость** — фон и вуаль лежат на `z-index: -3 / -2 / -1` внутри `isolation: isolate`, не перехватывают события (`pointer-events: none`) и не меняют `position` дочерних элементов блока.

## Перенос на другой сайт (Tilda, WordPress, Bitrix, Webflow, любой HTML)

Готовые автономные сборки без привязки к файлам и шрифтам W OPTICS лежат в `docs/embed/` и собираются конструктором на демо-странице **`docs/depth-background.html#export`** (выбор макета, темы и цвета фона сайта + кнопки «Скопировать весь код» и «Скачать .html»):

| Файл | Что внутри | Когда использовать |
|---|---|---|
| `docs/embed/depth-bg-snippet.html` | `<style>` + разметка блока + `<script>` + WebP-постер в base64 (~93 КБ, **0 внешних запросов**) | Вставить целиком в HTML-блок CMS (Tilda **Т123**, WordPress «HTML-код», Bitrix «HTML-код», Webflow «Embed») |
| `docs/embed/depth-bg-standalone.js` | Движок + автоматическая вставка `<style>` + WebP-постер в base64 (~92 КБ) | Загрузить один `.js` на свой хостинг и подключать `<script src="/js/depth-bg-standalone.js" defer></script>` на любых страницах |

Пересборка после правок шейдеров или стилей:
```bash
node scripts/build-depth-embed.mjs [путь-к-компактному-постеру.webp]
```

### Вставка на другом сайте через `depth-bg-standalone.js`

```html
<div class="depth-bg depth-bg--seamless"
     data-depth-bg
     data-focus="right"
     data-theme="optics"
     data-intensity="1"
     data-edge="#0f172a"
     style="--depth-min-h: 460px;">
    <div class="depth-bg__content">
        <h2 class="depth-bg-ui-title">Ваш заголовок</h2>
        <p class="depth-bg-ui-text">Ваш текст поверх объёмного фона.</p>
        <a class="depth-bg-ui-btn" href="#order">Кнопка</a>
    </div>
</div>
<script src="/js/depth-bg-standalone.js" defer></script>
```

- `data-edge="#0f172a"` — замените на HEX цвета фона вашего сайта, чтобы края секции растворялись без видимой границы.
- `--depth-min-h` — минимальная высота блока; скругление — `--depth-radius: 16px`.
- Несколько копий полного сниппета на одной странице безопасны: повторный скрипт видит `DepthBg.standalone`, удаляет дубли `<style id="depth-bg-style">` и только инициализирует новые блоки без второго цикла анимации.

### Фон за существующим Zero Block в Tilda

1. Загрузите `depth-bg-standalone.js` в «Файлы» сайта или вставьте полный сниппет в Т123 (разметку `<div class="depth-bg">…</div>` можно удалить).
2. В настройках Zero Block сделайте фон прозрачным, узнайте ID блока вида `rec123456789` и добавьте в Т123 внизу страницы:

```html
<script>
window.addEventListener('load', function () {
    var atom = document.querySelector('#rec123456789 .tn-atom');
    if (atom && window.DepthBg) {
        atom.style.background = 'transparent';
        window.DepthBg.create(atom, { focus: 'right', theme: 'optics', intensity: 0.85, edge: '#08090d' });
    }
});
</script>
```

Слои фона лежат на отрицательных `z-index` внутри `isolation: isolate`, поэтому все элементы Zero Block останутся поверх свечения и продолжат работать.

## Где уже подключено

- `index.html` — карточки категорий в блоке «Кому подойдут очки W OPTICS» (`#audience`) и финальный CTA-блок `#order`.
- `klipony.html`, `dlya-vozhdeniya.html` — блок `.price-cta` на страницах категорий.
- `docs/depth-background.html` — интерактивная песочница (помечена `noindex, nofollow`).
