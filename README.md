# W OPTICS — Солнцезащитные очки для зрения 2 в 1

Одностраничный лендинг для предзаказа солнцезащитных очков с магнитной насадкой и антибликовым покрытием.

## Стек
- HTML5, CSS3, Vanilla JS (без сборщика)
- Объёмный WebGL-фон для блоков и карточек категорий (`depth-bg`): чистый WebGL1 без внешних библиотек, глубина резкости (bokeh), световые нити, bloom и параллакс — см. [`docs/DEPTH-BACKGROUND.md`](docs/DEPTH-BACKGROUND.md) и демо [`docs/depth-background.html`](docs/depth-background.html)
- IntersectionObserver для появления элементов при скролле и паузы фона вне экрана
- Адаптивная вёрстка (мобильные/десктоп)
- Поддержка `prefers-reduced-motion` и статичного WebP-фолбэка при `saveData` / без WebGL

## Структура
```
w-optics-site/
├── index.html                  # лендинг (категории #audience и CTA #order с объёмным фоном)
├── klipony.html                # категория: магнитные клипоны
├── dlya-vozhdeniya.html        # категория: очки для вождения
├── assets/
│   ├── css/
│   │   ├── site.css
│   │   └── depth-bg.css        # слои объёмного фона и вуаль под текст
│   ├── js/
│   │   ├── site.js
│   │   └── depth-bg.js         # самодостаточный WebGL-движок фона
│   ├── fonts/
│   └── images/
│       ├── depth-bg-fallback.webp  # статичный постер эффекта (1600×900)
│       └── …                   # фото и баннеры товара
└── docs/
    ├── DEPTH-BACKGROUND.md     # руководство по вставке и API
    └── depth-background.html   # интерактивная песочница эффекта
```

## Деплой
Сайт совместим со статическим хостингом (GitHub Pages, Netlify, Vercel).
Все ссылки используют относительные пути (`assets/images/...`),
поэтому корректно работает как из корня домена, так и из подпапки (например, `/<repo>/`).

## Локальный запуск
Открыть `index.html` в браузере или поднять любой статический сервер:
```bash
cd w-optics-site
python -m http.server 8000
# http://localhost:8000
```
