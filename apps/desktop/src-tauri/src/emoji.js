// Улучшения окна выбора эмодзи, крупные эмодзи в реакциях и значки ролей
// без обрезки. Избранные GIF — в gifs.js, тот же плагин «Quality of Life».
//
// У for-web (EmojiPicker.tsx) слева от сетки — колонка категорий и серверов,
// а стандартные эмодзи идут одним списком под заголовком «Default». Плагин
// оставляет штатные синхронизируемые Stoat-категории `Favourites` и
// `Frequently Used` в рейке и сетке, помечает их значки для оформления темой,
// скрывает штатную кнопку `Default` и добавляет нижнюю кнопку перехода к
// созданным разделам стандартных эмодзи. Собственные дубликаты
// account-категорий плагин не создаёт.
//
// * Стандартные эмодзи разбиты на разделы с заголовками так же, как в
//   Discord: люди, природа, еда, занятия, путешествия, предметы, символы,
//   флаги — с тем же составом и порядком эмодзи в разделах. Список
//   for-web строится внутри компонента (элементы с заголовками там есть, но
//   стандартные эмодзи добавляются одним куском), поэтому эту часть сетки
//   показывает сам скрипт: список for-web обрезается перед заголовком
//   «Default» (эмодзи серверов и штатные избранные/часто используемые остаются
//   его), а под ним — свой виртуальный список с заголовками разделов. В нём
//   отрисованы только видимые строки (и по четыре строки запаса), при
//   прокрутке строки переиспользуются. Пока в поле поиска есть текст,
//   показываются результаты поиска for-web, как обычно.
// * Щелчок по эмодзи передаётся ячейке for-web: поиск по имени показывает её
//   в сетке, щелчок по ней делает то же, что и обычный выбор (эмодзи
//   вставляется в сообщение или ставится реакцией, смотря откуда открыто
//   окно, с меткой набора эмодзи). Для действия меню «Избранное» используется
//   штатное действие for-web Alt+щелчок, поэтому категория и состояние
//   принадлежат синхронизируемому хранилищу Stoat. Под сеткой, как у for-web,
//   — эмодзи под указателем и его имя.
// * В штатной рейке остаются категории аккаунта и серверы, под ними —
//   разделы стандартных эмодзи плагина. Раздел, который сейчас виден в сетке,
//   подсвечивается.
// * «Frequently Used» полностью штатная: выбор эмодзи обновляет её через
//   учёт использования for-web, включая эмодзи серверов; отдельный список и
//   счётчик в localStorage не ведутся.
//
// Опоры не зависят от сгенерированных имён классов:
//
// * окно — поле поиска (mdui-text-field) с подсказкой «Search for emojis...»
//   (for-web выводит её без перевода), за ним ряд из колонки серверов и
//   столбца с сеткой и полосой предпросмотра;
// * колонка и сетка — прокручиваемые блоки со списком
//   @minht11/solid-virtual-container (класс `virtual-container-<хеш>`):
//   ячейки по 40 px, сдвинутые `transform: translate(x, y)`, отрисованы
//   только видимые; высота списка — свойство `height` его стиля;
// * в сетке подряд идут эмодзи серверов, заголовок «Default», выровненный
//   до целой строки, и стандартные эмодзи — emojiMapping.json for-web. Копию
//   этого файла (`emoji_mapping.json`, stoat-for-web 0.16.3) клиент
//   подставляет в скрипт: по ней считается, где в списке for-web кончаются
//   эмодзи серверов, и берутся имена эмодзи;
// * разделы — `emoji_categories.json`, его тоже подставляет клиент: эмодзи
//   for-web, распределённые по разделам Discord и в его порядке (собирает
//   tools/emoji_categories.mjs из выгрузки Discord). Эмодзи Discord, которых
//   нет у for-web (например, 👩 и 👨 — у for-web только 🧑), не показываются:
//   выбор идёт через ячейку for-web;
// * картинка эмодзи — тот же адрес, что у UnicodeEmoji for-web; набор
//   эмодзи — из отрисованной картинки for-web, а пока её нет — из настроек
//   for-web в IndexedDB (как в defaults.js).
//
// Реакции под сообщением (Reactions.tsx for-web) — плашки с эмодзи и
// счётчиком. Эмодзи в них — 1.2em: при 14 px текста это около 17 px на
// плашке высотой 37 px (отступы по 8 px и строка 1.5 — сброс стилей Panda),
// заметно мельче, чем в Discord. Плашка — flex-строка без выравнивания по
// вертикали, поэтому эмодзи прижат к верху строки текста и стоит примерно на
// 2 px выше середины. Скрипт делает эмодзи размером с эмодзи в тексте
// сообщений (`--emoji-size` Stoat — 1.4em; в плашке он не задан, поэтому
// размер записан числом) и ставит его по центру. 1.4em меньше строки (1.5),
// так что плашка не растёт: отступы, скругление, цвета и счётчик остаются как
// у Stoat. Стили for-web лежат в слоях (@layer) Panda, а стиль скрипта — вне
// слоёв, поэтому перекрывает их без !important. Опоры:
//
// * список реакций — блок, где среди детей есть кнопка «+» (`class="add"`,
//   for-web задаёт этот класс явно);
// * реакция — обёртка подсказки (div) с плашкой, у которой прямой ребёнок —
//   картинка эмодзи `img.emoji` (UnicodeEmoji и CustomEmoji for-web).
//
// Значок роли — картинка, которую загрузил сервер (autumn, тег icons:
// `<autumn>/icons/<id>`; пропорции autumn сохраняет), в квадрате 16 px: в
// заголовке группы роли в списке участников (MemberSidebar.tsx, RoleIcon) и
// рядом с ником в сообщении (Message.tsx, Avatar с формой rounded-square).
// for-web растягивает картинку на весь квадрат (object-fit: cover) и
// скругляет углы, поэтому неквадратный значок обрезается по краям. А если
// просто вписать её в квадрат (contain), широкий значок станет ниже и уже
// соседнего текста. Поэтому значок — во всю высоту (16 px), а ширина — по
// пропорциям картинки (не больше трёх высот, шире — вписывается), как в
// Discord; скругление снято: значки ролей — обычно картинки с прозрачным
// фоном, как эмодзи, и скругление срезало бы их края.
//
// * Заголовок группы — обычная картинка: ширину по пропорциям даёт CSS
//   (`width: auto`). Опора — картинка значка, за которой ровно два span: имя
//   роли и « – число».
// * Сам заголовок группы — строка виртуального списка участников, как и
//   карточка участника: все строки по 42 px. for-web даёт заголовку отступ
//   28 px сверху и 0 снизу, а значок — 16 px: заголовок выходит за строку на
//   2 px, и карточка участника под ним закрывает низ значка, а между
//   заголовком и карточкой нет зазора. Скрипт укладывает заголовок в 42 px:
//   20 px сверху, 16 px — значок и название (по центру друг друга, с
//   значком и без), 6 px зазора до карточки. Опора — строка списка
//   @minht11/solid-virtual-container, в которой блок из названия и « –
//   число» (и, может быть, значка перед ними).
// * Рядом с ником — Avatar: svg со стилем `width: 16px` и viewBox 0 0 32 32,
//   внутри foreignObject 32×32 с формой (div) и картинкой. Размер svg задан
//   числом, а viewBox из CSS не поменять, поэтому, когда картинка
//   загрузилась, скрипт ставит ширину svg, viewBox и ширину foreignObject по
//   её пропорциям и помечает svg (`data-arachnid-role-icon`: стиль больше не
//   `width: 16px`, а пометка оставляет его своим). Опора — Avatar 16 px прямо в
//   обёртке подсказки (div). Значок сервера в ссылке-приглашении — тоже
//   Avatar 16 px с картинкой icons, но он лежит прямо в ссылке (a или span) и
//   не меняется.
//
// Список for-web замеряет высоту и число строк сам. Скрипт обрезает его перед
// штатным заголовком «Default», оставляя нетронутыми серверные эмодзи и
// официальные секции аккаунта, а разделы стандартных эмодзи рисует ниже.
// Высота штатных избранного/часто используемых меняется вместе с их данными;
// ResizeObserver обновляет смещения и виртуальную отрисовку.
//
// Меню эмодзи (настройка `emoji_picker`, как и всё окно):
//
// * правый щелчок по эмодзи в окне — своё меню в стиле ContextMenu for-web:
//   «Скачать изображение» и действие избранного. Оно вызывает штатный
//   Alt+щелчок for-web, а не ведёт собственный список;
// * «Скачать изображение» есть и в меню for-web, которое открывает правый
//   щелчок по эмодзи в сообщении (меню сообщения): пункт добавляется первым.
//   Картинку берёт страница — ту же, что показывает, — а клиент спрашивает
//   окном «Сохранить как», куда её записать (image_save.rs).
//
// Это встроенный плагин «Quality of Life» (extensions.rs): он выполняется
// после загрузки страницы, как плагин-папка, — телом функции с объектом
// `plugin` — и выключается в разделе «Плагины» (страница перезагружается —
// стили реакций и значков уходят вместе с ним). У плагина есть настройки
// (шестерёнка в его строке): `interface` — реакции, значки ролей, заголовки
// групп участников, подсветка кнопок при наведении (см. «подсветка при
// наведении» ниже), меню браузера там, где у for-web нет своего (см. «меню
// браузера»), дата присоединения в профиле (см. «дата присоединения»),
// закрытие плашки «Новые сообщения» после перехода по ней, `emoji_picker` —
// окно эмодзи. Они действуют сразу: стили и значки ролей меняются на месте,
// пункт «Скачать изображение» в меню сообщения появляется и пропадает сразу,
// окно эмодзи меняется со следующего открытия.
// Работает только там, где bridge.js создал window.__arachnidDesktop
// (страница веб-клиента из config.toml).
(() => {
  "use strict";

  if (!window.__arachnidDesktop) return;

  const internals = window.__TAURI_INTERNALS__;
  const invoke = (command, args) =>
    internals ? internals.invoke(command, args) : Promise.reject(new Error("Tauri недоступен"));

  // ─────────────────────────────── данные ───────────────────────────────
  const SEARCH_PLACEHOLDER = "Search for emojis...";
  /** Сторона ячейки в списках for-web */
  const CELL = 40;
  /**
   * emojiMapping.json for-web: `[эмодзи, имя, другие имена…]` в порядке
   * сетки. Подставляет клиент (desktop.rs).
   */
  const MAPPING = __ARACHNID_EMOJI_MAPPING__;
  const EMOJI_COUNT = MAPPING.length;
  /**
   * Первое вхождение каждого эмодзи и его имена: поиск for-web идёт по
   * списку без повторов (EMOJI_MAP_DEDUPE), где остаются первые вхождения.
   */
  const FIRST = new Map();
  const NAMES = new Map();
  MAPPING.forEach(([emoji, ...names], index) => {
    if (FIRST.has(emoji)) return;
    FIRST.set(emoji, index);
    NAMES.set(emoji, names);
  });
  /**
   * Разделы Discord: `{ раздел: [эмодзи…] }` в порядке Discord. Подставляет
   * клиент (desktop.rs).
   */
  const GROUPS = __ARACHNID_EMOJI_CATEGORIES__;
  /** Строк запаса над и под видимой частью своего списка */
  const OVERSCAN_ROWS = 4;
  const VIRTUAL_LIST = '[class*="virtual-container-"]';
  /** Набор for-web по умолчанию (Settings.ts) */
  const WEB_DEFAULT_PACK = "fluent-3d";
  /** Плашка реакции (Reactions.tsx): обёртка подсказки → плашка с img.emoji */
  const REACTION = "div:has(> div > .add) > div > div:has(> img.emoji)";
  /** Эмодзи в реакции — как --emoji-size Stoat для эмодзи в тексте */
  const REACTION_EMOJI = "1.4em";
  /** Картинка значка роли (или сервера): файл autumn с тегом icons */
  const ICON = 'img[src*="/icons/"]';
  /** Значок в заголовке группы роли: за ним имя роли и « – число» */
  const MEMBER_ROLE_ICON = `${ICON}:first-child:has(+ span + span:last-child)`;
  /** Пометка svg значка роли, которому скрипт уже задал ширину */
  const ROLE_ICON_MARK = "data-arachnid-role-icon";
  /**
   * Форма Avatar значка роли рядом с ником: Avatar 16 px (или уже
   * помеченный скриптом) прямо в обёртке подсказки
   */
  const MESSAGE_ROLE_ICON = `div > svg:is([style*="width: 16px"], [${ROLE_ICON_MARK}]) > g > foreignObject > div:has(> ${ICON})`;
  /**
   * Заголовок группы в списке участников (CategoryTitle): строка
   * виртуального списка — название и « – число», перед ними может быть значок
   */
  const MEMBER_GROUP = `${VIRTUAL_LIST} > div > div:is(:has(> span:first-child + span:last-child), :has(> img:first-child + span + span:last-child))`;
  /** Строка списка участников (itemSize в MemberSidebar.tsx) */
  const MEMBER_ROW = 42;
  /** Зазор между заголовком группы и карточкой участника под ним */
  const MEMBER_GROUP_GAP = 6;
  /** Высота значка роли — как у for-web (Avatar size 16, RoleIcon 16 px) */
  const ROLE_ICON_SIZE = 16;
  /** Значок роли шире стольких высот вписывается, а не растягивает строку */
  const ROLE_ICON_MAX_RATIO = 3;
  /** Пометка плитки «Joined» профиля, которая стала полосой «Участник с» */
  const JOINED_MARK = "data-arachnid-joined";
  /** Пометка плитки профиля, оставшейся в ряду одной: она во всю ширину */
  const LONE_MARK = "data-arachnid-lone";
  /** Пометка строки баннера профиля «имя#тег — местоимения»: она столбцом */
  const NAMES_MARK = "data-arachnid-profile-names";

  /**
   * Разделы в порядке Discord; `indices` — номера эмодзи раздела в
   * emojiMapping.json. «Люди» у Discord — смайлики вместе с людьми, жестами
   * и одеждой.
   */
  const CATEGORIES = [
    { id: "people", icon: "emoji_people" },
    { id: "nature", icon: "emoji_nature" },
    { id: "food", icon: "emoji_food_beverage" },
    { id: "activity", icon: "emoji_events" },
    { id: "travel", icon: "emoji_transportation" },
    { id: "objects", icon: "emoji_objects" },
    { id: "symbols", icon: "emoji_symbols" },
    { id: "flags", icon: "flag" },
  ].map((category) => ({
    ...category,
    indices: (GROUPS[category.id] ?? []).map((emoji) => FIRST.get(emoji)).filter((index) => index !== undefined),
  }));

  // Как и остальные добавления клиента — на языке интерфейса Stoat (i18n.js)
  const i18n = window.__arachnidI18n;
  const text = i18n.text("emoji");

  /** Картинка стандартного эмодзи — как unicodeEmojiUrl for-web */
  const emojiUrl = (pack, emoji) =>
    `https://static.stoat.chat/emoji/${pack}/${Array.from(emoji, (c) => c.codePointAt(0).toString(16)).join("-")}.svg?v=1`;

  // ─────────────────────── состояние официального избранного ───────────────────────
  /** Id вошедшего пользователя из копии `auth` for-web или null */
  function currentUser() {
    try {
      const session = JSON.parse(localStorage.getItem("auth") ?? "null")?.session;
      const id = session?.userId ?? session?.user_id;
      return typeof id === "string" && id ? id : null;
    } catch {
      return null;
    }
  }

  /** Имена серверных эмодзи — только кратковременная подсказка меню, не список избранного */
  const customEmojiNames = new Map();
  function rememberName(key, name) {
    if (!key || !name) return;
    customEmojiNames.delete(key);
    customEmojiNames.set(key, name);
    if (customEmojiNames.size > 100) customEmojiNames.delete(customEmojiNames.keys().next().value);
  }
  const knownName = (key) => customEmojiNames.get(key) ?? null;

  /** Кратковременный отклик меню; сам список хранится и меняется у Stoat */
  const favoriteStates = new Map();
  const FAVORITE_STATE_TTL = 60_000;
  let favoriteSync = null;
  let stopFavoriteSync = null;
  function watchFavoriteSync() {
    const store = window.__arachnidEmojiFavorites ?? null;
    if (store === favoriteSync) return store;
    stopFavoriteSync?.();
    favoriteSync = store;
    stopFavoriteSync = store?.subscribe?.(() => {
      const user = currentUser();
      for (const [key, state] of favoriteStates) {
        if (state.user !== user || state.expires <= Date.now()) {
          favoriteStates.delete(key);
          continue;
        }
        const synced = store.has?.(state.id);
        if (typeof synced === "boolean" && synced === state.value) favoriteStates.delete(key);
      }
    }) ?? null;
    return favoriteSync;
  }

  const favoriteStateKey = (entry) => `${currentUser() ?? "guest"}:${entry.key}`;
  const favoriteId = (entry) =>
    entry.text !== undefined ? NAMES.get(entry.text)?.[0] ?? entry.name : idOf(entry.src);

  function favoritePreview(preview, entry) {
    if (!preview || preview.hasAttribute("data-arachnid-emoji-hidden") || !entry.name) return null;
    const name = Array.from(preview.querySelectorAll("span"), (span) => /^:([^:\s]+):$/.exec(span.textContent.trim())?.[1])
      .find(Boolean);
    if (name !== entry.name) return null;
    return Array.from(preview.querySelectorAll('[class*="material-symbols-"]'))
      .some((symbol) => symbol.textContent.trim() === "star");
  }

  function favoriteStatus(entry, preview) {
    watchFavoriteSync();
    const shown = favoritePreview(preview, entry);
    if (typeof shown === "boolean") return shown;
    const key = favoriteStateKey(entry);
    const optimistic = favoriteStates.get(key);
    if (optimistic) {
      if (optimistic.user === currentUser() && optimistic.expires > Date.now()) return optimistic.value;
      favoriteStates.delete(key);
    }
    const synced = favoriteSync?.has?.(favoriteId(entry));
    return typeof synced === "boolean" ? synced : null;
  }

  function rememberFavoriteState(entry, value) {
    const user = currentUser();
    const now = Date.now();
    for (const [key, state] of favoriteStates) {
      if (state.user !== user || state.expires <= now) favoriteStates.delete(key);
    }
    const key = favoriteStateKey(entry);
    favoriteStates.delete(key);
    favoriteStates.set(key, { value, id: favoriteId(entry), user, expires: now + FAVORITE_STATE_TTL });
    while (favoriteStates.size > 100) favoriteStates.delete(favoriteStates.keys().next().value);
  }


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

  const icon = (name) =>
    h("span", { class: "material-symbols-outlined", "aria-hidden": "true" }, name);

  // Компактная общая высота штатного preview, своего preview и кнопки.
  // Содержимое — строка имени 24 px, подпись сервера 0.9rem и зазор 1 px;
  // сверху и снизу остаётся по gap-xs. Метаданные центрируются как единый блок,
  // поэтому отдельную пустую высоту для центрирования строки имени не резервируем.
  const EMOJI_PREVIEW_HEIGHT =
    "calc(24px + 0.9rem + 1px + var(--gap-xs, 4px) + var(--gap-xs, 4px))";
  // Текст и Material Symbols в компактной панели оптически сидят выше центра.
  const PREVIEW_VERTICAL_NUDGE = "calc(var(--gap-xs, 4px) / 2)";

  // Цвета — переменные Material 3 for-web, подходят к любой теме. Заголовки,
  // ячейки и полоса предпросмотра повторяют свои элементы for-web
  // (EmojiOption, EmojiPreviewBar, PreviewEmoji, PreviewName). Реакции и
  // значки ролей — отдельным стилем (INTERFACE_STYLE): его включает и
  // выключает настройка `interface`.
  const STYLE = `
.arachnid-emoji-rail {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
}
.arachnid-emoji-rail-button {
  flex-shrink: 0;
  width: 100%;
  height: ${CELL}px;
  padding: 0;
  border: none;
  background: none;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--md-sys-color-on-surface-variant);
}
.arachnid-emoji-rail-button > span {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 22px;
  transition: background-color 0.1s, color 0.1s;
}
.arachnid-emoji-rail-button:hover > span {
  color: var(--md-sys-color-on-surface);
  background: color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent);
}
.arachnid-emoji-dock-slot {
  position: absolute;
  inset-inline-start: 0;
  inset-block-end: 0;
  z-index: 1;
  display: flex;
  align-items: stretch;
  box-sizing: border-box;
  width: 40px;
  min-width: 0;
  height: ${EMOJI_PREVIEW_HEIGHT};
  min-height: 0;
  pointer-events: none;
}
/*
   These controls deliberately live in different layout columns: the jump
   button overlays only the server/category rail; the preview is a normal
   flex item at the end of the emoji column. Their separate surfaces meet
   at one shared-looking edge without combining the controls.
*/
.arachnid-emoji-preview-slot {
  display: flex;
  flex: 0 0 ${EMOJI_PREVIEW_HEIGHT};
  align-items: stretch;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  min-height: 0;
  height: ${EMOJI_PREVIEW_HEIGHT};
  pointer-events: none;
}
.arachnid-emoji-dock,
.arachnid-emoji-preview-surface {
  display: flex;
  align-items: stretch;
  box-sizing: border-box;
  min-width: 0;
  height: 100%;
  min-height: 0;
  pointer-events: none;
  border: 0;
  border-radius: 0;
  background: var(--md-sys-color-surface-container, Canvas);
}
/* Draw the horizontal edges inside the surface: an outside outline makes
   the dock visibly taller than an equally sized preview. The dock's right
   edge falls on the preview's left edge, yielding a single shared divider. */
.arachnid-emoji-dock {
  width: 100%;
  box-shadow:
    inset 0 1px 0 var(--md-sys-color-outline-variant, CanvasText),
    inset 1px 0 0 var(--md-sys-color-outline-variant, CanvasText),
    inset 0 -1px 0 var(--md-sys-color-outline-variant, CanvasText),
    1px 0 0 var(--md-sys-color-outline-variant, CanvasText);
}
.arachnid-emoji-preview-surface {
  box-shadow:
    inset 0 1px 0 var(--md-sys-color-outline-variant, CanvasText),
    inset 1px 0 0 var(--md-sys-color-outline-variant, CanvasText);
}
/* The quick-jump button and name preview paint their own independent surfaces. */
.arachnid-emoji-dock > .arachnid-emoji-rail-button {
  flex: 1 1 auto;
  box-sizing: border-box !important;
  width: 100% !important;
  height: 100% !important;
  min-height: 0 !important;
  max-height: none !important;
  pointer-events: auto;
  border: 0 !important;
  border-radius: inherit !important;
  background: transparent !important;
}
.arachnid-emoji-preview-surface {
  flex: 1 1 auto;
  width: 100%;
  overflow: hidden;
  pointer-events: auto;
}
.arachnid-emoji-dock-slot[hidden],
.arachnid-emoji-dock[hidden],
.arachnid-emoji-preview-slot[hidden],
.arachnid-emoji-preview-surface[hidden] {
  display: none !important;
}
.arachnid-emoji-preview-surface > [data-arachnid-emoji-native-preview],
.arachnid-emoji-preview-surface > .arachnid-emoji-preview {
  flex: 1 1 auto;
  width: 100%;
  min-width: 0;
}
/* Non-Arachnid fallback: keep Stoat's filled 32 px mood glyph. The theme
   replaces it from its semantic marker and preserves this optical alignment. */
.arachnid-emoji-dock > .arachnid-emoji-rail-button > span {
  font-size: 32px !important;
  line-height: 1 !important;
  font-variation-settings: "FILL" 1, "wght" 400, "GRAD" 0 !important;
  transform: translateY(${PREVIEW_VERTICAL_NUDGE});
}
/* The native Default row is the final virtual row. Reclaim its hidden 40 px. */
[data-arachnid-emoji-native-rail] { margin-bottom: -${CELL}px !important; }
.arachnid-emoji-divider {
  flex-shrink: 0;
  height: 1px;
  margin: 4px 8px;
  background: var(--md-sys-color-outline-variant);
}
[data-arachnid-emoji-default] { display: none !important; }
.arachnid-emoji-standard[hidden],
.arachnid-emoji-cell[hidden] { display: none; }
.arachnid-emoji-title {
  height: ${CELL}px;
  display: flex;
  align-items: center;
  padding-inline: var(--gap-md);
}
.arachnid-emoji-cells { display: grid; }
.arachnid-emoji-cell {
  flex-shrink: 0;
  width: ${CELL}px;
  height: ${CELL}px;
  padding: var(--gap-sm);
  border: none;
  border-radius: var(--borderRadius-sm);
  background: none;
  cursor: pointer;
}
.arachnid-emoji-cell:hover {
  background: color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent);
}
.arachnid-emoji-cell img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  pointer-events: none;
}
.arachnid-emoji-standard {
  position: relative;
  flex-shrink: 0;
}
.arachnid-emoji-standard > * {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: ${CELL}px;
  box-sizing: border-box;
  contain: strict;
}
.arachnid-emoji-row { display: flex; }
.arachnid-emoji-preview {
  display: flex;
  align-items: center;
  gap: var(--gap-sm);
  padding: var(--gap-xs) var(--gap-md);
  height: ${EMOJI_PREVIEW_HEIGHT} !important;
  min-height: ${EMOJI_PREVIEW_HEIGHT} !important;
  max-height: ${EMOJI_PREVIEW_HEIGHT} !important;
  flex-shrink: 0;
  box-sizing: border-box;
}
.arachnid-emoji-preview > img {
  width: 24px;
  height: 24px;
  flex-shrink: 0;
  display: block;
  object-fit: contain;
}
.arachnid-emoji-preview > span {
  display: block;
  height: 24px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.875rem;
  font-weight: 600;
  line-height: 24px;
  color: var(--colour-foreground);
}
/* Keep the native footer and quick-jump button compact and equal in height.
   Center the name and server caption together as one block, with the image and
   optional server avatar aligned to that block's midline. Nudge the group down
   slightly for optical balance; keep the star optically centered on the name.
   The 24px name row reserves its star column even when the emoji is not starred. */
[data-arachnid-emoji-native-preview] {
  box-sizing: border-box !important;
  height: ${EMOJI_PREVIEW_HEIGHT} !important;
  min-height: ${EMOJI_PREVIEW_HEIGHT} !important;
  max-height: ${EMOJI_PREVIEW_HEIGHT} !important;
  margin: 0 !important;
  padding-block: 0 !important;
  align-self: stretch !important;
  align-items: center !important;
  border: 0 !important;
  background: transparent !important;
  box-shadow: none !important;
}
[data-arachnid-emoji-preview-content] {
  box-sizing: border-box;
  height: 100% !important;
  min-height: 0;
  align-self: stretch !important;
  align-items: stretch !important;
  transform: translateY(${PREVIEW_VERTICAL_NUDGE});
}
[data-arachnid-emoji-preview-icon] {
  box-sizing: border-box;
  display: flex;
  flex: 0 0 24px;
  width: 24px;
  height: 24px;
  align-items: center;
  justify-content: center;
  align-self: center !important;
}
[data-arachnid-emoji-preview-details] {
  display: grid !important;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: 24px auto;
  row-gap: 1px;
  align-content: center;
  box-sizing: border-box;
  flex: 1 1 0;
  height: 100% !important;
  min-width: 0;
  min-height: 0;
  align-self: stretch !important;
}
[data-arachnid-emoji-preview-name-block] {
  grid-column: 1;
  grid-row: 1;
  align-self: center;
  display: block;
  width: 100%;
  height: 24px;
  min-height: 24px;
  min-width: 0;
  overflow: hidden;
}
[data-arachnid-emoji-preview-name-row] {
  display: grid !important;
  grid-template-columns: 24px minmax(0, 1fr);
  grid-template-rows: 24px;
  column-gap: var(--gap-sm, 4px);
  align-items: center;
  width: 100%;
  height: 24px;
  min-height: 24px;
  min-width: 0;
  box-sizing: border-box;
}
[data-arachnid-emoji-preview-name-row] > .material-symbols-outlined {
  grid-column: 1;
  box-sizing: border-box;
  width: 24px;
  height: 24px;
  display: flex !important;
  align-items: center;
  justify-content: center;
  font-size: 24px;
  line-height: 1;
  transform: translateY(${PREVIEW_VERTICAL_NUDGE});
}
[data-arachnid-emoji-preview-name-row] > :not(.material-symbols-outlined) {
  grid-column: 2;
  display: block;
  align-self: center;
  min-width: 0;
  line-height: 1.2;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
[data-arachnid-emoji-preview-from] {
  grid-column: 1;
  grid-row: 2;
  box-sizing: border-box;
  display: block;
  min-width: 0;
  line-height: 1.2;
  margin-top: 0 !important;
  margin-bottom: 0;
  margin-inline-start: calc(24px + var(--gap-sm, 4px));
  padding-top: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
[data-arachnid-emoji-preview-avatar] {
  align-self: center !important;
  transform: translateY(${PREVIEW_VERTICAL_NUDGE});
}

[data-arachnid-emoji-hidden] { display: none !important; }
.arachnid-emoji-menu {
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
  box-shadow: var(--md-sys-elevation-2);
  user-select: none;
  font-size: 0.875rem;
  line-height: 1.25rem;
}
.arachnid-emoji-menu-item {
  display: flex;
  gap: var(--gap-md);
  align-items: center;
  padding: var(--gap-md) var(--gap-lg);
  cursor: pointer;
}
.arachnid-emoji-menu-item:hover {
  background: color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent);
}
.arachnid-emoji-menu-item:active {
  background: color-mix(in srgb, var(--md-sys-color-on-surface) 12%, transparent);
}
.arachnid-emoji-menu-item > .material-symbols-outlined { font-size: 16px; }
.arachnid-emoji-menu-item > [data-fill] { font-variation-settings: "FILL" 1; }
.arachnid-emoji-menu-item > span:not([aria-hidden="true"]) { flex-grow: 1; margin-top: 1px; }
.arachnid-emoji-snackbar {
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

  /** Рамка картинки или видео в сообщении — SizedContent for-web: размеры
   *  задаёт встроенный стиль с aspect-ratio */
  const SIZED_CONTENT = 'main div[style*="aspect-ratio"]';
  const SIZED_IMAGE = `${SIZED_CONTENT} > img`;
  /** Отметка загрузившейся (или не загрузившейся) картинки */
  const IMAGE_SHOWN = "data-arachnid-shown";
  /** Анимация, по началу которой видно, что картинка попала в документ */
  const IMAGE_APPEARED = "arachnid-image-appeared";
  /** Повторы загрузки картинки после ошибки, мс; потом — значок битой картинки */
  const IMAGE_RETRIES_MS = [1000, 2000, 5000, 10000, 30000];

  /** Реакции, заголовки групп участников и значки ролей (см. начало файла) */
  const INTERFACE_STYLE = `
${REACTION} {
  align-items: center;
}
${REACTION} > img.emoji {
  width: ${REACTION_EMOJI};
  height: ${REACTION_EMOJI};
}
${MEMBER_GROUP} {
  box-sizing: border-box;
  height: ${MEMBER_ROW}px;
  padding-top: ${MEMBER_ROW - ROLE_ICON_SIZE - MEMBER_GROUP_GAP}px;
  padding-bottom: ${MEMBER_GROUP_GAP}px;
}
${MEMBER_ROLE_ICON} {
  width: auto;
  max-width: ${ROLE_ICON_SIZE * ROLE_ICON_MAX_RATIO}px;
  object-fit: contain;
  border-radius: 0;
}
${MESSAGE_ROLE_ICON} {
  border-radius: 0;
}
${MESSAGE_ROLE_ICON} > img {
  object-fit: contain;
}
[${JOINED_MARK}] {
  grid-column: 1 / -1;
  order: 1;
  aspect-ratio: auto;
  overflow: visible;
  padding: 10px var(--gap-lg, 15px);
  gap: 6px;
}
[${JOINED_MARK}] > :not(.arachnid-joined) { display: none; }
[${LONE_MARK}] {
  grid-column: 1 / -1;
  aspect-ratio: auto;
}
[${NAMES_MARK}] {
  flex-direction: column;
  align-items: flex-start;
  gap: var(--gap-xs, 4px);
}
[${NAMES_MARK}] > :last-child {
  align-self: stretch;
  text-align: start;
}
[${NAMES_MARK}] > :last-child:has(span:empty) { display: none; }
.arachnid-joined {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.arachnid-joined-title {
  font-size: 0.75rem;
  line-height: 1rem;
  font-weight: 500;
  letter-spacing: 0.03125rem;
  color: var(--md-sys-color-on-surface-variant);
}
.arachnid-joined-dates {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  font-size: 0.875rem;
  line-height: 1.25rem;
}
.arachnid-joined-date {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}
.arachnid-joined-icon {
  flex-shrink: 0;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  object-fit: cover;
}
span.arachnid-joined-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  font-weight: 600;
  color: var(--md-sys-color-on-primary-container);
  background: var(--md-sys-color-primary-container);
}
/* подсказка — как TooltipBase for-web */
.arachnid-joined-date:hover::after {
  content: attr(data-tip);
  position: absolute;
  left: 50%;
  bottom: calc(100% + 6px);
  transform: translateX(-50%);
  z-index: 1;
  padding: var(--gap-md, 8px);
  border-radius: var(--borderRadius-md, 12px);
  color: white;
  background: black;
  font-size: 0.6875rem;
  line-height: 0.875rem;
  font-weight: 500;
  white-space: nowrap;
  pointer-events: none;
}
/* картинки вложений и встраиваний (SizedContent for-web) — не построчно по
   мере загрузки: пока грузятся, на их месте мерцает заглушка, как у
   сообщений, загрузились — плавно проявляются */
${SIZED_IMAGE} {
  transition: opacity 0.25s ease-out;
}
${SIZED_IMAGE}:not([${IMAGE_SHOWN}]) {
  opacity: 0;
  /* пустая анимация: её начало сообщает, что картинка появилась в документе */
  animation: ${IMAGE_APPEARED} 1ms;
}
@keyframes ${IMAGE_APPEARED} {
}
${SIZED_CONTENT}:has(> img:not([${IMAGE_SHOWN}])) {
  background: linear-gradient(
    90deg,
    var(--md-sys-color-surface-container-highest) 25%,
    var(--md-sys-color-surface-container-high) 50%,
    var(--md-sys-color-surface-container-highest) 75%
  );
  background-size: 200% 100%;
  animation: arachnid-image-shimmer 1.5s infinite;
}
@keyframes arachnid-image-shimmer {
  from {
    background-position: 200% 0;
  }
  to {
    background-position: -200% 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  ${SIZED_IMAGE} {
    transition: none;
  }
  ${SIZED_CONTENT} {
    animation: none;
  }
}
`;

  function ensureStyle(id, css) {
    if (document.getElementById(id)) return;
    const style = h("style", { id });
    style.textContent = css;
    (document.head ?? document.documentElement).append(style);
  }

  // ─────────────────────────────── меню ───────────────────────────────
  // Правый щелчок в окне эмодзи — своё меню в стиле ContextMenu for-web
  // (как меню избранных GIF в gifs.js) вместо меню браузера.

  /** Ошибка команды — по её коду на языке интерфейса (i18n.js) */
  const errorText = (error) => i18n.errorText(error);

  let snackbar = null;
  let snackbarTimer = 0;
  function toast(message) {
    snackbar?.remove();
    clearTimeout(snackbarTimer);
    snackbar = h("div", { class: "arachnid-emoji-snackbar", role: "status" }, message);
    document.body.append(snackbar);
    snackbarTimer = setTimeout(() => {
      snackbar?.remove();
      snackbar = null;
    }, 4000);
  }

  /** Не дать for-web закрыть окно эмодзи: оно закрывается по нажатию вне себя */
  function keepFloating(element) {
    for (const type of ["mousedown", "pointerdown"]) {
      element.addEventListener(type, (event) => event.stopPropagation());
    }
  }

  let menuState = null;
  const closeMenu = () => menuState?.close();

  /** Меню у точки `x, y`: `entries` — `{ icon, label, fill?, action }` */
  function showMenu(x, y, entries) {
    closeMenu();
    const menu = h("div", { class: "arachnid-emoji-menu", role: "menu", "data-arachnid-emoji-menu": true });
    for (const entry of entries) {
      const glyph = icon(entry.icon);
      if (entry.fill) glyph.setAttribute("data-fill", "");
      const item = h("a", { class: "arachnid-emoji-menu-item", role: "menuitem" }, glyph, h("span", null, entry.label));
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
      // Escape закрывает только меню, окно эмодзи остаётся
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

  /**
   * Сохранить картинку эмодзи: страница берёт ту же картинку, что
   * показывает (стандартные эмодзи клиент отдаёт растром из своего набора),
   * а клиент спрашивает, куда её записать (image_save.rs).
   */
  async function downloadEmoji(entry) {
    try {
      const response = await fetch(entry.src);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = new Uint8Array(await response.arrayBuffer());
      const name = entry.name ?? idOf(entry.src) ?? "emoji";
      await invoke("image_save", { name, data: Array.from(data) });
    } catch (error) {
      console.warn("[emoji] картинка не сохранена", error);
      toast(`${text.failed}: ${errorText(error)}`);
    }
  }

  /** Пункты меню эмодзи: скачать и, если известно имя, избранное Stoat */
  function emojiMenuEntries(entry, favorite, toggleFavorite) {
    const entries = [{ icon: "download", label: text.download, action: () => void downloadEmoji(entry) }];
    if (entry.key && entry.name) {
      entries.push({
        icon: "star",
        fill: favorite,
        label: favorite ? text.unfavorite : text.favorite,
        action: toggleFavorite,
      });
    }
    return entries;
  }

  /** Имя файла эмодзи сервера, если имени нет: id из адреса autumn */
  const idOf = (src) => /\/emojis\/([A-Za-z0-9_-]+)/.exec(src ?? "")?.[1] ?? null;

  // ─────────────────────────────── набор ───────────────────────────────

  /** Набор стандартных эмодзи из адреса картинки for-web */
  const packOf = (src) => /\/emoji\/([a-z0-9-]+)\//.exec(src ?? "")?.[1] ?? null;

  /**
   * Набор из настроек for-web: IndexedDB `localforage`, ключ `settings` в
   * хранилище аккаунта или общем (подробно — в defaults.js); без настройки —
   * набор for-web по умолчанию. null — настроек нет. Базу и хранилища скрипт
   * не создаёт и обновлению базы не мешает.
   */
  function storedPack() {
    return new Promise((resolve) => {
      const request = indexedDB.open("localforage");
      request.onupgradeneeded = () => request.transaction.abort();
      request.onerror = (event) => {
        event.preventDefault();
        resolve(null);
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => db.close();
        const names = Array.from(db.objectStoreNames);
        const own = `@${currentUser()}`;
        const store = names.includes(own) ? own : names.includes("keyvaluepairs") ? "keyvaluepairs" : null;
        if (!store) {
          db.close();
          resolve(null);
          return;
        }
        const read = db.transaction(store, "readonly").objectStore(store).get("settings");
        read.onsuccess = () => {
          db.close();
          const settings = read.result;
          const pack = settings && typeof settings === "object" ? (settings["appearance:unicode_emoji"] ?? WEB_DEFAULT_PACK) : null;
          resolve(typeof pack === "string" && /^[a-z0-9-]+$/.test(pack) ? pack : null);
        };
        read.onerror = (event) => {
          event.preventDefault();
          db.close();
          resolve(null);
        };
      };
    });
  }

  // ─────────────────────────────── окно ───────────────────────────────

  /** Найти части окна выбора эмодзи по полю поиска */
  function parts(input) {
    let block = input;
    for (let depth = 0; depth < 6 && block; depth++) {
      const row = block.nextElementSibling;
      if (row?.querySelector(VIRTUAL_LIST)) {
        const rail = row.children[0];
        const column = row.children[1];
        const grid = column?.children[0];
        const railList = rail?.querySelector(`:scope > ${VIRTUAL_LIST}`);
        const gridList = grid?.querySelector(`:scope > ${VIRTUAL_LIST}`);
        if (!railList || !gridList) return null;
        // всё окно — блок в #floating (Portal for-web), иначе — поле с рядом
        const root = input.closest("#floating > *") ?? row.parentElement;
        return { root, input, row, rail, railList, grid, gridList, column, preview: column.children[1] ?? null };
      }
      block = block.parentElement;
    }
    return null;
  }

  /**
   * Строки своего списка при `columns` эмодзи в строке: у каждого раздела —
   * строка заголовка и строки эмодзи.
   */
  function shapeFor(columns) {
    let row = 0;
    const sections = CATEGORIES.map((category) => {
      const section = { category, header: row, rows: Math.ceil(category.indices.length / columns) };
      row += 1 + section.rows;
      return section;
    });
    return { columns, sections, rows: row };
  }

  /**
   * Имя для поиска for-web, под которым эмодзи найдётся быстрее всего: из его
   * имён — то, что входит в имена меньшего числа эмодзи (поиск for-web ищет
   * подстроку).
   */
  function searchName(emoji) {
    const names = NAMES.get(emoji);
    if (!names?.length) return null;
    let best = names[0];
    let fewest = Infinity;
    for (const name of names) {
      const needle = name.toLowerCase();
      let count = 0;
      for (const others of NAMES.values()) {
        if (others.some((other) => other.toLowerCase().includes(needle))) count++;
      }
      if (count < fewest) {
        best = name;
        fewest = count;
      }
    }
    return best;
  }

  /** Блоки открытых улучшенных окон — у них своё меню */
  const pickerRoots = new Set();

  /** Дополнить окно; возвращает, что сделать, когда оно закроется */
  function enhance(picker) {
    const { root, input, row, rail, railList, grid, gridList, column, preview } = picker;
    const nativeRailAttribute = "data-arachnid-emoji-native-rail";
    railList.setAttribute(nativeRailAttribute, "");
    input.dataset.arachnidEmoji = "";

    /**
     * Ширина содержимого сетки — её же for-web берёт у ResizeObserver для
     * числа эмодзи в строке. До первого замера — по размерам блока.
     */
    let gridWidth = null;
    function columns() {
      if (gridWidth === null) {
        const style = getComputedStyle(grid);
        gridWidth = grid.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      }
      return Math.max(1, Math.floor(gridWidth / CELL));
    }
    const filtering = () => input.value !== "";
    /** Отступ элемента от начала прокрутки сетки */
    const offsetOf = (element) =>
      element.getBoundingClientRect().top - grid.getBoundingClientRect().top + grid.scrollTop;

    /** Поиск for-web: Solid берёт значение поля из события input */
    function setFilter(value) {
      if (input.value === value) return;
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }

    const cells = () => Array.from(gridList.children);
    // Картинка эмодзи — прямо в ячейке (рядом с md-ripple). В заголовке
    // сервера картинка — значок сервера внутри Avatar: это не эмодзи.
    const imageOf = (cell) => cell.querySelector(":scope > img");
    const nextFrame = () =>
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

    function scrollGrid(top) {
      grid.scrollTop = Math.max(0, Math.round(top));
    }

    // ─────────────────────── выбор через for-web ───────────────────────
    // Выбор эмодзи for-web делает в обработчике щелчка своей ячейки (вставка в
    // сообщение или реакция — смотря откуда открыто окно, с меткой набора), и
    // снаружи до него не добраться. Поэтому щелчок по своей ячейке передаётся
    // ячейке for-web.
    let activating = false;

    /** Ячейка for-web с этим эмодзи среди отрисованных */
    function findCell(entry) {
      return (
        cells().find((cell) => {
          const image = imageOf(cell);
          if (!image) return false;
          return entry.text !== undefined
            ? image.classList.contains("emoji") && image.alt === entry.text
            : !image.classList.contains("emoji") && image.src === entry.src;
        }) ?? null
      );
    }

    /**
     * Выбрать эмодзи через ячейку for-web: поиск по имени показывает её в
     * сетке, щелчок по ней делает то же, что и обычный выбор. Обычно всё
     * происходит синхронно, до отрисовки кадра, — поиск на экране не
     * мелькает. Только если результатов много и нужная ячейка не отрисована,
     * результаты пролистываются с начала.
     */
    async function activate(entry, { favorite = false } = {}) {
      if (activating) return false;
      activating = true;
      const top = grid.scrollTop;
      let activated = false;
      try {
        showSearch(true);
        setFilter((entry.text !== undefined && searchName(entry.text)) || entry.name);
        let cell = findCell(entry);
        if (!cell) {
          scrollGrid(offsetOf(gridList));
          await nextFrame();
          cell = findCell(entry);
        }
        for (let page = 0; !cell && page < 100; page++) {
          const max = grid.scrollHeight - grid.clientHeight;
          if (grid.scrollTop >= max) break;
          grid.scrollTop = Math.min(max, grid.scrollTop + grid.clientHeight);
          await nextFrame();
          cell = findCell(entry);
        }
        if (cell) {
          if (favorite) {
            // EmojiItem for-web toggles its official, account-synced
            // Favourites state on Alt+click and does not insert the emoji.
            cell.dispatchEvent(new MouseEvent("click", { bubbles: true, altKey: true }));
          } else {
            cell.click();
          }
          activated = true;
        }
      } finally {
        setFilter("");
        activating = false;
        showSearch(filtering());
        grid.scrollTop = top;
      }
      return activated;
    }

    // ─────────────────────── набор эмодзи ───────────────────────
    /** Набор стандартных эмодзи; null — ещё не известен */
    let pack = null;

    /** Набор по отрисованной картинке for-web (и в обрезанной части списка) */
    function seenPack() {
      for (const image of gridList.querySelectorAll("img.emoji")) {
        const own = packOf(image.src);
        if (own) return own;
      }
      return null;
    }

    function setPack(value) {
      if (!value || value === pack) return;
      pack = value;
      for (const [row, element] of drawn) fillRow(element, row);
    }

    // ─────────────────────── предпросмотр ───────────────────────
    // Полоса for-web показывает эмодзи под указателем только для своих
    // ячеек; для своих ячеек на её месте — своя полоса.
    const ownPreview = preview
      ? h(
          "div",
          { class: "arachnid-emoji-preview", "data-arachnid-emoji-preview": true, "data-arachnid-emoji-hidden": true },
          h("img", { alt: "", draggable: "false" }),
          h("span"),
        )
      : null;
    const standardDock = h("div", { class: "arachnid-emoji-dock", hidden: true });
    const previewArea = h("div", {
      class: "arachnid-emoji-preview-surface",
      hidden: true,
      "aria-hidden": "true",
    });
    const dockSlot = h("div", { class: "arachnid-emoji-dock-slot", hidden: true }, standardDock);
    const previewSlot = h("div", { class: "arachnid-emoji-preview-slot", hidden: true }, previewArea);
    const originalRowPosition = {
      value: row.style.getPropertyValue("position"),
      priority: row.style.getPropertyPriority("position"),
    };
    const positionedRow = getComputedStyle(row).position === "static";
    if (positionedRow) row.style.setProperty("position", "relative");
    const originalRailMarginBlockEnd = {
      value: rail.style.getPropertyValue("margin-block-end"),
      priority: rail.style.getPropertyPriority("margin-block-end"),
    };
    const baseRailMarginBlockEnd = getComputedStyle(rail).marginBlockEnd;
    if (preview) {
      preview.setAttribute("data-arachnid-emoji-hidden", "");
      previewArea.append(preview, ownPreview);
    }
    // The jump control belongs to the rail; the hover panel stays in the
    // emoji column's flex flow. They never share a footer or control each
    // other's available space.
    row.append(dockSlot);
    column.append(previewSlot);

    const nativePreviewAttribute = "data-arachnid-emoji-native-preview";
    const nativePreviewContentAttribute = "data-arachnid-emoji-preview-content";
    const nativePreviewIconAttribute = "data-arachnid-emoji-preview-icon";
    const nativePreviewDetailsAttribute = "data-arachnid-emoji-preview-details";
    const nativePreviewAvatarAttribute = "data-arachnid-emoji-preview-avatar";
    const nativePreviewNameBlockAttribute = "data-arachnid-emoji-preview-name-block";
    const nativePreviewNameRowAttribute = "data-arachnid-emoji-preview-name-row";
    const nativePreviewFromAttribute = "data-arachnid-emoji-preview-from";
    const nativePreviewMarkedAttributes = [
      nativePreviewContentAttribute,
      nativePreviewIconAttribute,
      nativePreviewDetailsAttribute,
      nativePreviewAvatarAttribute,
      nativePreviewNameBlockAttribute,
      nativePreviewNameRowAttribute,
      nativePreviewFromAttribute,
    ];
    function nativePreviewName() {
      return Array.from(preview?.querySelectorAll("span") ?? []).find(
        (element) => element.childElementCount === 0 && /^:[^:\s]+:$/.test(element.textContent.trim()),
      ) ?? null;
    }

    function markNativePreview() {
      if (!preview) return;
      const content = preview.firstElementChild;
      content?.setAttribute(nativePreviewContentAttribute, "");
      content?.firstElementChild?.setAttribute(nativePreviewIconAttribute, "");
      const details = content?.children[1];
      details?.setAttribute(nativePreviewDetailsAttribute, "");
      content?.nextElementSibling?.setAttribute(nativePreviewAvatarAttribute, "");
      details?.firstElementChild?.setAttribute(nativePreviewNameBlockAttribute, "");
      details?.children[1]?.setAttribute(nativePreviewFromAttribute, "");
      const name = nativePreviewName();
      if (name?.parentElement && name.parentElement !== preview) {
        name.parentElement.setAttribute(nativePreviewNameRowAttribute, "");
      }
    }

    // Only the rail dock consumes space in the left scroll column. The preview
    // is a normal child of the emoji column and consumes space there itself.
    let dockSpaceReserved = false;

    function restoreRailMarginBlockEnd() {
      if (originalRailMarginBlockEnd.value) {
        rail.style.setProperty("margin-block-end", originalRailMarginBlockEnd.value, originalRailMarginBlockEnd.priority);
      } else {
        rail.style.removeProperty("margin-block-end");
      }
    }

    function syncDockSpace() {
      const reserve = !dockSlot.hidden;
      if (reserve === dockSpaceReserved) return;
      dockSpaceReserved = reserve;
      if (reserve) {
        const margin = baseRailMarginBlockEnd === "auto"
          ? EMOJI_PREVIEW_HEIGHT
          : `calc(${baseRailMarginBlockEnd} + ${EMOJI_PREVIEW_HEIGHT})`;
        rail.style.setProperty("margin-block-end", margin);
      } else restoreRailMarginBlockEnd();
    }

    // Stoat's delegated hover handler updates `preview` after the event has
    // bubbled through this grid. Keep both the native and custom preview out of
    // the paint tree until the active item has supplied a real name.
    let activePreview = null;
    let activeEmojiKey = null;
    function syncPreviewSurface() {
      const ownHasName = activePreview === "own" && Boolean(
        /^:[^:\s]+:$/.test(ownPreview?.lastElementChild?.textContent.trim() ?? ""),
      );
      const nativeHasName = activePreview === "native" && Boolean(nativePreviewName());
      const visible = ownHasName || nativeHasName;
      ownPreview?.toggleAttribute("data-arachnid-emoji-hidden", !ownHasName);
      preview?.toggleAttribute("data-arachnid-emoji-hidden", !nativeHasName);
      previewSlot.hidden = !visible;
      previewArea.hidden = !visible;
      previewArea.setAttribute("aria-hidden", String(!visible));
    }

    const nativePreviewWatch = preview
      ? new MutationObserver(() => {
          markNativePreview();
          if (activePreview === "native") syncPreviewSurface();
        })
      : null;
    if (preview) {
      preview.setAttribute(nativePreviewAttribute, "");
      markNativePreview();
      nativePreviewWatch.observe(preview, { childList: true, subtree: true, characterData: true });
    }

    function showOwnPreview(own) {
      if (!ownPreview || !preview) return;
      activePreview = own ? "own" : "native";
      syncPreviewSurface();
    }

    function hidePreview() {
      activePreview = null;
      activeEmojiKey = null;
      syncPreviewSurface();
    }

    function showPreview(src, alt, name) {
      if (!ownPreview) return;
      const image = ownPreview.firstChild;
      if (src) image.src = src;
      else image.removeAttribute("src");
      image.alt = alt;
      ownPreview.lastChild.textContent = `:${name}:`;
      showOwnPreview(true);
    }

    hidePreview();

    // ─────────── штатные категории рейки Stoat ───────────
    const nativeSectionAttribute = "data-arachnid-emoji-section";
    const nativeSectionIconAttribute = "data-arachnid-emoji-section-icon";
    const nativeSectionHeadingIconAttribute = "data-arachnid-emoji-section-heading-icon";
    const nativeDefaultAttribute = "data-arachnid-emoji-default";
    const nativeSections = new Map();
    let activeNativeSection = null;

    function setActiveNativeSection(section) {
      activeNativeSection = section;
      for (const [id, item] of nativeSections) item.toggleAttribute("data-active", id === section);
    }

    function updateNativeRail() {
      nativeSections.clear();
      for (const item of railList.querySelectorAll('[role="listitem"]')) {
        const symbol = Array.from(item.children).find((child) => child.matches('[class*="material-symbols-"]'));
        const glyph = symbol?.textContent.trim();
        const section = glyph === "star" ? "favourites" : glyph === "history" || glyph === "schedule" ? "top" : glyph === "mood" || glyph === "emoji_emotions" ? "default" : null;

        item.removeAttribute(nativeSectionAttribute);
        item.removeAttribute(nativeDefaultAttribute);
        item.removeAttribute("data-active");
        for (const oldSymbol of item.querySelectorAll(`[${nativeSectionIconAttribute}]`)) {
          oldSymbol.removeAttribute(nativeSectionIconAttribute);
        }
        if (!section) continue;
        if (section === "default") {
          item.setAttribute(nativeDefaultAttribute, "");
          continue;
        }

        item.setAttribute(nativeSectionAttribute, section);
        // Keep Stoat's original text; the Arachnid theme maps semantic section
        // markers to the historical glyphs in CSS.
        symbol.setAttribute(nativeSectionIconAttribute, section);
        nativeSections.set(section, item);
        item.toggleAttribute("data-active", activeNativeSection === section);
      }
    }

    function updateNativeHeadings() {
      for (const symbol of gridList.querySelectorAll(`[${nativeSectionHeadingIconAttribute}]`)) {
        symbol.removeAttribute(nativeSectionHeadingIconAttribute);
      }
      for (const symbol of gridList.querySelectorAll('[class*="material-symbols-"]')) {
        // Native section rows render their Symbol directly before the title span.
        // Server headers and emoji cells do not have this icon/title pair.
        if (symbol.nextElementSibling?.localName !== "span") continue;
        const glyph = symbol.textContent.trim();
        const section = glyph === "star" ? "favourites" : glyph === "history" || glyph === "schedule" ? "top" : null;
        if (section) symbol.setAttribute(nativeSectionHeadingIconAttribute, section);
      }
    }

    function onNativeRailClick(event) {
      if (!(event.target instanceof Element)) return;
      const item = event.target.closest('[role="listitem"]');
      if (item?.parentElement !== railList) return;
      setActiveNativeSection(item.getAttribute(nativeSectionAttribute));
    }

    updateNativeRail();
    const nativeRailWatch = new MutationObserver(updateNativeRail);
    nativeRailWatch.observe(railList, { childList: true, subtree: true, characterData: true });
    updateNativeHeadings();
    const nativeHeadingWatch = new MutationObserver(updateNativeHeadings);
    nativeHeadingWatch.observe(gridList, { childList: true, subtree: true, characterData: true });
    // ServerItem stops click bubbling, so capture its native section selection.
    railList.addEventListener("click", onNativeRailClick, true);

    async function toggleEmojiFavorite(entry, favorite) {
      let wasFavorite = favorite;
      const store = watchFavoriteSync();
      const id = favoriteId(entry);
      if (wasFavorite === null && id && store?.load) {
        try {
          await store.load();
          const synced = store.has?.(id);
          if (typeof synced === "boolean") wasFavorite = synced;
        } catch {
          // Offline state is still toggled through the official picker below.
        }
      }
      if (wasFavorite === null) wasFavorite = false;
      const activated = await activate(entry, { favorite: true });
      if (activated) rememberFavoriteState(entry, !wasFavorite);
    }

    // ─────────────────────── стандартные эмодзи ───────────────────────
    // Список for-web обрезается перед заголовком «Default»: строк в нём —
    // высота из его стиля / 40, из них стандартных эмодзи — EMOJI_COUNT по
    // `columns` в строке. Сам список при этом не меняется (его ячейки за
    // обрезкой не видны, и их картинки не загружаются), а прокрутка и
    // разметка над ним остаются прежними.
    const standard = h("div", {
      class: "arachnid-emoji-standard",
      role: "list",
      "data-arachnid-emoji-standard": true,
    });
    gridList.after(standard);

    let shape = shapeFor(columns());
    standard.style.height = `${shape.rows * CELL}px`;
    /** Отрисованные строки своего списка: номер строки → элемент */
    const drawn = new Map();
    /** Убранные элементы строк — для повторного использования */
    const spare = { titles: [], rows: [] };

    const sectionAt = (row) =>
      shape.sections.find((section) => row >= section.header && row <= section.header + section.rows);

    const titleElement = () =>
      spare.titles.pop() ??
      h("div", { class: "arachnid-emoji-title", role: "heading", "aria-level": "3" }, h("span"));

    function rowElement() {
      const reused = spare.rows.pop();
      if (reused) return reused;
      const row = h("div", { class: "arachnid-emoji-row", role: "presentation" });
      for (let column = 0; column < shape.columns; column++) {
        row.append(
          h(
            "button",
            { type: "button", class: "arachnid-emoji-cell", role: "listitem" },
            h("img", { class: "emoji", draggable: "false", alt: "" }),
          ),
        );
      }
      return row;
    }

    /** Показать в элементе строку `row` своего списка */
    function fillRow(element, row) {
      const section = sectionAt(row);
      element.style.transform = `translateY(${row * CELL}px)`;
      if (row === section.header) {
        element.firstChild.textContent = text[section.category.id];
        return;
      }
      const start = (row - section.header - 1) * shape.columns;
      for (let column = 0; column < shape.columns; column++) {
        const button = element.children[column];
        const index = section.category.indices[start + column];
        button.hidden = index === undefined;
        if (button.hidden) continue;
        const [emoji, name] = MAPPING[index];
        const image = button.firstChild;
        button.dataset.index = String(index);
        button.title = `:${name}:`;
        image.alt = emoji;
        const src = pack ? emojiUrl(pack, emoji) : null;
        if (!src) image.removeAttribute("src");
        else if (image.getAttribute("src") !== src) image.src = src;
      }
    }

    function dropRow(row) {
      const element = drawn.get(row);
      drawn.delete(row);
      element.remove();
      (element.classList.contains("arachnid-emoji-row") ? spare.rows : spare.titles).push(element);
    }

    /** Отрисовать видимые строки своего списка (и запас вокруг них) */
    function drawStandard() {
      if (standard.hidden) return;
      const { standardTop, height } = measure();
      const view = grid.scrollTop - standardTop;
      const first = Math.max(0, Math.floor(view / CELL) - OVERSCAN_ROWS);
      const last = Math.min(shape.rows - 1, Math.floor((view + height) / CELL) + OVERSCAN_ROWS);
      for (const row of Array.from(drawn.keys())) if (row < first || row > last) dropRow(row);
      for (let row = first; row <= last; row++) {
        if (drawn.has(row)) continue;
        const element = row === sectionAt(row).header ? titleElement() : rowElement();
        fillRow(element, row);
        drawn.set(row, element);
        standard.append(element);
      }
    }

    /** Ширина сетки изменилась — строки другой длины */
    function reshape() {
      const count = columns();
      if (count === shape.columns) return;
      for (const row of Array.from(drawn.keys())) dropRow(row);
      spare.rows.length = 0;
      shape = shapeFor(count);
      standard.style.height = `${shape.rows * CELL}px`;
    }

    function cutList() {
      const total = Math.round(parseFloat(gridList.style.height || "0") / CELL);
      const leading = total - Math.ceil(EMOJI_COUNT / shape.columns);
      const height = `${Math.max(0, leading - 1) * CELL}px`;
      if (gridList.style.getPropertyValue("max-height") !== height) {
        gridList.style.setProperty("max-height", height, "important");
      }
      if (gridList.style.getPropertyValue("overflow") !== "clip") {
        gridList.style.setProperty("overflow", "clip", "important");
      }
    }

    function uncutList() {
      gridList.style.removeProperty("max-height");
      gridList.style.removeProperty("overflow");
    }

    /** Поиск — результаты for-web целиком; без поиска — свои разделы */
    function showSearch(searching) {
      standard.hidden = searching;
      if (searching) {
        uncutList();
        hidePreview();
      } else cutList();
      layout = null;
      update();
    }

    const cellOf = (event) => {
      const button = event.target instanceof Element ? event.target.closest(".arachnid-emoji-cell") : null;
      const entry = button && !button.hidden ? MAPPING[Number(button.dataset.index)] : null;
      return entry ? { button, emoji: entry[0], name: entry[1] } : null;
    };
    standard.addEventListener("click", (event) => {
      const cell = cellOf(event);
      if (cell) void activate({ text: cell.emoji, name: cell.name });
    });

    // ─────────────────────── учёт выбранных эмодзи ───────────────────────
    /** Имя из полосы предпросмотра for-web, если она показывает эту картинку */
    function previewName(image) {
      const shown = preview?.querySelector("img");
      if (!shown || image.classList.contains("emoji") || shown.src !== image.src) return null;
      for (const span of preview.querySelectorAll("span")) {
        const match = /^:([^:\s]+):$/.exec(span.textContent.trim());
        if (match) {
          rememberName(`c:${image.src}`, match[1]);
          return match[1];
        }
      }
      return null;
    }

    gridList.addEventListener("click", (event) => {
      let cell = event.target instanceof Element ? event.target : null;
      while (cell && cell.parentElement !== gridList) cell = cell.parentElement;
      const image = cell && imageOf(cell);
      if (!image || image.classList.contains("emoji")) return;
      const key = `c:${image.src}`;
      const name = previewName(image) ?? (activating ? input.value : null) ?? knownName(key);
      if (name) rememberName(key, name);
    });

    // ─────────────────────────── меню ───────────────────────────
    /** Стандартный эмодзи как запись избранного */
    const standardEntry = (emoji, name, src) => ({
      key: `u:${emoji}`,
      name,
      src: src || emojiUrl(pack ?? WEB_DEFAULT_PACK, emoji),
      text: emoji,
    });

    /**
     * Эмодзи под указателем: свои ячейки стандартных разделов и ячейки
     * for-web (эмодзи серверов, официальный Default и результаты поиска).
     * У эмодзи сервера имя — из полосы предпросмотра for-web или короткой
     * подсказки, сохранённой при наведении/выборе; без имени доступно только
     * скачивание. Заголовки — не эмодзи: меню на них нет.
     */
    function emojiAt(target) {
      if (!(target instanceof Element)) return null;
      const button = target.closest(".arachnid-emoji-cell");
      if (button) {
        if (button.hidden) return null;
        const mapped = MAPPING[Number(button.dataset.index)];
        return mapped ? standardEntry(mapped[0], mapped[1], button.firstChild.getAttribute("src")) : null;
      }
      let cell = target;
      while (cell && cell.parentElement !== gridList) cell = cell.parentElement;
      const image = cell && imageOf(cell);
      if (!image?.src) return null;
      if (image.classList.contains("emoji")) {
        const name = NAMES.get(image.alt)?.[0];
        return name ? standardEntry(image.alt, name, image.src) : null;
      }
      const key = `c:${image.src}`;
      return { key, name: previewName(image) ?? knownName(key), src: image.src };
    }

    let pointerPosition = null;
    let pointerRecheckFrame = 0;
    const keyOfEmoji = (entry) =>
      entry?.key ?? (entry?.text !== undefined ? `u:${entry.text}` : entry?.src ?? null);

    function onEmojiMouseOver(event) {
      if (Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) {
        pointerPosition = { x: event.clientX, y: event.clientY };
      }
      const custom = cellOf(event);
      if (custom) {
        activeEmojiKey = `u:${custom.emoji}`;
        showPreview(custom.button.firstChild.getAttribute("src"), custom.emoji, custom.name);
        return;
      }
      const entry = emojiAt(event.target);
      if (entry) {
        activeEmojiKey = keyOfEmoji(entry);
        showOwnPreview(false);
      }
    }

    function onEmojiMouseOut(event) {
      const next = event.relatedTarget;
      if (next instanceof Element && grid.contains(next) && emojiAt(next)) return;
      hidePreview();
    }

    function onEmojiPointerOut(event) {
      if (!(event.target instanceof Element) || !root.contains(event.target)) return;
      const next = event.relatedTarget;
      if (next instanceof Element && grid.contains(next) && emojiAt(next)) return;
      hidePreview();
    }

    function onEmojiPointerMove(event) {
      if (Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) {
        pointerPosition = { x: event.clientX, y: event.clientY };
      }
      if (activePreview === null) return;
      // Stoat keeps its module-level hoveredItem after onMouseEnter. Check the
      // real hit target globally so the name clears even when WebView2 misses
      // an out/leave event as the pointer moves to another picker control.
      const target = document.elementFromPoint(event.clientX, event.clientY);
      const entry = target instanceof Element && grid.contains(target) ? emojiAt(target) : null;
      const key = keyOfEmoji(entry);
      if (!key || (activeEmojiKey && key !== activeEmojiKey)) hidePreview();
    }

    function onPickerScroll() {
      if (activePreview === null || !pointerPosition || pointerRecheckFrame) return;
      pointerRecheckFrame = requestAnimationFrame(() => {
        pointerRecheckFrame = 0;
        if (activePreview === null) return;
        const target = document.elementFromPoint(pointerPosition.x, pointerPosition.y);
        const entry = target instanceof Element && grid.contains(target) ? emojiAt(target) : null;
        const key = keyOfEmoji(entry);
        // Scrolling beneath a stationary pointer does not reliably dispatch
        // pointerout in WebView2. Do not leave a stale name over a different
        // emoji, empty space, or another control.
        if (!key || (activeEmojiKey && key !== activeEmojiKey)) hidePreview();
      });
    }

    grid.addEventListener("mouseover", onEmojiMouseOver);
    grid.addEventListener("mouseout", onEmojiMouseOut);
    grid.addEventListener("pointerleave", hidePreview);
    grid.addEventListener("scroll", onPickerScroll, { passive: true });
    // Use document capture rather than only the picker root: a pointer can move
    // from the grid to its sibling controls (or out of the popover) without the
    // root seeing a usable mouseout target. The dock and preview keep independent
    // visibility; these events only control the right-hand name cell.
    document.addEventListener("pointerout", onEmojiPointerOut, true);
    document.addEventListener("pointermove", onEmojiPointerMove, true);
    document.addEventListener("mouseout", onEmojiPointerOut, true);
    document.addEventListener("mousemove", onEmojiPointerMove, true);
    document.addEventListener("scroll", onPickerScroll, true);
    window.addEventListener("resize", onPickerScroll);
    root.addEventListener("pointerleave", hidePreview);

    // На эмодзи — своё меню. Обработчик стоит на всём окне в фазе
    // перехвата: меню for-web на картинках ячеек (если оно есть) не
    // открывается вместе с ним. Меню браузера на остальном месте окна
    // убирает настройка `interface` (см. «меню браузера» ниже) — для всего
    // интерфейса сразу.
    function onContextMenu(event) {
      const entry = emojiAt(event.target);
      if (!entry) return;
      event.preventDefault();
      event.stopPropagation();
      const favorite = entry.key && entry.name ? favoriteStatus(entry, preview) : false;
      const menu = showMenu(
        event.clientX,
        event.clientY,
        emojiMenuEntries(entry, favorite === true, () => void toggleEmojiFavorite(entry, favorite)),
      );
      const store = watchFavoriteSync();
      if (favorite === null && entry.key && entry.name && typeof store?.load === "function") {
        void store.load().then(() => {
          if (menuState?.menu !== menu) return;
          const synced = favoriteStatus(entry, preview);
          if (typeof synced !== "boolean") return;
          const item = menu.querySelectorAll(".arachnid-emoji-menu-item")[1];
          if (!item) return;
          item.lastElementChild.textContent = synced ? text.unfavorite : text.favorite;
          item.firstElementChild.toggleAttribute("data-fill", synced);
        }).catch(() => {});
      }
    }
    root.addEventListener("contextmenu", onContextMenu, true);
    pickerRoots.add(root);

    // ─────────────────────────── колонка ───────────────────────────
    const sectionTop = (index) => offsetOf(standard) + shape.sections[index].header * CELL;

    function jumpToCategory(index) {
      setFilter("");
      scrollGrid(sectionTop(index));
    }

    function jumpToStandard() {
      const inStandard = !filtering() && CATEGORIES.some((category) => category.id === activeSection());
      if (!inStandard) jumpToCategory(0);
      rail.scrollTop += categoryBlock.getBoundingClientRect().top - rail.getBoundingClientRect().top;
    }

    const buttons = new Map();
    const railButton = (id, iconName, label, onClick) => {
      const button = h(
        "button",
        {
          type: "button",
          class: "arachnid-emoji-rail-button",
          title: label,
          "aria-label": label,
          onClick: () => {
            setActiveNativeSection(null);
            onClick();
          },
        },
        icon(iconName),
      );
      buttons.set(id, button);
      return button;
    };

    const standardButton = railButton("standard", "mood", text.standard, jumpToStandard);
    standardButton.firstElementChild.setAttribute(nativeSectionIconAttribute, "standard");
    standardDock.append(standardButton);

    function setStandardDockHidden(hidden) {
      dockSlot.hidden = hidden;
      standardDock.hidden = hidden;
      syncDockSpace();
    }
    const categoryBlock = h(
      "div",
      { class: "arachnid-emoji-rail", "data-arachnid-emoji-rail": "categories" },
      h("div", { class: "arachnid-emoji-divider", role: "separator" }),
      ...CATEGORIES.map((category, index) =>
        railButton(category.id, category.icon, text[category.id], () => jumpToCategory(index)),
      ),
    );
    railList.after(categoryBlock);

    // Dock hides only after a whole category control is usable in the rail.
    // Observing the tall block itself hides it as soon as a few pixels (or just
    // its divider) enter; theme-dependent picker height can then leave no button
    // visible to navigate with.
    setStandardDockHidden(true);
    const visibleCategories = new Set();
    const categoryWatch = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.intersectionRatio >= 1) visibleCategories.add(entry.target);
          else visibleCategories.delete(entry.target);
        }
        setStandardDockHidden(visibleCategories.size > 0);
      },
      { root: rail, threshold: 1 },
    );
    for (const button of categoryBlock.querySelectorAll(".arachnid-emoji-rail-button")) {
      categoryWatch.observe(button);
    }

    // ─────────────────────────── прокрутка ───────────────────────────
    // Размеры сетки читаются не при каждой прокрутке: чтение заставляет
    // браузер сразу пересчитать раскладку, которую список for-web только что
    // поменял. Меняются они вместе с шириной/высотой окна, поиском, штатными
    // категориями и разделами стандартных эмодзи; за ними следит ResizeObserver.
    let layout = null;
    const measure = () =>
      (layout ??= {
        standardTop: offsetOf(standard),
        height: grid.clientHeight,
      });

    function activeSection() {
      if (filtering()) return null;
      const { standardTop } = measure();
      const top = grid.scrollTop + 1;
      if (top < standardTop) return null;
      // раздел, заголовок которого дошёл до верха, уже считается открытым
      let active = null;
      for (const section of shape.sections) {
        if (standardTop + section.header * CELL <= top) active = section.category.id;
      }
      return active;
    }

    let shown;
    function highlight() {
      const active = activeSection();
      if (active === shown) return;
      shown = active;
      if (active !== null) setActiveNativeSection(null);
      for (const [id, button] of buttons) button.toggleAttribute("data-active", id === active);
    }

    let pending = false;
    function update() {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        drawStandard();
        highlight();
      });
    }

    const resize = new ResizeObserver((entries) => {
      for (const entry of entries) if (entry.target === grid) gridWidth = entry.contentRect.width;
      reshape();
      if (!filtering() && !activating) cutList();
      layout = null;
      update();
    });
    for (const element of [grid, gridList, standard]) resize.observe(element);

    // высота списка for-web меняется вместе с эмодзи серверов и поиском
    const listWatch = new MutationObserver(() => {
      if (!filtering() && !activating) cutList();
    });
    listWatch.observe(gridList, { attributes: true, attributeFilter: ["style"] });

    grid.addEventListener("scroll", update, { passive: true });

    // Поиск for-web обновляет список в обработчике события input на document
    // (делегирование Solid); слушатель на window срабатывает после него.
    const onInput = (event) => {
      if (event.target === input && !activating) showSearch(filtering());
    };
    window.addEventListener("input", onInput);

    // Набор — по картинке for-web; пока её нет (наверху только эмодзи
    // серверов) — из настроек for-web. Пока окно открыто, набор не меняется:
    // наблюдение нужно только до первой картинки.
    let packWatch = null;
    let packSeen = false;
    function watchPack() {
      const seen = seenPack();
      if (!seen) return false;
      packSeen = true;
      setPack(seen);
      packWatch?.disconnect();
      packWatch = null;
      return true;
    }
    if (!watchPack()) {
      packWatch = new MutationObserver(watchPack);
      packWatch.observe(gridList, { childList: true, subtree: true });
      void storedPack().then((stored) => {
        if (!packSeen && input.isConnected) setPack(stored);
      });
    }

    showSearch(filtering());

    // окно закрыто
    return () => {
      root.removeEventListener("contextmenu", onContextMenu, true);
      pickerRoots.delete(root);
      closeMenu();
      resize.disconnect();
      categoryWatch.disconnect();
      nativeRailWatch.disconnect();
      nativeHeadingWatch.disconnect();
      railList.removeEventListener("click", onNativeRailClick, true);
      nativePreviewWatch?.disconnect();
      grid.removeEventListener("mouseover", onEmojiMouseOver);
      grid.removeEventListener("mouseout", onEmojiMouseOut);
      grid.removeEventListener("pointerleave", hidePreview);
      grid.removeEventListener("scroll", onPickerScroll);
      document.removeEventListener("pointerout", onEmojiPointerOut, true);
      document.removeEventListener("pointermove", onEmojiPointerMove, true);
      document.removeEventListener("mouseout", onEmojiPointerOut, true);
      document.removeEventListener("mousemove", onEmojiPointerMove, true);
      document.removeEventListener("scroll", onPickerScroll, true);
      window.removeEventListener("resize", onPickerScroll);
      root.removeEventListener("pointerleave", hidePreview);
      if (pointerRecheckFrame) cancelAnimationFrame(pointerRecheckFrame);
      dockSlot.hidden = true;
      standardDock.hidden = true;
      hidePreview();
      restoreRailMarginBlockEnd();
      if (positionedRow) {
        if (originalRowPosition.value) {
          row.style.setProperty("position", originalRowPosition.value, originalRowPosition.priority);
        } else {
          row.style.removeProperty("position");
        }
      }
      preview?.removeAttribute(nativePreviewAttribute);
      const nativePreviewMarkedSelector = nativePreviewMarkedAttributes.map((attribute) => `[${attribute}]`).join(",");
      for (const marked of preview?.querySelectorAll(nativePreviewMarkedSelector) ?? []) {
        for (const attribute of nativePreviewMarkedAttributes) marked.removeAttribute(attribute);
      }
      preview?.removeAttribute("data-arachnid-emoji-hidden");
      if (preview && grid.parentElement) grid.after(preview);
      ownPreview?.remove();
      dockSlot.remove();
      previewSlot.remove();
      railList.removeAttribute(nativeRailAttribute);
      listWatch.disconnect();
      packWatch?.disconnect();
      window.removeEventListener("input", onInput);
    };
  }

  // ─────────────────────────── значки ролей ───────────────────────────
  /**
   * Значок роли рядом с ником — по пропорциям картинки: svg Avatar шириной
   * `16 × пропорция` px, viewBox и foreignObject — `32 × пропорция` единиц
   * (в высоту по-прежнему 32), чтобы картинка была во всю высоту.
   */
  function fitRoleIcon(img) {
    if (!img.naturalWidth || !img.naturalHeight) return;
    const object = img.parentElement?.parentElement;
    const svg = object?.parentElement?.parentElement;
    if (object?.localName !== "foreignObject" || svg?.localName !== "svg") return;
    const ratio = Math.min(img.naturalWidth / img.naturalHeight, ROLE_ICON_MAX_RATIO);
    const units = Math.round(32 * ratio * 100) / 100;
    svg.setAttribute(ROLE_ICON_MARK, "");
    svg.setAttribute("viewBox", `0 0 ${units} 32`);
    object.setAttribute("width", String(units));
    svg.style.setProperty("width", `${(ROLE_ICON_SIZE * units) / 32}px`);
  }

  const MESSAGE_ROLE_ICON_IMAGE = `${MESSAGE_ROLE_ICON} > img`;

  /**
   * Картинки не всплывают с событием load, но проходят через document при
   * перехвате: так значок подгоняется, как только загрузился (и после смены
   * картинки), без наблюдения за каждым новым сообщением.
   */
  function onImageLoad(event) {
    const img = event.target;
    if (!(img instanceof HTMLImageElement) || !img.src.includes("/icons/")) return;
    if (img.matches(MESSAGE_ROLE_ICON_IMAGE)) fitRoleIcon(img);
  }

  function watchRoleIcons() {
    document.addEventListener("load", onImageLoad, true);
    // уже загруженные до запуска плагина или до включения настройки
    for (const img of document.querySelectorAll(MESSAGE_ROLE_ICON_IMAGE)) {
      if (img.complete) fitRoleIcon(img);
    }
  }

  /** Вернуть значкам у ника вид for-web: квадрат 16 px */
  function unwatchRoleIcons() {
    document.removeEventListener("load", onImageLoad, true);
    for (const svg of document.querySelectorAll(`svg[${ROLE_ICON_MARK}]`)) {
      svg.removeAttribute(ROLE_ICON_MARK);
      svg.setAttribute("viewBox", "0 0 32 32");
      svg.querySelector(":scope > g > foreignObject")?.setAttribute("width", "32");
      svg.style.setProperty("width", "16px");
    }
  }

  // ─────────────────────── плавное появление картинок ───────────────────────
  // Картинка видна, когда загрузилась целиком или не загрузилась вовсе
  // (тогда — значок битой картинки браузера); событие load/error ловится при
  // перехвате на document, как у значков ролей. Но Solid задаёт картинке
  // адрес до того, как вставить её в документ, и картинка из кэша успевает
  // загрузиться раньше: её load до document не доходит. Такую картинку
  // выдаёт начало пустой анимации, которая у неё есть, пока она не показана:
  // анимация начинается, когда картинка попала в документ, — если она к
  // этому времени уже загружена, она показывается сразу.
  //
  // Не загрузилась (оборвался ответ, сбой сети) — for-web так и оставил бы
  // её битой, пока сообщение не пересоздастся. Она незаметно загружается
  // заново, через IMAGE_RETRIES_MS, а когда сеть возвращается — сразу и снова
  // с первого повтора; пока она грузится, её не видно, как и в первый раз.
  //
  // GIF так не ждёт: её load приходит, только когда скачан весь файл, а кадры
  // видны и раньше. GIF видна сразу — это GIF с сайтов GIF (их for-web
  // показывает по прямой ссылке) и ссылки на .gif. Вложение Stoat по адресу
  // не узнать: картинки autumn отдаёт уменьшенными — они загружаются быстро,
  // а GIF — целиком, поэтому вложение, которое грузится дольше
  // ATTACHMENT_PATIENCE_MS, показывается по мере загрузки.

  /** Сайты GIF: for-web берёт их картинки по прямой ссылке (lib/gifs.ts) */
  const GIF_HOSTS = /(^|\.)(tenor\.com|giphy\.com|gifbox\.me)$/i;
  /** Столько вложение Stoat ждёт полной загрузки, мс */
  const ATTACHMENT_PATIENCE_MS = 700;
  /** Ожидание вложения: картинка → таймер */
  const patience = new WeakMap();

  /** Адрес картинки; у встраивания через прокси January — исходный (`?url=`) */
  function imageTarget(img) {
    try {
      const url = new URL(img.getAttribute("src") ?? "", location.href);
      const proxied = url.pathname.endsWith("/proxy") ? url.searchParams.get("url") : null;
      return proxied ? new URL(proxied) : url;
    } catch {
      return null;
    }
  }

  /** GIF: видна сразу, по мере загрузки */
  function isGif(img) {
    const url = imageTarget(img);
    return Boolean(url && (GIF_HOSTS.test(url.hostname) || /\.gif$/i.test(url.pathname)));
  }

  /** Вложение Stoat (autumn): /attachments/<id> */
  const isAttachment = (img) => /\/attachments\/[^/]+$/.test(imageTarget(img)?.pathname ?? "");

  /** Картинка появилась и ещё грузится: GIF — сразу, вложение — если грузится долго */
  function onLoading(img) {
    if (isGif(img)) return img.setAttribute(IMAGE_SHOWN, "");
    if (!isAttachment(img) || patience.has(img)) return;
    patience.set(
      img,
      setTimeout(() => {
        patience.delete(img);
        if (img.isConnected && !img.complete) img.setAttribute(IMAGE_SHOWN, "");
      }, ATTACHMENT_PATIENCE_MS),
    );
  }

  /** Картинка → сколько раз она уже загружалась заново */
  const imageRetries = new WeakMap();
  /** Повтор назначен: картинка → таймер */
  const imageTimers = new Map();

  /** Загрузилась ли картинка с ошибкой (complete без размеров) */
  const broken = (img) => img.complete && img.naturalWidth === 0 && Boolean(img.getAttribute("src"));

  function onSizedImage(event) {
    const img = event.target;
    if (!(img instanceof HTMLImageElement) || !img.matches(SIZED_IMAGE)) return;
    if (event.type === "animationstart") {
      if (event.animationName !== IMAGE_APPEARED) return;
      if (!img.complete) return onLoading(img);
    }
    clearTimeout(patience.get(img));
    patience.delete(img);
    if ((event.type === "error" || broken(img)) && retryImage(img)) return;
    img.setAttribute(IMAGE_SHOWN, "");
  }

  /** Загрузить картинку заново после паузы; false — повторы кончились */
  function retryImage(img) {
    if (imageTimers.has(img)) return true;
    const attempt = imageRetries.get(img) ?? 0;
    if (attempt >= IMAGE_RETRIES_MS.length) return false;
    imageRetries.set(img, attempt + 1);
    const timer = setTimeout(() => {
      imageTimers.delete(img);
      reloadImage(img);
    }, IMAGE_RETRIES_MS[attempt]);
    imageTimers.set(img, timer);
    img.removeAttribute(IMAGE_SHOWN);
    return true;
  }

  // Тот же адрес заново: картинку с ошибкой браузер в памяти не держит
  function reloadImage(img) {
    const src = img.getAttribute("src");
    if (!img.isConnected || !src) return;
    img.removeAttribute("src");
    img.setAttribute("src", src);
  }

  // сеть вернулась — битые картинки сразу и снова со всеми повторами
  function onOnline() {
    for (const img of document.querySelectorAll(SIZED_IMAGE)) {
      if (!broken(img)) continue;
      imageRetries.delete(img);
      img.removeAttribute(IMAGE_SHOWN);
      reloadImage(img);
    }
  }

  function watchImages() {
    document.addEventListener("load", onSizedImage, true);
    document.addEventListener("error", onSizedImage, true);
    document.addEventListener("animationstart", onSizedImage, true);
    window.addEventListener("online", onOnline);
    // уже загруженные до запуска плагина или до включения настройки
    for (const img of document.querySelectorAll(`${SIZED_IMAGE}:not([${IMAGE_SHOWN}])`)) {
      if (!img.complete) onLoading(img);
      else if (!(broken(img) && retryImage(img))) img.setAttribute(IMAGE_SHOWN, "");
    }
  }

  function unwatchImages() {
    document.removeEventListener("load", onSizedImage, true);
    document.removeEventListener("error", onSizedImage, true);
    document.removeEventListener("animationstart", onSizedImage, true);
    window.removeEventListener("online", onOnline);
    for (const timer of imageTimers.values()) clearTimeout(timer);
    imageTimers.clear();
  }

  // ─────────────────────────── дата присоединения ───────────────────────────
  // Плитка «Joined» профиля (ProfileJoined.tsx for-web) — квадрат с крупным
  // заголовком, который по-русски («Присоединившиеся») не влезает в плитку, и
  // датами в формате L с месяцем словом («12.март.2023»). Она становится
  // низкой полосой во всю ширину в конце профиля, как «Участник с» в Discord:
  // короткий заголовок и даты со значками Stoat и сервера, подсказка — при
  // наведении. Узлы for-web остаются в плитке, только скрыты: Solid
  // продолжает их обновлять, а полоса перерисовывается по их тексту.
  //
  // Профиль — карточка по щелчку на ник (UserCard) и окно профиля
  // (UserProfileModal) — открывается в #floating: в Portal FloatingManager
  // или в своём Portal окна (Dialog: Portal → Scrim → окно). Поэтому плитка
  // ищется только в том, что добавилось на верхние уровни #floating, а не,
  // например, в строках прокручиваемого окна эмодзи.
  //
  // Без плитки в ряду квадратных плиток может остаться одна — она
  // растягивается во всю ширину (LONE_MARK), чтобы рядом не было дыры.
  //
  // В баннере профиля (ProfileBanner.tsx for-web) — псевдоним, под ним одной
  // строкой (Row) имя#тег и местоимения, прижатые вправо. Строка становится
  // столбцом (NAMES_MARK): псевдоним, под ним имя#тег, под ним местоимения,
  // как в Discord; пустые местоимения не занимают строку. Опора — Row из двух
  // div: в первом через обёртку подсказки — имя (span), последний span в нём
  // — «#» и четыре цифры тега; во втором через OverflowingText — span
  // местоимений.

  /** Строки баннера с именем и местоимениями, ставшие столбцом */
  const profileNames = new Set();

  /** Плитки профиля, ставшие полосой: плитка → { observer, grid } */
  const joinedCards = new Map();
  /** Сетки профиля с такой плиткой: сетка → наблюдатель её состава */
  const profileGrids = new Map();
  let profileRoots = [];
  let profileQueued = false;

  /** Узлы for-web плитки (без своей полосы) */
  const ownChildren = (card) => Array.from(card.children).filter((child) => !child.classList.contains("arachnid-joined"));

  /**
   * Плитка «Joined»: заголовок, «Stoat» (подпись не переводится), дата и,
   * если профиль открыт из сервера, имя сервера и дата — всё Text (span)
   */
  function isJoinedCard(element) {
    const children = ownChildren(element);
    if (children.length !== 3 && children.length !== 5) return false;
    if (!children.every((child) => child.localName === "span")) return false;
    return children[1].textContent.trim() === "Stoat";
  }

  /** Названия месяцев для сравнения: без точек, строчными */
  const monthCache = new Map();
  function monthNames(locale) {
    if (monthCache.has(locale)) return monthCache.get(locale);
    let months = null;
    try {
      months = Array.from({ length: 12 }, (_, month) => {
        const date = new Date(2000, month, 15);
        const names = new Set();
        for (const style of ["long", "short"]) {
          names.add(new Intl.DateTimeFormat(locale, { month: style }).format(date));
          // в дате месяц бывает в другом падеже («марта»)
          const part = new Intl.DateTimeFormat(locale, { day: "numeric", month: style })
            .formatToParts(date)
            .find((item) => item.type === "month");
          if (part) names.add(part.value);
        }
        return Array.from(names, (name) => name.toLocaleLowerCase(locale).replaceAll(".", "")).filter(Boolean);
      });
    } catch {
      months = null;
    }
    monthCache.set(locale, months);
    return months;
  }

  /**
   * Дата, как её показывает for-web: формат L языка с месяцем словом (MMM),
   * в любом порядке — день числом до 31, год четырьмя цифрами, месяц
   * словом. Месяц узнаётся по названиям языков системы и английским; если
   * не узнан — null, и показывается текст for-web как есть.
   */
  function parseShownDate(shown) {
    const tokens = shown.trim().split(/[\s.,/\-]+/).filter(Boolean);
    const year = tokens.filter((token) => /^\d{4}$/.test(token));
    const day = tokens.filter((token) => /^\d{1,2}$/.test(token));
    const words = tokens.filter((token) => !/^\d+$/.test(token));
    if (year.length !== 1 || day.length !== 1 || words.length !== 1) return null;
    const locales = [...new Set([i18n.intl(), ...(navigator.languages ?? []), navigator.language, "en"].filter(Boolean))];
    for (const locale of locales) {
      const months = monthNames(locale);
      if (!months) continue;
      const word = words[0].toLocaleLowerCase(locale).replaceAll(".", "");
      const found = [];
      months.forEach((names, month) => {
        if (names.some((name) => name.startsWith(word) || word.startsWith(name))) found.push(month);
      });
      if (found.length !== 1) continue;
      const date = new Date(Number(year[0]), found[0], Number(day[0]));
      if (date.getMonth() !== found[0]) return null;
      return date;
    }
    return null;
  }

  const showDate = (shown) => {
    const date = parseShownDate(shown);
    if (!date) return shown.trim();
    return new Intl.DateTimeFormat(i18n.intl(), { day: "numeric", month: "short", year: "numeric" }).format(date);
  };

  /** Значок Stoat — значок вкладки веб-клиента */
  const stoatIcon = () => document.querySelector('link[rel~="icon"]')?.href ?? null;

  /**
   * Значок сервера — из списка серверов слева (ServerList for-web: обёртка
   * подсказки с aria-label — именем сервера, в ней ссылка на сервер с
   * картинкой). Сначала — открытый сейчас сервер, если имя совпадает.
   */
  function serverIcon(name) {
    const entries = Array.from(document.querySelectorAll('div[aria-label] > div > a[href^="/server/"]')).filter(
      (link) => link.parentElement.parentElement.getAttribute("aria-label") === name,
    );
    const current = /^\/server\/([^/]+)/.exec(location.pathname)?.[1];
    const link = entries.find((entry) => entry.getAttribute("href").startsWith(`/server/${current}`)) ?? entries[0];
    return link?.querySelector("img")?.src ?? null;
  }

  /** Значок: картинка или, если её нет, первая буква имени в кружке */
  function joinedIcon(src, name) {
    if (src) return h("img", { class: "arachnid-joined-icon", src, alt: "", draggable: "false" });
    return h("span", { class: "arachnid-joined-icon", "aria-hidden": "true" }, Array.from(name.trim())[0] ?? "?");
  }

  /** Перерисовать полосу по тексту узлов for-web, если он изменился */
  function renderJoined(card) {
    const [, , created, server, joined] = ownChildren(card).map((child) => child.textContent);
    const key = JSON.stringify([created, server, joined]);
    let strip = card.querySelector(":scope > .arachnid-joined");
    if (strip?.dataset.key === key) return;
    strip?.remove();
    const createdText = showDate(created ?? "");
    const dates = [
      h(
        "span",
        { class: "arachnid-joined-date", "data-tip": text.onStoat(createdText) },
        joinedIcon(stoatIcon(), "Stoat"),
        createdText,
      ),
    ];
    if (server !== undefined && joined !== undefined) {
      const name = server.trim();
      const joinedText = showDate(joined);
      dates.push(
        h(
          "span",
          { class: "arachnid-joined-date", "data-tip": text.onServer(name, joinedText) },
          joinedIcon(serverIcon(name), name),
          joinedText,
        ),
      );
    }
    strip = h(
      "div",
      { class: "arachnid-joined", "data-key": key },
      h("span", { class: "arachnid-joined-title" }, text.memberSince),
      h("div", { class: "arachnid-joined-dates" }, ...dates),
    );
    card.append(strip);
  }

  /**
   * Одинокая квадратная плитка в последнем ряду своей группы — во всю
   * ширину. Группа — подряд идущие квадратные плитки (aspect-ratio 1/1
   * ProfileCard) между плитками во всю ширину.
   */
  function fitLone(grid) {
    for (const marked of grid.querySelectorAll(`:scope > [${LONE_MARK}]`)) marked.removeAttribute(LONE_MARK);
    const columns = getComputedStyle(grid).gridTemplateColumns.split(" ").filter(Boolean).length;
    if (columns < 2) return;
    let run = [];
    const flush = () => {
      if (run.length % columns === 1) run.at(-1).setAttribute(LONE_MARK, "");
      run = [];
    };
    for (const child of grid.children) {
      if (child.hasAttribute(JOINED_MARK)) continue;
      const style = getComputedStyle(child);
      if (style.display === "none") continue;
      if (style.aspectRatio === "1 / 1") run.push(child);
      else flush();
    }
    flush();
  }

  function adoptJoined(card) {
    if (joinedCards.has(card)) return;
    card.setAttribute(JOINED_MARK, "");
    renderJoined(card);
    const observer = new MutationObserver(() => {
      if (isJoinedCard(card)) renderJoined(card);
    });
    observer.observe(card, { childList: true, subtree: true, characterData: true });
    const grid = card.parentElement;
    joinedCards.set(card, { observer, grid });
    if (grid && !profileGrids.has(grid)) {
      const gridObserver = new MutationObserver(() => fitLone(grid));
      gridObserver.observe(grid, { childList: true });
      profileGrids.set(grid, gridObserver);
    }
    if (grid) fitLone(grid);
  }

  function releaseJoined(card, { restore }) {
    const entry = joinedCards.get(card);
    if (!entry) return;
    entry.observer.disconnect();
    joinedCards.delete(card);
    if (restore) {
      card.removeAttribute(JOINED_MARK);
      card.querySelector(":scope > .arachnid-joined")?.remove();
    }
    const grid = entry.grid;
    if (!grid || Array.from(joinedCards.values()).some((other) => other.grid === grid)) return;
    profileGrids.get(grid)?.disconnect();
    profileGrids.delete(grid);
    if (restore) for (const marked of grid.querySelectorAll(`:scope > [${LONE_MARK}]`)) marked.removeAttribute(LONE_MARK);
  }

  /** Строка баннера: имя#тег и местоимения (см. выше) */
  function isProfileNames(element) {
    const parts = element.children;
    if (parts.length !== 2 || parts[0].localName !== "div" || parts[1].localName !== "div") return false;
    const username = parts[0].firstElementChild?.firstElementChild;
    if (username?.localName !== "span" || parts[0].children.length !== 1) return false;
    const tag = username.lastElementChild;
    if (tag?.localName !== "span" || !/^#\d{4}$/.test(tag.textContent.trim())) return false;
    return parts[1].firstElementChild?.firstElementChild?.localName === "span";
  }

  function scanProfiles() {
    for (const card of joinedCards.keys()) if (!card.isConnected) releaseJoined(card, { restore: false });
    for (const row of profileNames) if (!row.isConnected) profileNames.delete(row);
    const roots = profileRoots;
    profileRoots = [];
    if (!interfaceOn) return;
    for (const root of roots) {
      if (!root.isConnected || root.nodeType !== Node.ELEMENT_NODE) continue;
      const elements = root.localName === "div" ? [root, ...root.querySelectorAll("div")] : root.querySelectorAll("div");
      for (const element of elements) {
        if (isJoinedCard(element)) adoptJoined(element);
        else if (!profileNames.has(element) && isProfileNames(element)) {
          element.setAttribute(NAMES_MARK, "");
          profileNames.add(element);
        }
      }
    }
  }

  function queueProfiles(root) {
    if (root) profileRoots.push(root);
    if (profileQueued) return;
    profileQueued = true;
    requestAnimationFrame(() => {
      profileQueued = false;
      scanProfiles();
    });
  }

  /** Сколько уровней #floating просматривать: сам он, Portal и Scrim окна */
  const PROFILE_DEPTH = 3;

  /** Записи наблюдателя документа: что добавилось на верхние уровни #floating */
  function observeProfiles(record) {
    const floating = document.getElementById("floating");
    if (!floating) return;
    let node = record.target;
    for (let level = 0; node && node !== floating && level < PROFILE_DEPTH; level += 1) node = node.parentElement;
    if (node !== floating) return;
    if (record.removedNodes.length > 0 && (joinedCards.size > 0 || profileNames.size > 0)) queueProfiles(null);
    for (const node of record.addedNodes) if (node.nodeType === Node.ELEMENT_NODE) queueProfiles(node);
  }

  function watchProfiles() {
    const floating = document.getElementById("floating");
    if (floating) queueProfiles(floating);
  }

  /** Вернуть профилям вид for-web */
  function unwatchProfiles() {
    for (const card of Array.from(joinedCards.keys())) releaseJoined(card, { restore: true });
    for (const row of profileNames) row.removeAttribute(NAMES_MARK);
    profileNames.clear();
    profileRoots = [];
  }

  // ─────────────────────── подсветка при наведении ───────────────────────
  // Подсветку кнопок при наведении и нажатии рисует md-ripple
  // (@material/web, Ripple.tsx for-web): IconButton (GIF, эмодзи в поле
  // сообщения), CategoryButton (строки настроек, выбор языка) и другие.
  // Подсветка — псевдоэлемент ::before в его shadow root, который
  // появляется и гаснет переходом opacity за 15 мс. Такой переход Chromium
  // выполняет в компоновщике: на время перехода псевдоэлемент получает свой
  // слой, а потом рисуется обратно в слой страницы. В WebView2 после этого
  // часть кнопки — обычно нижняя, по границе плитки растра — иногда не
  // перерисовывается, и подсветка остаётся на ней, когда указатель уже
  // ушёл. 15 мс — меньше одного кадра, поэтому переход убирается: подсветка
  // меняется обычной перерисовкой, как у остальных кнопок for-web, а на вид
  // ничего не меняется. Волна нажатия (::after) остаётся как есть.
  //
  // md-ripple — элемент Lit: стили shadow root он берёт из
  // `elementStyles` своего класса (adoptedStyleSheets). Свой лист
  // добавляется туда — для новых кнопок — и в уже созданные кнопки.
  const RIPPLE_CSS = ".surface::before { transition: none; }";
  let rippleSheet = null;
  let rippleWaiting = false;

  function patchRipple(root, on) {
    if (!root) return;
    const sheets = root.adoptedStyleSheets;
    const has = sheets.includes(rippleSheet);
    if (on && !has) root.adoptedStyleSheets = [...sheets, rippleSheet];
    else if (!on && has) root.adoptedStyleSheets = sheets.filter((sheet) => sheet !== rippleSheet);
  }

  function applyRipple() {
    const on = interfaceOn;
    const Ripple = customElements.get("md-ripple");
    if (!Ripple) {
      // for-web регистрирует md-ripple при загрузке своих модулей
      if (on && !rippleWaiting) {
        rippleWaiting = true;
        void customElements.whenDefined("md-ripple").then(() => {
          rippleWaiting = false;
          applyRipple();
        });
      }
      return;
    }
    if (!rippleSheet) {
      rippleSheet = new CSSStyleSheet();
      rippleSheet.replaceSync(RIPPLE_CSS);
    }
    const styles = Ripple.elementStyles;
    if (Array.isArray(styles)) {
      const index = styles.indexOf(rippleSheet);
      if (on && index === -1) styles.push(rippleSheet);
      else if (!on && index !== -1) styles.splice(index, 1);
    }
    for (const ripple of document.querySelectorAll("md-ripple")) patchRipple(ripple.shadowRoot, on);
  }

  // ─────────────────────────── настройки ───────────────────────────
  // ─────────────────────────── меню браузера ───────────────────────────
  // Правый щелчок там, где у for-web нет своего меню, открывает меню
  // WebView2: «Назад», «Обновить», «Сохранить как», «Печать», «Сохранить
  // картинку как…» — в мессенджере всё это не нужно. Обработчик стоит на окне
  // в фазе всплытия, то есть срабатывает после обработчиков for-web и
  // плагинов: если они уже открыли своё меню (preventDefault), он ничего не
  // делает, а иначе отменяет меню WebView2. Меню остаётся только там, где
  // оно нужно:
  //
  // * в полях ввода и редактируемом тексте — «Вырезать», «Вставить»,
  //   подсказки проверки орфографии и «Добавить в словарь»;
  // * при выделенном тексте — «Копировать» (например, в профиле).
  const isEditable = (node) =>
    node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement || node.isContentEditable === true;

  function onBrowserMenu(event) {
    if (event.defaultPrevented) return;
    if (event.composedPath().some(isEditable)) return;
    const selection = getSelection();
    if (selection && !selection.isCollapsed && selection.toString().trim() !== "") return;
    event.preventDefault();
  }

  /** NewMessages прыгает к последнему прочитанному, но не вызывает dismiss. */
  function onNewMessagesClick(event) {
    if (!(event.target instanceof Element)) return;
    const main = event.target.closest(".app_body main");
    if (!main) return;

    // for-web: FloatingIndicator > md-ripple, текст, подпись и CancelIcon.
    // Для закрытия используем штатный обработчик крестика: он очищает lastId.
    for (let indicator = event.target; indicator && indicator !== main; indicator = indicator.parentElement) {
      if (indicator.firstElementChild?.localName !== "md-ripple") continue;
      const cancel = indicator.lastElementChild;
      const icon = cancel?.querySelector(".material-symbols-outlined");
      if (icon?.textContent.trim() !== "close") continue;
      if (cancel.contains(event.target)) return;

      // Сначала пусть обработчик плашки выполнит переход, затем очищаем её.
      queueMicrotask(() => {
        if (cancel.isConnected) cancel.click();
      });
      return;
    }
  }

  const INTERFACE_STYLE_ID = "arachnid-interface-style";
  let interfaceOn = false;

  /** Включить или выключить исправления интерфейса по настройке */
  function applyInterface() {
    const wanted = plugin.settings.interface !== false;
    if (wanted === interfaceOn) return;
    interfaceOn = wanted;
    if (wanted) {
      watchImages();
      ensureStyle(INTERFACE_STYLE_ID, INTERFACE_STYLE);
      watchRoleIcons();
      watchProfiles();
      addEventListener("contextmenu", onBrowserMenu);
      document.addEventListener("click", onNewMessagesClick);
    } else {
      document.getElementById(INTERFACE_STYLE_ID)?.remove();
      unwatchRoleIcons();
      unwatchImages();
      unwatchProfiles();
      removeEventListener("contextmenu", onBrowserMenu);
      document.removeEventListener("click", onNewMessagesClick);
    }
    applyRipple();
  }

  const pickerOn = () => plugin.settings.emoji_picker !== false;

  // ─────────────────────────── наблюдение ───────────────────────────
  // Поле поиска for-web — mdui-text-field (TextField.tsx). Solid задаёт ему
  // подсказку свойством, а атрибутом она становится позже, при отрисовке
  // самого mdui, поэтому проверяется свойство.
  //
  // Документ for-web меняется постоянно: сообщения, набор текста, а пока
  // окно открыто — его же список при каждой прокрутке, иногда по нескольку
  // раз за кадр. Поэтому записи наблюдателя только просматриваются: окно
  // ищется там, где в документ добавлено поле ввода, и не чаще раза в кадр.
  // Раньше на каждое изменение обходился весь документ, и прокрутка окна
  // тормозила — тем сильнее, чем больше открытый канал.
  const FIELDS = "mdui-text-field, input";
  /** Улучшенные окна: поле поиска → что сделать, когда окно закроется */
  const pickers = new Map();
  /** Поля поиска, у которых окно ещё не собрано */
  const waiting = new Set();
  /** Добавленные блоки с полями ввода — до ближайшего кадра */
  let added = [];

  function consider(field) {
    if (field.dataset.arachnidEmoji !== undefined) return;
    if (field.placeholder !== SEARCH_PLACEHOLDER) return;
    // окно без улучшений — как у for-web; включённая настройка подействует
    // со следующего открытия
    if (!pickerOn()) {
      waiting.delete(field);
      return;
    }
    const picker = parts(field);
    if (picker) {
      waiting.delete(field);
      pickers.set(field, enhance(picker));
    } else {
      waiting.add(field);
    }
  }

  function scan() {
    for (const [field, dispose] of pickers) {
      if (field.isConnected) continue;
      dispose();
      pickers.delete(field);
    }
    for (const field of waiting) {
      if (field.isConnected) consider(field);
      else waiting.delete(field);
    }
    const roots = added;
    added = [];
    for (const root of roots) {
      if (!root.isConnected) continue;
      if (root.matches(FIELDS)) consider(root);
      for (const field of root.querySelectorAll(FIELDS)) consider(field);
    }
  }

  let queued = false;
  function queueScan() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      scan();
    });
  }

  const hasField = (node) =>
    node.nodeType === Node.ELEMENT_NODE &&
    (node.matches(FIELDS) || node.querySelector(FIELDS) !== null);

  function observe(records) {
    let wanted = waiting.size > 0;
    for (const record of records) {
      if (interfaceOn) observeProfiles(record);
      if (pickers.size > 0 && record.removedNodes.length > 0) wanted = true;
      for (const node of record.addedNodes) {
        if (chatCandidate) considerMenu(node);
        if (!hasField(node)) continue;
        // сразу, до первого замера списка for-web (см. начало файла)
        if (node.matches(FIELDS)) consider(node);
        for (const field of node.querySelectorAll(FIELDS)) consider(field);
      }
    }
    if (wanted) queueScan();
  }

  // ─────────────────────────── меню в чате ───────────────────────────
  // Правый щелчок по эмодзи в сообщении открывает меню сообщения for-web
  // (use:floating на сообщении). Обработчик перехвата на окне запоминает
  // эмодзи, а когда в документе появится меню for-web — блок, где первый
  // ребёнок и ещё хотя бы один — пункты-ссылки, — первым пунктом в него
  // встаёт «Скачать изображение» (копия пункта for-web со своим значком и
  // текстом, за ним — копия разделителя).
  const MENU_WAIT_MS = 1000;
  let chatCandidate = null;

  function onChatContextMenu(event) {
    chatCandidate = null;
    if (!pickerOn()) return;
    const target = event.target;
    if (!(target instanceof HTMLImageElement) || !target.classList.contains("emoji")) return;
    if (!target.src || target.closest("[data-arachnid-emoji-menu]")) return;
    for (const root of pickerRoots) if (root.contains(target)) return;
    chatCandidate = { element: target, time: performance.now() };
  }

  /** Меню for-web: div с пунктами-ссылками */
  function findMenu(node) {
    const isMenu = (element) =>
      element.firstElementChild?.localName === "a" && element.querySelectorAll(":scope > a").length >= 2;
    if (isMenu(node)) return node;
    for (const element of node.querySelectorAll("div")) if (isMenu(element)) return element;
    return null;
  }

  function considerMenu(node) {
    if (performance.now() - chatCandidate.time > MENU_WAIT_MS || !chatCandidate.element.isConnected) {
      chatCandidate = null;
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const menu = findMenu(node);
    if (!menu || menu.querySelector("[data-arachnid-emoji-download]")) return;
    const { element } = chatCandidate;
    chatCandidate = null;
    insertDownload(menu, element);
  }

  /** Эмодзи из сообщения: стандартный — с именем for-web, сервера — по id */
  function chatEmoji(image) {
    const src = image.currentSrc || image.src;
    if (packOf(src)) {
      // перед эмодзи может стоять метка набора и ZWNJ (UnicodeEmoji for-web)
      const emoji = image.alt.replace(/[\uE0E0-\uE0E6\u200C]/g, "");
      return { src, name: NAMES.get(emoji)?.[0] ?? null };
    }
    return { src, name: knownName(`c:${src}`) ?? /^:([^:\s]+):$/.exec(image.alt)?.[1] ?? null };
  }

  function insertDownload(menu, image) {
    const sample = menu.querySelector(":scope > a");
    const item = sample.cloneNode(true);
    for (const name of ["href", "id", "target", "download"]) item.removeAttribute(name);
    item.setAttribute("data-arachnid-emoji-download", "");
    // пункты for-web — с заглавной буквы каждого слова (английский текст)
    item.style.textTransform = "none";
    const children = Array.from(item.children);
    const glyph = children.find(
      (child) => child.localName === "svg" || (child.localName === "span" && child.getAttribute("aria-hidden") === "true"),
    );
    const label = children.filter((child) => child.localName === "span" && child !== glyph).at(0) ?? null;
    if (label) label.textContent = text.download;
    else item.append(h("span", null, text.download));
    if (glyph?.localName === "span") {
      // Symbol for-web: тот же шрифт значков
      glyph.textContent = "download";
      glyph.style.removeProperty("font-variation-settings");
    } else {
      const own = icon("download");
      own.style.cssText = "display:block;font-size:16px";
      if (glyph) glyph.replaceWith(own);
      else item.prepend(own);
    }
    item.addEventListener("click", () => {
      // меню for-web закроется само: оно закрывается по любому щелчку
      void downloadEmoji(chatEmoji(image));
    });
    menu.prepend(item);
    const divider = Array.from(menu.children).find(
      (child) => child.localName === "div" && child.childElementCount === 0 && !child.textContent.trim(),
    );
    if (divider) item.after(divider.cloneNode(true));
  }

  function start() {
    ensureStyle("arachnid-emoji-style", STYLE);
    addEventListener("contextmenu", onChatContextMenu, true);
    applyInterface();
    plugin.onSettingsChange(applyInterface);
    new MutationObserver(observe).observe(document.body, { childList: true, subtree: true });
    added.push(document.body);
    scan();
  }

  if (document.body) start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });
})();
