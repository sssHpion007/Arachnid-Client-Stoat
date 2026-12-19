// Улучшения официального избранного GIF Stoat: часть встроенного плагина
// «Quality of Life» (выполняется вместе с emoji.js).
//
// * Сам список, ссылки, подписи и порядок принадлежат аккаунтному
//   `favourites.gifs` Stoat. Плагин сохраняет их через тот же API
//   `/sync/settings` и не создаёт второй локальный список.
// * В окне GIF используется штатная плитка Stoat «Избранное», если она есть;
//   иначе добавляется плитка для пустого списка. Она открывает расширенный
//   поиск, добавление по ссылке и сетку в две колонки с перетаскиванием.
// * Добавить и убрать можно из меню правой кнопки у GIF в чате и у плитки
//   Gifbox; в избранном есть «Отправить», «Переместить вверх», «Изменить
//   описание» и «Копировать ссылку». Описание синхронизируется в `name`.
// * GIF играют только под указателем, пока показывается статичный кадр.
//   Файл или страница по ссылке разбирается клиентом для ручного добавления.
// * Отправка идёт в открытый канал через API Stoat; окно, открытое по
//   сообщению, отвечает на него. Настройки `favorite_gifs` и
//   `gifs_open_favorites` действуют сразу.
//
// Работает только в desktop-клиенте: bridge.js создаёт
// window.__arachnidDesktop и объект `plugin` для встроенного плагина.
(() => {
  "use strict";

  const desktop = window.__arachnidDesktop;
  const internals = window.__TAURI_INTERNALS__;
  if (!desktop || !internals) return;

  const invoke = (command, args) => internals.invoke(command, args);

  // ─────────────────────────────── данные ───────────────────────────────
  const SEARCH_PLACEHOLDER = "Search for GIFs...";
  /** Сервер Gifbox for-web (Instance.ts), если запросов к нему ещё не было */
  const GIFBOX_URL = "https://api.gifbox.me";
  /** Ширина статичного кадра плитки */
  const PREVIEW_WIDTH = 240;
  /** Плитка не ниже и не выше стольких ширин колонки */
  const TILE_MIN_RATIO = 0.3;
  const TILE_MAX_RATIO = 2.5;
  /** Запас над и под видимой частью сетки, px */
  const OVERSCAN = 400;
  /** Сдвиг указателя, после которого нажатие становится перетаскиванием */
  const DRAG_THRESHOLD = 6;
  /** Полоса у края сетки, где перетаскивание прокручивает её */
  const SCROLL_EDGE = 40;
  /** Окно, открытое щелчком по сообщению за столько мс, отвечает на него */
  const REPLY_WINDOW = 3000;
  const ULID = /^[0-9A-HJKMNP-TV-Z]{26}$/;
  const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  /** Значки пунктов меню for-web (outlined, 24×24) */
  const STAR_PATH =
    "m22 9.24-7.19-.62L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21 12 17.27 18.18 21l-1.63-7.03L22 9.24zM12 15.4l-3.76 2.27 1-4.28-3.32-2.88 4.38-.38L12 6.1l1.71 4.04 4.38.38-3.32 2.88 1 4.28L12 15.4z";
  const STAR_FILLED_PATH = "M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21 12 17.27z";

  // Как и остальные добавления клиента — на языке интерфейса Stoat (i18n.js)
  const i18n = window.__arachnidI18n;
  const text = i18n.text("gifs");

  /** Ошибка команды — по её коду на языке интерфейса (i18n.js) */
  const errorText = (error) => i18n.errorText(error);

  // ─────────────────────────────── элементы ───────────────────────────────
  function h(tag, props, ...children) {
    const element = document.createElement(tag);
    for (const [key, value] of Object.entries(props ?? {})) {
      if (value === undefined || value === null || value === false) continue;
      if (key === "class") element.className = value;
      else if (key.startsWith("on") && typeof value === "function") {
        element.addEventListener(key.slice(2).toLowerCase(), value);
      } else element.setAttribute(key, value === true ? "" : String(value));
    }
    element.append(...children.filter((child) => child !== null && child !== undefined));
    return element;
  }

  const icon = (name) => h("span", { class: "material-symbols-outlined", "aria-hidden": "true" }, name);

  function iconButton(name, label, onClick) {
    return h("button", { type: "button", class: "arachnid-gifs-icon-button", title: label, "aria-label": label, onClick }, icon(name));
  }

  /**
   * Поле ввода for-web (mdui-text-field, TextField.tsx); где mdui нет —
   * обычное поле с тем же поведением (`value`, событие input).
   */
  function textField({ label, placeholder, helper, maxlength, clearable }) {
    if (customElements.get("mdui-text-field")) {
      return h("mdui-text-field", {
        variant: "outlined",
        label,
        placeholder,
        helper,
        maxlength,
        clearable,
        class: "arachnid-gifs-field",
      });
    }
    return h("input", { type: "text", placeholder: placeholder ?? label, "aria-label": label ?? placeholder, maxlength, class: "arachnid-gifs-field arachnid-gifs-plain-field" });
  }

  /** Не дать for-web закрыть окно GIF или меню: оно закрывается по нажатию вне себя */
  function keepFloating(element) {
    for (const type of ["mousedown", "pointerdown"]) {
      element.addEventListener(type, (event) => event.stopPropagation());
    }
  }

  // Цвета и размеры — переменные Material 3 for-web, подходят к любой теме.
  // Плитки повторяют tileInteractive из GifPicker.tsx, меню — ContextMenu.tsx,
  // окно — Dialog.tsx.
  const STYLE = `
[data-arachnid-gifs-hidden] { display: none !important; }
/* The marker identifies Stoat's native GIF star, not unrelated star buttons. */
html[data-arachnid-gif-star-position="top-left"] [data-arachnid-gif-star],
html[data-arachnid-gif-star-position="top-right"] [data-arachnid-gif-star],
html[data-arachnid-gif-star-position="bottom-left"] [data-arachnid-gif-star],
html[data-arachnid-gif-star-position="bottom-right"] [data-arachnid-gif-star] {
  inset: auto !important;
}
html[data-arachnid-gif-star-position="top-left"] [data-arachnid-gif-star],
html[data-arachnid-gif-star-position="top-right"] [data-arachnid-gif-star] { top: var(--arachnid-gif-star-top, 0px) !important; }
html[data-arachnid-gif-star-position="bottom-left"] [data-arachnid-gif-star],
html[data-arachnid-gif-star-position="bottom-right"] [data-arachnid-gif-star] { bottom: var(--arachnid-gif-star-bottom, 0px) !important; }
html[data-arachnid-gif-star-position="top-left"] [data-arachnid-gif-star],
html[data-arachnid-gif-star-position="bottom-left"] [data-arachnid-gif-star] { left: var(--arachnid-gif-star-left, 0px) !important; }
html[data-arachnid-gif-star-position="top-right"] [data-arachnid-gif-star],
html[data-arachnid-gif-star-position="bottom-right"] [data-arachnid-gif-star] { right: var(--arachnid-gif-star-right, 0px) !important; }
html[data-arachnid-gif-star-position="hidden"] [data-arachnid-gif-star] { display: none !important; }
.arachnid-gifs-tile,
.arachnid-gifs-category {
  position: relative;
  box-sizing: border-box;
  border-radius: var(--borderRadius-md);
  overflow: hidden;
  cursor: pointer;
  background-color: var(--md-sys-color-surface-container-highest);
  transition: translate 200ms cubic-bezier(0.2, 0, 0, 1), scale 200ms cubic-bezier(0.2, 0, 0, 1);
}
.arachnid-gifs-tile::after,
.arachnid-gifs-category::after {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-color: transparent;
  transition: background-color 150ms cubic-bezier(0.2, 0, 0, 1);
}
.arachnid-gifs-tile:hover::after,
.arachnid-gifs-category:hover::after {
  background-color: color-mix(in srgb, 8% var(--md-sys-color-on-surface), transparent);
}
.arachnid-gifs-tile:active::after,
.arachnid-gifs-category:active::after {
  background-color: color-mix(in srgb, 12% var(--md-sys-color-on-surface), transparent);
}
.arachnid-gifs-tile:active,
.arachnid-gifs-category:active { scale: 0.97; }
.arachnid-gifs-tile:focus-visible,
.arachnid-gifs-category:focus-visible {
  outline: 2px solid var(--md-sys-color-primary);
  outline-offset: 2px;
}
.arachnid-gifs-tile > .arachnid-gifs-tile-star {
  display: none;
  position: absolute;
  z-index: 1;
  margin: var(--gap-lg, 16px);
  padding: var(--gap-sm, 4px);
  border: 0;
  border-radius: var(--borderRadius-sm, 4px);
  background: var(--md-sys-color-surface-container-high, Canvas);
  color: var(--md-sys-color-on-surface, CanvasText);
  cursor: pointer;
}
.arachnid-gifs-tile:is(:hover, :focus-within) > .arachnid-gifs-tile-star { display: flex; }
.arachnid-gifs-tile-star > span { font-variation-settings: "FILL" 1, "wght" 400, "GRAD" 0; }
.arachnid-gifs-grid > .arachnid-gifs-tile {
  position: absolute;
  left: 0;
  top: 0;
}
.arachnid-gifs-tile[data-dragging] {
  z-index: 2;
  cursor: grabbing;
  transition: scale 200ms cubic-bezier(0.2, 0, 0, 1);
  scale: 1.04;
  box-shadow: var(--md-sys-elevation-3, 0 4px 12px rgba(0, 0, 0, 0.4));
}
.arachnid-gifs-tile > img,
.arachnid-gifs-tile > video,
.arachnid-gifs-tile > canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  pointer-events: none;
}
.arachnid-gifs-tile > .arachnid-gifs-live { opacity: 0; }
.arachnid-gifs-tile > .arachnid-gifs-live[data-ready] { opacity: 1; }
.arachnid-gifs-tile > .material-symbols-outlined {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 28px;
  color: var(--md-sys-color-on-surface-variant);
  pointer-events: none;
}
.arachnid-gifs-category {
  width: 100%;
  aspect-ratio: 16 / 10;
  background-size: cover;
  background-position: center;
  display: flex;
  align-items: end;
  justify-content: start;
  padding: var(--gap-md);
  box-shadow: inset 0 -56px 48px -16px rgba(0, 0, 0, 0.7);
  background-image: linear-gradient(135deg, var(--md-sys-color-secondary), var(--md-sys-color-tertiary));
}
.arachnid-gifs-category > span {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: var(--gap-xs, 4px);
  color: white;
  font-size: 0.875rem;
  line-height: 1.25rem;
  letter-spacing: 0.00625rem;
  font-weight: 550;
}
.arachnid-gifs-category > span > .material-symbols-outlined {
  font-size: 18px;
  font-variation-settings: "FILL" 1;
}
.arachnid-gifs-view {
  flex-grow: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: var(--gap-md);
}
.arachnid-gifs-view[hidden] { display: none; }
.arachnid-gifs-bar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: var(--gap-sm);
  padding-inline: var(--gap-md);
}
.arachnid-gifs-bar > .arachnid-gifs-field { flex-grow: 1; min-width: 0; cursor: text; }
.arachnid-gifs-plain-field {
  box-sizing: border-box;
  height: 56px;
  padding: 0 16px;
  border: 1px solid var(--md-sys-color-outline);
  border-radius: var(--borderRadius-xs, 4px);
  background: none;
  color: var(--md-sys-color-on-surface);
  font: inherit;
}
.arachnid-gifs-icon-button {
  flex-shrink: 0;
  width: 40px;
  height: 40px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: none;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--md-sys-color-on-surface-variant);
  transition: background-color 150ms cubic-bezier(0.2, 0, 0, 1);
}
.arachnid-gifs-icon-button:hover {
  background: color-mix(in srgb, 8% var(--md-sys-color-on-surface-variant), transparent);
}
.arachnid-gifs-icon-button:active {
  background: color-mix(in srgb, 12% var(--md-sys-color-on-surface-variant), transparent);
}
.arachnid-gifs-icon-button > span { font-size: 24px; }
.arachnid-gifs-scroller {
  position: relative;
  flex-grow: 1;
  min-height: 0;
  overflow-y: auto;
  padding-inline: var(--gap-md);
  scrollbar-width: none;
  display: flex;
  flex-direction: column;
}
.arachnid-gifs-scroller::-webkit-scrollbar { display: none; }
.arachnid-gifs-grid {
  position: relative;
  flex-shrink: 0;
  gap: var(--gap-sm);
  margin-block: var(--gap-sm);
}
.arachnid-gifs-empty {
  flex-grow: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--gap-md);
  padding: var(--gap-lg);
  text-align: center;
  color: var(--md-sys-color-on-surface-variant);
}
.arachnid-gifs-empty[hidden] { display: none; }
.arachnid-gifs-title {
  font-size: 0.875rem;
  line-height: 1.25rem;
  letter-spacing: 0.00625rem;
  font-weight: 550;
  color: var(--md-sys-color-on-surface);
}
.arachnid-gifs-body {
  font-size: 0.75rem;
  line-height: 1rem;
  letter-spacing: 0.025rem;
  color: var(--md-sys-color-on-surface-variant);
}
.arachnid-gifs-menu {
  position: fixed;
  z-index: 1001;
  min-width: 200px;
  display: flex;
  flex-direction: column;
  padding: var(--gap-md) 0;
  overflow: hidden;
  border-radius: var(--borderRadius-xs);
  background: var(--md-sys-color-surface-container);
  color: var(--md-sys-color-on-surface);
  fill: var(--md-sys-color-on-surface);
  box-shadow: var(--md-sys-elevation-2);
  user-select: none;
  font-size: 0.875rem;
  line-height: 1.25rem;
}
.arachnid-gifs-menu-item {
  display: flex;
  gap: var(--gap-md);
  align-items: center;
  padding: var(--gap-md) var(--gap-lg);
  cursor: pointer;
}
.arachnid-gifs-menu-item:hover {
  background: color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent);
}
.arachnid-gifs-menu-item:active {
  background: color-mix(in srgb, var(--md-sys-color-on-surface) 12%, transparent);
}
.arachnid-gifs-menu-item > .material-symbols-outlined { font-size: 16px; }
.arachnid-gifs-menu-item > span:not([aria-hidden="true"]) { flex-grow: 1; margin-top: 1px; }
.arachnid-gifs-menu-item[data-destructive] {
  color: var(--md-sys-color-error);
  fill: var(--md-sys-color-error);
}
.arachnid-gifs-menu-divider {
  height: 1px;
  margin: var(--gap-sm) 0;
  background: var(--md-sys-color-outline-variant);
}
.arachnid-gifs-scrim {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: grid;
  place-items: center;
  padding: 30px;
  background: rgba(from var(--md-sys-color-scrim, #000) r g b / 0.32);
  user-select: none;
}
.arachnid-gifs-dialog {
  box-sizing: border-box;
  width: min(440px, 100%);
  max-height: 100%;
  overflow-y: auto;
  padding: 24px;
  border-radius: 28px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  color: var(--md-sys-color-on-surface);
  background: var(--md-sys-color-surface-container-high);
}
.arachnid-gifs-dialog-title {
  font-size: 1.5rem;
  line-height: 2rem;
  font-weight: 400;
}
.arachnid-gifs-dialog-preview {
  height: 180px;
  border-radius: var(--borderRadius-md);
  background: var(--md-sys-color-surface-container-highest);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  color: var(--md-sys-color-on-surface-variant);
  font-size: 0.875rem;
  text-align: center;
  padding: 0 var(--gap-md);
}
.arachnid-gifs-dialog-preview > img,
.arachnid-gifs-dialog-preview > video {
  max-width: 100%;
  max-height: 100%;
  display: block;
}
.arachnid-gifs-dialog-preview[data-error] { color: var(--md-sys-color-error); }
.arachnid-gifs-dialog-actions {
  display: flex;
  justify-content: end;
  gap: 8px;
  margin-top: 8px;
}
.arachnid-gifs-text-button {
  height: 40px;
  padding: 0 16px;
  border: none;
  border-radius: 20px;
  background: none;
  color: var(--md-sys-color-primary);
  font: inherit;
  font-size: 0.875rem;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 150ms cubic-bezier(0.2, 0, 0, 1);
}
.arachnid-gifs-text-button:hover {
  background: color-mix(in srgb, 8% var(--md-sys-color-primary), transparent);
}
.arachnid-gifs-text-button:disabled {
  color: color-mix(in srgb, 38% var(--md-sys-color-on-surface), transparent);
  background: none;
  cursor: default;
}
.arachnid-gifs-snackbar {
  position: fixed;
  left: 50%;
  bottom: 24px;
  z-index: 1002;
  translate: -50% 0;
  max-width: min(560px, calc(100% - 48px));
  padding: 14px 16px;
  border-radius: var(--borderRadius-xs, 4px);
  background: var(--md-sys-color-inverse-surface);
  color: var(--md-sys-color-inverse-on-surface);
  box-shadow: var(--md-sys-elevation-3, 0 4px 12px rgba(0, 0, 0, 0.4));
  font-size: 0.875rem;
  line-height: 1.25rem;
  pointer-events: none;
}
`;

  function ensureStyle() {
    if (document.getElementById("arachnid-gifs-style")) return;
    const style = h("style", { id: "arachnid-gifs-style" });
    style.textContent = STYLE;
    (document.head ?? document.documentElement).append(style);
  }

  // ─────────────────────────────── снэкбар ───────────────────────────────
  let snackbar = null;
  let snackbarTimer = 0;
  function toast(message) {
    snackbar?.remove();
    clearTimeout(snackbarTimer);
    snackbar = h("div", { class: "arachnid-gifs-snackbar", role: "status" }, message);
    document.body.append(snackbar);
    snackbarTimer = setTimeout(() => {
      snackbar?.remove();
      snackbar = null;
    }, 4000);
  }
  const failure = (error) => toast(`${text.failed}: ${errorText(error)}`);

  // ─────────────────────────────── избранное ───────────────────────────────
  // Stoat хранит избранное в синхронизируемом аккаунтном разделе `favourites`.
  // Эта копия нужна только на время работы окна; второй список на диске не ведём.
  const emptySettings = () => ({ gifs: [], emojis: { favourites: [], usageMap: {} } });
  const store = {
    data: emptySettings(),
    timestamp: 0,
    account: null,
    list: [],
    loading: null,
    version: 0,
    loaded: false,
  };
  const listeners = new Set();
  const emojiFavoriteListeners = new Set();
  const favoriteIds = new Map();
  const dimensions = new Map();
  let nextFallbackId = 0;
  let mutations = Promise.resolve();
  let syncObserver = null;
  let syncRefreshTimer = 0;

  function changed() {
    for (const listener of listeners) {
      try {
        listener();
      } catch (error) {
        console.error("[favorite gifs]", error);
      }
    }
  }

  function emojiFavoritesChanged() {
    for (const listener of emojiFavoriteListeners) {
      try {
        listener();
      } catch (error) {
        console.error("[favorite gifs] emoji state", error);
      }
    }
  }

  function accountKey() {
    try {
      const session = JSON.parse(localStorage.getItem("auth") ?? "null")?.session;
      if (typeof session?.token !== "string" || !session.token) return null;
      return session.userId || session.user_id || session.token;
    } catch {
      return null;
    }
  }

  function ensureAccount() {
    const account = accountKey();
    if (store.account === account) return account;
    store.account = account;
    store.data = emptySettings();
    store.timestamp = 0;
    store.list = [];
    store.loading = null;
    store.loaded = false;
    store.version++;
    changed();
    emojiFavoritesChanged();
    return account;
  }

  function favoriteId(url) {
    let id = favoriteIds.get(url);
    if (id) return id;
    const random = new Uint32Array(4);
    if (globalThis.crypto?.getRandomValues) crypto.getRandomValues(random);
    else random[0] = ++nextFallbackId;
    id = Array.from(random, (part) => part.toString(16).padStart(8, "0")).join("");
    favoriteIds.set(url, id);
    return id;
  }

  function normalizeSettings(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(text.invalidSync);
    const data = value;
    if (data.gifs === undefined) data.gifs = [];
    else if (!Array.isArray(data.gifs)) throw new Error(text.invalidSync);
    if (data.emojis === undefined) data.emojis = emptySettings().emojis;
    else if (!data.emojis || typeof data.emojis !== "object" || Array.isArray(data.emojis)) {
      throw new Error(text.invalidSync);
    } else {
      if (data.emojis.favourites === undefined) data.emojis.favourites = [];
      else if (!Array.isArray(data.emojis.favourites)) throw new Error(text.invalidSync);
      if (data.emojis.usageMap === undefined) data.emojis.usageMap = {};
      else if (!data.emojis.usageMap || typeof data.emojis.usageMap !== "object" || Array.isArray(data.emojis.usageMap)) {
        throw new Error(text.invalidSync);
      }
    }
    return data;
  }

  function viewFavorite(item) {
    if (!item || typeof item.url !== "string" || !item.url || typeof item.preview !== "string" || !item.preview) return null;
    const size = dimensions.get(item.url);
    const added = Date.parse(item.favouritedAt ?? "");
    return {
      id: favoriteId(item.url),
      url: item.url,
      media: item.preview,
      kind: item.image === true ? "image" : "video",
      width: size?.width ?? 0,
      height: size?.height ?? 0,
      description: typeof item.name === "string" && item.name !== item.url ? item.name : "",
      query: "",
      added: Number.isFinite(added) ? added : 0,
      sent: 0,
      lastSent: 0,
      official: item,
    };
  }

  const findFavorite = (url) =>
    url ? (store.list.find((known) => known.url === url || known.media === url) ?? null) : null;

  function applySettings(value, timestamp, account) {
    if (account !== accountKey()) return;
    const data = normalizeSettings(value);
    store.data = data;
    store.timestamp = timestamp;
    store.account = account;
    store.list = data.gifs.map(viewFavorite).filter(Boolean);
    store.version++;
    store.loaded = true;
    changed();
    emojiFavoritesChanged();
  }

  async function readSettings() {
    const response = await request("POST", "/sync/settings/fetch", { keys: ["favourites"] });
    if (!response || typeof response !== "object" || Array.isArray(response)) throw new Error(text.invalidSync);
    if (!Object.prototype.hasOwnProperty.call(response, "favourites")) {
      return { value: emptySettings(), timestamp: 0 };
    }
    const row = response.favourites;
    if (!Array.isArray(row) || row.length < 2) throw new Error(text.invalidSync);
    const timestamp = Number(row[0]);
    if (!Number.isFinite(timestamp) || timestamp < 0) throw new Error(text.invalidSync);
    let value = row[1];
    try {
      if (typeof value === "string") value = JSON.parse(value);
    } catch {
      throw new Error(text.invalidSync);
    }
    return { value: normalizeSettings(value), timestamp };
  }

  function load() {
    ensureAccount();
    if (!sessionToken()) return Promise.resolve();
    if (store.loading) return store.loading;
    const account = accountKey();
    const version = store.version;
    let pending;
    pending = readSettings()
      .then((remote) => {
        // An account switch or a completed write makes this response stale.
        if (account === accountKey() && version === store.version) {
          applySettings(remote.value, remote.timestamp, account);
        }
      })
      .catch((error) => {
        console.warn("[favorite gifs] синхронизация избранного", error);
        throw error;
      })
      .finally(() => {
        if (store.loading === pending) store.loading = null;
      });
    store.loading = pending;
    return pending;
  }

  /**
   * Read the official emoji-favourites cache used by the GIF and emoji pickers.
   * `null` means the account state has not loaded (or there is no session).
   */
  function hasFavoriteEmoji(id) {
    if (typeof id !== "string" || !id) return null;
    ensureAccount();
    if (!sessionToken()) return null;
    if (!store.loaded) {
      void load().catch(() => {});
      return null;
    }
    return store.data.emojis.favourites.some((entry) => entry?.id === id);
  }

  function subscribeFavoriteEmoji(listener) {
    if (typeof listener !== "function") return () => {};
    emojiFavoriteListeners.add(listener);
    return () => emojiFavoriteListeners.delete(listener);
  }

  function cleanDescription(value) {
    return String(value ?? "")
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 500);
  }

  function updateSettings(change) {
    const operation = mutations.then(async () => {
      const account = ensureAccount();
      if (!sessionToken() || account !== accountKey()) throw new Error(text.signedOut);

      // The sync API replaces the whole `favourites` value (GIFs and emojis).
      // Re-read before each attempt and reapply only this operation if another
      // client wins the timestamp race; never retry by replaying a stale blob.
      for (let attempt = 0; attempt < 4; attempt++) {
        const remote = await readSettings();
        if (!sessionToken() || account !== accountKey()) throw new Error(text.signedOut);
        const data = normalizeSettings(JSON.parse(JSON.stringify(remote.value)));
        const result = change(data);
        if (JSON.stringify(data) === JSON.stringify(remote.value)) {
          applySettings(remote.value, remote.timestamp, account);
          return result;
        }

        const timestamp = Math.max(Date.now(), remote.timestamp) + 1;
        try {
          // Stoat expects timestamp in the query; the JSON body is a map whose
          // values are all strings. Putting timestamp in the body returns 422.
          const query = new URLSearchParams({ timestamp: String(timestamp) });
          await request("POST", `/sync/settings/set?${query}`, {
            favourites: JSON.stringify(data),
          });
        } catch (error) {
          const conflict = error?.status === 409 || error?.status === 412 || /conflict|stale|timestamp/i.test(error?.type ?? "");
          if (conflict && attempt < 3) continue;
          throw error;
        }
        if (!sessionToken() || account !== accountKey()) throw new Error(text.signedOut);

        const saved = await readSettings();
        if (saved.timestamp === timestamp && JSON.stringify(saved.value) === JSON.stringify(data)) {
          applySettings(saved.value, saved.timestamp, account);
          return result;
        }
      }
      throw new Error(text.syncConflict);
    });
    // A failed edit must not poison the queue for later user actions.
    mutations = operation.catch(() => {});
    return operation;
  }

  async function addFavorite(entry) {
    const url = String(entry.url ?? "").trim();
    const media = String(entry.media ?? "").trim();
    if (!url || !media || !/^https?:\/\//i.test(url) || !/^https?:\/\//i.test(media)) {
      throw new Error(text.badMedia);
    }
    const description = cleanDescription(entry.description);
    await updateSettings((data) => {
      const existing = data.gifs.find((item) => item?.url === url);
      const favorite = {
        ...(existing ?? {}),
        url,
        name: description || existing?.name || url,
        preview: media,
        favouritedAt: existing?.favouritedAt || new Date().toJSON(),
        image: entry.kind === "image",
      };
      data.gifs = [favorite, ...data.gifs.filter((item) => item?.url !== url)];
      return favorite;
    });
    return store.list.find((favorite) => favorite.url === url) ?? null;
  }

  async function removeFavorite(favorite) {
    await updateSettings((data) => {
      data.gifs = data.gifs.filter((item) => item?.url !== favorite.url);
    });
    favoriteIds.delete(favorite.url);
  }

  async function moveFavorite(favorite, index) {
    const before = store.list.slice();
    const rest = before.filter((known) => known.url !== favorite.url);
    rest.splice(Math.min(index, rest.length), 0, favorite);
    store.list = rest;
    changed();
    try {
      await updateSettings((data) => {
        const from = data.gifs.findIndex((item) => item?.url === favorite.url);
        if (from < 0) return;
        const [item] = data.gifs.splice(from, 1);
        data.gifs.splice(Math.min(index, data.gifs.length), 0, item);
      });
    } catch (error) {
      failure(error);
      await load().catch(() => {});
    }
  }

  async function describeFavorite(favorite, description) {
    const name = cleanDescription(description) || favorite.url;
    await updateSettings((data) => {
      const known = data.gifs.find((item) => item?.url === favorite.url);
      if (known) known.name = name;
    });
  }

  /**
   * Готовое маленькое превью сайта — первый кадр, по адресу файла:
   * у Tenor формат зашит в конец идентификатора (`…AAA` + два знака,
   * tinywebppreview — «A3»), у Giphy — имя файла (200w_s — шириной 200).
   */
  function sitePreview(media) {
    let url;
    try {
      url = new URL(media);
    } catch {
      return null;
    }
    if (/(^|\.)tenor\.com$/.test(url.hostname)) {
      const tenor = /^\/(?:m\/)?([A-Za-z0-9_-]{11})AAA[A-Za-z0-9]{2}\/[^/]+$/.exec(url.pathname);
      return tenor ? `https://media.tenor.com/${tenor[1]}AAAA3/tenor.webp` : null;
    }
    if (/(^|\.)giphy\.com$/.test(url.hostname)) {
      const giphy =
        /\/media\/(?:v1\.[^/]+\/)?([A-Za-z0-9]+)\/[^/]+$/.exec(url.pathname) ?? /^\/([A-Za-z0-9]+)\.(?:gif|webp|mp4)$/.exec(url.pathname);
      return giphy ? `https://media.giphy.com/media/${giphy[1]}/200w_s.gif` : null;
    }
    return null;
  }

  /** Превью Stoat (обычно видео или GIF) либо первый кадр прямой ссылки */
  const stillKey = (favorite) => sitePreview(favorite.media) ?? `frame:${favorite.media}`;

  /** Обложка первой плитки — только готовый статичный кадр сайта */
  const coverUrl = (favorite) => sitePreview(favorite.media);

  /** Слова поиска: всё, что не буквы и не цифры, разделяет слова */
  const words = (value) => value.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

  /** GIF подходят под запрос, если каждое слово входит в описание или ссылку */
  function matching(query) {
    const needles = words(query);
    if (needles.length === 0) return store.list;
    return store.list.filter((favorite) => {
      const haystack = `${favorite.description} ${decoded(favorite.url)}`.toLowerCase();
      return needles.every((needle) => haystack.includes(needle));
    });
  }

  /** Ссылка с раскрытыми %-последовательностями: слова в ней тоже ищутся */
  function decoded(url) {
    try {
      return decodeURIComponent(url);
    } catch {
      return url;
    }
  }

  function rememberDimensions(favorite, width, height) {
    if (!(width > 0 && height > 0)) return;
    const size = { width: Math.round(width), height: Math.round(height) };
    const current = dimensions.get(favorite.url);
    if (current?.width === size.width && current?.height === size.height) return;
    dimensions.set(favorite.url, size);
    for (const known of store.list) {
      if (known.url === favorite.url) Object.assign(known, size);
    }
    changed();
  }

  /** Превью, которые не удалось загрузить */
  const broken = new Set();

  function withTimeout(promise, ms) {
    return Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(text.badMedia)), ms))]);
  }

  /** Первый кадр файла: картинка (GIF, WebP, APNG…) или видео */
  async function firstFrame(blob, kind) {
    const asImage = async () => {
      const bitmap = await createImageBitmap(blob);
      return { source: bitmap, width: bitmap.width, height: bitmap.height, kind: "image", close: () => bitmap.close() };
    };
    const asVideo = async () => {
      const url = URL.createObjectURL(blob);
      const video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      video.preload = "auto";
      const close = () => {
        video.removeAttribute("src");
        video.load();
        URL.revokeObjectURL(url);
      };
      try {
        await withTimeout(
          new Promise((resolve, reject) => {
            video.addEventListener("loadeddata", resolve, { once: true });
            video.addEventListener("error", () => reject(new Error(text.badMedia)), { once: true });
            video.src = url;
          }),
          20000,
        );
      } catch (error) {
        close();
        throw error;
      }
      return { source: video, width: video.videoWidth, height: video.videoHeight, kind: "video", close };
    };
    const [first, second] = kind === "video" ? [asVideo, asImage] : [asImage, asVideo];
    try {
      return await first();
    } catch {
      try {
        return await second();
      } catch {
        throw new Error(text.badMedia);
      }
    }
  }

  /** Скачать медиа клиентом и показать его в окне добавления ссылки. */
  async function capture(media, kind) {
    const buffer = await invoke("favorite_gifs_download", { url: media });
    const blob = new Blob([buffer]);
    const frame = await firstFrame(blob, kind);
    try {
      if (!(frame.width > 0 && frame.height > 0)) throw new Error(text.badMedia);
      return { width: frame.width, height: frame.height, kind: frame.kind, blob };
    } finally {
      frame.close();
    }
  }

  function watchSyncSettings() {
    if (syncObserver || typeof PerformanceObserver !== "function") return;
    try {
      syncObserver = new PerformanceObserver((entries) => {
        for (const entry of entries.getEntries()) {
          if (entry.initiatorType !== "fetch") continue;
          try {
            if (!/\/sync\/settings\/set\/?$/.test(new URL(entry.name).pathname)) continue;
          } catch {
            continue;
          }
          clearTimeout(syncRefreshTimer);
          syncRefreshTimer = setTimeout(() => void load().catch(() => {}), 200);
          break;
        }
      });
      syncObserver.observe({ type: "resource" });
    } catch {
      syncObserver = null;
    }
  }

  // ─────────────────────────────── Stoat ───────────────────────────────
  /** Сессия for-web из копии `auth` в localStorage */
  function sessionToken() {
    try {
      const token = JSON.parse(localStorage.getItem("auth") ?? "null")?.session?.token;
      return typeof token === "string" && token ? token : null;
    } catch {
      return null;
    }
  }

  /**
   * Адрес API: у stoat.chat — api.stoat.chat (env.ts for-web), у своего
   * сервера — из /.well-known/stoat, как for-web узнаёт API инстанса.
   */
  let apiUrl = null;
  async function api() {
    if (apiUrl) return apiUrl;
    if (location.hostname === "stoat.chat") return (apiUrl = "https://api.stoat.chat");
    try {
      const response = await fetch(`${location.origin}/.well-known/stoat`);
      const value = response.ok ? (await response.json())?.api : null;
      if (typeof value === "string" && /^https?:\/\//.test(value)) return (apiUrl = value.replace(/\/+$/, ""));
    } catch {
      // не удалось — попробуется при следующей отправке
    }
    return `${location.origin}/api`;
  }

  /** Ключ повтора отправки — ULID, как у for-web */
  function ulid() {
    let time = Date.now();
    let head = "";
    for (let i = 0; i < 10; i++) {
      head = CROCKFORD[time % 32] + head;
      time = Math.floor(time / 32);
    }
    const random = crypto.getRandomValues(new Uint8Array(16));
    return head + Array.from(random, (byte) => CROCKFORD[byte % 32]).join("");
  }

  async function request(method, path, body) {
    const token = sessionToken();
    if (!token) throw new Error(text.signedOut);
    const headers = { "X-Session-Token": token };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (method === "POST") headers["Idempotency-Key"] = ulid();
    const response = await fetch(`${await api()}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      let type = "";
      try {
        type = (await response.json())?.type ?? "";
      } catch {
        // тело не JSON
      }
      const error = new Error(`HTTP ${response.status}${type ? ` ${type}` : ""}`);
      error.status = response.status;
      error.type = type;
      throw error;
    }
    return response.status === 204 ? null : response.json();
  }

  const currentChannel = () => /\/channel\/([0-9A-HJKMNP-TV-Z]{26})(?:\/|$)/.exec(location.pathname)?.[1] ?? null;

  /** Id сообщения, внутри которого элемент (MessageContainer: id = id сообщения) */
  function messageOf(element) {
    for (let node = element; node && node !== document.body; node = node.parentElement) {
      if (ULID.test(node.id)) return node.id;
    }
    return null;
  }

  /**
   * Откуда открыто окно: щелчок по панели сообщения или пункт «Добавить
   * реакцию» его меню — тогда GIF отвечает на это сообщение, как у for-web
   * (Message.tsx); кнопка поля ввода — просто в канал.
   */
  const lastPointer = { message: null, time: 0 };
  function rememberPointer(event) {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const floating = target.closest("#floating");
    if (floating) {
      // щелчок в меню for-web продолжает то, что начали на сообщении
      if (!target.closest(".arachnid-gifs-view")) lastPointer.time = Date.now();
      return;
    }
    lastPointer.message = messageOf(target);
    lastPointer.time = Date.now();
  }
  const replyTarget = () => (Date.now() - lastPointer.time < REPLY_WINDOW ? lastPointer.message : null);

  /** Окно выбора for-web закрывается нажатием вне себя (CompositionMediaPicker) */
  function closePicker() {
    document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  }

  async function sendFavorite(favorite, picker) {
    const channel = currentChannel();
    if (!channel) {
      toast(text.noChannel);
      return;
    }
    const body = { content: favorite.url };
    if (picker?.replyTo) body.replies = [{ id: picker.replyTo, mention: true }];
    try {
      await request("POST", `/channels/${channel}/messages`, body);
    } catch (error) {
      failure(error);
      return;
    }
    closePicker();
  }

  function copyLink(url) {
    navigator.clipboard.writeText(url).then(() => toast(text.copied), failure);
  }

  // ─────────────────────────────── меню ───────────────────────────────
  let menuState = null;
  const closeMenu = () => menuState?.close();

  /** Своё меню в стиле ContextMenu for-web у точки `x, y` */
  function showMenu(x, y, entries) {
    closeMenu();
    const menu = h("div", { class: "arachnid-gifs-menu", role: "menu" });
    for (const entry of entries) {
      if (entry === "divider") {
        menu.append(h("div", { class: "arachnid-gifs-menu-divider" }));
        continue;
      }
      const item = h(
        "a",
        { class: "arachnid-gifs-menu-item", role: "menuitem", "data-destructive": entry.destructive },
        icon(entry.icon),
        h("span", null, entry.label),
      );
      item.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        closeMenu();
        entry.action();
      });
      menu.append(item);
    }
    keepFloating(menu);
    menu.addEventListener("contextmenu", (event) => event.preventDefault());
    document.body.append(menu);

    // как floating-ui for-web: offset 5, flip и shift
    const { width, height } = menu.getBoundingClientRect();
    let left = x + 5;
    let top = y + 5;
    if (left + width > innerWidth - 8) left = Math.max(8, x - 5 - width);
    if (top + height > innerHeight - 8) top = Math.max(8, y - 5 - height);
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;

    const onPointer = (event) => {
      if (!menu.contains(event.target)) close();
    };
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close();
    };
    function close() {
      removeEventListener("pointerdown", onPointer, true);
      removeEventListener("keydown", onKey, true);
      removeEventListener("blur", close);
      removeEventListener("resize", close);
      menu.remove();
      if (menuState?.menu === menu) menuState = null;
    }
    addEventListener("pointerdown", onPointer, true);
    addEventListener("keydown", onKey, true);
    addEventListener("blur", close);
    addEventListener("resize", close);
    menuState = { menu, close };
    return menu;
  }

  /** Меню GIF из избранного */
  function favoriteMenu(event, favorite, picker) {
    event.preventDefault();
    event.stopPropagation();
    showMenu(event.clientX, event.clientY, [
      { icon: "send", label: text.send, action: () => void sendFavorite(favorite, picker) },
      {
        icon: "vertical_align_top",
        label: text.moveTop,
        action: () => void moveFavorite(favorite, 0),
      },
      {
        icon: "vertical_align_bottom",
        label: text.moveBottom,
        action: () => void moveFavorite(favorite, Infinity),
      },
      { icon: "edit", label: text.describe, action: () => openDescribeDialog(favorite) },
      { icon: "link", label: text.copyLink, action: () => copyLink(favorite.url) },
      "divider",
      {
        icon: "star",
        label: text.remove,
        destructive: true,
        action: () => removeFavorite(favorite).then(() => toast(text.removed), failure),
      },
    ]);
  }

  // ─────────────────────────────── окно «+» ───────────────────────────────
  /**
   * Окно в стиле Dialog for-web: ссылка (новая GIF) или только описание.
   * Ссылка проверяется сразу: клиент находит по ней файл, страница снимает
   * кадр и показывает саму GIF.
   */
  function openDialog({ favorite = null } = {}) {
    closeMenu();
    const adding = favorite === null;
    const linkField = adding ? textField({ label: text.link, placeholder: "https://", helper: text.linkHint }) : null;
    const descriptionField = textField({ label: text.description, helper: text.descriptionHint, maxlength: 500 });
    if (!adding) descriptionField.value = favorite.description;
    const preview = h("div", { class: "arachnid-gifs-dialog-preview" });
    const cancel = h("button", { type: "button", class: "arachnid-gifs-text-button" }, text.cancel);
    const confirm = h("button", { type: "button", class: "arachnid-gifs-text-button", disabled: adding }, adding ? text.confirm : text.save);
    const dialog = h(
      "div",
      { class: "arachnid-gifs-dialog", role: "dialog", "aria-modal": "true", "aria-label": adding ? text.dialogAdd : text.dialogDescribe },
      h("div", { class: "arachnid-gifs-dialog-title" }, adding ? text.dialogAdd : text.dialogDescribe),
      preview,
      linkField,
      descriptionField,
      h("div", { class: "arachnid-gifs-dialog-actions" }, cancel, confirm),
    );
    const scrim = h("div", { class: "arachnid-gifs-scrim" }, dialog);
    keepFloating(scrim);

    /** Найденное по ссылке: `{ url, media, kind, shot }` */
    let found = null;
    let objectUrl = null;
    let checkTimer = 0;
    let checking = 0;
    let saving = false;

    function showMedia(src, kind) {
      const media =
        kind === "video"
          ? h("video", { autoplay: true, loop: true, playsinline: true })
          : h("img", { alt: "", draggable: "false" });
      if (kind === "video") media.muted = true;
      media.src = src;
      preview.removeAttribute("data-error");
      preview.replaceChildren(media);
    }

    function showStatus(message, error = false) {
      preview.toggleAttribute("data-error", error);
      preview.replaceChildren(message);
    }

    function release() {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }

    async function check() {
      const url = (linkField.value ?? "").trim();
      const turn = ++checking;
      found = null;
      confirm.disabled = true;
      release();
      if (!url) {
        showStatus("");
        return;
      }
      showStatus(text.checking);
      try {
        const known = findFavorite(url);
        const resolved = await invoke("favorite_gifs_resolve", { url });
        if (turn !== checking) return;
        const shot = await capture(resolved.media, resolved.kind);
        if (turn !== checking) return;
        objectUrl = URL.createObjectURL(shot.blob);
        showMedia(objectUrl, shot.kind);
        found = { url, media: resolved.media, kind: shot.kind, shot };
        if (known && !descriptionField.value) descriptionField.value = known.description;
        confirm.disabled = false;
      } catch (error) {
        if (turn === checking) showStatus(errorText(error), true);
      }
    }

    function close() {
      clearTimeout(checkTimer);
      checking++;
      release();
      scrim.remove();
    }

    async function save() {
      if (saving || confirm.disabled) return;
      saving = true;
      confirm.disabled = true;
      try {
        if (adding) {
          const { url, media, kind, shot } = found;
          await addFavorite({
            url,
            media,
            kind,
            width: shot.width,
            height: shot.height,
            description: descriptionField.value ?? "",
            query: "",
          });
          toast(text.added);
        } else {
          await describeFavorite(favorite, descriptionField.value ?? "");
        }
        close();
      } catch (error) {
        saving = false;
        confirm.disabled = false;
        failure(error);
      }
    }

    linkField?.addEventListener("input", () => {
      clearTimeout(checkTimer);
      checkTimer = setTimeout(check, 500);
    });
    for (const field of [linkField, descriptionField]) {
      field?.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          void save();
        }
      });
    }
    cancel.addEventListener("click", close);
    confirm.addEventListener("click", () => void save());
    scrim.addEventListener("click", (event) => {
      if (event.target === scrim) close();
    });
    scrim.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close();
    });

    if (adding) showStatus(text.linkHint);
    else {
      const src = coverUrl(favorite);
      if (favorite.media) showMedia(favorite.media, favorite.kind);
      else if (src) showMedia(src, "image");
    }
    document.body.append(scrim);
    requestAnimationFrame(() => (linkField ?? descriptionField).focus());
    return { scrim, linkField, descriptionField, confirm, check };
  }

  const openAddDialog = () => openDialog();
  const openDescribeDialog = (favorite) => openDialog({ favorite });

  // ─────────────────────────────── плитки ───────────────────────────────
  /** Плитка GIF: превью, а под указателем — сама GIF по ссылке */
  function createTile(favorite) {
    const tile = h("div", {
      class: "arachnid-gifs-tile",
      role: "listitem",
      tabindex: "0",
      title: favorite.description || favorite.url,
      "data-id": favorite.id,
    });
    fillTile(tile, favorite);
    const star = h("button", {
      type: "button",
      class: "arachnid-gifs-tile-star",
      title: text.remove,
      "aria-label": text.remove,
      "data-arachnid-gif-star": true,
    }, icon("star"));
    // A star click must not start dragging or send the GIF from the tile.
    for (const type of ["pointerdown", "mousedown", "pointerup"]) {
      star.addEventListener(type, (event) => event.stopPropagation());
    }
    star.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") event.stopPropagation();
    });
    star.addEventListener("click", (event) => {
      event.stopPropagation();
      removeFavorite(tile.favorite).then(() => toast(text.removed), failure);
    });
    tile.append(star);
    tile.addEventListener("pointerenter", () => startLive(tile));
    tile.addEventListener("pointerleave", () => stopLive(tile));
    return tile;
  }

  function fillTile(tile, favorite) {
    tile.favorite = favorite;
    tile.title = favorite.description || favorite.url;
    const key = stillKey(favorite);
    const still = tile.querySelector(":scope > .arachnid-gifs-still");
    if (key && tile.stillKey === key) return;
    tile.stillKey = key;
    if (key) {
      tile.querySelector(":scope > .material-symbols-outlined")?.remove();
      const next = key.startsWith("frame:") ? frameStill(tile, favorite) : imageStill(tile, favorite, key);
      if (still) still.replaceWith(next);
      else tile.prepend(next);
    } else {
      still?.remove();
      placeholder(tile, broken.has(favorite.id) ? "broken_image" : "gif");
    }
  }

  /** Значок вместо превью */
  function placeholder(tile, name) {
    const shown = tile.querySelector(":scope > .material-symbols-outlined");
    if (shown) shown.textContent = name;
    else tile.prepend(icon(name));
  }

  /** Превью сайта не загрузилось — пробуем снять кадр с исходного файла. */
  function stillFailed(tile, favorite, still) {
    if (!still.isConnected) return;
    if (!still.matches("canvas")) return still.replaceWith(frameStill(tile, favorite));
    still.remove();
    broken.add(favorite.id);
    placeholder(tile, "broken_image");
  }

  function imageStill(tile, favorite, src) {
    const image = h("img", { class: "arachnid-gifs-still", alt: "", draggable: "false", decoding: "async", src });
    image.addEventListener("load", () => rememberDimensions(favorite, image.naturalWidth, image.naturalHeight), { once: true });
    image.addEventListener("error", () => stillFailed(tile, favorite, image), { once: true });
    return image;
  }

  /**
   * Первый кадр самого файла — на холсте: рисовать чужую картинку или видео
   * на холсте можно (нельзя только читать его пиксели). Файл загружается
   * обычным запросом страницы, видео сразу после кадра отпускается.
   */
  function frameStill(tile, favorite) {
    const canvas = h("canvas", { class: "arachnid-gifs-still" });
    const draw = (source, width, height) => {
      if (!(width > 0 && height > 0)) return stillFailed(tile, favorite, canvas);
      const side = Math.min(width, Math.round(PREVIEW_WIDTH * Math.min(2, devicePixelRatio || 1)));
      canvas.width = side;
      canvas.height = Math.max(1, Math.round((side * height) / width));
      canvas.getContext("2d").drawImage(source, 0, 0, canvas.width, canvas.height);
      rememberDimensions(favorite, width, height);
    };
    if (favorite.kind === "video") {
      const video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      video.preload = "auto";
      const release = () => {
        video.removeAttribute("src");
        video.load();
      };
      video.addEventListener(
        "loadeddata",
        () => {
          draw(video, video.videoWidth, video.videoHeight);
          release();
        },
        { once: true },
      );
      video.addEventListener("error", () => (release(), stillFailed(tile, favorite, canvas)), { once: true });
      video.src = favorite.media;
    } else {
      const image = new Image();
      image.decoding = "async";
      image.addEventListener("load", () => draw(image, image.naturalWidth, image.naturalHeight), { once: true });
      image.addEventListener("error", () => stillFailed(tile, favorite, canvas), { once: true });
      image.src = favorite.media;
    }
    return canvas;
  }

  function startLive(tile) {
    const favorite = tile.favorite;
    if (!favorite || tile.querySelector(":scope > .arachnid-gifs-live")) return;
    const video = favorite.kind === "video";
    const live = video
      ? h("video", { class: "arachnid-gifs-live", autoplay: true, loop: true, playsinline: true })
      : h("img", { class: "arachnid-gifs-live", alt: "", draggable: "false" });
    if (video) live.muted = true;
    live.addEventListener(video ? "playing" : "load", () => live.setAttribute("data-ready", ""), { once: true });
    live.src = favorite.media;
    tile.append(live);
  }

  function stopLive(tile) {
    const live = tile.querySelector(":scope > .arachnid-gifs-live");
    if (!live) return;
    if (live instanceof HTMLVideoElement) {
      live.pause();
      live.removeAttribute("src");
      live.load();
    }
    live.remove();
  }

  /** Высота плитки при ширине колонки `column` */
  function tileHeight(favorite, column) {
    const ratio = favorite.width > 0 ? favorite.height / favorite.width : 1;
    return Math.round(column * Math.min(TILE_MAX_RATIO, Math.max(TILE_MIN_RATIO, ratio)));
  }

  /**
   * Раскладка в две колонки: каждая GIF — в более короткую колонку, по
   * порядку (читается по строкам, а не по колонкам, как Masonry for-web).
   */
  function layout(list, width, gap) {
    const column = Math.max(1, (width - gap) / 2);
    const heights = [0, 0];
    const places = new Map();
    for (const favorite of list) {
      const index = heights[0] <= heights[1] ? 0 : 1;
      const height = tileHeight(favorite, column);
      places.set(favorite.id, { x: index * (column + gap), y: heights[index], width: column, height });
      heights[index] += height + gap;
    }
    return { places, height: Math.max(0, Math.max(...heights) - gap) };
  }

  // ─────────────────────────────── избранное в окне ───────────────────────────────
  /** Раздел «Избранное» вместо содержимого окна GIF for-web */
  function createView(picker) {
    const back = iconButton("arrow_back", text.back, () => picker.closeFavorites());
    const search = textField({ placeholder: text.search, clearable: true });
    const plus = iconButton("add", text.addByLink, () => openAddDialog());
    const grid = h("div", { class: "arachnid-gifs-grid", role: "list" });
    const emptyTitle = h("span", { class: "arachnid-gifs-title" });
    const emptyBody = h("span", { class: "arachnid-gifs-body" });
    const empty = h("div", { class: "arachnid-gifs-empty", hidden: true }, emptyTitle, emptyBody);
    const scroller = h("div", { class: "arachnid-gifs-scroller" }, grid, empty);
    const view = h(
      "div",
      { class: "arachnid-gifs-view", hidden: true },
      h("div", { class: "arachnid-gifs-bar" }, back, search, plus),
      scroller,
    );

    /** Плитки на экране: id → элемент */
    const tiles = new Map();
    let filter = "";
    let shown = [];
    let places = new Map();
    /** Перетаскивание: `{ favorite, tile, order, … }` */
    let drag = null;
    let pressed = null;

    function gap() {
      return parseFloat(getComputedStyle(grid).columnGap) || 8;
    }

    function render() {
      if (view.hidden) return;
      shown = drag ? drag.order : matching(filter);
      const nothing = shown.length === 0;
      empty.hidden = !nothing;
      grid.hidden = nothing;
      if (nothing) {
        emptyTitle.textContent = store.list.length === 0 ? text.emptyTitle : text.notFound;
        emptyBody.textContent = store.list.length === 0 ? text.emptyBody : "";
      }
      const result = layout(shown, grid.clientWidth || scroller.clientWidth, gap());
      places = result.places;
      grid.style.height = `${result.height}px`;
      draw();
    }

    /** Отрисовать плитки, которые видны (с запасом) */
    function draw() {
      const offset = grid.offsetTop;
      const top = scroller.scrollTop - OVERSCAN - offset;
      const bottom = scroller.scrollTop + scroller.clientHeight + OVERSCAN - offset;
      const wanted = new Set();
      for (const favorite of shown) {
        const place = places.get(favorite.id);
        const dragged = drag?.favorite.id === favorite.id;
        if (!dragged && (place.y + place.height < top || place.y > bottom)) continue;
        wanted.add(favorite.id);
        let tile = tiles.get(favorite.id);
        if (!tile) {
          tile = createTile(favorite);
          tiles.set(favorite.id, tile);
          grid.append(tile);
        } else if (tile.favorite !== favorite || tile.stillKey !== stillKey(favorite)) {
          fillTile(tile, favorite);
        }
        tile.style.width = `${place.width}px`;
        tile.style.height = `${place.height}px`;
        if (!dragged) tile.style.translate = `${place.x}px ${place.y}px`;
      }
      for (const [id, tile] of tiles) {
        if (wanted.has(id)) continue;
        stopLive(tile);
        tile.remove();
        tiles.delete(id);
      }
    }

    // ───── перетаскивание: свои события указателя, без HTML5 drag and drop
    function onPointerDown(event) {
      const tile = event.target.closest?.(".arachnid-gifs-tile");
      if (!tile || event.button !== 0) return;
      event.preventDefault();
      pressed = { tile, favorite: tile.favorite, x: event.clientX, y: event.clientY };
      addEventListener("pointermove", onPointerMove, true);
      addEventListener("pointerup", onPointerUp, true);
      addEventListener("pointercancel", onPointerCancel, true);
    }

    function startDrag(event) {
      const { tile, favorite } = pressed;
      const rect = tile.getBoundingClientRect();
      drag = {
        tile,
        favorite,
        order: store.list.slice(),
        from: store.list.indexOf(favorite),
        dx: event.clientX - rect.left,
        dy: event.clientY - rect.top,
        x: event.clientX,
        y: event.clientY,
        hover: null,
        frame: 0,
      };
      tile.setAttribute("data-dragging", "");
      stopLive(tile);
      autoScroll();
    }

    /** Плитка следует за указателем, остальные расступаются */
    function moveDrag() {
      const box = grid.getBoundingClientRect();
      const x = drag.x - box.left - drag.dx;
      const y = drag.y - box.top - drag.dy;
      drag.tile.style.translate = `${x}px ${y}px`;
      const px = drag.x - box.left;
      const py = drag.y - box.top;
      let hover = null;
      for (const favorite of drag.order) {
        if (favorite.id === drag.favorite.id) continue;
        const place = places.get(favorite.id);
        if (px >= place.x && px <= place.x + place.width && py >= place.y && py <= place.y + place.height) {
          hover = favorite;
          break;
        }
      }
      if (hover === drag.hover) return;
      drag.hover = hover;
      if (!hover) return;
      const order = drag.order.filter((favorite) => favorite.id !== drag.favorite.id);
      order.splice(drag.order.indexOf(hover), 0, drag.favorite);
      drag.order = order;
      render();
    }

    function autoScroll() {
      if (!drag) return;
      const box = scroller.getBoundingClientRect();
      let step = 0;
      if (drag.y < box.top + SCROLL_EDGE) step = -8;
      else if (drag.y > box.bottom - SCROLL_EDGE) step = 8;
      if (step) {
        scroller.scrollTop += step;
        moveDrag();
      }
      drag.frame = requestAnimationFrame(autoScroll);
    }

    function onPointerMove(event) {
      if (!pressed) return;
      if (!drag) {
        const moved = Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y);
        // в поиске порядок не меняется: видна только часть списка
        if (moved < DRAG_THRESHOLD || filter.trim()) return;
        startDrag(event);
      }
      drag.x = event.clientX;
      drag.y = event.clientY;
      moveDrag();
    }

    function stopPointer() {
      removeEventListener("pointermove", onPointerMove, true);
      removeEventListener("pointerup", onPointerUp, true);
      removeEventListener("pointercancel", onPointerCancel, true);
      pressed = null;
    }

    function endDrag() {
      const { tile, favorite, order, from, frame } = drag;
      cancelAnimationFrame(frame);
      tile.removeAttribute("data-dragging");
      drag = null;
      const to = order.indexOf(favorite);
      if (to !== from) void moveFavorite(favorite, to);
      else render();
    }

    function onPointerUp(event) {
      const wasDrag = Boolean(drag);
      const favorite = pressed?.favorite;
      const inside = pressed?.tile.contains(event.target);
      stopPointer();
      if (wasDrag) endDrag();
      else if (favorite && inside) void sendFavorite(favorite, picker);
    }

    function onPointerCancel() {
      stopPointer();
      if (drag) {
        drag.order = store.list.slice();
        endDrag();
      }
    }

    grid.addEventListener("pointerdown", onPointerDown);
    grid.addEventListener("keydown", (event) => {
      const tile = event.target.closest?.(".arachnid-gifs-tile");
      if (tile && event.key === "Enter") void sendFavorite(tile.favorite, picker);
    });
    grid.addEventListener("contextmenu", (event) => {
      const tile = event.target.closest?.(".arachnid-gifs-tile");
      if (tile) favoriteMenu(event, tile.favorite, picker);
    });
    search.addEventListener("input", () => {
      filter = search.value ?? "";
      scroller.scrollTop = 0;
      render();
    });
    search.addEventListener("clear", () => {
      filter = "";
      render();
    });
    let queued = false;
    scroller.addEventListener("scroll", () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        if (!view.hidden) draw();
      });
    });
    const resize = new ResizeObserver(() => render());
    resize.observe(scroller);
    let refreshTimer = 0;
    let accountTimer = 0;
    let wasSignedIn = Boolean(sessionToken());

    return {
      view,
      grid,
      search,
      open() {
        view.hidden = false;
        filter = search.value ?? "";
        render();
        void load().catch((error) => {
          if (sessionToken()) failure(error);
        });
        clearInterval(refreshTimer);
        clearInterval(accountTimer);
        refreshTimer = setInterval(() => {
          if (sessionToken()) void load().catch(() => {});
        }, 20000);
        wasSignedIn = Boolean(sessionToken());
        accountTimer = setInterval(() => {
          const account = accountKey();
          const signedIn = Boolean(sessionToken());
          if (account !== store.account) {
            ensureAccount();
            if (signedIn) void load().catch(() => {});
          } else if (signedIn !== wasSignedIn) {
            render();
            if (signedIn) void load().catch(() => {});
          }
          wasSignedIn = signedIn;
        }, 1000);
        requestAnimationFrame(() => search.focus());
      },
      close() {
        view.hidden = true;
        clearInterval(refreshTimer);
        clearInterval(accountTimer);
        refreshTimer = 0;
        accountTimer = 0;
        for (const tile of tiles.values()) stopLive(tile);
      },
      render,
      dispose() {
        resize.disconnect();
        stopPointer();
        clearInterval(refreshTimer);
        clearInterval(accountTimer);
        refreshTimer = 0;
        accountTimer = 0;
        if (drag) cancelAnimationFrame(drag.frame);
        drag = null;
        view.remove();
      },
    };
  }

  // ─────────────────────────────── окно GIF for-web ───────────────────────────────
  /** Части окна GIF по полю поиска (GifPicker.tsx) */
  function parts(input) {
    const searchArea = input.parentElement;
    const stack = searchArea?.parentElement;
    const container = stack?.parentElement;
    if (!container) return null;

    // До TabGroup кнопки и содержимое были соседями в одном контейнере
    // (.CompositionButton). Актуальный TabGroup выводит nav[role=tablist]
    // рядом с панелью содержимого [role=tabpanel]. В обоих случаях поиск
    // найден по placeholder, а не по сгенерированным классам for-web.
    const legacyTabs = container.querySelector(':scope > .CompositionButton, :scope > [role="tablist"]');
    const tabPanel =
      container.matches('[role="tabpanel"]') &&
      container.previousElementSibling?.matches('[role="tablist"]');
    if (!legacyTabs && !tabPanel) return null;
    return { input, searchArea, stack, container };
  }

  /** Содержимое окна выбора: старый CompositionButton или актуальный TabGroup */
  function isPickerContent(element) {
    if (element.closest(".CompositionButton ~ *")) return true;
    const panel = element.closest('[role="tabpanel"]');
    return Boolean(panel?.previousElementSibling?.matches('[role="tablist"]'));
  }

  /** Список категорий (Grid) и результаты Gifbox (Masonry) в окне */
  function lists(stack) {
    let grid = null;
    let masonry = null;
    for (const list of stack.querySelectorAll('[role="list"]')) {
      if (list.closest(".arachnid-gifs-view")) continue;
      const style = getComputedStyle(list);
      const hasDirectItems = Boolean(list.querySelector(':scope > [role="listitem"]'));
      const hasMedia = Boolean(list.querySelector('[role="listitem"] video, [role="listitem"] img'));
      // Текущий GifPicker использует display:grid для категорий, а для
      // результатов — flex-контейнер с колонками. Старые клиенты размечали
      // Masonry через две CSS columns. У превью категорий тоже бывают media,
      // поэтому одного наличия video внутри listitem недостаточно.
      if (style.columnCount === "2" || (style.display === "flex" && !hasDirectItems)) masonry = list;
      else if (style.display === "grid" || hasDirectItems) grid = list;
      else if (hasMedia) masonry = list;
    }
    return { grid, masonry };
  }

  /** Сервер Gifbox и последний запрос for-web к нему (PerformanceObserver) */
  let gifboxRequest = null;
  function watchGifbox() {
    try {
      new PerformanceObserver((entries) => {
        for (const entry of entries.getEntries()) {
          if (entry.initiatorType !== "fetch") continue;
          try {
            const url = new URL(entry.name);
            if (/\/(search|trending)$/.test(url.pathname) && url.searchParams.has("locale")) gifboxRequest = url;
          } catch {
            // не адрес
          }
        }
      }).observe({ type: "resource", buffered: true });
    } catch {
      // без PerformanceObserver — сервер по умолчанию
    }
  }

  /**
   * Ответ Gifbox для плитки: клиент рисует preview как video или image, а
   * отправляет ссылку страницы GIF (`url`). Повторяем тот же запрос, который
   * for-web выполнил для результатов, и сопоставляем по URL media-формата.
   */
  async function gifboxResult(mediaElement, query) {
    const src = mediaElement.currentSrc || mediaElement.src;
    const origin = gifboxRequest?.origin ?? GIFBOX_URL;
    const path = query === "trending" ? "/trending" : "/search";
    const url = new URL(`${origin}${path}`);
    url.searchParams.set("locale", gifboxRequest?.searchParams.get("locale") ?? "en_US");
    if (query !== "trending") url.searchParams.set("query", query);
    const token = sessionToken();
    const response = await fetch(url, { headers: token ? { "X-Session-Token": token } : {} });
    if (!response.ok) throw new Error(`Gifbox: HTTP ${response.status}`);
    const results = (await response.json())?.results ?? [];
    return (
      results.find((result) =>
        Object.values(result?.media_formats ?? {}).some((format) => format?.url === src),
      ) ?? null
    );
  }

  /** GIF из плитки результатов Gifbox (video или image внутри GifTile) */
  async function gifboxEntry(mediaElement, query) {
    const media = mediaElement.currentSrc || mediaElement.src;
    let url = media;
    try {
      url = (await gifboxResult(mediaElement, query))?.url || media;
    } catch (error) {
      console.warn("[favorite gifs] Gifbox", error);
    }
    const isVideo = mediaElement instanceof HTMLVideoElement;
    return {
      url,
      media,
      kind: isVideo ? "video" : "image",
      width: isVideo ? mediaElement.videoWidth : mediaElement.naturalWidth,
      height: isVideo ? mediaElement.videoHeight : mediaElement.naturalHeight,
      description: "",
      query: query.trim(),
    };
  }

  /** Улучшенные окна GIF: поле поиска → окно */
  const pickers = new Map();

  /** Видео Gifbox не играет само (autoplay for-web), а показывает первый кадр */
  function quietVideo(video) {
    if (video.dataset.arachnidGifs !== undefined || video.classList.contains("arachnid-gifs-live")) return;
    video.dataset.arachnidGifs = "";
    video.autoplay = false;
    video.preload = "auto";
    video.pause();
  }

  /** `opening` — окно только что открыто (а не включена настройка) */
  function enhance(found, opening) {
    const { input, stack, container } = found;
    input.dataset.arachnidGifs = "";
    const picker = {
      ...found,
      replyTo: replyTarget(),
      category: null,
      nativeCategory: null,
      view: null,
      openFavorites,
      closeFavorites,
      refresh,
      dispose,
    };

    /** Запрос for-web: поле поиска в нижнем регистре (debouncedFilterLowercase) */
    const query = () => (input.value ?? "").toLowerCase();

    // ───── плитка «Избранное» в сетке категорий
    function categoryTile() {
      const tile = h(
        "div",
        { class: "arachnid-gifs-category", role: "listitem", tabindex: "0" },
        h("span", null, icon("star"), text.favorites),
      );
      tile.addEventListener("mousedown", (event) => event.preventDefault());
      tile.addEventListener("click", openFavorites);
      tile.addEventListener("keydown", (event) => {
        if (event.key === "Enter") openFavorites();
      });
      return tile;
    }

    function isNativeFavoritesTile(tile) {
      if (!tile || tile.classList.contains("arachnid-gifs-category")) return false;
      const label = (tile.textContent ?? "").replace(/\s+/g, " ").trim().toLocaleLowerCase();
      const translated = String(text.nativeFavorites ?? "").trim().toLocaleLowerCase();
      const labels = new Set([
        translated,
        "favorites",
        "favourites",
        "favoriten",
        "favoris",
        "favoriter",
        "favoritos",
        "izlase",
        "lemmikud",
        "kedvencek",
        "избранное",
        "обране",
        "المفضلة",
        "المفضلات",
        "علاقه‌مندی‌ها",
        "علاقه‌مندی‌ها",
      ]);
      return labels.has(label);
    }

    function onNativeFavoritesClick(event) {
      const tile = event.target.closest?.('[role="listitem"]');
      if (!isNativeFavoritesTile(tile)) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      openFavorites();
    }

    function paintCategory() {
      if (!picker.category) return;
      const cover = store.list.map(coverUrl).find(Boolean);
      picker.category.style.backgroundImage = cover ? `url("${cover}")` : "";
    }

    // ───── плитки Gifbox: только под указателем, до того — первый кадр
    let currentMasonry = null;
    function quiet(masonry) {
      for (const video of masonry.querySelectorAll("video")) quietVideo(video);
    }

    function resultTile(target) {
      const tile = target.closest?.('[role="listitem"]');
      return tile && currentMasonry?.contains(tile) ? tile : null;
    }

    function onOver(event) {
      const tile = resultTile(event.target);
      const video = tile?.querySelector("video[data-arachnid-gifs]");
      if (video?.paused) void video.play().catch(() => {});
    }

    function onOut(event) {
      const tile = resultTile(event.target);
      const video = tile?.querySelector("video[data-arachnid-gifs]");
      if (!video || tile.contains(event.relatedTarget)) return;
      video.pause();
      video.currentTime = 0;
    }

    function onContextMenu(event) {
      const tile = resultTile(event.target);
      const mediaElement = tile?.querySelector("video, img");
      if (!mediaElement) return;
      // The current Gif component handles contextmenu on the media node and
      // stops propagation. Capture here so the picker menu wins before that
      // handler; category-card previews are excluded by resultTile().
      event.preventDefault();
      event.stopPropagation();
      const value = query();
      const media = mediaElement.currentSrc || mediaElement.src;
      const known = findFavorite(media);
      showMenu(event.clientX, event.clientY, [
        known
          ? {
              icon: "star",
              label: text.remove,
              destructive: true,
              action: () => removeFavorite(known).then(() => toast(text.removed), failure),
            }
          : {
              icon: "star",
              label: text.add,
              action: () =>
                gifboxEntry(mediaElement, value)
                  .then((entry) => addFavorite(entry))
                  .then(() => toast(text.added), failure),
            },
        {
          icon: "link",
          label: text.copyLink,
          action: () =>
            gifboxEntry(mediaElement, value).then((entry) => copyLink(entry.url), failure),
        },
      ]);
    }

    stack.addEventListener("pointerover", onOver);
    stack.addEventListener("pointerout", onOut);
    stack.addEventListener("contextmenu", onContextMenu, true);
    stack.addEventListener("click", onNativeFavoritesClick, true);

    function openFavorites() {
      picker.view ??= createView(picker);
      if (picker.view.view.parentElement !== container) container.append(picker.view.view);
      stack.setAttribute("data-arachnid-gifs-hidden", "");
      picker.view.open();
    }

    function closeFavorites() {
      picker.view?.close();
      stack.removeAttribute("data-arachnid-gifs-hidden");
      input.focus?.();
    }

    function refresh() {
      const { grid, masonry } = lists(stack);
      currentMasonry = masonry;
      if (grid) {
        const native = Array.from(grid.querySelectorAll(':scope > [role="listitem"]')).find(isNativeFavoritesTile);
        if (native) {
          picker.nativeCategory = native;
          picker.category?.remove();
          picker.category = null;
        } else {
          picker.nativeCategory = null;
          picker.category ??= categoryTile();
          if (grid.firstElementChild !== picker.category) grid.prepend(picker.category);
          paintCategory();
        }
      }
      if (masonry) quiet(masonry);
    }

    const onInput = () => refresh();
    input.addEventListener("input", onInput);
    listeners.add(onChange);
    function onChange() {
      refresh();
      picker.view?.render();
    }

    function dispose() {
      listeners.delete(onChange);
      input.removeEventListener("input", onInput);
      stack.removeEventListener("pointerover", onOver);
      stack.removeEventListener("pointerout", onOut);
      stack.removeEventListener("contextmenu", onContextMenu, true);
      stack.removeEventListener("click", onNativeFavoritesClick, true);
      picker.view?.dispose();
      picker.category?.remove();
      stack.removeAttribute("data-arachnid-gifs-hidden");
      // видео Gifbox снова играют сами, как у for-web
      for (const video of stack.querySelectorAll("video[data-arachnid-gifs]")) {
        delete video.dataset.arachnidGifs;
        video.autoplay = true;
        if (video.isConnected) void video.play().catch(() => {});
      }
      delete input.dataset.arachnidGifs;
      closeMenu();
    }

    void load().catch(() => {});
    refresh();
    if (opening && plugin.settings.gifs_open_favorites === true) openFavorites();
    return picker;
  }

  // ─────────────────────────────── меню в чате ───────────────────────────────
  // Меню файла for-web (MessageContextMenu с `file`) открывает правый щелчок
  // по самой картинке или видео вложения и встраивания: обработчик
  // use:floating стоит на элементе и вызывает stopImmediatePropagation.
  // Обработчик, добавленный на элемент из фазы захвата окна, встаёт в
  // очередь после него и срабатывает, только если своего обработчика у
  // элемента нет — тогда меню общее (сообщения, ссылки). Пункт добавляется
  // за «Copy link to file» — вторым пунктом меню файла.
  let candidate = null;

  function onContextMenuCapture(event) {
    rememberPointer(event);
    const target = event.target;
    candidate = null;
    if (!favoritesOn) return;
    if (!(target instanceof HTMLImageElement || target instanceof HTMLVideoElement)) return;
    if (target.classList.contains("emoji") || target.closest("foreignObject")) return;
    if (target.closest(".arachnid-gifs-view, .arachnid-gifs-dialog") || isPickerContent(target)) return;
    const own = { element: target, file: true, time: performance.now() };
    candidate = own;
    const controller = new AbortController();
    target.addEventListener("contextmenu", () => (own.file = false), { once: true, signal: controller.signal });
    setTimeout(() => controller.abort(), 1000);
  }

  /** Меню for-web в добавленном блоке: div с пунктами-ссылками */
  function findMenu(node) {
    const isMenu = (element) => element.childElementCount >= 2 && element.children[0].tagName === "A" && element.children[1].tagName === "A";
    if (isMenu(node)) return node;
    for (const element of node.querySelectorAll("div")) if (isMenu(element)) return element;
    return null;
  }

  /** Ссылка на файл картинки или видео из чата */
  function chatMedia(element) {
    const raw = element.currentSrc || element.src;
    if (!raw) return null;
    let url;
    try {
      url = new URL(raw, location.href);
      // прокси встраиваний January: /proxy?url=<файл>
      const proxied = url.pathname.endsWith("/proxy") ? url.searchParams.get("url") : null;
      if (proxied) url = new URL(proxied);
    } catch {
      return null;
    }
    if (!/^https?:$/.test(url.protocol)) return null;
    // вложение autumn: превью → сам файл
    if (/\/attachments\/[A-Za-z0-9_-]+$/.test(url.pathname)) url.pathname += "/original";
    return url.href;
  }

  /**
   * GIF из чата. Ссылку на страницу (Tenor, Gifbox…) и размеры даёт
   * сообщение из API: в разметке for-web их нет, а сообщение только из GIF
   * ссылку не показывает.
   */
  async function chatEntry(element) {
    const media = chatMedia(element);
    const kind = element instanceof HTMLVideoElement ? "video" : "image";
    const entry = {
      url: media,
      media,
      kind,
      width: kind === "video" ? element.videoWidth : element.naturalWidth,
      height: kind === "video" ? element.videoHeight : element.naturalHeight,
      description: "",
      query: "",
    };
    const channel = currentChannel();
    const id = messageOf(element);
    if (!channel || !id || !sessionToken()) return entry;
    try {
      const message = await request("GET", `/channels/${channel}/messages/${id}`);
      for (const attachment of message?.attachments ?? []) {
        if (!media.includes(`/${attachment._id}/`)) continue;
        entry.width = attachment.metadata?.width || entry.width;
        entry.height = attachment.metadata?.height || entry.height;
      }
      for (const embed of message?.embeds ?? []) {
        const parts = embed.type === "Website" ? [embed.video, embed.image] : [embed];
        const part = parts.find((item) => item?.url && chatMedia({ src: item.url }) === media);
        if (!part) continue;
        if (embed.type === "Website") entry.url = embed.original_url || embed.url || media;
        entry.width = part.width || entry.width;
        entry.height = part.height || entry.height;
      }
    } catch (error) {
      console.warn("[favorite gifs] сообщение", error);
    }
    return entry;
  }

  function starIcon(template, filled) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    for (const name of ["width", "height", "class", "style"]) {
      const value = template?.getAttribute(name);
      if (value !== null && value !== undefined) svg.setAttribute(name, value);
    }
    if (!svg.hasAttribute("width")) svg.setAttribute("width", "16");
    if (!svg.hasAttribute("height")) svg.setAttribute("height", "16");
    svg.setAttribute("viewBox", "0 0 24 24");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", filled ? STAR_FILLED_PATH : STAR_PATH);
    svg.append(path);
    return svg;
  }

  /** Пункт «Добавить в избранное» / «Убрать из избранного» по образцу соседнего */
  function insertChatItem(menu, element) {
    const sample = menu.children[1];
    const media = chatMedia(element);
    if (!media) return;
    const known = findFavorite(media);
    const item = sample.cloneNode(true);
    item.removeAttribute("href");
    item.removeAttribute("id");
    item.setAttribute("data-arachnid-gifs", "");
    const svg = item.querySelector("svg");
    if (svg) svg.replaceWith(starIcon(svg, Boolean(known)));
    const label =
      Array.from(item.querySelectorAll("span")).find((span) => span.getAttribute("aria-hidden") !== "true") ?? item;
    label.textContent = known ? text.remove : text.add;
    item.addEventListener("click", () => {
      // меню for-web закроется само: оно закрывается по любому щелчку
      const current = findFavorite(media);
      if (current) {
        removeFavorite(current).then(() => toast(text.removed), failure);
        return;
      }
      chatEntry(element)
        .then((entry) => addFavorite(entry))
        .then(() => toast(text.added), failure);
    });
    sample.after(item);
  }

  // ─────────────────────────────── наблюдение ───────────────────────────────
  // Окна выбора, меню и окна for-web выводит в #floating; за ним и
  // следит скрипт. Поле поиска — mdui-text-field: Solid задаёт подсказку
  // свойством, а атрибутом она становится позже, поэтому проверяется
  // свойство.
  //
  // Окно GIF появляется целиком — новым блоком в #floating (Portal for-web) —
  // или содержимым окна при переключении «Emoji → GIFs»: старый CompositionButton
  // соседствует с содержимым, а в TabGroup новое содержимое попадает в
  // [role=tabpanel] рядом с [role=tablist]. Остальные добавления (строки окна
  // эмодзи при прокрутке, меню) по
  // документу не ищутся.
  const FIELDS = "mdui-text-field, input";
  let floating = null;
  let added = [];
  let queued = false;

  function consider(field, opening = true) {
    if (!favoritesOn) return;
    if (field.dataset.arachnidGifs !== undefined || field.placeholder !== SEARCH_PLACEHOLDER) return;
    const found = parts(field);
    if (found) pickers.set(field, enhance(found, opening));
  }

  function scan() {
    for (const [field, picker] of pickers) {
      if (field.isConnected) picker.refresh();
      else {
        picker.dispose();
        pickers.delete(field);
      }
    }
    const roots = added;
    added = [];
    for (const root of roots) {
      if (!root.isConnected) continue;
      if (root.matches(FIELDS)) consider(root);
      for (const field of root.querySelectorAll(FIELDS)) consider(field);
    }
  }

  function queueScan() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      scan();
    });
  }

  const OWN = ".arachnid-gifs-view, .arachnid-gifs-category";

  /** Может ли в добавленном блоке быть новое окно GIF */
  function mayHoldPicker(target, node) {
    if (!(target instanceof Element)) return false;
    const tabPanel =
      target.matches('[role="tabpanel"]') &&
      target.previousElementSibling?.matches('[role="tablist"]');
    const legacyPanel = target.matches(".CompositionButton ~ *");
    return (
      target === floating ||
      target.parentElement === floating ||
      node.previousElementSibling?.matches('.CompositionButton, [role="tablist"]') === true ||
      tabPanel ||
      legacyPanel
    );
  }

  function observe(records) {
    const open = pickers.size > 0;
    let wanted = false;
    for (const record of records) {
      // свои плитки меняются при прокрутке — окно от этого не меняется
      if (open && record.target.closest(OWN)) continue;
      if (open) wanted = true;
      for (const node of record.addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        if (open && !node.closest(OWN)) {
          // autoplay сработал бы раньше следующего кадра
          const videos = node instanceof HTMLVideoElement ? [node] : node.getElementsByTagName("video");
          for (const video of videos) {
            if (isPickerContent(video)) quietVideo(video);
          }
        }
        if (candidate?.file && performance.now() - candidate.time < 1000) {
          const menu = findMenu(node);
          if (menu && !menu.querySelector("[data-arachnid-gifs]")) {
            const { element } = candidate;
            candidate = null;
            insertChatItem(menu, element);
          }
        }
        if (mayHoldPicker(record.target, node)) {
          added.push(node);
          wanted = true;
        }
      }
    }
    if (wanted) queueScan();
  }

  // Mark only the native GIF favourite control: its holder also contains the
  // media and its button contains the Material Symbols star. Observe added
  // subtrees so this works for lazy-mounted picker tiles and chat messages.
  const STAR_BUTTON = 'span[role="button"][aria-label]';
  const gifStars = new Map();
  const starTargets = new WeakMap();
  function positionGifStar(entry) {
    const { button, holder, media } = entry;
    if (!holder.isConnected || !media.isConnected) return;
    const box = holder.getBoundingClientRect();
    const image = media.getBoundingClientRect();
    if (!image.width || !image.height) return;
    const style = getComputedStyle(holder);
    const borderRight = parseFloat(style.borderRightWidth) || 0;
    const borderBottom = parseFloat(style.borderBottomWidth) || 0;
    const offsets = {
      top: image.top - box.top - holder.clientTop,
      left: image.left - box.left - holder.clientLeft,
      right: box.right - borderRight - image.right,
      bottom: box.bottom - borderBottom - image.bottom,
    };
    for (const [side, offset] of Object.entries(offsets)) {
      const value = `${offset}px`;
      const property = `--arachnid-gif-star-${side}`;
      if (button.style.getPropertyValue(property) !== value) button.style.setProperty(property, value);
    }
  }
  const starResize = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const star = starTargets.get(entry.target);
      if (star) positionGifStar(star);
    }
  });
  function unmarkGifStar(button) {
    const entry = gifStars.get(button);
    if (!entry) return;
    starResize.unobserve(entry.holder);
    starResize.unobserve(entry.media);
    starTargets.delete(entry.holder);
    starTargets.delete(entry.media);
    gifStars.delete(button);
    button.removeAttribute("data-arachnid-gif-star");
    for (const side of ["top", "right", "bottom", "left"]) {
      button.style.removeProperty(`--arachnid-gif-star-${side}`);
    }
  }
  function markGifStar(button) {
    const holder = button?.parentElement;
    const symbol = button?.querySelector('[class*="material-symbols"]');
    if (!holder || !symbol || !/^(star|star_border|star_outline)$/.test(symbol.textContent.trim())) return;
    const media = holder.querySelector("video, img");
    if (!media) return;
    const old = gifStars.get(button);
    if (old?.holder === holder && old.media === media) return;
    if (old) unmarkGifStar(button);
    const entry = { button, holder, media };
    gifStars.set(button, entry);
    starTargets.set(holder, entry);
    starTargets.set(media, entry);
    button.setAttribute("data-arachnid-gif-star", "");
    starResize.observe(holder);
    starResize.observe(media);
    positionGifStar(entry);
  }
  function scanGifStars(root) {
    if (!(root instanceof Element)) return;
    if (root.matches(STAR_BUTTON)) markGifStar(root);
    const enclosing = root.closest(STAR_BUTTON);
    if (enclosing) markGifStar(enclosing);
    let parent = root.parentElement;
    for (let depth = 0; parent && depth < 3; depth++, parent = parent.parentElement) {
      const sibling = parent.querySelector(`:scope > ${STAR_BUTTON}`);
      if (sibling) markGifStar(sibling);
    }
    for (const button of root.querySelectorAll(STAR_BUTTON)) markGifStar(button);
  }
  const starPositions = new Set(["top-left", "top-right", "bottom-left", "bottom-right", "hidden"]);
  function applyStarPosition(value) {
    document.documentElement.dataset.arachnidGifStarPosition = starPositions.has(value) ? value : "top-left";
    for (const entry of gifStars.values()) positionGifStar(entry);
  }
  function refreshHoveredStar(event) {
    let node = event.target instanceof Element ? event.target : null;
    for (let depth = 0; node && depth < 4; depth++, node = node.parentElement) {
      const button = node.matches("[data-arachnid-gif-star]") ? node : node.querySelector(":scope > [data-arachnid-gif-star]");
      const entry = gifStars.get(button);
      if (entry) {
        positionGifStar(entry);
        break;
      }
    }
  }

  // ───── настройка `favorite_gifs`: выключена — окно GIF как у for-web
  let favoritesOn = plugin.settings.favorite_gifs !== false;

  function onSettingsChange(values) {
    applyStarPosition(values.gif_star_position);
    const next = values.favorite_gifs !== false;
    if (next === favoritesOn) return;
    favoritesOn = next;
    if (next) {
      void load().catch(() => {});
      // уже открытое окно — без перехода в избранное
      for (const field of floating.querySelectorAll(FIELDS)) consider(field, false);
      return;
    }
    for (const picker of pickers.values()) picker.dispose();
    pickers.clear();
    // A picker can have been detached and re-mounted across TabGroup switches
    // while its observer is queued. Clear any stale search markers as well as
    // the instances still present in `pickers` before returning to for-web.
    for (const field of floating.querySelectorAll(
      'mdui-text-field[data-arachnid-gifs], input[data-arachnid-gifs]',
    )) {
      field.removeAttribute("data-arachnid-gifs");
    }
    candidate = null;
    closeMenu();
  }

  // Shared with emoji.js: its context-menu label reads this same official
  // favourites cache, while changes still go through for-web's native action.
  window.__arachnidEmojiFavorites = Object.freeze({
    has: hasFavoriteEmoji,
    load,
    subscribe: subscribeFavoriteEmoji,
  });

  function start() {
    ensureStyle();
    watchGifbox();
    watchSyncSettings();
    addEventListener("contextmenu", onContextMenuCapture, true);
    addEventListener("click", rememberPointer, true);
    floating = document.getElementById("floating") ?? document.body;
    new MutationObserver(observe).observe(floating, { childList: true, subtree: true });
    scanGifStars(document.body);
    new MutationObserver((records) => {
      const removed = new Set();
      for (const record of records) {
        for (const node of record.removedNodes) {
          if (!(node instanceof Element)) continue;
          const candidates = [node, ...node.querySelectorAll('[data-arachnid-gif-star], video, img')];
          for (const candidate of candidates) {
            const entry = gifStars.get(candidate) ?? starTargets.get(candidate);
            if (entry && (!entry.holder.isConnected || !entry.media.isConnected || !entry.button.isConnected)) {
              removed.add(entry.button);
            }
          }
        }
      }
      for (const button of removed) {
        unmarkGifStar(button);
        if (button.isConnected) markGifStar(button);
      }
      for (const record of records) {
        for (const node of record.addedNodes) scanGifStars(node);
      }
    }).observe(document.body, { childList: true, subtree: true });
    document.addEventListener("pointerover", refreshHoveredStar, true);
    document.addEventListener("focusin", refreshHoveredStar, true);
    applyStarPosition(plugin.settings.gif_star_position);
    plugin.onSettingsChange(onSettingsChange);
    added.push(floating);
    scan();
    if (favoritesOn) void load().catch(() => {});
  }

  if (document.body) start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });
})();
