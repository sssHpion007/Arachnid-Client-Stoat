// Проверка клиента в настоящем WebView2 (run.ps1): страница открыта как
// веб-клиент инстанса, поэтому получает мост и скрипты клиента так же, как
// stoat.chat/app.
//
// Шаги идут через перезагрузки страницы (номер шага — в localStorage):
//
// 0. первый запуск: эмодзи первой страницы и запрос страницы отдаёт клиент,
//    новое хранилище localforage сразу получает Twemoji; регистрируется
//    service worker;
// 1. страница под service worker (как for-web после первого входа): запросы
//    страницы и самого service worker отдаёт клиент; настройки с fluent-3d
//    без отметки клиента — как у тех, кто уже пользовался клиентом;
// 2. такие настройки получили Twemoji, остальное в них не тронуто; затем
//    набор выбирается вручную;
// 3. выбранный вручную набор остаётся; окно выбора эмодзи получает разделы
//    стандартных эмодзи в колонке, оставляет штатные Favourites и Frequently
//    Used, скрывает штатный Default и возвращает нижнюю кнопку перехода к
//    разделам без дубликатов; заголовки собственных
//    разделов в сетке виртуальны, щелчок по эмодзи доходит до ячейки for-web,
//    а прокрутка не заставляет клиент искать окно по всему документу; меню
//    избранного использует штатный Alt-click for-web; команда сохранения
//    принимает только картинки; в меню сообщения for-web на эмодзи —
//    «Скачать изображение»;
//    шторка выбора набора получает кнопки, Mutant Remix скачивается и
//    удаляется кнопками шторки; эмодзи в реакциях крупнее и по центру
//    плашки, плашка той же высоты; значки ролей видны целиком, во всю
//    высоту и с шириной по пропорциям картинки; заголовок группы участников
//    помещается в строку списка, с зазором до карточки участника; поиск
//    открывает боковую панель по клику, изолирует прокрутку результатов и
//    проверяет геометрию панелей; NewMessages и JumpToBottom заполняют ширину
//    чата при узких контейнерах, плашка сервера по центру между окном и чатом
//    без дополнительной полосы под заголовком; четыре действия рейки контурные,
//    у рейки есть левый отступ, а панели бесед и каналов остаются отдельно;
// 4. переключатель GIF/Emoji оформлен как segmented control и проверен в обе
//    стороны; избранные GIF: чтение и запись официального account-sync `favourites`,
//    проверка конфликта и сохранности эмодзи; штатная категория Stoat открывает
//    расширенный поиск, добавление по ссылке, reorder, описание, отправку и
//    удаление через API; в результатах Gifbox избранного нет, а их видео не
//    играют сами; раздел «Плагины» без «null»,
//    у «Quality of Life» — шестерёнка и окно настроек, настройки действуют
//    сразу (улучшенный медиаплеер и панель воспроизведения, избранное в
//    окне GIF, окно сразу на избранном, исправления интерфейса, в том числе
//    подсветка md-ripple без перехода и меню браузера только в полях ввода и
//    при выделенном тексте, пункт меню сообщения для эмодзи); вход
//    создаёт сессию с именем «Arachnid Client» (имя, заданное не for-web,
//    остаётся).
//
// Плагины: на шаге 0 встроенный «Quality of Life» включён, а плагин-папка
// (e2e/plugins/e2e-folder) включается только с разрешением на сеть; на
// шаге 2 он уже запущен: API plugin, настройки, стили и файлы папки,
// хранилище, нативный модуль WebAssembly и отказ в чужих адресах.
(async () => {
  "use strict";

  const STEP = "e2e:step";
  const RESULTS = "e2e:results";
  const invoke = (command, args) => window.__TAURI_INTERNALS__.invoke(command, args);
  const emoji = (pack, code) => `https://static.stoat.chat/emoji/${pack}/${code}.svg?v=1`;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

  /**
   * Профиль во время реального воспроизведения в WebView2: частота кадров и
   * childList-замены текстовых узлов аудиокарточки и верхней медиаплашки.
   * MutationObserver плеера тоже слушает весь body и раньше обрабатывал эти
   * замены как структурные удаления.
   */
  async function mediaFrameProfile(media, durationMs = 1200) {
    const card = media.closest(".ap-audio-card");
    const audioTimes = card ? [...card.querySelectorAll(".ap-audio .ap-time")] : [];
    const bannerTime = document.querySelector(".ap-now .ap-now-text .ap-time");
    const targets = new Map([
      ...(audioTimes[0] ? [[audioTimes[0], "audioCurrent"]] : []),
      ...(audioTimes[1] ? [[audioTimes[1], "audioTotal"]] : []),
      ...(bannerTime ? [[bannerTime, "bannerClock"]] : []),
    ]);
    const textRecords = { audioCurrent: 0, audioTotal: 0, bannerClock: 0 };
    let observerCallbacks = 0;
    const observer = new MutationObserver((records) => {
      observerCallbacks++;
      for (const record of records) {
        const target = targets.get(record.target);
        if (record.type === "childList" && target) textRecords[target]++;
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    let placeBarMainLookups = 0;
    const originalQuerySelector = Document.prototype.querySelector;
    Document.prototype.querySelector = function (selector, ...args) {
      if (this === document && selector === ".app_body > div > div + div > main") placeBarMainLookups++;
      return originalQuerySelector.call(this, selector, ...args);
    };

    const gaps = [];
    const started = performance.now();
    let previous = null;
    let handle = 0;
    try {
      await new Promise((resolve) => {
        function sample(timestamp) {
          if (previous !== null) gaps.push(timestamp - previous);
          previous = timestamp;
          if (timestamp - started >= durationMs) resolve();
          else handle = requestAnimationFrame(sample);
        }
        handle = requestAnimationFrame(sample);
      });
    } finally {
      cancelAnimationFrame(handle);
      await sleep(0);
      observer.disconnect();
      Document.prototype.querySelector = originalQuerySelector;
    }

    const elapsedMs = performance.now() - started;
    const sortedGaps = [...gaps].sort((a, b) => a - b);
    const p95FrameGapMs = sortedGaps.length ? sortedGaps[Math.ceil(sortedGaps.length * 0.95) - 1] : null;
    const animationFrames = gaps.length + 1;
    const totalTextRecords = Object.values(textRecords).reduce((total, count) => total + count, 0);
    return {
      elapsedMs: Math.round(elapsedMs),
      animationFrames,
      observedFps: Math.round((animationFrames * 1000) / elapsedMs),
      p95FrameGapMs: p95FrameGapMs === null ? null : Math.round(p95FrameGapMs * 10) / 10,
      observerCallbacks,
      textRecords,
      textRecordsPerSecond: Object.fromEntries(
        Object.entries(textRecords).map(([name, count]) => [name, Math.round((count * 1000) / elapsedMs)]),
      ),
      textRecordsPerFrame: Math.round((totalTextRecords / animationFrames) * 1000) / 1000,
      placeBarMainLookups,
      placeBarMainLookupsPerSecond: Math.round((placeBarMainLookups * 1000) / elapsedMs),
    };
  }

  const results = JSON.parse(localStorage.getItem(RESULTS) || "[]");
  const step = Number(localStorage.getItem(STEP) || "0");

  function send(path, body) {
    return fetch(path, { method: "POST", body }).catch(() => {});
  }
  function log(line) {
    document.getElementById("log").textContent += line + "\n";
    return send("/log", `[шаг ${step}] ${line}`);
  }
  /** `measured` — замер: подробности попадают в итог и при успехе */
  async function check(name, ok, details, { measured = false } = {}) {
    results.push({ step, name, ok: Boolean(ok), details, measured });
    localStorage.setItem(RESULTS, JSON.stringify(results));
    await log(`${ok ? "OK  " : "FAIL"} ${name}${details === undefined ? "" : " — " + JSON.stringify(details)}`);
  }
  async function next() {
    localStorage.setItem(STEP, String(step + 1));
    location.reload();
  }
  async function finish(error) {
    if (error) results.push({ step, name: "без исключений", ok: false, details: String(error?.stack || error) });
    await send("/result", JSON.stringify({ results }));
  }

  /** Кто отдал ответ: описание `arachnid` из Server-Timing или null */
  function source(timing) {
    const match = /arachnid;desc="([a-z]+)"/.exec(timing || "");
    return match ? match[1] : null;
  }
  async function fetched(url) {
    try {
      const response = await fetch(url, { mode: "cors", cache: "no-store" });
      const body = new Uint8Array(await response.arrayBuffer());
      const signature = [0x89, 0x50, 0x4e, 0x47];
      return {
        status: response.status,
        source: source(response.headers.get("server-timing")),
        // картинки эмодзи клиент отдаёт растром (emoji_raster.rs)
        png:
          response.headers.get("content-type") === "image/png" &&
          signature.every((byte, index) => body[index] === byte),
      };
    } catch (error) {
      return { error: String(error), source: null };
    }
  }
  async function imageSource(img) {
    if (!img.complete) {
      await new Promise((resolve) => {
        img.addEventListener("load", resolve, { once: true });
        img.addEventListener("error", resolve, { once: true });
      });
    }
    const [entry] = performance.getEntriesByName(img.src);
    const timing = entry?.serverTiming?.find((item) => item.name === "arachnid");
    return { loaded: img.naturalWidth > 0, source: timing?.description ?? null };
  }
  let messageId = 0;
  function workerFetch(url) {
    const id = ++messageId;
    return new Promise((resolve) => {
      const onMessage = (event) => {
        if (event.data?.id !== id) return;
        navigator.serviceWorker.removeEventListener("message", onMessage);
        resolve({ ...event.data.result, source: source(event.data.result.timing) });
      };
      navigator.serviceWorker.addEventListener("message", onMessage);
      navigator.serviceWorker.controller.postMessage({ id, url });
    });
  }
  async function waitFor(condition, timeout, interval = 250) {
    const end = Date.now() + timeout;
    for (;;) {
      const value = await condition();
      if (value || Date.now() > end) return value;
      await sleep(interval);
    }
  }
  async function measureInlineHeadingActions(sourceElement, headingSelector, actionsSelector) {
    const probe = document.createElement("div");
    probe.style.cssText =
      "box-sizing:border-box;position:fixed;left:-10000px;top:0;width:700px;visibility:hidden;pointer-events:none;";
    const clone = sourceElement.cloneNode(true);
    clone.removeAttribute("data-arachnid-header-source");
    clone.removeAttribute("aria-hidden");
    probe.append(clone);
    document.body.append(probe);
    await frame();
    const heading = clone.matches(headingSelector) ? clone : clone.querySelector(headingSelector);
    const actions = clone.matches(actionsSelector) ? clone : clone.querySelector(actionsSelector);
    const headingBox = heading?.getBoundingClientRect();
    const actionsBox = actions?.getBoundingClientRect();
    const headerBox = clone.getBoundingClientRect();
    const buttons = [...(actions?.querySelectorAll(".arachnid-button") ?? [])];
    const buttonRows = new Set(buttons.map((button) => Math.round(button.getBoundingClientRect().top)));
    const metrics = {
      display: getComputedStyle(clone).display,
      actionsInHeading: actions?.parentElement === clone,
      headingAndActionsCentered: Boolean(
        headingBox && actionsBox &&
          Math.abs(headingBox.top + headingBox.height / 2 - (actionsBox.top + actionsBox.height / 2)) <= 1,
      ),
      actionsAfterHeading: Boolean(headingBox && actionsBox && actionsBox.left >= headingBox.right),
      actionsRightAligned: Boolean(actionsBox && Math.abs(headerBox.right - actionsBox.right) <= 1),
      buttonCount: buttons.length,
      buttonRows: buttonRows.size,
    };
    probe.remove();
    return metrics;
  }
  async function translatorControlsProbe() {
    const response = await fetch("/e2e/translator.js", { cache: "no-store" });
    if (!response.ok) throw new Error(`Не удалось загрузить E2E-копию переводчика: ${response.status}`);
    const source = await response.text();
    const isolated = document.createElement("iframe");
    isolated.title = "Translator UI probe";
    isolated.style.cssText = "position:fixed;left:-10000px;top:0;width:700px;height:500px;visibility:hidden;pointer-events:none";
    document.body.append(isolated);

    try {
      const view = isolated.contentWindow;
      const page = isolated.contentDocument;
      const floating = page.createElement("div");
      floating.id = "floating";
      page.body.append(floating);
      const names = { translate: "Translate", original: "Show Original", mark: "(translated)", source: "Source language" };
      let translationRequests = 0;
      view.__translatorProbe = {
        language: "ru",
        settings: { service: "google", language: "ru" },
        t: (key) => names[key] ?? key,
        fetch: async () => {
          translationRequests += 1;
          return { status: 200, body: JSON.stringify([["Привет, мир."], ["en"]]), headers: {} };
        },
        onLanguageChange: () => {},
      };
      view.eval(`(function (plugin) {\n${source}\n})(window.__translatorProbe);`);

      const paths = { reply: "M10 9V5l-7 7", unread: "M22 6.98V16", copy: "M16 1H4c-1.1" };
      const icon = (name, legacy) => {
        if (!legacy) {
          const symbol = page.createElement("span");
          symbol.className = "material-symbols-outlined";
          symbol.setAttribute("aria-hidden", "true");
          symbol.style.display = "block";
          symbol.textContent = ({ unread: "mark_chat_unread", copy: "content_copy" })[name] ?? name;
          return symbol;
        }
        const svg = page.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        if (name === "mood") {
          const circle = page.createElementNS("http://www.w3.org/2000/svg", "circle");
          circle.setAttribute("cx", "15.5");
          svg.append(circle);
        } else {
          const path = page.createElementNS("http://www.w3.org/2000/svg", "path");
          path.setAttribute("d", paths[name] ?? "M0 0");
          svg.append(path);
        }
        return svg;
      };
      const message = (id, legacy) => {
        const root = page.createElement("div");
        root.id = id;
        const toolbar = page.createElement("div");
        toolbar.className = "Toolbar";
        for (const name of ["reply", "mood", "more_vert"]) {
          const control = page.createElement("div");
          control.className = `e2e-toolbar-${name}`;
          control.append(page.createElement("md-ripple"), icon(name, legacy));
          toolbar.append(control);
        }
        const box = page.createElement("div");
        box.style.wordBreak = "break-word";
        const paragraph = page.createElement("p");
        paragraph.textContent = "Hello from Stoat.";
        box.append(paragraph);
        root.append(toolbar, box);
        page.body.append(root);
        return { root, toolbar, paragraph, legacy };
      };
      const openMenu = (item) => {
        const menu = page.createElement("div");
        const menuItem = (name, label) => {
          const link = page.createElement("a");
          link.append(icon(name, item.legacy));
          const text = page.createElement("span");
          text.textContent = label;
          link.append(text);
          return link;
        };
        const reply = menuItem("reply", "Reply");
        const unread = menuItem("unread", "Mark as unread");
        const copy = menuItem("copy", "Copy text");
        menu.append(reply, unread, copy, page.createElement("div"));
        const wrapper = page.createElement("div");
        wrapper.append(menu);
        item.paragraph.addEventListener(
          "contextmenu",
          (event) => {
            event.preventDefault();
            floating.append(wrapper);
          },
          { once: true },
        );
        item.paragraph.dispatchEvent(
          new view.MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 }),
        );
        return { menu, copy, wrapper };
      };
      const checkLayout = async (item) => {
        item.paragraph.dispatchEvent(new view.Event("pointerover", { bubbles: true }));
        const button = await waitFor(
          () => item.toolbar.querySelector(":scope > .arachnid-translator-tool"),
          1500,
          25,
        );
        const reaction = [...item.toolbar.children].find((child) =>
          item.legacy
            ? child.querySelector("svg circle[cx='15.5']")
            : child.querySelector('[class*="material-symbols-"]')?.textContent.trim() === "mood",
        );
        const toolbarPlaced = Boolean(button && reaction && button.previousElementSibling === reaction);
        const toolbarIcon = button?.querySelector('[class*="material-symbols-"], svg path');
        const toolbarIconName = toolbarIcon?.textContent.trim() || toolbarIcon?.getAttribute("d") || null;
        let translationWorked = false;
        if (!item.legacy && button) {
          button.click();
          const translated = await waitFor(
            () => item.paragraph.firstChild?.data === "Привет, мир." && item.paragraph.querySelector(".arachnid-translator-mark"),
            1500,
            25,
          );
          const translatedLabel = button.getAttribute("aria-label");
          button.click();
          const restored = await waitFor(
            () => item.paragraph.firstChild?.data === "Hello from Stoat." && !item.paragraph.querySelector(".arachnid-translator-mark"),
            1500,
            25,
          );
          translationWorked = Boolean(translated && restored && translatedLabel === "Show Original" && translationRequests === 1);
        }
        const context = openMenu(item);
        const action = await waitFor(() => context.menu.querySelector(".arachnid-translator-item"), 1500, 25);
        const actionIcon = action?.querySelector('[class*="material-symbols-"], svg path');
        const actionIconName = actionIcon?.textContent.trim() || actionIcon?.getAttribute("d") || null;
        const contextMenuPlaced = Boolean(
          action &&
            action.previousElementSibling === context.copy &&
            [...action.querySelectorAll("span")].some(
              (span) => span.getAttribute("aria-hidden") !== "true" && span.textContent === "Translate",
            ),
        );
        let contextActionWorked = false;
        if (action) {
          action.click();
          const translatedFromMenu = await waitFor(
            () => item.paragraph.firstChild?.data === "Привет, мир." && item.paragraph.querySelector(".arachnid-translator-mark"),
            1500,
            25,
          );
          if (translatedFromMenu) {
            action.click();
            const restoredFromMenu = await waitFor(
              () => item.paragraph.firstChild?.data === "Hello from Stoat." && !item.paragraph.querySelector(".arachnid-translator-mark"),
              1500,
              25,
            );
            contextActionWorked = Boolean(restoredFromMenu);
          }
        }
        context.wrapper.remove();
        return { button: Boolean(button), toolbarPlaced, toolbarIconName, translationWorked, contextMenuPlaced, contextActionWorked, actionIconName };
      };

      const current = await checkLayout(message("01J2E2E0000000000000000001", false));
      const legacy = await checkLayout(message("01J2E2E0000000000000000002", true));
      return { current, legacy };
    } finally {
      isolated.remove();
    }
  }
  const settings = () => localforage.getItem("settings");

  /**
   * Окно выбора эмодзи, как его строит актуальный EmojiPicker for-web:
   * категорийные пункты `Favourites` / `Frequently Used` / `Default` слева,
   * те же заголовки и эмодзи в виртуальном списке сетки перед `Default`.
   * Native clicks обновляют пробные состояния и передают выбранные эмодзи в
   * `picked`; список стандартных эмодзи насчитывает 1785 ячеек.
   */
  const emojiPickerState = { favourites: new Set(), used: new Set() };
  function emojiPicker() {
    const h = (tag, style, ...children) => {
      const element = document.createElement(tag);
      if (style) element.style.cssText = style;
      element.append(...children);
      return element;
    };
    const columns = 9;
    const standardCount = 1785;
    const standardRows = Math.ceil(standardCount / columns);
    const input = h("input", "height:40px;flex-shrink:0");
    input.placeholder = "Search for emojis...";
    // Колонка серверов и категорий занимает 12 ячеек по 40 px; разделы
    // стандартных эмодзи находятся ниже и сначала не видны.
    const railList = h("div", "position:relative;flex-shrink:0;height:480px");
    railList.className = "virtual-container-e2e";
    const rail = h(
      "div",
      "display:flex;flex-direction:column;flex-shrink:0;width:40px;gap:var(--gap-sm,4px);overflow-y:scroll;scrollbar-width:none",
      railList,
    );
    const gridList = h("div", `position:relative;flex-shrink:0;height:${(standardRows + 1) * 40}px`);
    gridList.className = "virtual-container-e2e";
    const grid = h("div", "flex-grow:1;min-height:0;overflow-y:scroll;scrollbar-width:none", gridList);
    if (!document.getElementById("e2e-emoji-preview-base-style")) {
      const previewStyle = document.createElement("style");
      previewStyle.id = "e2e-emoji-preview-base-style";
      // The real picker uses Panda's layered component styles. Keep the fixture
      // in a lower-priority layer so the production emoji.js rules are tested
      // against, and override, the same kind of base styles.
      previewStyle.textContent = `
@layer e2e {
  .e2e-preview-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--gap-sm, 4px);
    padding: var(--gap-xs, 4px) var(--gap-md, 16px);
    min-height: 36px;
    flex-shrink: 0;
    box-sizing: border-box;
  }
  .e2e-preview-row {
    display: flex;
    flex-direction: row;
    flex-grow: initial;
    flex-wrap: initial;
    gap: var(--gap-sm, 4px);
    align-items: center;
    justify-content: initial;
  }
  .e2e-preview-content { flex: 1; min-width: 0; }
  .e2e-preview-icon {
    width: 24px;
    height: 24px;
    flex-shrink: 0;
    --emoji-size: 24px;
  }
  .e2e-preview-icon img { width: 100%; height: 100%; object-fit: contain; }
  .e2e-preview-name {
    display: block;
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--colour-foreground);
    line-height: 1.2;
  }
  .e2e-preview-from {
    display: block;
    font-size: 0.75rem;
    color: var(--colour-foreground-muted);
    margin-top: 1px;
  }
  .e2e-preview-from strong {
    color: var(--colour-foreground-secondary);
    font-weight: 500;
  }
  .e2e-preview-star { font-size: 24px; line-height: 1; }
  .e2e-preview-avatar { flex-shrink: 0; user-select: none; }
  .e2e-preview-avatar-shape {
    overflow: hidden;
    width: 100%;
    height: 100%;
    border-radius: 50%;
    background: #777;
  }
  .e2e-preview-avatar-fallback {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    font-size: 0.75rem;
    font-weight: 600;
    color: white;
  }
}
`;
      document.head.append(previewStyle);
    }
    const previewIcon = h("div", null);
    previewIcon.className = "e2e-preview-icon";
    const previewImage = h("img", null);
    previewIcon.append(previewImage);
    // Keep the same element nesting as EmojiPreviewBar in EmojiPicker.tsx:
    // Row(PreviewEmoji, div(PreviewName(Row(...)), PreviewFrom)) + Avatar.
    const previewName = h("span", null);
    const previewNameRow = h("div", null, previewName);
    previewNameRow.className = "e2e-preview-row";
    const previewNameBlock = h("span", null, previewNameRow);
    previewNameBlock.className = "e2e-preview-name";
    const previewFrom = h("span", null);
    previewFrom.className = "e2e-preview-from";
    previewFrom.append("from ", h("strong", null, "Test Server"));
    const previewDetails = h("div", null, previewNameBlock);
    const previewContent = h("div", "flex:1;min-width:0", previewIcon, previewDetails);
    previewContent.className = "e2e-preview-row e2e-preview-content";
    const previewAvatar = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    previewAvatar.setAttribute("viewBox", "0 0 32 32");
    previewAvatar.style.cssText = "width:24px;height:24px";
    previewAvatar.classList.add("e2e-preview-avatar");
    const avatarObject = document.createElementNS("http://www.w3.org/2000/svg", "foreignObject");
    avatarObject.setAttribute("x", "0");
    avatarObject.setAttribute("y", "0");
    avatarObject.setAttribute("width", "32");
    avatarObject.setAttribute("height", "32");
    const avatarShape = h("div", null, h("div", null, "TA"));
    avatarShape.className = "e2e-preview-avatar-shape";
    avatarShape.firstElementChild.className = "e2e-preview-avatar-fallback";
    avatarObject.append(avatarShape);
    previewAvatar.append(avatarObject);
    const preview = h("div", null, previewContent);
    preview.className = "e2e-preview-bar";
    const column = h("div", "display:flex;flex-direction:column;flex:1;min-width:0;min-height:0", grid, preview);
    const pickerRow = h("div", "display:flex;flex-grow:1;min-height:0", rail, column);
    const pickerStack = h(
      "div",
      "display:flex;flex-direction:column;gap:var(--gap-md,8px);min-height:0",
      input,
      pickerRow,
    );
    const tabList = h("nav", "display:flex;flex-shrink:0");
    tabList.setAttribute("role", "tablist");
    for (const [title, selected] of [["GIFs", true], ["Emoji", false]]) {
      const tab = h("button", "height:48px", title);
      tab.type = "button";
      tab.setAttribute("role", "tab");
      tab.setAttribute("data-title", title);
      tab.setAttribute("aria-selected", String(selected));
      tabList.append(tab);
    }
    const tabPanel = h(
      "div",
      "display:flex;flex:1 1 auto;flex-direction:column;height:100%;min-height:0;overflow:hidden;padding-top:8px",
      pickerStack,
    );
    tabPanel.setAttribute("role", "tabpanel");
    const tabGroup = h(
      "div",
      "display:flex;flex-direction:column;width:100%;height:100%",
      tabList,
      tabPanel,
    );
    const base = h(
      "div",
      "position:fixed;left:0;top:0;width:400px;height:400px;display:flex;flex-direction:column",
      tabGroup,
    );
    const codes = ["1f600", "1f602", "1f60d", "1f618", "1f923", "1f44d", "1f525", "1f389"];
    const NAMES = [["😀", "smile"], ["😂", "joy"], ["🏁", "chequered-flag"]];
    const picked = [];

    function showNativePreview(alt, code, server = false) {
      const name = server ? "tanker_aga" : NAMES.find(([emoji]) => emoji === alt)?.[1] ?? "emoji";
      const favoriteKey = server ? "tanker_aga" : alt;
      previewImage.alt = alt;
      previewImage.src = emoji("twemoji", code);
      previewName.textContent = `:${name}:`;
      const star = emojiPickerState.favourites.has(favoriteKey)
        ? h("span", "display:block;font-size:24px;line-height:1;font-variation-settings:'FILL' 1,'wght' 400,'GRAD' 0", "star")
        : null;
      if (star) {
        star.className = "material-symbols-outlined e2e-preview-star";
        star.setAttribute("aria-hidden", "true");
      }
      previewNameRow.replaceChildren(...(star ? [star, previewName] : [previewName]));
      previewDetails.replaceChildren(...(server ? [previewNameBlock, previewFrom] : [previewNameBlock]));
      preview.replaceChildren(...(server ? [previewContent, previewAvatar] : [previewContent]));
    }

    function sectionItem(id, iconName, index) {
      const row = h("div", `position:absolute;left:0;top:${index * 40}px;width:40px;height:40px;display:flex;align-items:center;justify-content:center`);
      row.setAttribute("role", "listitem");
      row.dataset.e2eSection = id;
      const symbol = h("span", `display:block;font-size:32px;font-variation-settings:'FILL' ${id === "top" ? 0 : 1},'wght' 400,'GRAD' 0`);
      symbol.className = "material-symbols-outlined";
      symbol.textContent = iconName;
      row.append(symbol);
      row.addEventListener("click", () => {
        const heading = gridList.querySelector(`[data-e2e-native-section="${id}"]`);
        if (heading) grid.scrollTop = Number.parseFloat(heading.style.top) || 0;
      });
      return row;
    }

    function serverItem(index) {
      const row = h("div", `position:absolute;left:0;top:${index * 40}px;width:40px;height:40px`);
      row.setAttribute("role", "listitem");
      row.dataset.e2eServer = String(index);
      return row;
    }

    function renderRail() {
      const items = [];
      if (emojiPickerState.favourites.size) items.push({ kind: "section", id: "favourites", icon: "star" });
      if (emojiPickerState.used.size) items.push({ kind: "section", id: "top", icon: "history" });
      for (let index = 0; index < 11; index++) items.push({ kind: "server" });
      items.push({ kind: "section", id: "default", icon: "mood" });
      railList.style.height = `${items.length * 40}px`;
      railList.replaceChildren(
        ...items.map((item, index) =>
          item.kind === "server" ? serverItem(index) : sectionItem(item.id, item.icon, index),
        ),
      );
    }

    function cell(column, row, alt, code) {
      const img = h("img", "width:100%;height:100%");
      img.className = "emoji";
      img.alt = alt;
      img.src = emoji("twemoji", code);
      const element = h("div", `position:absolute;width:40px;height:40px;transform:translate(${column * 40}px, ${row * 40}px)`, img);
      element.addEventListener("click", (event) => {
        if (event.altKey) {
          if (emojiPickerState.favourites.has(alt)) emojiPickerState.favourites.delete(alt);
          else emojiPickerState.favourites.add(alt);
          renderRail();
          return;
        }
        picked.push(alt);
        emojiPickerState.used.add(alt);
        renderRail();
      });
      return element;
    }

    function heading(row, title, section) {
      const element = h("div", `position:absolute;left:0;top:${row * 40}px;width:100%;height:40px`);
      element.setAttribute("role", "listitem");
      if (section) {
        element.dataset.e2eNativeSection = section;
        const glyph = { favourites: "star", top: "history", default: "mood" }[section];
        const content = h("div", null);
        if (glyph) {
          const symbol = h("span", null, glyph);
          symbol.className = "material-symbols-outlined";
          content.append(symbol);
        }
        content.append(h("span", null, title));
        element.append(content);
      } else {
        element.append(title);
      }
      return element;
    }

    function render() {
      const filter = input.value.toLowerCase();
      if (filter) {
        const found = NAMES.filter(([, name]) => name.includes(filter));
        gridList.style.height = `${Math.ceil(found.length / columns) * 40}px`;
        gridList.replaceChildren(...found.map(([alt], i) => cell(i % columns, Math.floor(i / columns), alt, codes[i])));
        return;
      }

      const items = [];
      const addSection = (id, title, emojis) => {
        if (emojis.length === 0) return;
        items.push({ kind: "heading", id, title });
        while (items.length % columns) items.push({ kind: "space" });
        for (const alt of emojis) items.push({ kind: "emoji", alt });
        while (items.length % columns) items.push({ kind: "space" });
      };
      addSection("favourites", "Favourites", [...emojiPickerState.favourites]);
      addSection("top", "Frequently Used", [...emojiPickerState.used]);
      items.push({ kind: "heading", id: "default", title: "Default" });
      while (items.length % columns) items.push({ kind: "space" });
      for (let i = 0; i < standardCount; i++) {
        items.push({ kind: "emoji", alt: String.fromCodePoint(0x1f600 + (i % 40)) });
      }

      const rows = Math.ceil(items.length / columns);
      gridList.style.height = `${rows * 40}px`;
      const first = Math.floor(grid.scrollTop / 40);
      const children = [];
      for (let row = first; row < Math.min(rows, first + 18); row++) {
        for (let column = 0; column < columns; column++) {
          const item = items[row * columns + column];
          if (item?.kind === "heading") {
            if (column === 0) children.push(heading(row, item.title, item.id));
          } else if (item?.kind === "emoji") {
            const index = emojiPickerState.favourites.has(item.alt) || emojiPickerState.used.has(item.alt)
              ? Math.max(0, NAMES.findIndex(([alt]) => alt === item.alt))
              : (row * columns + column) % codes.length;
            children.push(cell(column, row, item.alt, codes[index]));
          }
        }
      }
      gridList.replaceChildren(...children);
    }

    renderRail();
    input.addEventListener("input", render);
    render();
    let nativePreviewUpdatesEnabled = true;
    // for-web delegates its hover state above the picker subtree. Keep the test
    // fixture's update after emoji.js's grid listener so it exercises the
    // empty-before-data race in the actual event order.
    base.addEventListener("mouseover", (event) => {
      if (!nativePreviewUpdatesEnabled || !(event.target instanceof Element)) return;
      const image = event.target.closest("img.emoji") ?? event.target.querySelector("img.emoji");
      if (!image || !grid.contains(image)) return;
      const index = NAMES.findIndex(([alt]) => alt === image.alt);
      showNativePreview(image.alt, codes[index < 0 ? 0 : index]);
    });
    return {
      base,
      input,
      rail,
      railList,
      row: pickerRow,
      stack: pickerStack,
      column,
      grid,
      gridList,
      preview,
      render,
      renderRail,
      setNativePreviewUpdatesEnabled: (enabled) => {
        nativePreviewUpdatesEnabled = enabled;
      },
      showServerPreview: () => {
        gridList.querySelector("img.emoji")?.parentElement.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        showNativePreview("😀", codes[0], true);
      },
      picked,
    };
  }
  /** Правый щелчок по элементу; false — обработчик отменил меню браузера */
  function rightClick(target) {
    const rect = target.getBoundingClientRect();
    return target.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        composed: true,
        button: 2,
        clientX: rect.left + rect.width / 2,
        clientY: rect.top + rect.height / 2,
      }),
    );
  }
  /**
   * Сообщение с эмодзи и меню сообщения for-web (MessageContextMenu): правый
   * щелчок по сообщению выводит в #floating блок с пунктами-ссылками
   * (значок Symbol и текст) и разделителем.
   */
  function chatEmojiMock() {
    const image = document.createElement("img");
    image.className = "emoji";
    image.alt = "👍";
    image.src = emoji("twemoji", "1f44d");
    const words = document.createElement("span");
    words.textContent = "привет ";
    const base = document.createElement("div");
    base.style.cssText = "position:fixed;left:0;top:0;font-size:14px";
    base.append(words, image);
    const menus = [];
    const item = (glyph, label) => {
      const link = document.createElement("a");
      const symbol = document.createElement("span");
      symbol.setAttribute("aria-hidden", "true");
      symbol.style.cssText = "display:block;font-size:16px;font-variation-settings:'FILL' 0";
      symbol.textContent = glyph;
      const text = document.createElement("span");
      text.textContent = label;
      link.append(symbol, text);
      return link;
    };
    base.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      const menu = document.createElement("div");
      menu.append(item("reply", "Reply"), item("mark_chat_unread", "Mark as unread"), document.createElement("div"), item("content_copy", "Copy text"));
      const wrapper = document.createElement("div");
      wrapper.append(menu);
      document.getElementById("floating").append(wrapper);
      menus.push(wrapper);
    });
    const close = () => {
      for (const wrapper of menus.splice(0)) wrapper.remove();
    };
    return { base, image, words, menu: () => menus.at(-1)?.firstElementChild ?? null, close };
  }
  /** Есть ли в меню сообщения пункт «Скачать изображение» */
  async function chatDownloadItem(chat, target) {
    rightClick(target);
    await frame();
    const item = chat.menu()?.querySelector("[data-arachnid-emoji-download]") ?? null;
    const result = item && {
      first: chat.menu().firstElementChild === item,
      label: item.lastElementChild?.textContent,
      glyph: item.firstElementChild?.textContent,
      divider: item.nextElementSibling?.localName === "div" && item.nextElementSibling.childElementCount === 0,
    };
    chat.close();
    return result;
  }
  const DOWNLOAD_LABELS = ["Скачать изображение", "Download Image"];

  /**
   * Реакции под сообщением, как у for-web (Reactions.tsx): список, в нём
   * обёртки подсказок с плашками (картинка эмодзи и счётчик) и кнопка «+»
   * (`class="add"`). Для сравнения — такой же блок без кнопки «+».
   */
  function reactionsMock() {
    const style = document.createElement("style");
    style.textContent = `@layer utilities {
  .e2e-reactions { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
  .e2e-reaction { position: relative; display: flex; flex-direction: row; gap: 8px; padding: 8px; border-radius: 12px; font-weight: 600; }
  .e2e-reaction img { width: 1.2em; height: 1.2em; object-fit: contain; }
  .e2e-emoji { display: inline-block; width: 1.4em; height: 1.4em; margin: 0 0.05em 0 0.1em; vertical-align: -0.3em; }
}`;
    const h = (tag, className, ...children) => {
      const element = document.createElement(tag);
      if (className) element.className = className;
      element.append(...children);
      return element;
    };
    const image = () => {
      const img = h("img", "emoji e2e-emoji");
      img.alt = "👍";
      img.src = emoji("twemoji", "1f44d");
      return img;
    };
    const ripple = () => {
      const element = h("div");
      element.style.cssText = "position:absolute;inset:0";
      return element;
    };
    const emojiImage = image();
    const pill = h("div", "e2e-reaction", ripple(), emojiImage, " 3");
    const otherImage = image();
    const list = h("div", "e2e-reactions", h("div", null, pill), h("div", null, h("div", "e2e-reaction add", "+")));
    const lonely = h("div", "e2e-reactions", h("div", null, h("div", "e2e-reaction", otherImage, " 1")));
    const base = h("div", null, style, list, lonely);
    base.style.cssText = "position:fixed;left:0;top:0;font-size:14px;line-height:1.5";
    return { base, pill, emoji: emojiImage, other: otherImage };
  }

  /**
   * Значки ролей, как у for-web: заголовок группы роли в списке участников
   * (MemberSidebar.tsx: картинка, имя роли, « – число») и Avatar 16 px в
   * обёртке подсказки рядом с ником (Message.tsx, Avatar.tsx). Для сравнения
   * — картинка без имени и числа, значок сервера 16 px в ссылке
   * (anchors.tsx) и большой значок сервера. Картинка везде одна — 40×32,
   * как файл autumn с тегом icons.
   */
  function roleIconsMock() {
    const icon = "/icons/e2e-wide";
    const avatar = (size, src) =>
      `<svg style="width: ${size}px; height: ${size}px;" viewBox="0 0 32 32"><g>` +
      `<foreignObject x="0" y="0" width="32" height="32"><div class="e2e-shape">` +
      `<img class="e2e-avatar" src="${src}" draggable="false"></div></foreignObject></g></svg>`;
    const base = document.createElement("div");
    base.style.cssText = "position:fixed;left:0;top:0";
    base.innerHTML = `<style>@layer utilities {
  .e2e-title { padding: 28px 14px 0; display: flex; align-items: center; gap: 6px; font-size: 11px; line-height: 14px; }
  .e2e-card { height: 42px; background: #333; }
  .e2e-role-icon { width: 16px; height: 16px; border-radius: 8px; object-fit: cover; }
  .e2e-shape { overflow: hidden; width: 100%; height: 100%; border-radius: 12px; }
  .e2e-avatar { width: 100%; height: 100%; object-fit: cover; }
}</style>
<div class="virtual-container-e2e" style="position:relative;width:240px;height:${42 * 4}px">
<div style="position:absolute;top:0;width:100%"><div class="e2e-title" id="e2e-member"><img class="e2e-role-icon" src="${icon}" alt=""><span>Админ</span><span> – 1</span></div></div>
<div style="position:absolute;top:42px;width:100%"><div id="e2e-card"><div class="e2e-card"></div></div></div>
<div style="position:absolute;top:84px;width:100%"><div class="e2e-title" id="e2e-online"><span>Online</span><span> – 1</span></div></div>
<div style="position:absolute;top:126px;width:100%"><div><div class="e2e-card"></div></div></div>
</div>
<div class="e2e-title" id="e2e-lonely"><img class="e2e-role-icon" src="${icon}" alt=""><span>Админ</span></div>
<div id="e2e-message"><div>Ник</div><div><div>${avatar(16, icon)}</div></div></div>
<p id="e2e-link"><a href="#">${avatar(16, icon)}Сервер</a></p>
<div id="e2e-server"><div>${avatar(42, icon)}</div></div>`;
    const find = (selector) => base.querySelector(selector);
    return {
      base,
      parts: {
        memberIcon: find("#e2e-member img"),
        lonelyIcon: find("#e2e-lonely img"),
        messageIcon: find("#e2e-message img"),
        messageShape: find("#e2e-message .e2e-shape"),
        linkIcon: find("#e2e-link img"),
        linkShape: find("#e2e-link .e2e-shape"),
        serverIcon: find("#e2e-server img"),
        serverShape: find("#e2e-server .e2e-shape"),
        memberTitle: find("#e2e-member"),
        memberName: find("#e2e-member span"),
        onlineTitle: find("#e2e-online"),
        onlineName: find("#e2e-online span"),
        card: find("#e2e-card"),
        messageSvg: find("#e2e-message svg"),
        linkSvg: find("#e2e-link svg"),
        serverSvg: find("#e2e-server svg"),
      },
    };
  }

  /**
   * Окно GIF, как его строит for-web (CompositionMediaPicker.tsx,
   * GifPicker.tsx): актуальный TabGroup — nav[role=tablist] рядом с
   * [role=tabpanel], а GifPicker монтируется в этой панели. `legacy` оставляет
   * старую разметку с .CompositionButton для проверки совместимости.
   */
  function gifPicker({ legacy = false } = {}) {
    const base = document.createElement("div");
    base.style.cssText = "position:fixed;right:0;bottom:0;width:400px;height:400px";
    base.innerHTML = legacy
      ? `<div class="e2e-container" style="width:100%;height:100%;display:flex;flex-direction:column;overflow:hidden">
<nav class="CompositionButton" role="tablist">
<button type="button" role="tab" data-title="GIFs" aria-selected="true">GIFs</button>
<button type="button" role="tab" data-title="Emoji" aria-selected="false">Emoji</button>
</nav>
<div class="e2e-stack" style="min-height:0;flex-grow:1;display:flex;flex-direction:column">
<div class="e2e-search" style="display:flex;align-items:center;min-height:54px"><input placeholder="Search for GIFs..."></div>
</div>
<div class="e2e-emoji-panel" hidden>Emoji picker</div>
</div>`
      : `<div class="e2e-container" style="width:100%;height:100%;display:flex;flex-direction:column;overflow:hidden">
<div class="e2e-tab-group" style="width:100%;height:100%;display:flex;flex-direction:column">
<nav role="tablist">
<button type="button" role="tab" data-title="GIFs" aria-selected="true">GIFs</button>
<button type="button" role="tab" data-title="Emoji" aria-selected="false">Emoji</button>
</nav>
<div class="e2e-panel" role="tabpanel" tabindex="0" style="min-height:0;height:100%;flex:1 1 auto;display:flex;flex-direction:column;overflow:hidden;padding-top:8px">
<div class="e2e-stack" style="min-height:0;flex-grow:1;display:flex;flex-direction:column">
<div class="e2e-search" style="display:flex;align-items:center;min-height:54px"><input placeholder="Search for GIFs..."></div>
</div>
</div>
</div>
</div>`;
    const outer = base.firstElementChild;
    const tabGroup = outer.querySelector(".e2e-tab-group") ?? outer;
    const tabList = tabGroup.querySelector('[role="tablist"]');
    const [gifTab, emojiTab] = tabList.querySelectorAll('[role="tab"]');
    const panel = legacy ? outer : tabGroup.querySelector('[role="tabpanel"]');
    const stack = outer.querySelector(".e2e-stack");
    let emojiPanel = outer.querySelector(".e2e-emoji-panel");
    if (!emojiPanel) {
      emojiPanel = document.createElement("div");
      emojiPanel.className = "e2e-emoji-panel";
      emojiPanel.textContent = "Emoji picker";
    }
    const selectMode = (mode) => {
      const gifMode = mode === "gif";
      gifTab.setAttribute("aria-selected", String(gifMode));
      emojiTab.setAttribute("aria-selected", String(!gifMode));
      if (legacy) {
        stack.hidden = !gifMode;
        emojiPanel.hidden = gifMode;
      } else {
        // TabGroup replaces its active page rather than hiding the old picker.
        panel.replaceChildren(gifMode ? stack : emojiPanel);
      }
    };
    gifTab.addEventListener("click", () => selectMode("gif"));
    emojiTab.addEventListener("click", () => selectMode("emoji"));
    const input = stack.querySelector("input");
    let nativeContextMenus = 0;
    const scroller = () => {
      const element = document.createElement("div");
      element.style.cssText = "flex-grow:1;min-height:0;overflow-y:auto";
      return element;
    };
    const grid = document.createElement("div");
    grid.setAttribute("role", "list");
    grid.style.cssText = "display:grid;grid-template-columns:repeat(2,1fr)";
    for (const title of ["Trending GIFs", "Favourites", "cat"]) {
      const tile = document.createElement("div");
      tile.setAttribute("role", "listitem");
      tile.textContent = title;
      tile.style.aspectRatio = "16 / 10";
      grid.append(tile);
    }
    const categoriesView = scroller();
    categoriesView.append(grid);
    stack.append(categoriesView);
    let current = categoriesView;
    const show = (element) => {
      current.replaceWith(element);
      current = element;
    };
    return {
      base,
      container: legacy ? outer : panel,
      panel,
      tabList,
      gifTab,
      emojiTab,
      emojiPanel,
      stack,
      input,
      grid,
      get nativeContextMenus() {
        return nativeContextMenus;
      },
      search(value) {
        input.value = value;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        const masonry = document.createElement("div");
        masonry.setAttribute("role", "list");
        masonry.style.cssText = "display:flex;gap:8px";
        const columns = [document.createElement("div"), document.createElement("div")];
        for (const column of columns) {
          column.style.cssText = "flex:1;min-width:0";
          masonry.append(column);
        }
        const tile = document.createElement("div");
        tile.setAttribute("role", "listitem");
        const mediaHolder = document.createElement("div");
        mediaHolder.className = "e2e-gif-media";
        const video = document.createElement("video");
        video.muted = true;
        video.loop = true;
        video.autoplay = true;
        video.src = "/e2e/missing.webm";
        video.addEventListener("contextmenu", (event) => {
          nativeContextMenus++;
          event.preventDefault();
          event.stopImmediatePropagation();
        });
        mediaHolder.append(video);
        tile.append(mediaHolder);
        columns[0].append(tile);
        const results = scroller();
        results.append(masonry);
        show(results);
        return masonry;
      },
      categories() {
        input.dispatchEvent(new Event("input", { bubbles: true }));
        show(categoriesView);
      },
    };
  }

  const packState = async (id) => (await invoke("emoji_packs")).packs.find((pack) => pack.id === id);
  const FOLDER = "e2e-folder";
  const pluginInfo = async (file) => (await invoke("extensions_overview")).plugins.find((plugin) => plugin.file === file);

  try {
    await log(`загрузка, ${navigator.userAgent}`);
    if (!window.__arachnidDesktop || !window.__TAURI_INTERNALS__) {
      await check("мост клиента на странице инстанса", false);
      return finish();
    }

    if (step === 0) {
      const first = await imageSource(document.getElementById("first"));
      await check("эмодзи первой страницы отдал клиент (Twemoji)", first.source === "builtin", first);

      const page = await fetched(emoji("twemoji", "1f602"));
      await check("запрос страницы отдал клиент", page.source === "builtin" && page.png, page);

      const fresh = await settings();
      await check(
        "первый запуск: набор эмодзи Twemoji",
        fresh?.["appearance:unicode_emoji"] === "twemoji",
        fresh,
      );

      const overview = await invoke("emoji_packs");
      await check("emoji_packs: скачивание поддерживается", overview.supported, overview.sizes);

      // плагины: встроенный включён сразу, плагин-папке нужно разрешение
      const qol = await pluginInfo("builtin:qol");
      await check("встроенный плагин «Quality of Life» включён", qol?.builtin && qol.enabled, qol);
      const folder = await pluginInfo(FOLDER);
      await check(
        "плагин-папка виден и ждёт разрешения",
        folder?.folder && !folder.enabled && !folder.granted && folder.native && folder.network.join() === "example.com",
        folder,
      );
      const refused = await invoke("extensions_set_plugin", { file: FOLDER, enabled: true }).then(
        () => null,
        (error) => error,
      );
      await check("без разрешения плагин-папка не включается", refused?.kind === "permissions", refused);
      const allowed = await invoke("extensions_set_plugin", { file: FOLDER, enabled: true, grant: true });
      const enabled = allowed.plugins.find((plugin) => plugin.file === FOLDER);
      await check("с разрешением включён", enabled?.enabled && enabled.granted, enabled);

      await navigator.serviceWorker.register("/app/sw.js", { scope: "/app/" });
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise((resolve) =>
          navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true }),
        );
      }
      await check("service worker зарегистрирован", Boolean(navigator.serviceWorker.controller));
      return next();
    }

    if (step === 1) {
      await check("страница под service worker", Boolean(navigator.serviceWorker.controller));

      const page = await fetched(emoji("twemoji", "1f923"));
      await check("под service worker: запрос страницы отдал клиент", page.source === "builtin", page);

      const img = document.createElement("img");
      img.src = emoji("twemoji", "1f60d");
      document.body.append(img);
      const image = await imageSource(img);
      await check("под service worker: картинку отдал клиент", image.source === "builtin", image);

      const worker = await workerFetch(emoji("twemoji", "1f618"));
      await check("запрос самого service worker отдал клиент", worker.source === "builtin", worker);

      const heart = await fetched(emoji("twemoji", "2764-fe0f"));
      await check("форма с fe0f (❤️) из встроенного набора", heart.source === "builtin" && heart.png, heart);

      await localforage.setItem("settings", {
        "appearance:unicode_emoji": "fluent-3d",
        "appearance:compact_mode": true,
      });
      localStorage.removeItem("arachnid:defaults:keyvaluepairs");
      return next();
    }

    if (step === 2) {
      // плагин-папка запущен после загрузки страницы
      const report = await waitFor(() => window.__e2eFolderPlugin?.ready && window.__e2eFolderPlugin, 15000, 50);
      await check("плагин-папка запущен", Boolean(report) && !report.error, report?.error ?? report);
      if (report) {
        await check(
          "plugin: id, версия API и манифест",
          report.id === FOLDER && report.apiVersion === 2 && report.name === "E2E Folder",
          report,
        );
        await check(
          "plugin.settings: значения по типам",
          report.settings.flag === true && report.settings.size === 4 && report.settings.mode === "one",
          report.settings,
        );
        await check("plugin.network: подтверждённые адреса", report.network.join() === "example.com", report.network);
        const i18n = window.__arachnidI18n;
        const russian = i18n?.pick(["ru"], report.language) === "ru";
        await check(
          "plugin.t: строка [strings] на языке интерфейса, неизвестный ключ — как есть",
          report.language === i18n?.language() &&
            report.hello === (russian ? "Привет, e2e!" : "Hello, e2e!") &&
            report.unknown === "unknown",
          { language: report.language, hello: report.hello, unknown: report.unknown },
        );
        const folderInfo = await pluginInfo(FOLDER);
        const icon = folderInfo?.icon
          ? await fetch(folderInfo.icon, { cache: "no-store" }).then(
              (response) => ({ status: response.status, type: response.headers.get("content-type") }),
              (error) => ({ error: String(error) }),
            )
          : null;
        await check(
          "значок и переводы плагина-папки из его файлов",
          folderInfo?.icon?.endsWith(`/plugins/${FOLDER}/icon.svg`) &&
            icon?.status === 200 &&
            icon.type === "image/svg+xml" &&
            folderInfo.locales?.ru?.settings?.flag?.label === "Флажок (перевод)" &&
            folderInfo.settings.find((setting) => setting.name === "flag")?.hint === "Пояснение флажка.",
          { icon: folderInfo?.icon, response: icon, locales: folderInfo?.locales },
        );
        const tray = i18n?.messages("tray");
        await check(
          "переводы клиента: словарь языка интерфейса",
          typeof tray?.show === "string" && tray.show.length > 0 && typeof i18n.text("settings").pluginSettings === "function",
          { locale: i18n?.locale(), tray },
        );

        // язык сменили на странице «Язык» for-web: подписи клиента меняются,
        // как только for-web запишет язык в хранилище, без других событий
        const auth = localStorage.getItem("auth");
        localStorage.setItem("auth", JSON.stringify({ session: { token: "e2e-language", userId: "E2ELANGUAGE" } }));
        const userStore = localforage.createInstance({ name: "localforage", storeName: "@E2ELANGUAGE" });
        const before = i18n.language();
        const wanted = before.startsWith("de") ? "fr" : "de";
        const seen = [];
        const unsubscribe = i18n.onChange((language) => seen.push(language));
        const showLabel = () => i18n.messages("tray").show;
        await userStore.setItem("locale", { lang: wanted, options: {} });
        const switched = await waitFor(() => i18n.language() === wanted, 1000, 20);
        await check(
          "смена языка for-web: подписи клиента сразу после записи в хранилище",
          switched && seen.includes(wanted) && showLabel() === (wanted === "de" ? "App anzeigen" : "Afficher l’application"),
          { before, wanted, now: i18n.language(), seen, label: showLabel() },
        );
        unsubscribe();
        await userStore.dropInstance();
        if (auth === null) localStorage.removeItem("auth");
        else localStorage.setItem("auth", auth);
        await i18n.refresh();
        await check(
          "plugin.storage: записано и прочитано",
          report.stored?.text === "привет",
          report.stored,
        );
        await check(
          "plugin.native: echo модуля WebAssembly",
          report.native && report.echo?.text === "ok" && report.echo.list?.join() === "1,2",
          report.echo,
        );
        await check("модуль читает то же хранилище", report.greeting?.text === "привет", report.greeting);
        await check(
          "plugin.fetch: чужой адрес отклонён",
          report.denied?.kind === "network" && /permissions/.test(report.denied.message),
          report.denied,
        );

        const asset = await fetch(report.asset, { cache: "no-store" }).then(
          async (response) => ({
            status: response.status,
            type: response.headers.get("content-type"),
            size: (await response.arrayBuffer()).byteLength,
          }),
          (error) => ({ error: String(error) }),
        );
        await check("файл папки плагина доступен странице", asset.status === 200 && asset.type === "image/png", {
          url: report.asset,
          ...asset,
        });
        const outside = await fetch(report.asset.replace("img/dot.png", "..%2F..%2Fconfig.toml")).then(
          (response) => response.status,
          (error) => String(error),
        );
        await check("файлы вне папки плагина недоступны", outside === 404, outside);

        const style = () => document.querySelector(`style[data-arachnid-style="plugin:${FOLDER}"]`)?.textContent ?? "";
        await check(
          "стили плагина: переменные настроек и url() от папки",
          style().includes("--size: 4px;") && style().includes(`url("${report.asset}")`),
          style(),
        );
        const probe = document.createElement("div");
        probe.id = "e2e-folder-probe";
        document.body.append(probe);
        const image = await waitFor(() => {
          const value = getComputedStyle(probe).backgroundImage;
          return value.includes("dot.png") ? value : null;
        }, 3000);
        await check("стили плагина действуют на странице", probe.getBoundingClientRect().width === 4 && image, {
          width: probe.getBoundingClientRect().width,
          image,
        });

        await invoke("extensions_set_plugin_value", { file: FOLDER, name: "size", value: "7" });
        const changed = await waitFor(() => report.changes.at(-1)?.size === 7, 5000, 50);
        await check("plugin.onSettingsChange: новое значение", changed, report.changes);
        await waitFor(() => style().includes("--size: 7px;"), 5000, 50);
        await check("стили плагина: новое значение настройки", probe.getBoundingClientRect().width === 7, style());
        probe.remove();
        await invoke("extensions_reset_plugin", { file: FOLDER });
      }

      const current = await settings();
      await check(
        "прежние настройки с fluent-3d получили Twemoji",
        current?.["appearance:unicode_emoji"] === "twemoji",
        current,
      );
      await check("остальные настройки не тронуты", current?.["appearance:compact_mode"] === true, current);
      await localforage.setItem("settings", { ...current, "appearance:unicode_emoji": "fluent-3d" });
      return next();
    }

    if (step === 3) {
      const chosen = await settings();
      await check(
        "выбранный вручную набор остаётся",
        chosen?.["appearance:unicode_emoji"] === "fluent-3d",
        chosen,
      );

      // Реакции: разметка и стили Reactions.tsx for-web. Стили for-web — в
      // слое, как у Panda, строка 1.5 — как сброс стилей Panda, текст 14 px.
      // стиль встроенного плагина появляется, когда клиент его выполнит
      await waitFor(() => document.getElementById("arachnid-emoji-style"), 5000, 50);
      const reactions = reactionsMock();
      document.body.append(reactions.base);
      const box = (element) => element.getBoundingClientRect();
      const emojiBox = box(reactions.emoji);
      const pillBox = box(reactions.pill);
      const reactionShape = {
        emoji: emojiBox.height,
        pill: pillBox.height,
        offset: emojiBox.top + emojiBox.height / 2 - (pillBox.top + pillBox.height / 2),
      };
      await check("реакции: эмодзи 1.4em (19.6 px)", Math.abs(emojiBox.width - 19.6) < 0.5, reactionShape);
      await check("реакции: эмодзи по центру плашки", Math.abs(reactionShape.offset) < 0.5, reactionShape);
      await check("реакции: высота плашки как у Stoat (37 px)", Math.abs(pillBox.height - 37) < 0.5, reactionShape);
      const other = box(reactions.other).width;
      await check("реакции: другие картинки эмодзи не тронуты", Math.abs(other - 16.8) < 0.5, other);
      reactions.base.remove();

      // значки ролей: заголовок группы в списке участников и рядом с ником
      const icons = roleIconsMock();
      document.body.append(icons.base);
      const iconImages = Array.from(icons.base.querySelectorAll("img"));
      await waitFor(() => iconImages.every((img) => img.complete) && icons.parts.messageSvg.hasAttribute("data-arachnid-role-icon"), 5000, 50);
      const look = (element) => {
        const style = getComputedStyle(element);
        return `${style.objectFit} ${style.borderTopLeftRadius}`;
      };
      const styled = ["memberIcon", "lonelyIcon", "messageIcon", "messageShape", "linkIcon", "linkShape", "serverIcon", "serverShape"];
      const iconLooks = Object.fromEntries(styled.map((name) => [name, look(icons.parts[name])]));
      await check(
        "значок роли в заголовке группы — целиком, без скругления",
        iconLooks.memberIcon === "contain 0px",
        iconLooks,
      );
      await check(
        "значок роли у ника — целиком, без скругления",
        iconLooks.messageIcon.startsWith("contain") && iconLooks.messageShape.endsWith(" 0px"),
        iconLooks,
      );
      await check(
        "значки серверов и другие картинки не тронуты",
        iconLooks.lonelyIcon === "cover 8px" &&
          iconLooks.linkIcon.startsWith("cover") &&
          iconLooks.linkShape.endsWith(" 12px") &&
          iconLooks.serverIcon.startsWith("cover") &&
          iconLooks.serverShape.endsWith(" 12px"),
        iconLooks,
      );
      // картинка 40×32: во всю высоту 16 px — значит, 20 px в ширину
      const size = (element) => {
        const rect = element.getBoundingClientRect();
        return `${Math.round(rect.width * 10) / 10}x${Math.round(rect.height * 10) / 10}`;
      };
      const iconSizes = {
        member: size(icons.parts.memberIcon),
        message: size(icons.parts.messageSvg),
        viewBox: icons.parts.messageSvg.getAttribute("viewBox"),
        object: icons.parts.messageSvg.querySelector("foreignObject").getAttribute("width"),
        lonely: size(icons.parts.lonelyIcon),
        link: size(icons.parts.linkSvg),
        server: size(icons.parts.serverSvg),
      };
      await check("значок роли в заголовке группы — во всю высоту, ширина по картинке", iconSizes.member === "20x16", iconSizes);
      await check(
        "значок роли у ника — во всю высоту, ширина по картинке",
        iconSizes.message === "20x16" && iconSizes.viewBox === "0 0 40 32" && iconSizes.object === "40",
        iconSizes,
      );
      await check(
        "значки серверов и другие картинки — прежнего размера",
        iconSizes.lonely === "16x16" && iconSizes.link === "16x16" && iconSizes.server === "42x42",
        iconSizes,
      );
      // заголовок группы — в своей строке (42 px), зазор 6 px до карточки
      const rect = (name) => icons.parts[name].getBoundingClientRect();
      const title = rect("memberTitle");
      const roleIcon = rect("memberIcon");
      const online = rect("onlineTitle");
      const middle = (name, of) => {
        const box = rect(name);
        return Math.round((box.top + box.height / 2 - of.top) * 10) / 10;
      };
      const group = {
        title: Math.round(title.height * 10) / 10,
        online: Math.round(online.height * 10) / 10,
        iconTop: Math.round((roleIcon.top - title.top) * 10) / 10,
        gap: Math.round((rect("card").top - roleIcon.bottom) * 10) / 10,
        nameMiddle: middle("memberName", title),
        onlineMiddle: middle("onlineName", online),
      };
      await check(
        "заголовок группы участников — в строке списка, значок не под карточкой",
        group.title === 42 && group.online === 42 && group.iconTop >= 0 && group.gap === 6,
        group,
      );
      await check("заголовки групп со значком и без — название на одной высоте", group.nameMiddle === group.onlineMiddle, group);
      icons.base.remove();

      // окно выбора эмодзи
      const picker = emojiPicker();
      const originalRowPosition = picker.row.style.getPropertyValue("position");
      const originalRailMarginBlockEnd = picker.rail.style.getPropertyValue("margin-block-end");
      const originalRailMarginBlockEndComputed = Number.parseFloat(getComputedStyle(picker.rail).marginBlockEnd) || 0;
      document.getElementById("floating").append(picker.base);
      const railButtons = () => picker.rail.querySelectorAll('[data-arachnid-emoji-rail="categories"] .arachnid-emoji-rail-button:not([hidden])');
      const enhanced = await waitFor(() => railButtons().length === 8, 5000, 50);
      await check("окно эмодзи: разделы стандартных эмодзи добавлены в рейку", enhanced, railButtons().length);

      const dockSlot = picker.base.querySelector(".arachnid-emoji-dock-slot");
      const previewSlot = picker.base.querySelector(".arachnid-emoji-preview-slot");
      const dockSurface = dockSlot?.querySelector(".arachnid-emoji-dock");
      const previewSurface = previewSlot?.querySelector(".arachnid-emoji-preview-surface");
      const standardButton = dockSurface?.querySelector(".arachnid-emoji-rail-button");
      const dockSpaceHeight = () => Math.max(
        0,
        (Number.parseFloat(getComputedStyle(picker.rail).marginBlockEnd) || 0) - originalRailMarginBlockEndComputed,
      );
      const previewSlotHeight = () => previewSlot && !previewSlot.hidden
        ? previewSlot.getBoundingClientRect().height
        : 0;
      const categoryBlock = picker.rail.querySelector('[data-arachnid-emoji-rail="categories"]');
      const buttonShown = await waitFor(
        () => standardButton && dockSurface && dockSlot && !dockSlot.hidden && !dockSurface.hidden,
        3000,
        25,
      );
      await Promise.all(standardButton?.getAnimations().map((animation) => animation.finished) ?? []);
      const railBox = picker.rail.getBoundingClientRect();
      const rowBox = picker.row.getBoundingClientRect();
      const columnBox = picker.column.getBoundingClientRect();
      const buttonBox = standardButton?.getBoundingClientRect();
      const dockContainerBox = dockSurface?.getBoundingClientRect();
      const dockSlotBox = dockSlot?.getBoundingClientRect();
      const previewSlotBox = previewSlot?.getBoundingClientRect();
      const previewSurfaceBox = previewSurface?.getBoundingClientRect();
      const transparentBackground = "rgba(0, 0, 0, 0)";
      const surfaceIsClear = (element) => {
        if (!element) return false;
        const style = getComputedStyle(element);
        return style.pointerEvents === "none" &&
          style.backgroundColor === transparentBackground &&
          style.backgroundImage === "none" &&
          style.boxShadow === "none" &&
          style.borderTopStyle === "none" &&
          style.borderRightStyle === "none" &&
          style.borderBottomStyle === "none" &&
          style.borderLeftStyle === "none";
      };
      const dockSurfaceStyle = dockSurface && getComputedStyle(dockSurface);
      const previewSurfaceStyle = previewSurface && getComputedStyle(previewSurface);
      const rootFontSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const gapXsValue = Number.parseFloat(getComputedStyle(picker.preview).getPropertyValue("--gap-xs"));
      const expectedPreviewGap = Number.isFinite(gapXsValue) ? gapXsValue : 4;
      const expectedLayerGap = 0;
      const expectedPreviewHeight = 24 + rootFontSize * 0.9 + 1 + expectedPreviewGap * 2;
      const expectedPreviewNudge = expectedPreviewGap / 2;
      const standardIcon = standardButton?.firstElementChild;
      const standardIconBox = standardIcon?.getBoundingClientRect();
      const dockHit = buttonBox
        ? document.elementFromPoint(buttonBox.left + buttonBox.width / 2, buttonBox.top + buttonBox.height / 2)
        : null;
      const docked = {
        visible: Boolean(buttonShown && standardButton && dockSlot && !dockSlot.hidden && !dockSurface.hidden),
        separateLayers: Boolean(
          dockSlot &&
          previewSlot &&
          dockSlot.parentElement === picker.row &&
          previewSlot.parentElement === picker.column &&
          dockSlot.parentElement !== previewSlot.parentElement &&
          getComputedStyle(picker.row).position !== "static" &&
          getComputedStyle(dockSlot).position === "absolute" &&
          getComputedStyle(previewSlot).position === "static" &&
          !picker.base.querySelector(".arachnid-emoji-footer") &&
          standardButton?.parentElement === dockSurface &&
          dockSurface?.parentElement === dockSlot &&
          previewSurface?.parentElement === previewSlot &&
          previewSurface.contains(picker.preview),
        ),
        previewInitiallyHidden: Boolean(
          previewSlot?.hidden &&
          previewSurface?.hidden &&
          previewSurfaceStyle?.display === "none" &&
          previewSurfaceBox?.width === 0 &&
          previewSurfaceBox?.height === 0 &&
          previewSlotBox?.width === 0 &&
          previewSlotBox?.height === 0 &&
          Math.abs(dockSpaceHeight() - expectedPreviewHeight) <= 1,
        ),
        dockSurfaceVisible: Boolean(
          dockSlot &&
          !dockSlot.hidden &&
          dockSurfaceStyle &&
          dockSurface &&
          !dockSurface.hidden &&
          dockSurfaceStyle.display !== "none" &&
          dockSurfaceStyle.backgroundColor !== transparentBackground &&
          dockSurfaceStyle.boxShadow === "none" &&
          dockSurfaceStyle.borderStyle === "none",
        ),
        dockSlotClear: surfaceIsClear(dockSlot),
        previewSlotClear: surfaceIsClear(previewSlot),
        separateLayersClear: surfaceIsClear(dockSlot) && surfaceIsClear(previewSlot),
        hitTest: Boolean(dockHit && standardButton?.contains(dockHit)),
        bottom: dockSlotBox && buttonBox ? Math.round(dockSlotBox.bottom - buttonBox.bottom) : null,
        dockLeftOffset: dockSlotBox && rowBox ? dockSlotBox.left - rowBox.left : null,
        previewLeftOffset: previewSlotBox && columnBox ? previewSlotBox.left - columnBox.left : null,
        previewWidth: previewSlotBox && Math.round(previewSlotBox.width * 10) / 10,
        columnWidth: Math.round(columnBox.width * 10) / 10,
        height: buttonBox && Math.round(buttonBox.height * 10) / 10,
        containerHeight: dockContainerBox && Math.round(dockContainerBox.height * 10) / 10,
        dockSlotHeight: dockSlotBox && Math.round(dockSlotBox.height * 10) / 10,
        hiddenPreviewBox: previewSurfaceBox && { width: previewSurfaceBox.width, height: previewSurfaceBox.height },
        dockReservedHeight: Math.round(dockSpaceHeight() * 10) / 10,
        iconCenterDelta: buttonBox && standardIconBox
          ? standardIconBox.top + standardIconBox.height / 2 - (buttonBox.top + buttonBox.height / 2)
          : null,
        width: buttonBox && Math.round(buttonBox.width),
        icon: standardIcon && {
          glyph: standardIcon.textContent.trim(),
          size: getComputedStyle(standardIcon).fontSize,
          variation: getComputedStyle(standardIcon).fontVariationSettings,
          marker: standardIcon.getAttribute("data-arachnid-emoji-section-icon"),
        },
      };
      const emptyPreviewCell = Array.from(picker.gridList.querySelectorAll("img.emoji"))
        .find((image) => image.alt === "😀")?.parentElement;
      picker.setNativePreviewUpdatesEnabled(false);
      emptyPreviewCell?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      const emptyNativePreviewHidden = await waitFor(() => {
        const slot = previewSlot?.getBoundingClientRect();
        const surface = previewSurface?.getBoundingClientRect();
        return Boolean(
          previewSlot?.hidden &&
          previewSurface?.hidden &&
          slot?.width === 0 &&
          slot?.height === 0 &&
          surface?.width === 0 &&
          surface?.height === 0 &&
          Math.abs(dockSpaceHeight() - expectedPreviewHeight) <= 1,
        );
      }, 1000, 25);
      picker.setNativePreviewUpdatesEnabled(true);
      emptyPreviewCell?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      const nativePreviewShownWithData = await waitFor(() => {
        const name = Array.from(picker.preview.querySelectorAll("span")).find(
          (element) => element.childElementCount === 0 && /^:[^:\s]+:$/.test(element.textContent.trim()),
        );
        const slot = previewSlot?.getBoundingClientRect();
        const surface = previewSurface?.getBoundingClientRect();
        return name?.textContent.trim() === ":smile:" &&
          !previewSlot.hidden &&
          !previewSurface.hidden &&
          getComputedStyle(previewSurface).display !== "none" &&
          slot?.height > 0 &&
          Math.abs(surface?.height - slot.height) <= 1
          ? name
          : null;
      }, 3000, 25);
      const equalDockPreviewHeights = await waitFor(() => {
        if (
          !nativePreviewShownWithData ||
          dockSlot.hidden ||
          dockSurface.hidden ||
          previewSlot.hidden ||
          previewSurface.hidden
        ) return null;
        const heights = {
          dockSlot: dockSlot.getBoundingClientRect().height,
          dockSurface: dockSurface.getBoundingClientRect().height,
          button: standardButton.getBoundingClientRect().height,
          previewSlot: previewSlot.getBoundingClientRect().height,
          previewSurface: previewSurface.getBoundingClientRect().height,
          preview: picker.preview.getBoundingClientRect().height,
        };
        const values = Object.values(heights);
        const delta = Math.max(...values) - Math.min(...values);
        return values.every(Number.isFinite) && delta <= 1 ? { ...heights, delta } : null;
      }, 1000, 25);
      // The dock is intentionally still visible. The name preview must clear
      // independently when the pointer leaves the emoji for a non-emoji child
      // of the picker, including when an out event is retargeted or missed.
      const nameHiddenWithDockVisible = () =>
        previewSlot?.hidden &&
        previewSurface?.hidden &&
        picker.preview.hasAttribute("data-arachnid-emoji-hidden") &&
        !dockSlot.hidden &&
        !dockSurface.hidden &&
        Math.abs(dockSpaceHeight() - expectedPreviewHeight) <= 1;
      const hoveredCellBox = emptyPreviewCell?.getBoundingClientRect();
      const previousGridScroll = picker.grid.scrollTop;
      emptyPreviewCell?.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          clientX: (hoveredCellBox?.left ?? 0) + (hoveredCellBox?.width ?? 0) / 2,
          clientY: (hoveredCellBox?.top ?? 0) + (hoveredCellBox?.height ?? 0) / 2,
        }),
      );
      picker.grid.scrollTop = previousGridScroll + 40;
      const previewCurrentAtPointerAfterScroll = await waitFor(() => {
        const target = document.elementFromPoint(
          (hoveredCellBox?.left ?? 0) + (hoveredCellBox?.width ?? 0) / 2,
          (hoveredCellBox?.top ?? 0) + (hoveredCellBox?.height ?? 0) / 2,
        );
        const image = target instanceof Element ? target.closest("img.emoji") : null;
        const hidden = nameHiddenWithDockVisible();
        const previewImage = picker.preview.querySelector("img");
        const current = Boolean(
          image &&
          picker.grid.contains(image) &&
          !previewSlot.hidden &&
          !previewSurface.hidden &&
          previewImage?.alt === image.alt,
        );
        return hidden || current ? { hidden, current } : null;
      }, 1000, 25);
      picker.grid.scrollTop = previousGridScroll;
      await frame();
      emptyPreviewCell?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      const previewRestoredAfterScroll = await waitFor(
        () => !previewSlot.hidden && !previewSurface.hidden && !picker.preview.hasAttribute("data-arachnid-emoji-hidden"),
        1000,
        25,
      );
      emptyPreviewCell?.dispatchEvent(
        new PointerEvent("pointerout", { bubbles: true, relatedTarget: picker.input }),
      );
      const previewHiddenAfterLeave = await waitFor(nameHiddenWithDockVisible, 1000, 25);
      emptyPreviewCell?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      const previewRestoredForPointerMoveTest = await waitFor(
        () => !previewSlot.hidden && !previewSurface.hidden && !picker.preview.hasAttribute("data-arachnid-emoji-hidden"),
        1000,
        25,
      );
      const inputBox = picker.input.getBoundingClientRect();
      picker.input.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          clientX: inputBox.left + inputBox.width / 2,
          clientY: inputBox.top + inputBox.height / 2,
        }),
      );
      const previewHiddenAfterPointerMove = await waitFor(nameHiddenWithDockVisible, 1000, 25);
      emptyPreviewCell?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      const previewRestoredForPickerLeaveTest = await waitFor(
        () => !previewSlot.hidden && !previewSurface.hidden && !picker.preview.hasAttribute("data-arachnid-emoji-hidden"),
        1000,
        25,
      );
      picker.base.dispatchEvent(new PointerEvent("pointerleave"));
      const previewHiddenOnPickerLeave = await waitFor(nameHiddenWithDockVisible, 1000, 25);
      await check(
        "окно эмодзи: название скрывается отдельно от кнопки, когда указатель не над эмодзи",
        emptyNativePreviewHidden &&
          Boolean(nativePreviewShownWithData) &&
          Boolean(equalDockPreviewHeights) &&
          previewHiddenAfterLeave &&
          Boolean(previewCurrentAtPointerAfterScroll) &&
          previewRestoredAfterScroll &&
          previewRestoredForPointerMoveTest &&
          previewHiddenAfterPointerMove &&
          previewRestoredForPickerLeaveTest &&
          previewHiddenOnPickerLeave,
        {
          emptyNativePreviewHidden,
          nativePreviewShownWithData: Boolean(nativePreviewShownWithData),
          equalDockPreviewHeights,
          previewHiddenAfterLeave,
          previewCurrentAtPointerAfterScroll,
          previewRestoredAfterScroll,
          previewRestoredForPointerMoveTest,
          previewHiddenAfterPointerMove,
          previewRestoredForPickerLeaveTest,
          previewHiddenOnPickerLeave,
          dockRemainsVisible: !dockSlot.hidden && !dockSurface.hidden,
          dockReservedHeight: dockSpaceHeight(),
          expectedPreviewHeight,
        },
      );

      const initialRailScroll = picker.rail.scrollTop;
      const boundaryOffset = categoryBlock.getBoundingClientRect().top - picker.rail.getBoundingClientRect().bottom;
      picker.rail.scrollTop = Math.max(0, initialRailScroll + boundaryOffset);
      const boundary = await waitFor(() => {
        const rail = picker.rail.getBoundingClientRect();
        const categories = categoryBlock.getBoundingClientRect();
        return Math.abs(categories.top - rail.bottom) <= 0.75
          ? { railBottom: rail.bottom, categoriesTop: categories.top, dockHidden: dockSlot.hidden }
          : null;
      }, 3000, 25);
      const edgeDockAvailable = Boolean(
        boundary && await waitFor(() => !dockSlot.hidden && !dockSurface.hidden, 1000, 25),
      );
      picker.rail.scrollTop = initialRailScroll;
      await waitFor(() => !dockSlot.hidden && !dockSurface.hidden, 3000, 25);
      standardButton?.click();
      const jumped = await waitFor(() => dockSlot?.hidden && dockSurface?.hidden, 3000, 25);
      const dockSurfaceHidden = await waitFor(() => {
        const surfaceBox = dockSurface?.getBoundingClientRect();
        const slotBox = dockSlot?.getBoundingClientRect();
        const previewSlotBox = previewSlot?.getBoundingClientRect();
        return Boolean(
          dockSlot?.hidden &&
          getComputedStyle(dockSlot).display === "none" &&
          dockSurface?.hidden &&
          getComputedStyle(dockSurface).display === "none" &&
          previewSlot?.hidden &&
          surfaceBox?.width === 0 &&
          surfaceBox?.height === 0 &&
          slotBox?.width === 0 &&
          slotBox?.height === 0 &&
          previewSlotBox?.width === 0 &&
          previewSlotBox?.height === 0 &&
          dockSpaceHeight() <= 1 &&
          picker.rail.style.getPropertyValue("margin-block-end") === originalRailMarginBlockEnd &&
          surfaceIsClear(dockSlot) &&
          surfaceIsClear(previewSlot),
        );
      }, 1000, 25);

      // The preview is a flow child of the emoji column, independent of the
      // dock attached to the server rail. Its column position never shifts.
      const dockHiddenPreviewCell = await waitFor(
        () => picker.grid.querySelector(".arachnid-emoji-standard .arachnid-emoji-cell:not([hidden])"),
        3000,
        25,
      );
      const dockHiddenPreviewExpectedName = dockHiddenPreviewCell?.title;
      dockHiddenPreviewCell?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      const dockHiddenPreviewShown = await waitFor(() => {
        const activePreview = previewSurface?.querySelector(".arachnid-emoji-preview");
        const activeName = activePreview?.querySelector(":scope > span");
        const slotBox = previewSlot?.getBoundingClientRect();
        const surfaceBox = previewSurface?.getBoundingClientRect();
        const columnBox = picker.column.getBoundingClientRect();
        const gridBox = picker.grid.getBoundingClientRect();
        const dockSlotBox = dockSlot?.getBoundingClientRect();
        const nameBox = activeName?.getBoundingClientRect();
        const slotLeftOffset = slotBox ? slotBox.left - columnBox.left : null;
        const expectedRightWidth = columnBox.width - expectedLayerGap;
        return Boolean(
          dockSlot?.hidden &&
          dockSurface?.hidden &&
          !previewSlot?.hidden &&
          !previewSurface?.hidden &&
          activeName?.textContent.trim() === dockHiddenPreviewExpectedName &&
          activePreview?.querySelector("img")?.alt === dockHiddenPreviewCell?.querySelector("img")?.alt &&
          columnBox.width > 200 &&
          slotBox?.width > 200 &&
          Math.abs(slotLeftOffset - expectedLayerGap) <= 1 &&
          Math.abs(slotBox.width - expectedRightWidth) <= 1 &&
          Math.abs(slotBox.bottom - columnBox.bottom) <= 1 &&
          Math.abs(gridBox.bottom - slotBox.top) <= 1 &&
          Math.abs(surfaceBox?.left - slotBox.left) <= 1 &&
          Math.abs(surfaceBox?.width - expectedRightWidth) <= 1 &&
          dockSpaceHeight() <= 1 &&
          nameBox?.width > 20 &&
          dockSlotBox?.width === 0 &&
          dockSlotBox?.height === 0,
        )
          ? {
              name: activeName.textContent.trim(),
              nameWidth: nameBox.width,
              slotLeftOffset,
              slotWidth: slotBox.width,
              surfaceWidth: surfaceBox.width,
              expectedRightWidth,
              columnWidth: columnBox.width,
              gridBottom: gridBox.bottom,
              previewTop: slotBox.top,
              dockSpaceHeight: dockSpaceHeight(),
            }
          : null;
      }, 1500, 25);
      dockHiddenPreviewCell?.dispatchEvent(
        new PointerEvent("pointerout", { bubbles: true, relatedTarget: picker.base }),
      );
      const hiddenPreviewReleasesSpace = await waitFor(() => {
        const previewBox = previewSlot?.getBoundingClientRect();
        const columnBox = picker.column.getBoundingClientRect();
        const gridBox = picker.grid.getBoundingClientRect();
        return dockSlot?.hidden &&
          previewSlot?.hidden &&
          previewSurface?.hidden &&
          previewBox?.width === 0 &&
          previewBox?.height === 0 &&
          previewSlotHeight() === 0 &&
          dockSpaceHeight() === 0 &&
          picker.rail.style.getPropertyValue("margin-block-end") === originalRailMarginBlockEnd &&
          Math.abs(gridBox.bottom - columnBox.bottom) <= 1;
      }, 1000, 25);
      await check(
        "окно эмодзи: кнопка и preview независимы; preview остаётся в правой колонке и освобождает место при скрытии",
        dockSurfaceHidden && Boolean(dockHiddenPreviewShown) && hiddenPreviewReleasesSpace,
        {
          separateLayers: docked.separateLayers,
          dockSurfaceHidden,
          dockHiddenPreviewShown,
          hiddenPreviewReleasesSpace,
          expectedName: dockHiddenPreviewExpectedName,
        },
      );
      const categoriesTop = categoryBlock && Math.round(categoryBlock.getBoundingClientRect().top - railBox.top);
      picker.rail.scrollTop = 0;
      const returned = await waitFor(() => standardButton && !dockSlot.hidden && !dockSurface.hidden, 3000, 25);
      const dockSurfaceRestored = await waitFor(() => {
        if (dockSlot.hidden || dockSurface.hidden) return false;
        const style = getComputedStyle(dockSurface);
        return style.display !== "none" && style.backgroundColor !== transparentBackground &&
          style.boxShadow === "none" && style.borderStyle === "none";
      }, 1000, 25);
      await check(
        "окно эмодзи: кнопка стандартных внизу, переводит к разделам и возвращается при прокрутке вверх",
        docked.visible &&
          docked.separateLayers &&
          docked.previewInitiallyHidden &&
          docked.dockSurfaceVisible &&
          docked.dockSlotClear &&
          docked.previewSlotClear &&
          docked.separateLayersClear &&
          docked.hitTest &&
          edgeDockAvailable &&
          docked.bottom === 0 &&
          Math.abs(docked.dockLeftOffset) <= 1 &&
          Math.abs(docked.height - docked.containerHeight) <= 1 &&
          Math.abs(docked.height - docked.dockSlotHeight) <= 1 &&
          Math.abs(docked.dockReservedHeight - expectedPreviewHeight) <= 1 &&
          Math.abs(docked.height - expectedPreviewHeight) <= 1 &&
          Math.abs(docked.iconCenterDelta - expectedPreviewNudge) <= 1 &&
          docked.width === 40 &&
          dockSurfaceHidden &&
          dockSurfaceRestored &&
          docked.icon?.glyph === "mood" &&
          docked.icon.marker === "standard" &&
          jumped &&
          categoriesTop >= 0 &&
          categoriesTop < railBox.height &&
          returned,
        {
          ...docked,
          edgeDockAvailable,
          boundary,
          expectedPreviewHeight,
          expectedPreviewNudge,
          jumped,
          dockSurfaceHidden,
          categoriesTop,
          returned,
          dockSurfaceRestored,
        },
      );

      const nativeSection = (id) => picker.railList.querySelector(`[data-e2e-section="${id}"]`);
      const nativeDefault = nativeSection("default");
      const hiddenDefault = await waitFor(
        () => nativeDefault?.hasAttribute("data-arachnid-emoji-default") && getComputedStyle(nativeDefault).display === "none",
        3000,
        25,
      );
      await check(
        "окно эмодзи: штатный Default скрыт без дубликата созданных разделов",
        hiddenDefault &&
          Boolean(standardButton) &&
          picker.rail.querySelectorAll('[data-arachnid-emoji-rail="categories"] .arachnid-emoji-rail-button').length === 8 &&
          picker.base.querySelectorAll(".arachnid-emoji-dock > .arachnid-emoji-rail-button").length === 1,
        { hiddenDefault, buttons: railButtons().length, defaultDisplay: nativeDefault && getComputedStyle(nativeDefault).display },
      );
      const nativeRailHeight = Number.parseFloat(picker.railList.style.height);
      const nativeDefaultTop = Number.parseFloat(nativeDefault?.style.top ?? "NaN");
      const nativeRailGap = Math.round(categoryBlock.getBoundingClientRect().top - picker.railList.getBoundingClientRect().bottom);
      const defaultSlot = {
        icon: docked.icon,
        defaultAtEnd: nativeDefaultTop + 40 === nativeRailHeight,
        marginBottom: getComputedStyle(picker.railList).marginBottom,
        categoryOffset: nativeRailGap,
      };
      await check(
        "окно эмодзи: штатный mood остаётся fallback без темы, пустое место скрытого Default убрано",
        docked.icon?.glyph === "mood" &&
          docked.icon.marker === "standard" &&
          defaultSlot.defaultAtEnd &&
          defaultSlot.marginBottom === "-40px" &&
          defaultSlot.categoryOffset <= -32,
        defaultSlot,
      );
      picker.grid.scrollTop = 0;
      await frame();

      // Поиск окна (по подсказке поля) не должен идти при каждой перерисовке
      // списка: так клиент раньше обходил весь документ на каждый кадр
      // прокрутки.
      let searches = 0;
      const counted = (original) =>
        function (selector) {
          if (String(selector).includes("mdui-text-field")) searches++;
          return original.call(this, selector);
        };
      const documentQuery = Document.prototype.querySelectorAll;
      const elementQuery = Element.prototype.querySelectorAll;
      Document.prototype.querySelectorAll = counted(documentQuery);
      Element.prototype.querySelectorAll = counted(elementQuery);
      const started = performance.now();
      for (let i = 0; i < 120; i++) {
        picker.grid.scrollTop = i * 60;
        picker.render();
        await frame();
      }
      const elapsed = performance.now() - started;
      Document.prototype.querySelectorAll = documentQuery;
      Element.prototype.querySelectorAll = elementQuery;
      await check("окно эмодзи: прокрутка без поиска окна по документу", searches === 0, {
        searches,
        frame: +(elapsed / 120).toFixed(1),
      });
      await check("окно эмодзи: дополнено один раз", railButtons().length === 8, railButtons().length);

      // Стандартные эмодзи — свой список с заголовками разделов: в нём
      // отрисованы только видимые строки (300 px — 8 строк) и по 4 строки
      // запаса, сколько ни листать.
      const standard = picker.grid.querySelector("[data-arachnid-emoji-standard]");
      const headings = () => Array.from(standard?.querySelectorAll('[role="heading"]') ?? [], (title) => title.textContent);
      const rendered = { rows: standard?.children.length, images: standard?.querySelectorAll("img").length };
      await check(
        "окно эмодзи: отрисованы только видимые строки",
        rendered.rows > 0 && rendered.rows <= 8 + 1 + 4 * 2 && rendered.images <= rendered.rows * 9,
        rendered,
      );
      const top = (element) => element.getBoundingClientRect().top - picker.grid.getBoundingClientRect().top;
      picker.grid.scrollTop = 0;
      picker.render();
      await frame();
      await frame();
      const firstTitle = standard?.querySelector('[role="heading"]');
      await check(
        "окно эмодзи: стандартные эмодзи начинаются с заголовка «Люди»",
        ["Люди", "People"].includes(firstTitle?.textContent) && Math.abs(top(firstTitle)) < 1 && picker.gridList.getBoundingClientRect().height === 0,
        { headings: headings(), top: firstTitle && top(firstTitle) },
      );
      const images = Array.from(standard?.querySelectorAll("img[src]") ?? []);
      await check(
        "окно эмодзи: картинки тем же набором, что у for-web",
        images.length > 0 && images.every((image) => image.src.includes("/emoji/twemoji/")),
        images[0]?.src,
      );

      const previewCellFor = (alt) =>
        Array.from(picker.gridList.querySelectorAll("img.emoji")).find((image) => image.alt === alt)?.parentElement;
      const previewNameElement = () =>
        Array.from(picker.preview.querySelectorAll("span")).find(
          (element) => element.childElementCount === 0 && /^:[^:\s]+:$/.test(element.textContent.trim()),
        );
      const savedPreviewFavourites = [...emojiPickerState.favourites];
      const previewBaseline = savedPreviewFavourites.filter((alt) => !["😀", "😂", "tanker_aga"].includes(alt));
      const setPreviewFavourites = (favourites) => {
        emojiPickerState.favourites.clear();
        for (const favourite of favourites) emojiPickerState.favourites.add(favourite);
        picker.renderRail();
      };
      const previewIconBox = picker.preview.querySelector("[data-arachnid-emoji-preview-icon]");
      async function showPreviewState(alt, favorite, server = false) {
        const favouriteKey = server ? "tanker_aga" : alt;
        setPreviewFavourites(favorite ? [...previewBaseline, favouriteKey] : previewBaseline);
        if (server) picker.showServerPreview();
        else previewCellFor(alt)?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        const expectedName = server ? ":tanker_aga:" : alt === "😀" ? ":smile:" : ":joy:";
        return waitFor(() => {
          const name = previewNameElement();
          const nameRow = name?.parentElement;
          const star = nameRow?.querySelector(":scope > .material-symbols-outlined");
          const from = picker.preview.querySelector("[data-arachnid-emoji-preview-from]");
          const avatar = picker.preview.querySelector("[data-arachnid-emoji-preview-avatar]");
          return name?.textContent.trim() === expectedName &&
            nameRow?.hasAttribute("data-arachnid-emoji-preview-name-row") &&
            Boolean(star) === favorite &&
            Boolean(from) === server &&
            Boolean(avatar) === server &&
            !picker.preview.hasAttribute("data-arachnid-emoji-hidden") &&
            !previewSlot.hidden &&
            !previewSurface.hidden
            ? name
            : null;
        }, 3000, 25);
      }
      const previewMetrics = (name) => {
        const nameRow = name?.parentElement;
        const label = name?.getBoundingClientRect();
        const row = nameRow?.getBoundingClientRect();
        const icon = previewIconBox?.getBoundingClientRect();
        const star = nameRow?.querySelector(":scope > .material-symbols-outlined")?.getBoundingClientRect();
        const from = picker.preview.querySelector("[data-arachnid-emoji-preview-from]");
        const source = from?.getBoundingClientRect();
        const avatar = picker.preview.querySelector("[data-arachnid-emoji-preview-avatar]")?.getBoundingClientRect();
        const dock = standardButton?.getBoundingClientRect();
        const dockContainer = standardButton?.parentElement?.getBoundingClientRect();
        const bar = picker.preview.getBoundingClientRect();
        const barCenter = bar.top + bar.height / 2;
        const centerDelta = (rect) => rect ? rect.top + rect.height / 2 - barCenter : null;
        return {
          nameLeft: label?.left,
          nameTop: label?.top,
          rowTop: row?.top,
          rowBottom: row?.bottom,
          rowHeight: row?.height,
          iconHeight: icon?.height,
          iconCenterDelta: row && icon ? icon.top + icon.height / 2 - (row.top + row.height / 2) : null,
          labelCenterDelta: label && icon ? icon.top + icon.height / 2 - (label.top + label.height / 2) : null,
          labelRowCenterDelta: label && row ? label.top + label.height / 2 - (row.top + row.height / 2) : null,
          starRowCenterDelta: star && row ? star.top + star.height / 2 - (row.top + row.height / 2) : null,
          nameBarCenterDelta: centerDelta(label),
          rowBarCenterDelta: centerDelta(row),
          iconBarCenterDelta: centerDelta(icon),
          starBarCenterDelta: centerDelta(star),
          avatarBarCenterDelta: centerDelta(avatar),
          sourceLeft: source?.left,
          sourceTop: source?.top,
          sourceBottomInset: source ? bar.bottom - source.bottom : null,
          dockHeight: dock?.height,
          dockContainerHeight: dockContainer?.height,
          barTop: bar.top,
          barHeight: bar.height,
          hasSource: Boolean(from),
          hasAvatar: Boolean(avatar),
          hasStar: Boolean(star),
        };
      };
      const plainPreviewName = await showPreviewState("😀", false);
      const plainPreviewMetrics = previewMetrics(plainPreviewName);
      const favouritePreviewName = await showPreviewState("😀", true);
      const favouritePreviewMetrics = previewMetrics(favouritePreviewName);
      const sourcePreviewName = await showPreviewState("tanker_aga", false, true);
      const sourcePreviewMetrics = previewMetrics(sourcePreviewName);
      const favouriteSourcePreviewName = await showPreviewState("tanker_aga", true, true);
      const favouriteSourcePreviewMetrics = previewMetrics(favouriteSourcePreviewName);
      setPreviewFavourites(savedPreviewFavourites);
      picker.render();
      await frame();
      // Дальнейшая проверка меню избранного должна читать стандартный preview,
      // а не оставшуюся от теста серверную подпись.
      previewCellFor("😀")?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      await waitFor(() => {
        const name = previewNameElement();
        return name?.textContent.trim() === ":smile:" &&
          !name.parentElement?.querySelector(":scope > .material-symbols-outlined")
          ? name
          : null;
      }, 3000, 25);
      const standardPreviewCell = standard.querySelector(".arachnid-emoji-cell:not([hidden])");
      standardPreviewCell?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      await frame();
      const ownPreview = picker.preview.nextElementSibling;
      const ownPreviewRect = ownPreview?.getBoundingClientRect();
      const ownPreviewImageRect = ownPreview?.querySelector("img")?.getBoundingClientRect();
      const ownPreviewNameRect = ownPreview?.querySelector("span")?.getBoundingClientRect();
      const ownPreviewDockRect = standardButton?.getBoundingClientRect();
      const ownPreviewCenter = ownPreviewRect ? ownPreviewRect.top + ownPreviewRect.height / 2 : null;
      const ownPreviewCenterDelta = ownPreviewImageRect && ownPreviewNameRect
        ? ownPreviewImageRect.top + ownPreviewImageRect.height / 2 - (ownPreviewNameRect.top + ownPreviewNameRect.height / 2)
        : null;
      const ownPreviewImageCenterDelta = ownPreviewImageRect && ownPreviewCenter !== null
        ? ownPreviewImageRect.top + ownPreviewImageRect.height / 2 - ownPreviewCenter
        : null;
      const ownPreviewNameCenterDelta = ownPreviewNameRect && ownPreviewCenter !== null
        ? ownPreviewNameRect.top + ownPreviewNameRect.height / 2 - ownPreviewCenter
        : null;
      const ownPreviewDockHeightDelta = ownPreviewRect && ownPreviewDockRect
        ? Math.abs(ownPreviewRect.height - ownPreviewDockRect.height)
        : null;
      const previewSurfaceOnHover = previewSurface && getComputedStyle(previewSurface);
      const previewSurfaceOnHoverBox = previewSurface?.getBoundingClientRect();
      const previewSlotOnHoverBox = previewSlot?.getBoundingClientRect();
      const dockSurfaceOnHoverBox = dockSurface?.getBoundingClientRect();
      const visibleSurfaceGap = previewSurfaceOnHoverBox && dockSurfaceOnHoverBox
        ? previewSurfaceOnHoverBox.left - dockSurfaceOnHoverBox.right
        : null;
      const visibleOnHover = Boolean(
        previewSurfaceOnHover &&
        !dockSlot.hidden &&
        !previewSlot.hidden &&
        !previewSurface.hidden &&
        previewSurfaceOnHover.display !== "none" &&
        previewSurfaceOnHover.backgroundColor !== transparentBackground &&
        previewSurfaceOnHover.boxShadow === "none" &&
        previewSurfaceOnHover.borderStyle === "none" &&
        getComputedStyle(dockSurface).boxShadow === "none" &&
        getComputedStyle(dockSurface).borderStyle === "none" &&
        previewSurfaceOnHover.borderRadius === "0px" &&
        getComputedStyle(dockSurface).borderRadius === "0px" &&
        getComputedStyle(standardButton).borderRadius === "0px" &&
        previewSurfaceOnHoverBox?.width > 0 &&
        previewSurfaceOnHoverBox?.height > 0 &&
        Math.abs(previewSurfaceOnHoverBox.width - previewSlotOnHoverBox?.width) <= 1 &&
        Math.abs(previewSurfaceOnHoverBox.height - previewSlotOnHoverBox?.height) <= 1 &&
        Math.abs(visibleSurfaceGap - expectedLayerGap) <= 0.1 &&
        Math.abs(previewSurfaceOnHoverBox.top - dockSurfaceOnHoverBox.top) <= 0.1 &&
        Math.abs(previewSurfaceOnHoverBox.bottom - dockSurfaceOnHoverBox.bottom) <= 0.1 &&
        surfaceIsClear(previewSlot),
      );
      const previewStates = [plainPreviewMetrics, favouritePreviewMetrics, sourcePreviewMetrics, favouriteSourcePreviewMetrics];
      const nameYSpread = Math.max(
        Math.abs(favouritePreviewMetrics.nameTop - plainPreviewMetrics.nameTop),
        Math.abs(favouriteSourcePreviewMetrics.nameTop - sourcePreviewMetrics.nameTop),
      );
      const nameXShift = Math.max(
        Math.abs(favouritePreviewMetrics.nameLeft - plainPreviewMetrics.nameLeft),
        Math.abs(favouriteSourcePreviewMetrics.nameLeft - sourcePreviewMetrics.nameLeft),
      );
      const barTopSpread = Math.max(...previewStates.map((item) => item.barTop)) - Math.min(...previewStates.map((item) => item.barTop));
      const barHeightSpread = Math.max(...previewStates.map((item) => item.barHeight)) - Math.min(...previewStates.map((item) => item.barHeight));
      const dockHeightSpread = Math.max(...previewStates.map((item) => Math.abs(item.dockHeight - item.barHeight)));
      const dockContainerHeightSpread = Math.max(...previewStates.map((item) => Math.abs(item.dockContainerHeight - item.barHeight)));
      const sourceAlignmentError = Math.max(
        Math.abs(sourcePreviewMetrics.sourceLeft - sourcePreviewMetrics.nameLeft),
        Math.abs(favouriteSourcePreviewMetrics.sourceLeft - favouriteSourcePreviewMetrics.nameLeft),
      );
      const sourceVerticalGap = Math.min(
        sourcePreviewMetrics.sourceTop - sourcePreviewMetrics.rowBottom,
        favouriteSourcePreviewMetrics.sourceTop - favouriteSourcePreviewMetrics.rowBottom,
      );
      const sourceBottomInset = Math.min(sourcePreviewMetrics.sourceBottomInset, favouriteSourcePreviewMetrics.sourceBottomInset);
      const expectedSourceBottomInset = expectedPreviewGap - expectedPreviewNudge;
      const sourceBottomInsetError = Math.abs(sourceBottomInset - expectedSourceBottomInset);
      const expectedSourceNameOffset = -(rootFontSize * 0.9 + 1) / 2 + expectedPreviewNudge;
      const sourceNameOffsetError = Math.max(
        Math.abs(sourcePreviewMetrics.nameBarCenterDelta - expectedSourceNameOffset),
        Math.abs(favouriteSourcePreviewMetrics.nameBarCenterDelta - expectedSourceNameOffset),
      );
      const barCenterErrors = previewStates.flatMap((item) => [
        Math.abs(item.iconBarCenterDelta - expectedPreviewNudge),
        ...(item.avatarBarCenterDelta === null ? [] : [Math.abs(item.avatarBarCenterDelta - expectedPreviewNudge)]),
      ]);
      const inlineCenterErrors = previewStates.flatMap((item) => [
        Math.abs(item.labelRowCenterDelta),
        ...(item.starRowCenterDelta === null ? [] : [Math.abs(item.starRowCenterDelta - expectedPreviewNudge)]),
      ]);
      const maxBarCenterError = Math.max(...barCenterErrors);
      const maxInlineCenterError = Math.max(...inlineCenterErrors);
      const plainNameCenterError = Math.max(
        Math.abs(plainPreviewMetrics.nameBarCenterDelta - expectedPreviewNudge),
        Math.abs(favouritePreviewMetrics.nameBarCenterDelta - expectedPreviewNudge),
      );
      await check(
        "окно эмодзи: preview и кнопка — отдельные поверхности с зазором; геометрия и подписи выровнены",
        visibleOnHover &&
          Boolean(plainPreviewName && favouritePreviewName && sourcePreviewName && favouriteSourcePreviewName && previewIconBox) &&
          nameYSpread <= 1 &&
          nameXShift <= 1 &&
          barTopSpread <= 1 &&
          barHeightSpread <= 1 &&
          previewStates.every((item) => Math.abs(item.barHeight - expectedPreviewHeight) <= 1) &&
          dockHeightSpread <= 1 &&
          dockContainerHeightSpread <= 1 &&
          sourceAlignmentError <= 1 &&
          sourceVerticalGap >= 0 &&
          sourceVerticalGap <= 2 &&
          sourceBottomInsetError <= 1 &&
          sourceNameOffsetError <= 1 &&
          plainNameCenterError <= 1 &&
          maxBarCenterError <= 1 &&
          maxInlineCenterError <= 1 &&
          previewStates.every((item) =>
            Math.abs(item.rowHeight - 24) <= 1 &&
            Math.abs(item.iconHeight - 24) <= 1
          ) &&
          previewStates[0].hasSource === false &&
          previewStates[1].hasSource === false &&
          previewStates[2].hasSource === true &&
          previewStates[3].hasSource === true &&
          previewStates[2].hasAvatar === true &&
          previewStates[3].hasAvatar === true &&
          previewStates[1].hasStar === true &&
          previewStates[3].hasStar === true &&
          Boolean(ownPreview && !ownPreview.hasAttribute("data-arachnid-emoji-hidden")) &&
          Math.abs(ownPreviewDockHeightDelta) <= 1 &&
          Math.abs(ownPreviewImageRect?.height - 24) <= 1 &&
          Math.abs(ownPreviewNameRect?.height - 24) <= 1 &&
          Math.abs(ownPreviewCenterDelta) <= 1 &&
          Math.abs(ownPreviewImageCenterDelta) <= 1 &&
          Math.abs(ownPreviewNameCenterDelta) <= 1,
        {
          visibleOnHover,
          visibleSurfaceGap,
          expectedLayerGap,
          plain: plainPreviewMetrics,
          favourite: favouritePreviewMetrics,
          source: sourcePreviewMetrics,
          favouriteSource: favouriteSourcePreviewMetrics,
          nameYSpread,
          nameXShift,
          barTopSpread,
          barHeightSpread,
          dockHeightSpread,
          dockContainerHeightSpread,
          sourceAlignmentError,
          sourceVerticalGap,
          sourceBottomInset,
          expectedSourceBottomInset,
          expectedPreviewHeight,
          expectedPreviewNudge,
          sourceBottomInsetError,
          expectedSourceNameOffset,
          sourceNameOffsetError,
          plainNameCenterError,
          maxBarCenterError,
          maxInlineCenterError,
          ownPreviewCenterDelta,
          ownPreviewImageCenterDelta,
          ownPreviewNameCenterDelta,
          ownPreviewDockHeightDelta,
          ownPreviewHeights: [ownPreviewRect?.height, ownPreviewImageRect?.height, ownPreviewNameRect?.height],
        },
      );
      standardPreviewCell?.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: picker.base }));
      const hiddenOnLeave = await waitFor(
        () => {
          const surfaceStyle = previewSurface && getComputedStyle(previewSurface);
          const surfaceBox = previewSurface?.getBoundingClientRect();
          const slotBox = previewSlot?.getBoundingClientRect();
          return Boolean(
            previewSlot?.hidden &&
            previewSurface?.hidden &&
            !dockSlot.hidden &&
            !dockSurface.hidden &&
            surfaceStyle?.display === "none" &&
            surfaceBox?.width === 0 &&
            surfaceBox?.height === 0 &&
            slotBox?.width === 0 &&
            slotBox?.height === 0 &&
            Math.abs(dockSpaceHeight() - expectedPreviewHeight) <= 1 &&
            surfaceIsClear(previewSlot) &&
            ownPreview?.hasAttribute("data-arachnid-emoji-hidden") &&
            picker.preview.hasAttribute("data-arachnid-emoji-hidden"),
          );
        },
        1000,
        25,
      );
      await check(
        "окно эмодзи: название показывается при наведении и скрывается, когда курсор ушёл",
        visibleOnHover && hiddenOnLeave,
        { visibleOnHover, hiddenOnLeave },
      );

      // Щелчок по своей ячейке доходит до ячейки for-web (через поиск), а
      // окно возвращается к прежнему виду.
      picker.grid.scrollTop = 40;
      await frame();
      await frame();
      const joy = Array.from(standard?.querySelectorAll("img") ?? []).find((image) => image.alt === "😂");
      joy?.parentElement.click();
      await frame();
      await check(
        "окно эмодзи: щелчок по эмодзи — выбор в for-web",
        picker.picked.includes("😂") && picker.input.value === "" && !standard.hidden && picker.grid.scrollTop === 40,
        { picked: picker.picked, filter: picker.input.value, scroll: picker.grid.scrollTop },
      );
      picker.grid.scrollTop = 0;
      picker.render();
      await frame();
      await frame();
      const officialTop = await waitFor(
        () => nativeSection("top")?.getAttribute("data-arachnid-emoji-section") === "top" ? nativeSection("top") : null,
        3000,
        25,
      );
      const topIcon = officialTop?.querySelector(".material-symbols-outlined");
      const topHeading = picker.gridList.querySelector('[data-e2e-native-section="top"]');
      const topHeadingIcon = topHeading?.querySelector('[class*="material-symbols-"]');
      const topHeadingIconStyle = topHeadingIcon && {
        sourceGlyph: topHeadingIcon.textContent.trim(),
        marker: topHeadingIcon.getAttribute("data-arachnid-emoji-section-heading-icon"),
      };
      const topUse = Array.from(picker.gridList.querySelectorAll("img.emoji")).find((image) => image.alt === "😂");
      const topIconStyle = topIcon && {
        glyph: topIcon.textContent.trim(),
        size: getComputedStyle(topIcon).fontSize,
        variation: getComputedStyle(topIcon).fontVariationSettings,
        marker: topIcon.getAttribute("data-arachnid-emoji-section-icon"),
      };
      await check(
        "Frequently Used: значки в рейке и заголовке имеют семантические маркеры темы",
        Boolean(officialTop && topHeading && topUse) &&
          topIconStyle?.glyph === "history" &&
          topIconStyle.marker === "top" &&
          topHeadingIconStyle?.sourceGlyph === "history" &&
          topHeadingIconStyle.marker === "top" &&
          !picker.grid.querySelector("[data-arachnid-emoji-frequent]") &&
          !picker.rail.querySelector('[data-arachnid-emoji-rail="top"]') &&
          railButtons().length === 8,
        { row: Boolean(officialTop), heading: Boolean(topHeading), emoji: topUse?.alt, icon: topIconStyle, headingIcon: topHeadingIconStyle },
      );

      const flags = picker.rail.querySelector('.arachnid-emoji-rail-button[title="Flags"], .arachnid-emoji-rail-button[title="Флаги"]');
      flags.click();
      await frame();
      picker.render();
      await waitFor(() => flags.hasAttribute("data-active"), 2000, 50);
      await check("окно эмодзи: переход к флагам отмечает активный раздел", flags.hasAttribute("data-active"), picker.grid.scrollTop);
      const flagsTitle = Array.from(standard.querySelectorAll('[role="heading"]')).find((title) => ["Флаги", "Flags"].includes(title.textContent));
      await check("окно эмодзи: заголовок «Флаги» вверху сетки", Boolean(flagsTitle) && Math.abs(top(flagsTitle)) < 1, {
        headings: headings(),
        top: flagsTitle && top(flagsTitle),
      });

      // Состав разделов — как у Discord: «Символы» начинаются с сердец (в
      // группах Unicode сердца — среди смайликов).
      const symbols = picker.rail.querySelector('.arachnid-emoji-rail-button[title="Symbols"], .arachnid-emoji-rail-button[title="Символы"]');
      symbols.click();
      await frame();
      await frame();
      const firstRow = Array.from(standard.querySelectorAll(".arachnid-emoji-cell:not([hidden]) img"))
        .filter((image) => Math.abs(top(image.parentElement) - 40) < 1)
        .map((image) => image.alt);
      await check("окно эмодзи: разделы как в Discord (сердца — в «Символах»)", firstRow[0] === "🩷" && firstRow[1] === "❤️", firstRow);

      // Щелчок по серверу оставляет прокрутку сетки за штатной логикой
      // EmojiPicker: плагин больше не вставляет блоки над виртуальным списком
      // и не подправляет его смещение.
      const serverItem = document.createElement("div");
      serverItem.setAttribute("role", "listitem");
      serverItem.style.cssText = "position:absolute;left:0;top:0;width:40px;height:40px";
      serverItem.addEventListener("click", () => (picker.grid.scrollTop = 120));
      picker.railList.append(serverItem);
      picker.grid.scrollTop = 600;
      await frame();
      serverItem.click();
      await frame();
      await frame();
      const serverJump = { scroll: picker.grid.scrollTop, listOffset: Math.round(top(picker.gridList) + picker.grid.scrollTop) };
      serverItem.remove();
      await check("окно эмодзи: штатный переход к серверу не сдвигается плагином", serverJump.scroll === 120, serverJump);

      // Меню эмодзи: на эмодзи — своё меню со скачиванием и избранным, на
      // пустом месте окна его нет.
      const emojiMenu = () => document.querySelector("[data-arachnid-emoji-menu]");
      const menuItems = () => Array.from(emojiMenu()?.querySelectorAll(".arachnid-emoji-menu-item") ?? []);
      const menuLabels = () => menuItems().map((item) => item.lastElementChild.textContent);
      rightClick(standard.querySelector('[role="heading"]'));
      rightClick(picker.rail);
      // заголовок сервера for-web: значок сервера (Avatar) — тоже не эмодзи
      const serverIcon = document.createElement("img");
      serverIcon.src = emoji("twemoji", "1f600");
      const serverHeader = document.createElement("div");
      serverHeader.style.cssText = "position:absolute;left:0;top:0;width:100%;height:40px;display:flex";
      serverHeader.append(Object.assign(document.createElement("div"), { style: "width:24px;height:24px" }));
      serverHeader.firstChild.append(serverIcon);
      picker.gridList.prepend(serverHeader);
      rightClick(serverIcon);
      serverHeader.remove();
      await check("окно эмодзи: на пустом месте и на заголовке сервера своего меню нет", !emojiMenu());
      picker.grid.scrollTop = 0;
      await frame();
      await frame();
      const joyCell = () =>
        Array.from(standard.querySelectorAll(".arachnid-emoji-cell:not([hidden])")).find((cell) => cell.firstChild.alt === "😂");
      const joyAllowed = rightClick(joyCell().firstChild);
      await check(
        "меню эмодзи: «Скачать изображение» и действие добавления в избранное",
        !joyAllowed &&
          menuLabels().length === 2 &&
          DOWNLOAD_LABELS.includes(menuLabels()[0]) &&
          ["Добавить в избранное", "Add to Favorites"].includes(menuLabels()[1]),
        menuLabels(),
      );
      const pickedBeforeFavorite = picker.picked.length;
      menuItems()[1]?.click();
      const officialFavourite = await waitFor(
        () => nativeSection("favourites")?.getAttribute("data-arachnid-emoji-section") === "favourites" ? nativeSection("favourites") : null,
        3000,
        25,
      );
      picker.grid.scrollTop = 0;
      picker.render();
      await frame();
      await frame();
      const favouriteIcon = officialFavourite?.querySelector(".material-symbols-outlined");
      const favouriteHeading = picker.gridList.querySelector('[data-e2e-native-section="favourites"]');
      const favouriteHeadingIcon = favouriteHeading?.querySelector('[class*="material-symbols-"]');
      const favouriteHeadingIconStyle = favouriteHeadingIcon && {
        sourceGlyph: favouriteHeadingIcon.textContent.trim(),
        marker: favouriteHeadingIcon.getAttribute("data-arachnid-emoji-section-heading-icon"),
      };
      const nativeFavouriteImage = Array.from(picker.gridList.querySelectorAll("img.emoji")).find((image) => image.alt === "😂");
      const favouriteIconStyle = favouriteIcon && {
        glyph: favouriteIcon.textContent.trim(),
        size: getComputedStyle(favouriteIcon).fontSize,
        variation: getComputedStyle(favouriteIcon).fontVariationSettings,
        marker: favouriteIcon.getAttribute("data-arachnid-emoji-section-icon"),
      };
      await check(
        "Favourites: значки в рейке и заголовке имеют семантические маркеры темы",
        !emojiMenu() &&
          Boolean(officialFavourite && favouriteHeading && nativeFavouriteImage) &&
          picker.picked.length === pickedBeforeFavorite &&
          favouriteIconStyle?.glyph === "star" &&
          favouriteIconStyle.marker === "favourites" &&
          favouriteHeadingIconStyle?.sourceGlyph === "star" &&
          favouriteHeadingIconStyle.marker === "favourites" &&
          !picker.grid.querySelector("[data-arachnid-emoji-favorites], [data-arachnid-emoji-frequent]") &&
          !picker.rail.querySelector('[data-arachnid-emoji-rail="top"]') &&
          railButtons().length === 8,
        { row: Boolean(officialFavourite), heading: Boolean(favouriteHeading), emoji: nativeFavouriteImage?.alt, inserted: picker.picked.length - pickedBeforeFavorite, icon: favouriteIconStyle, headingIcon: favouriteHeadingIconStyle, buttons: railButtons().length },
      );
      const activeFrequentItem = nativeSection("top");
      const activeFavouriteItem = nativeSection("favourites");
      activeFrequentItem?.click();
      await frame();
      const frequentActive = activeFrequentItem?.hasAttribute("data-active");
      activeFavouriteItem?.click();
      await frame();
      const favouriteActive = activeFavouriteItem?.hasAttribute("data-active");
      await check(
        "щелчок переключает маркер активного состояния штатных Favourites и Frequently Used",
        frequentActive && favouriteActive && !activeFrequentItem?.hasAttribute("data-active"),
        {
          frequentActive,
          favouriteActive,
          frequentCleared: !activeFrequentItem?.hasAttribute("data-active"),
        },
      );
      const pickedBefore = picker.picked.length;
      nativeFavouriteImage?.parentElement.click();
      await frame();
      await check(
        "штатная Favourites: щелчок по избранному выбирает эмодзи for-web",
        picker.picked.length === pickedBefore + 1 && picker.picked.at(-1) === "😂",
        picker.picked,
      );
      rightClick(joyCell().firstChild);
      const unfavoriteLabel = menuLabels()[1];
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await check(
        "меню эмодзи: у штатного избранного — «Убрать из избранного», Escape закрывает меню",
        ["Убрать из избранного", "Remove from Favorites"].includes(unfavoriteLabel) && !emojiMenu(),
        unfavoriteLabel,
      );

      // команда сохранения проверяет, что ей передали картинку (окно
      // «Сохранить как» в проверке не открыть)
      const notImage = await invoke("image_save", {
        name: "e2e",
        data: Array.from(new TextEncoder().encode("<!DOCTYPE html><html></html>")),
      }).then(
        () => "сохранено",
        (error) => String(error?.message ?? error),
      );
      await check("«Скачать изображение»: клиент сохраняет только картинки", /не картинка/.test(notImage), notImage);

      // меню сообщения for-web: правый щелчок по эмодзи — пункт первым
      const chat = chatEmojiMock();
      document.body.append(chat.base);
      const onEmoji = await chatDownloadItem(chat, chat.image);
      const onText = await chatDownloadItem(chat, chat.words);
      await check(
        "меню сообщения: на эмодзи — «Скачать изображение» первым пунктом, на тексте — нет",
        onEmoji?.first && DOWNLOAD_LABELS.includes(onEmoji.label) && onEmoji.glyph === "download" && onEmoji.divider && onText === null,
        { onEmoji, onText },
      );
      chat.base.remove();

      // Закрыть и открыть снова: официальная Favourites по-прежнему содержит
      // добавленное эмодзи; удаление из меню убирает и категорию, и её запись.
      picker.base.remove();
      const pickerCleanup = await waitFor(
        () =>
          !picker.row.querySelector(".arachnid-emoji-dock-slot") &&
          !picker.column.querySelector(".arachnid-emoji-preview-slot") &&
          picker.row.style.getPropertyValue("position") === originalRowPosition &&
          picker.rail.style.getPropertyValue("margin-block-end") === originalRailMarginBlockEnd &&
          picker.preview.parentElement === picker.column &&
          !picker.preview.hasAttribute("data-arachnid-emoji-native-preview") &&
          !picker.preview.hasAttribute("data-arachnid-emoji-hidden"),
        1000,
        25,
      );
      await check("окно эмодзи: закрытие убирает независимые слои и восстанавливает исходную раскладку", pickerCleanup);
      await frame();
      const again = emojiPicker();
      document.getElementById("floating").append(again.base);
      const reopened = await waitFor(() => again.rail.querySelector(".arachnid-emoji-rail-button"), 5000, 50);
      const againButtons = await waitFor(
        () => again.rail.querySelectorAll('[data-arachnid-emoji-rail="categories"] .arachnid-emoji-rail-button:not([hidden])').length === 8,
        3000,
        25,
      );
      const againFavourite = await waitFor(
        () => again.railList.querySelector('[data-e2e-section="favourites"][data-arachnid-emoji-section="favourites"]'),
        3000,
        25,
      );
      again.grid.scrollTop = 0;
      again.render();
      await frame();
      await frame();
      const persistedFavourite = Array.from(again.gridList.querySelectorAll("img.emoji")).find((image) => image.alt === "😂");
      const kept = persistedFavourite?.alt;
      rightClick(persistedFavourite);
      const removeLabel = menuLabels()[1];
      menuItems()[1]?.click();
      const favouriteRemoved = await waitFor(
        () => !again.railList.querySelector('[data-e2e-section="favourites"]') &&
          !again.gridList.querySelector('[data-e2e-native-section="favourites"]'),
        3000,
        25,
      );
      await check(
        "Favourites: состояние сохраняется при повторном открытии и удаляется штатным действием",
        Boolean(reopened && againButtons && againFavourite) &&
          kept === "😂" &&
          ["Убрать из избранного", "Remove from Favorites"].includes(removeLabel) &&
          favouriteRemoved &&
          !again.grid.querySelector("[data-arachnid-emoji-favorites], [data-arachnid-emoji-frequent]") &&
          again.rail.querySelectorAll('[data-arachnid-emoji-rail="categories"] .arachnid-emoji-rail-button:not([hidden])').length === 8,
        {
          reopened: Boolean(reopened),
          kept,
          removeLabel,
          removed: favouriteRemoved,
          categoryButtons: again.rail.querySelectorAll('[data-arachnid-emoji-rail="categories"] .arachnid-emoji-rail-button').length,
        },
      );
      again.base.remove();

      // шторка выбора набора, как её строит FloatingSelect for-web
      const packs = ["fluent-3d", "fluent-color", "fluent-flat", "mutant", "noto", "twemoji"];
      const motion = document.createElement("div");
      const menu = document.createElement("div");
      let selected = 0;
      menu.addEventListener("click", () => selected++);
      for (const pack of packs) {
        const item = document.createElement("mdui-menu-item");
        item.setAttribute("value", pack);
        item.textContent = pack;
        menu.append(item);
      }
      motion.append(menu);
      document.getElementById("floating").append(motion);

      const row = (pack) => menu.querySelector(`[value="${pack}"] > [data-arachnid-emoji-pack]`)?.shadowRoot;
      const ready = await waitFor(() => packs.every((pack) => row(pack)?.querySelector(".label, button")), 5000, 50);
      await check("шторка: у каждого набора есть состояние", ready);
      await check("шторка: Twemoji встроен", /Built-in|Встроен/.test(row("twemoji")?.textContent ?? ""), row("twemoji")?.textContent);
      await check("шторка: текст пунктов не изменился", menu.querySelector('[value="mutant"]').textContent === "mutant");

      const sizes = await waitFor(async () => (await invoke("emoji_packs")).sizes === "ready", 30000);
      await check("размеры наборов получены с GitHub", sizes);
      await waitFor(() => /\d/.test(row("mutant")?.textContent ?? ""), 3000, 50);
      await check("шторка: размер Mutant Remix", /\d/.test(row("mutant")?.textContent ?? ""), row("mutant")?.textContent);

      // Fluent Color и Flat в Windows 11 — эмодзи шрифта Segoe UI Emoji:
      // если шрифт их рисует, скачивать нечего, а Fluent 3D в шрифте нет
      const system = (await invoke("emoji_packs")).packs.filter((pack) => pack.system).map((pack) => pack.id);
      await check("Fluent 3D не считается системным", !system.includes("fluent-3d"), system);
      if (system.includes("fluent-color")) {
        const shown = /In system|В системе/.test(row("fluent-color")?.textContent ?? "");
        const noButton = !row("fluent-color")?.querySelector("button");
        await check("шторка: Fluent Color «В системе», без кнопки скачивания", shown && noButton, row("fluent-color")?.textContent);
        const drawn = await fetched(emoji("fluent-color", "1f469-200d-1f4bb"));
        await check("картинку системного набора нарисовал клиент", drawn.source === "system" && drawn.png, drawn);
        const flag = await fetched(emoji("fluent-color", "1f1f7-1f1fa"));
        await check("флаг системного набора — с сервера, растром", flag.source === "network" && flag.png, flag);
      } else {
        await check("в шрифте Windows нет эмодзи Fluent — системные проверки пропущены", true, system);
      }

      row("mutant").querySelector("button").click();
      await check("кнопка не выбирает набор", selected === 0, selected);

      let ringSeen = false;
      let progressSeen = false;
      const installed = await waitFor(
        async () => {
          if (row("mutant")?.querySelector(".ring")) ringSeen = true;
          const state = await packState("mutant");
          if (state.download?.total && state.download.received > 0) progressSeen = true;
          if (state.error) return state;
          return state.installed ? state : null;
        },
        180000,
        // GitHub отдаёт набор за доли секунды — опрашивать чаще, чтобы застать ход
        20,
      );
      await check("Mutant Remix скачан", installed?.installed, installed);
      await check("ход скачивания виден (received/total)", progressSeen);
      await check("шторка: кольцо загрузки показано", ringSeen);
      await waitFor(() => /Downloaded|Скачан/.test(row("mutant")?.textContent ?? ""), 3000, 50);
      await check("шторка: «Скачан»", /Downloaded|Скачан/.test(row("mutant")?.textContent ?? ""), row("mutant")?.textContent);

      const downloaded = await fetched(emoji("mutant", "1f600"));
      await check("картинку скачанного набора отдал клиент", downloaded.source === "downloaded" && downloaded.png, downloaded);
      const workerDownloaded = await workerFetch(emoji("mutant", "1f602"));
      await check("и на запрос service worker", workerDownloaded.source === "downloaded", workerDownloaded);

      row("mutant").querySelector("button").click();
      const removed = await waitFor(async () => !(await packState("mutant")).installed, 10000);
      await check("Mutant Remix удалён кнопкой шторки", removed);
      const afterDelete = await fetched(emoji("mutant", "1f600"));
      await check(
        "после удаления картинки идут с сервера, растром",
        afterDelete.source === "network" && afterDelete.png,
        afterDelete,
      );
      await check("кнопки не выбирали набор", selected === 0, selected);

      // Цена задачи главного потока не растёт с числом показанных эмодзи.
      // С картинками SVG каждая — отдельный документ со своим планировщиком,
      // и Blink обходит их все после каждой задачи: после ~1100 эмодзи пустая
      // задача стоила 6,5 мс вместо 0,01. Растровые картинки этого не делают.
      const hop = async (count) => {
        const channel = new MessageChannel();
        const start = performance.now();
        for (let i = 0; i < count; i++) {
          await new Promise((resolve) => {
            channel.port1.onmessage = resolve;
            channel.port2.postMessage(0);
          });
        }
        return (performance.now() - start) / count;
      };
      const stems = [];
      for (let code = 0x1f300; code <= 0x1f64f; code++) stems.push(code.toString(16));
      for (let code = 0x1f680; code <= 0x1f6ff; code++) stems.push(code.toString(16));
      for (let code = 0x1f900; code <= 0x1f9ff; code++) stems.push(code.toString(16));
      for (const hand of ["1f44b", "1f44d", "1f44e", "1f44f", "1f64c", "1f64f", "1f590", "270c", "1f91e", "1f918"]) {
        for (const tone of ["1f3fb", "1f3fc", "1f3fd", "1f3fe", "1f3ff"]) stems.push(`${hand}-${tone}`);
      }
      // мс на пустую задачу до картинок и после каждой порции; время порции
      const hops = { before: await hop(300), batches: [] };
      const holder = document.createElement("div");
      holder.style.cssText = "position:fixed;left:0;top:0;width:32px;height:32px;overflow:hidden";
      document.body.append(holder);
      let loaded = 0;
      for (const [from, to] of [[0, 400], [400, 800], [800, stems.length]]) {
        const started = performance.now();
        await Promise.all(
          stems.slice(from, to).map(
            (stem) =>
              new Promise((resolve) => {
                const img = new Image(32, 32);
                let settled = false;
                const done = (ok) => {
                  if (settled) return;
                  settled = true;
                  if (ok) loaded++;
                  img.remove();
                  resolve();
                };
                img.onload = () => done(true);
                img.onerror = () => done(false);
                setTimeout(() => done(false), 10000);
                img.src = emoji("twemoji", stem);
                holder.append(img);
              }),
          ),
        );
        const ms = Math.round(performance.now() - started);
        hops.batches.push({ loaded, ms, hop: await hop(300) });
      }
      holder.remove();
      const after = hops.batches.at(-1).hop;
      await check("показано больше 1000 эмодзи", loaded > 1000, loaded);
      await check("задача страницы не дорожает после 1000 эмодзи (мс на задачу)", after < 1, hops, {
        measured: true,
      });
      return next();
    }

    if (step === 4) {
      const origin = location.origin;
      const gif = `${origin}/e2e/cat.gif`;
      const page = `${origin}/e2e/page`;
      const accountUrl = "https://account.example/favorite-cat";
      const account = { session: { token: "e2e-session", userId: "01J2E2E0000000000000000001" } };
      const syncState = async () => (await (await fetch("/e2e/favourites")).json());
      const favorites = async () => (await syncState()).data.gifs;
      const failed = (error) => ({ failed: error });

      const unauthenticated = await syncState();
      await check(
        "без входа избранное аккаунта не читается",
        unauthenticated.data.gifs.length === 1 &&
          unauthenticated.reads === 0 &&
          unauthenticated.data.gifs[0].url === accountUrl,
        { official: unauthenticated.data.gifs, reads: unauthenticated.reads },
      );
      await check(
        "исходное избранное эмодзи сохранено в account-sync",
        unauthenticated.data.emojis.favourites.length === 1 &&
          unauthenticated.data.emojis.favourites[0].id === "joy",
        unauthenticated.data.emojis,
      );

      const picker = gifPicker();
      document.getElementById("floating").append(picker.base);
      const initiallyEnhanced = await waitFor(() => picker.input.dataset.arachnidGifs !== undefined, 3000, 25);
      await check(
        "актуальный TabGroup: окно GIF распознано при первом открытии",
        initiallyEnhanced && picker.tabList.getAttribute("role") === "tablist",
        { enhanced: initiallyEnhanced, tabListRole: picker.tabList.getAttribute("role") },
      );
      picker.emojiTab.click();
      await sleep(360);
      await check(
        "окно GIF: щелчок переключает на Emoji и монтирует её вместо GIF-панели",
        picker.gifTab.getAttribute("aria-selected") === "false" &&
          picker.emojiTab.getAttribute("aria-selected") === "true" &&
          !picker.panel.contains(picker.stack) &&
          picker.panel.contains(picker.emojiPanel),
        {
          selected: [picker.gifTab.getAttribute("aria-selected"), picker.emojiTab.getAttribute("aria-selected")],
          gifPanelMounted: picker.panel.contains(picker.stack),
          emojiPanelMounted: picker.panel.contains(picker.emojiPanel),
        },
      );
      picker.gifTab.click();
      await sleep(360);
      await check(
        "окно GIF: повторный щелчок перемонтирует GIF-панель",
        picker.gifTab.getAttribute("aria-selected") === "true" &&
          picker.emojiTab.getAttribute("aria-selected") === "false" &&
          picker.panel.contains(picker.stack) &&
          !picker.panel.contains(picker.emojiPanel),
        {
          selected: [picker.gifTab.getAttribute("aria-selected"), picker.emojiTab.getAttribute("aria-selected")],
          gifPanelMounted: picker.panel.contains(picker.stack),
          emojiPanelMounted: picker.panel.contains(picker.emojiPanel),
        },
      );
      const nativeCategory = await waitFor(
        () =>
          [...picker.grid.querySelectorAll(':scope > [role="listitem"]')].find((tile) =>
            ["favourites", "favorites", "избранное"].includes(tile.textContent.trim().toLocaleLowerCase()),
          ),
        5000,
        50,
      );
      // The picker MutationObserver installs its capture handler in the next
      // animation frame; wait for enhancement before the first category click.
      const pickerEnhanced = await waitFor(() => picker.input.dataset.arachnidGifs !== undefined, 3000, 25);
      if (!pickerEnhanced) throw new Error("GIF picker was not enhanced before category click");
      await check(
        "плагин использует штатную категорию Stoat «Favourites», не добавляя вторую плитку",
        nativeCategory && !picker.grid.querySelector(".arachnid-gifs-category"),
        { label: nativeCategory?.textContent, injected: picker.grid.querySelectorAll(".arachnid-gifs-category").length },
      );
      nativeCategory?.click();
      const view = picker.container.querySelector(":scope > .arachnid-gifs-view");
      const signedOutPickerState = await syncState();
      await check(
        "штатная категория открывает улучшенное избранное без входа в аккаунт",
        view &&
          !view.hidden &&
          getComputedStyle(picker.stack).display === "none" &&
          signedOutPickerState.reads === 0 &&
          view.querySelectorAll(".arachnid-gifs-tile").length === 0 &&
          !view.querySelector(".arachnid-gifs-empty").hidden,
        {
          view: Boolean(view),
          hidden: view?.hidden,
          syncReads: signedOutPickerState.reads,
          tiles: view?.querySelectorAll(".arachnid-gifs-tile").length ?? -1,
        },
      );

      // Разбор ссылки выполняется клиентом как для старых вариантов: прямой
      // файл, Open Graph, страница без медиа и сервер, отдающий HTML браузеру.
      const direct = await invoke("favorite_gifs_resolve", { url: gif }).catch(failed);
      await check("ссылка на GIF: файл — она сама", direct.media === gif && direct.kind === "image", direct);
      const found = await invoke("favorite_gifs_resolve", { url: page }).catch(failed);
      await check("страница с og:image: найдена её GIF", found.media === gif && found.kind === "image", found);
      const plain = await invoke("favorite_gifs_resolve", { url: `${origin}/e2e/plain` }).then(
        (value) => ({ value }),
        (error) => error,
      );
      await check("страница без GIF не принимается", typeof plain?.message === "string" && !plain.value, plain);
      const negotiated = `${origin}/e2e/negotiated.gif`;
      const asMedia = await invoke("favorite_gifs_resolve", { url: negotiated }).catch(failed);
      const bytes = await invoke("favorite_gifs_download", { url: negotiated }).then(
        (buffer) => new TextDecoder().decode(buffer.slice(0, 4)),
        (error) => ({ failed: error }),
      );
      await check(
        "ссылка на GIF, которую сайт отдаёт браузеру страницей, запрашивается как файл",
        asMedia.media === negotiated && asMedia.kind === "image" && bytes === "GIF8",
        { asMedia, bytes },
      );

      // Вход: штатная категория снова читает favourites.gifs аккаунта.
      const grid = view.querySelector(".arachnid-gifs-grid");
      const tileOf = (url) => [...grid.querySelectorAll(".arachnid-gifs-tile")].find((tile) => tile.favorite?.url === url);
      view.querySelector(".arachnid-gifs-bar > :first-child").click();
      localStorage.setItem("auth", JSON.stringify(account));
      nativeCategory.click();
      const initialSync = await waitFor(async () => {
        const state = await syncState();
        return state.reads > 0 && state.data.gifs.length === 1 && tileOf(accountUrl) ? state : null;
      }, 8000, 50);
      await check(
        "родная плитка показывает GIF из аккаунтного favourites.gifs",
        Boolean(initialSync) && Boolean(tileOf(accountUrl)),
        { loaded: Boolean(initialSync), nativeCategory: nativeCategory.textContent, tile: tileOf(accountUrl)?.favorite?.url },
      );
      const favoriteStarProbe = tileOf(accountUrl)?.cloneNode(true);
      const nativeEmojiFavorite = window.__arachnidEmojiFavorites?.has("joy") ?? null;
      await check(
        "эмодзи-плагин читает Favourites из того же аккаунтного sync-раздела Stoat",
        nativeEmojiFavorite === true,
        { nativeEmojiFavorite, favourites: initialSync?.data.emojis.favourites },
      );
      if (nativeEmojiFavorite) emojiPickerState.favourites.add("😂");
      const syncedEmojiPicker = emojiPicker();
      document.getElementById("floating").append(syncedEmojiPicker.base);
      syncedEmojiPicker.render();
      const syncedEmojiEnhanced = await waitFor(
        () => syncedEmojiPicker.input.dataset.arachnidEmoji !== undefined,
        5000,
        25,
      );
      const syncedEmojiImage = Array.from(syncedEmojiPicker.gridList.querySelectorAll("img.emoji"))
        .find((image) => image.alt === "😂");
      const syncedFavouriteHeading = syncedEmojiPicker.gridList.querySelector('[data-e2e-native-section="favourites"]');
      const syncedMenuAllowed = syncedEmojiImage ? rightClick(syncedEmojiImage) : true;
      const syncedEmojiMenu = document.querySelector("[data-arachnid-emoji-menu]");
      const syncedMenuLabel = syncedEmojiMenu?.querySelectorAll(".arachnid-emoji-menu-item")[1]?.lastElementChild.textContent;
      await check(
        "меню эмодзи распознаёт штатное Favourites по id из account-sync",
        nativeEmojiFavorite === true &&
          syncedEmojiEnhanced &&
          Boolean(syncedEmojiImage && syncedFavouriteHeading) &&
          !syncedMenuAllowed &&
          ["Убрать из избранного", "Remove from Favorites"].includes(syncedMenuLabel),
        { nativeEmojiFavorite, nativeSection: Boolean(syncedFavouriteHeading), emoji: syncedEmojiImage?.alt, label: syncedMenuLabel },
      );
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      syncedEmojiPicker.base.remove();
      await check(
        "чтение аккаунтного избранного не меняет избранные эмодзи",
        JSON.stringify(initialSync?.data.emojis.favourites) === JSON.stringify(unauthenticated.data.emojis.favourites),
        initialSync?.data.emojis.favourites,
      );

      // После выхода данные скрываются; при повторном входе читаются из аккаунта.
      localStorage.removeItem("auth");
      const signedOut = await waitFor(
        () => grid.querySelectorAll(".arachnid-gifs-tile").length === 0 && !view.querySelector(".arachnid-gifs-empty").hidden,
        5000,
        50,
      );
      const persistedWhileSignedOut = await syncState();
      localStorage.setItem("auth", JSON.stringify(account));
      const restored = await waitFor(
        async () => tileOf(accountUrl) && (await favorites()).length === 1 ? await syncState() : null,
        8000,
        50,
      );
      await check(
        "избранное не остаётся привязанным к прошлому входу и читается заново после входа",
        Boolean(signedOut) &&
          persistedWhileSignedOut.data.gifs.length === 1 &&
          Boolean(restored) &&
          Boolean(tileOf(accountUrl)),
        { signedOut, storedUrls: persistedWhileSignedOut.data.gifs.map((item) => item.url), restored: Boolean(restored) },
      );

      // «+»: ссылка на страницу или сам файл, описание — официальное поле name.
      async function addByLink(url, description, { expectFailure = false } = {}) {
        view.querySelector(".arachnid-gifs-bar > :last-child").click();
        const dialog = await waitFor(() => document.querySelector(".arachnid-gifs-dialog"), 2000, 50);
        const [link, about] = dialog.querySelectorAll(".arachnid-gifs-field");
        const confirm = dialog.querySelector(".arachnid-gifs-dialog-actions > :last-child");
        link.value = url;
        link.dispatchEvent(new Event("input", { bubbles: true }));
        about.value = description;
        await waitFor(() => !confirm.disabled || dialog.querySelector("[data-error]"), 20000, 100);
        const state = {
          ready: !confirm.disabled,
          shown: Boolean(dialog.querySelector(".arachnid-gifs-dialog-preview img, .arachnid-gifs-dialog-preview video")),
          status: dialog.querySelector(".arachnid-gifs-dialog-preview").textContent,
        };
        const attemptsBefore = (await syncState()).attempts.length;
        confirm.click();
        if (expectFailure) {
          state.sync = await waitFor(async () => {
            const current = await syncState();
            return (
              current.attempts.length > attemptsBefore &&
              current.attempts.at(-1)?.status === 500 &&
              dialog.isConnected &&
              !confirm.disabled &&
              document.querySelector(".arachnid-gifs-snackbar")
            )
              ? current
              : null;
          }, 8000, 50);
          dialog.querySelector(".arachnid-gifs-dialog-actions > :first-child")?.click();
        }
        state.closed = Boolean(await waitFor(() => !dialog.isConnected, 10000, 50));
        return state;
      }
      const first = await addByLink(page, "Рыжий кот машет лапой");
      await check("окно «+»: по ссылке на страницу видна сама GIF", first.ready && first.shown && first.closed, first);
      const one = await waitFor(async () => {
        const list = await favorites();
        return list.find((item) => item.url === page && item.name === "Рыжий кот машет лапой") ? list : null;
      }, 10000, 50);
      const cat = one?.find((item) => item.url === page);
      await check(
        "GIF добавлена в account-sync: исходная ссылка, превью, подпись и дата",
        Boolean(cat) &&
          cat.preview === gif &&
          cat.image === true &&
          cat.name === "Рыжий кот машет лапой" &&
          Number.isFinite(Date.parse(cat.favouritedAt)),
        cat,
      );
      await check(
        "добавление GIF сохраняет account-sync избранное эмодзи",
        JSON.stringify((await syncState()).data.emojis) === JSON.stringify(initialSync.data.emojis),
        { emojis: (await syncState()).data.emojis, gifs: (await favorites()).length },
      );

      const second = await addByLink(`${gif}?pes`, "Пёс");
      await check("окно «+»: ссылка прямо на GIF", second.ready && second.shown && second.closed, second);
      const two = await waitFor(async () => {
        const list = await favorites();
        return list.length === 3 && list[0].url === `${gif}?pes` && list[1].url === page ? list : null;
      }, 10000, 50);
      await check("новые GIF в аккаунтном списке — первыми", Boolean(two), two?.map((item) => item.url));

      // Ошибка API оставляет account-sync список без нового элемента.
      const writesBeforeFailedAdd = (await syncState()).writes.length;
      await fetch("/e2e/favourites/fail-next", { method: "POST" });
      const failedAdd = await addByLink(`${gif}?failed`, "Retry after failure", { expectFailure: true });
      await check(
        "сбой записи не добавляет GIF и оставляет форму доступной",
        failedAdd.ready &&
          failedAdd.shown &&
          failedAdd.closed &&
          Boolean(failedAdd.sync) &&
          failedAdd.sync.attempts.at(-1)?.status === 500 &&
          failedAdd.sync.writes.length === writesBeforeFailedAdd &&
          failedAdd.sync.data.gifs.length === 3 &&
          !failedAdd.sync.data.gifs.some((item) => item.url === `${gif}?failed`),
        { ready: failedAdd.ready, closed: failedAdd.closed, state: failedAdd.sync },
      );

      // Конфликт с другим клиентом перечитывает настройки и сохраняет emoji.
      const conflictUrl = `${gif}?conflict`;
      const attemptsBeforeConflict = (await syncState()).attempts.length;
      await fetch("/e2e/favourites/conflict-next", { method: "POST" });
      const conflictAdd = await addByLink(conflictUrl, "Conflict retry");
      const conflictState = await waitFor(async () => {
        const state = await syncState();
        return state.attempts.length >= attemptsBeforeConflict + 2 && state.data.gifs.some((item) => item.url === conflictUrl)
          ? state
          : null;
      }, 10000, 50);
      const retryStatuses = conflictState?.attempts.slice(attemptsBeforeConflict).map((attempt) => attempt.status);
      const conflictWrite = conflictState?.writes.at(-1);
      await check(
        "после конфликта повторная запись сохраняет эмодзи и GIF аккаунта",
        conflictAdd.ready &&
          conflictAdd.shown &&
          conflictAdd.closed &&
          Boolean(conflictState) &&
          retryStatuses?.join() === "409,204" &&
          conflictState.data.gifs.length === 4 &&
          conflictState.data.gifs.some((item) => item.url === accountUrl && item.name === "Official account caption") &&
          conflictState.data.emojis.favourites.some((item) => item.id === "joy") &&
          conflictState.data.emojis.favourites.some((item) => item.id === "star_struck") &&
          conflictWrite?.token === "e2e-session" &&
          /^[0-9A-HJKMNP-TV-Z]{26}$/.test(conflictWrite?.idempotency ?? ""),
        { retryStatuses, urls: conflictState?.data.gifs.map((item) => item.url), emojis: conflictState?.data.emojis.favourites },
      );
      const emojisAfterSync = JSON.stringify(conflictState?.data.emojis);

      const tileByUrl = (url) => tileOf(url);
      await waitFor(() => tileByUrl(page) && tileByUrl(`${gif}?pes`), 5000, 50);
      const still = tileByUrl(page)?.querySelector(".arachnid-gifs-still");
      const stillReady = await waitFor(
        () => still && (still.tagName === "CANVAS" ? still.width > 0 : still.complete),
        5000,
        50,
      );
      await check(
        "родной раздел избранного отображает кадр из официального preview",
        Boolean(stillReady) && (still?.tagName === "CANVAS" ? still.width === 60 : still.naturalWidth === 60),
        { tag: still?.tagName, width: still?.width, naturalWidth: still?.naturalWidth },
      );

      const search = view.querySelector(".arachnid-gifs-bar .arachnid-gifs-field");
      const searchFor = async (value) => {
        search.value = value;
        search.dispatchEvent(new Event("input", { bubbles: true }));
        await frame();
        return Array.from(grid.querySelectorAll(".arachnid-gifs-tile"), (tile) => tile.favorite?.url);
      };
      const byWords = await searchFor("лапой КОТ");
      const byLink = await searchFor("pes");
      const none = await searchFor("кот пёс");
      const emptyShown = !view.querySelector(".arachnid-gifs-empty").hidden;
      await searchFor("");
      await check(
        "поиск: каждое слово — в описании или ссылке",
        byWords.join() === page && byLink.join() === `${gif}?pes` && none.length === 0 && emptyShown,
        { byWords, byLink, none, emptyShown },
      );

      // Перетаскивание меняет порядок официального массива `gifs`. Перед ним
      // `conflictUrl` добавлен в начало, поэтому проверяем перестановку относительно
      // фактического списка, а не ожидаем, что GIF окажется первым в аккаунте.
      const pointer = (target, type, x, y) =>
        target.dispatchEvent(
          new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, isPrimary: true, clientX: x, clientY: y }),
        );
      const center = (element) => {
        const rect = element.getBoundingClientRect();
        return [rect.left + rect.width / 2, rect.top + rect.height / 2];
      };
      // The bottom action works on the full synced list even while filtered.
      const filteredForBottom = await searchFor("лапой КОТ");
      const bottomTile = tileByUrl(page);
      const [bottomX, bottomY] = center(bottomTile);
      bottomTile.dispatchEvent(new MouseEvent("contextmenu", {
        bubbles: true, cancelable: true, clientX: bottomX, clientY: bottomY,
      }));
      const bottomMenuItems = [...document.querySelectorAll(".arachnid-gifs-menu-item")];
      const bottomMenuOrder = bottomMenuItems.map((item) => item.textContent.trim());
      bottomMenuItems[2]?.click();
      const movedToBottom = await waitFor(async () => {
        const list = await favorites();
        return list.at(-1)?.url === page ? list.map((item) => item.url) : null;
      }, 8000, 50);
      await searchFor("");
      await check(
        "контекстное меню перемещает GIF в конец полного синхронизируемого списка даже при поиске",
        filteredForBottom.join() === page &&
          bottomMenuOrder[1]?.includes(window.__arachnidI18n.text("gifs").moveTop) &&
          bottomMenuOrder[2]?.includes(window.__arachnidI18n.text("gifs").moveBottom) &&
          Boolean(movedToBottom),
        { filteredForBottom, bottomMenuOrder, movedToBottom },
      );
      const beforeDrag = (await favorites()).map((item) => item.url);
      const fromIndex = beforeDrag.indexOf(page);
      const targetIndex = beforeDrag.indexOf(`${gif}?pes`);
      const expectedAfterDrag = beforeDrag.slice();
      expectedAfterDrag.splice(fromIndex, 1);
      expectedAfterDrag.splice(targetIndex, 0, page);
      const [fromX, fromY] = center(tileByUrl(page));
      const [toX, toY] = center(tileByUrl(`${gif}?pes`));
      const dragErrors = [];
      const onDragError = (event) => dragErrors.push(event.error?.stack ?? event.message);
      const onDragRejection = (event) => dragErrors.push(event.reason?.stack ?? String(event.reason));
      addEventListener("error", onDragError);
      addEventListener("unhandledrejection", onDragRejection);
      pointer(tileByUrl(page), "pointerdown", fromX, fromY);
      pointer(document.body, "pointermove", fromX + 8, fromY + 8);
      pointer(document.body, "pointermove", toX, toY);
      pointer(document.body, "pointerup", toX, toY);
      const moveState = await waitFor(async () => {
        const current = await syncState();
        return JSON.stringify(current.data.gifs.map((item) => item.url)) === JSON.stringify(expectedAfterDrag) ? current : null;
      }, 5000, 50);
      removeEventListener("error", onDragError);
      removeEventListener("unhandledrejection", onDragRejection);
      const moved = moveState?.data.gifs;
      const moveAttempt = moveState?.attempts.at(-1);
      await check(
        "перетаскивание меняет порядок account-sync favourites.gifs",
        Boolean(moved) &&
          moveAttempt?.status === 204 &&
          moveAttempt.bodyKeys?.join() === "favourites" &&
          moveAttempt.timestampInBody === false,
        {
          before: beforeDrag,
          expected: expectedAfterDrag,
          actual: moved?.map((item) => item.url),
          attempt: moveAttempt,
        },
      );
      await check("перетаскивание GIF не вызывает исключений JavaScript", dragErrors.length === 0, dragErrors);

      // Изменение описания записывается в совместимое официальное поле `name`.
      const [describeX, describeY] = center(tileByUrl(page));
      tileByUrl(page).dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: describeX, clientY: describeY }),
      );
      const describeMenu = document.querySelector(".arachnid-gifs-menu");
      describeMenu?.querySelectorAll(".arachnid-gifs-menu-item")[3]?.click();
      const describeDialog = await waitFor(() => document.querySelector(".arachnid-gifs-dialog"), 2000, 50);
      const description = describeDialog?.querySelector(".arachnid-gifs-field");
      if (description) {
        description.value = "Кот — новое описание";
        description.dispatchEvent(new Event("input", { bubbles: true }));
        describeDialog.querySelector(".arachnid-gifs-dialog-actions > :last-child")?.click();
      }
      const described = await waitFor(async () => (await favorites()).find((item) => item.url === page)?.name === "Кот — новое описание", 8000, 50);
      await check(
        "изменение описания сохраняется в официальном name",
        Boolean(described) && !describeDialog?.isConnected,
        (await favorites()).find((item) => item.url === page),
      );

      // Щелчок отправляет исходную ссылку в открытый канал.
      const channel = "01J2E2E0000000000000000000";
      history.pushState(null, "", `/app/channel/${channel}`);
      await frame();
      const [sendX, sendY] = center(tileByUrl(page));
      pointer(tileByUrl(page), "pointerdown", sendX, sendY);
      pointer(tileByUrl(page), "pointerup", sendX, sendY);
      const sent = await waitFor(async () => {
        const list = await (await fetch("/e2e/sent")).json();
        return list.length > 0 ? list : null;
      }, 5000);
      const message = sent?.[0];
      await check(
        "щелчок отправляет ссылку через API Stoat в открытый канал",
        sent?.length === 1 &&
          message.path === `/api/channels/${channel}/messages` &&
          message.body.content === page &&
          !message.body.replies &&
          message.token === "e2e-session" &&
          /^[0-9A-HJKMNP-TV-Z]{26}$/.test(message.idempotency ?? ""),
        sent,
      );
      history.pushState(null, "", "/app/");

      // Избранное в picker не попадает в результаты Gifbox.
      view.querySelector(".arachnid-gifs-bar > :first-child").click();
      await check("«Назад» возвращает окно Gifbox", view.hidden && getComputedStyle(picker.stack).display !== "none");
      const masonry = picker.search("кот");
      const video = await waitFor(() => masonry.querySelector("video[data-arachnid-gifs]"), 3000, 50);
      await sleep(300);
      await check(
        "в результатах Gifbox нет избранного, их видео не играют сами",
        video &&
          !video.autoplay &&
          picker.stack.querySelector(".arachnid-gifs-tile, .arachnid-gifs-row") === null &&
          picker.stack.textContent.indexOf("избранного") === -1 &&
          picker.stack.textContent.indexOf("From Favorites") === -1,
        { video: Boolean(video), autoplay: video?.autoplay, tiles: picker.stack.querySelectorAll(".arachnid-gifs-tile").length },
      );
      const [resultMenuX, resultMenuY] = center(video);
      const resultTile = video.closest('[role="listitem"]');
      const resultHit = document.elementFromPoint(resultMenuX, resultMenuY);
      const resultHitTest = Boolean(resultHit && resultTile?.contains(resultHit));
      const resultContextEvent = new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        button: 2,
        clientX: resultMenuX,
        clientY: resultMenuY,
      });
      video.dispatchEvent(resultContextEvent);
      const resultMenu = document.querySelector(".arachnid-gifs-menu");
      const resultMenuItems = resultMenu?.querySelectorAll('[role="menuitem"]') ?? [];
      await check(
        "актуальный TabGroup: GIF-плитка получает hit-test и своё контекстное меню раньше обработчика for-web",
        resultHitTest &&
          resultContextEvent.defaultPrevented &&
          resultMenuItems.length === 2 &&
          picker.nativeContextMenus === 0 &&
          Boolean(resultMenuItems[0].textContent.trim()) &&
          Boolean(resultMenuItems[1].textContent.trim()),
        {
          hitTarget: resultHit?.className ?? resultHit?.tagName,
          canceled: resultContextEvent.defaultPrevented,
          nativeHandlerCalls: picker.nativeContextMenus,
          role: resultMenu?.getAttribute("role"),
          items: [...resultMenuItems].map((item) => item.textContent.trim()),
        },
      );
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await waitFor(() => !document.querySelector(".arachnid-gifs-menu"), 1000, 25);

      // Контекстное меню удаляет избранное на сервере, а не только из окна.
      picker.input.value = "";
      picker.categories();
      await frame();
      nativeCategory.click();
      await waitFor(() => tileByUrl(`${gif}?pes`), 3000, 50);
      const [menuX, menuY] = center(tileByUrl(`${gif}?pes`));
      tileByUrl(`${gif}?pes`).dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: menuX, clientY: menuY }),
      );
      const favoritesMenu = document.querySelector(".arachnid-gifs-menu");
      const items = favoritesMenu ? favoritesMenu.querySelectorAll(".arachnid-gifs-menu-item") : [];
      await check("меню избранного: шесть действий", items.length === 6, items.length);
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      const removeStar = tileByUrl(`${gif}?pes`)?.querySelector(".arachnid-gifs-tile-star");
      const starTile = removeStar?.closest(".arachnid-gifs-tile");
      const [starX, starY] = center(starTile);
      if (removeStar) {
        pointer(removeStar, "pointerdown", starX, starY);
        pointer(document.body, "pointermove", starX + 20, starY + 20);
        pointer(removeStar, "pointerup", starX + 20, starY + 20);
      }
      const starDidNotDrag = starTile && !starTile.hasAttribute("data-dragging");
      removeStar?.click();
      const removed = await waitFor(async () => {
        const state = await syncState();
        return !state.data.gifs.some((item) => item.url === `${gif}?pes`) ? state : null;
      }, 8000, 50);
      await check(
        "звезда удаляет GIF из account-sync без перетаскивания, сохраняя остальные данные",
        Boolean(removeStar && starDidNotDrag && removed) &&
          removed.data.gifs.length === 3 &&
          removed.data.gifs.some((item) => item.url === page) &&
          removed.data.gifs.some((item) => item.url === accountUrl) &&
          removed.data.gifs.some((item) => item.url === conflictUrl) &&
          JSON.stringify(removed.data.emojis) === emojisAfterSync,
        removed && { urls: removed.data.gifs.map((item) => item.url), emojis: removed.data.emojis },
      );

      // До общих проверок интерфейса возвращаем тестовую страницу в исходное состояние.
      localStorage.removeItem("auth");
      history.pushState(null, "", "/app/");

      // Старый ряд оставляем совместимым, хотя for-web уже монтирует picker в TabGroup.
      const legacyPicker = gifPicker({ legacy: true });
      document.getElementById("floating").append(legacyPicker.base);
      const legacyEnhanced = await waitFor(
        () => legacyPicker.input.dataset.arachnidGifs !== undefined,
        3000,
        25,
      );
      await check(
        "GIF picker: legacy CompositionButton по-прежнему распознаётся",
        legacyEnhanced,
        { enhanced: legacyEnhanced },
      );
      legacyPicker.base.remove();

      // раздел «Плагины» в настройках, как их строит for-web
      // (UserSettings.tsx, Sidebar.tsx): группы с заголовками — «Настройки
      // пользователя», «Stoat», «Настройки клиента» с «Внешним видом»
      // (значок palette) и «ПК» — и последняя группа без заголовка; значки —
      // svg, как в 0.17, и шрифтом Material Symbols, как в for-web main;
      // рядом — колонка страницы
      const sidebarLink = (icon, label) =>
        icon.startsWith("<")
          ? `<a class="button">${icon}<div><span>${label}</span></div></a>`
          : `<a class="button"><span class="material-symbols-outlined">${icon}</span><div><span>${label}</span></div></a>`;
      const sidebarGroup = (title, links) =>
        `<div class="e2e-group">${title ? `<span class="e2e-group-title">${title}</span>` : ""}<div class="e2e-list">${links.join("")}</div></div>`;
      const svgIcon = '<svg viewBox="0 0 24 24"><path d="M0 0"/></svg>';
      const settingsPage = document.createElement("div");
      settingsPage.className = "settings_overlay";
      settingsPage.style.cssText = "position:fixed;left:-10000px;top:0;margin:0;animation:none!important;";
      const settingCardThemeTokens = {
        "--md-sys-color-secondary-container": "rgb(64, 71, 85)",
        "--md-sys-color-on-secondary-container": "rgb(236, 238, 244)",
        "--md-sys-color-outline-variant": "rgb(80 80 80 / 0.5)",
        "--md-sys-color-outline": "rgb(80 80 80 / 0.5)",
      };
      for (const [name, value] of Object.entries(settingCardThemeTokens)) {
        document.body.style.setProperty(name, value);
        settingsPage.style.setProperty(name, value);
      }
      settingsPage.innerHTML = `<div class="settings_sidebar"><div><div class="content"><div class="e2e-column">
<div class="e2e-prepend">
<a class="button back" aria-hidden="true" style="display:none"><span class="material-symbols-outlined">arrow_back</span><div><span>Back</span></div></a>
<a class="button e2e-account-card" aria-selected="false" style="display:flex;align-items:center"><span class="e2e-ripple" aria-hidden="true"></span><div class="e2e-account-title" style="display:flex;align-items:center;gap:8px;min-width:0"><svg viewBox="0 0 32 32" width="36" height="36"><circle cx="16" cy="16" r="16"/></svg><div class="e2e-account-content" style="display:flex;flex-direction:column"><span>Sample User</span>My Account</div></div></a>
<div></div></div>
${sidebarGroup("User Settings", [sidebarLink(svgIcon, "Profile"), sidebarLink(svgIcon, "Sessions")])}
${sidebarGroup("Stoat", [sidebarLink(svgIcon, "My Bots"), sidebarLink(svgIcon, "Feedback")])}
${sidebarGroup("Client Settings", [
  sidebarLink("mic", "Voice"),
  sidebarLink('<svg viewBox="0 0 24 24"><path d="M0 0"/><circle/><circle/><circle/><circle/></svg>', "Appearance"),
  sidebarLink("notifications", "Notifications"),
  sidebarLink("language", "Language"),
  sidebarLink("desktop_windows", "Desktop"),
])}
${sidebarGroup("", [
  sidebarLink("campaign", "What's New"),
  sidebarLink("memory", "Source Code"),
  sidebarLink("science", "Advanced"),
  sidebarLink("coffee", "Donate"),
  sidebarLink("logout", "Log Out"),
])}
<div class="e2e-append"><span>Stoat for Desktop 1.3.0</span></div>
</div></div></div></div><div class="e2e-settings-content"><div class="settings_cont"><div class="e2e-main-column"></div></div><div class="e2e-action-rail"><div class="close"><button type="button"><span class="material-symbols-outlined">close</span></button></div><div class="e2e-floating-actions"></div></div></div>`;
      const headerSidebar = settingsPage.querySelector(".settings_sidebar");
      const headerSidebarViewport = headerSidebar.firstElementChild;
      const sidebarContent = headerSidebar.querySelector(".content");
      const sidebarColumn = sidebarContent.firstElementChild;
      const headerContent = settingsPage.querySelector(".settings_sidebar + div");
      const headerScrollPane = settingsPage.querySelector(".settings_cont");
      const headerMainColumn = settingsPage.querySelector(".e2e-main-column");
      const headerActionRail = settingsPage.querySelector(".e2e-action-rail");
      headerSidebar.style.cssText = "box-sizing:border-box;display:flex;flex:1 0 218px;padding-left:8px;justify-content:flex-end;min-width:0;";
      headerSidebarViewport.style.cssText = "box-sizing:border-box;height:100%;overflow:auto;";
      sidebarContent.style.cssText = "box-sizing:border-box;min-width:230px;max-width:300px;min-height:100%;padding:74px 0 8px;display:flex;flex-direction:column;gap:2px;";
      sidebarColumn.style.cssText = "box-sizing:border-box;display:flex;flex-direction:column;gap:16px;min-height:1000px;";
      settingsPage.querySelector(".e2e-prepend").style.cssText = "display:flex;flex-direction:column;gap:8px;";
      for (const group of settingsPage.querySelectorAll(".e2e-group")) group.style.cssText = "display:flex;flex-direction:column;gap:8px;";
      for (const list of settingsPage.querySelectorAll(".e2e-list")) list.style.cssText = "display:flex;flex-direction:column;gap:6px;";
      for (const link of settingsPage.querySelectorAll(".settings_sidebar a.button")) {
        if (!link.classList.contains("back") && !link.classList.contains("e2e-account-card")) {
          Object.assign(link.style, { display: "flex", alignItems: "center", minHeight: "40px" });
        }
      }
      headerContent.style.cssText = "box-sizing:border-box;display:flex;flex:1 1 800px;min-width:0;height:100%;overflow:auto;";
      headerScrollPane.style.cssText = "box-sizing:border-box;display:flex;flex:1 1 800px;min-width:0;max-width:740px;padding:80px 32px;overflow:auto;";
      headerMainColumn.style.cssText = "box-sizing:border-box;display:flex;flex:1 1 auto;flex-direction:column;gap:12px;min-width:0;";
      headerActionRail.style.cssText = "box-sizing:border-box;position:sticky;top:0;display:flex;flex:0 0 56px;flex-direction:column;min-width:56px;height:100%;padding:80px 8px 16px;";
      document.body.append(settingsPage);
      const triggerSettingsScan = () => {
        const marker = document.createComment("settings action-layout probe");
        settingsPage.append(marker);
        marker.remove();
      };

      // группы боковой панели: «Мои боты» — у пользователя, «Обратная
      // связь» — между «Исходным кодом» и «Расширенными», «Stoat» скрыта, у
      // последней группы — заголовок «О программе», перед ней — «О клиенте»
      // со ссылками на репозиторий клиента
      const groupLabels = (group) =>
        group ? [...group.lastElementChild.querySelectorAll(":scope > a.button")].map((link) => link.lastElementChild.textContent) : [];
      const groups = () => [...settingsPage.querySelector(".e2e-column").children];
      const clientGroup = await waitFor(() => settingsPage.querySelector('[data-arachnid-category="client"]'), 3000, 50);
      const aboutGroup = groups().at(-2);
      const arranged = {
        user: groupLabels(groups()[1]).join(),
        stoatHidden: groups()[2].hasAttribute("data-arachnid-hidden"),
        about: groupLabels(aboutGroup).join(),
        aboutTitle: aboutGroup.firstElementChild.textContent,
        aboutTitleClass: aboutGroup.firstElementChild.className,
        clientBefore: aboutGroup.previousElementSibling === clientGroup,
        clientTitle: clientGroup?.firstElementChild.textContent,
        client: groupLabels(clientGroup).join(),
      };
      const opened = [];
      const realOpen = window.open;
      window.open = (url, target) => {
        opened.push([url, target]);
        return null;
      };
      for (const link of clientGroup?.lastElementChild.children ?? []) link.click();
      await waitFor(() => opened.length === 3, 3000, 50);
      window.open = realOpen;
      // ещё один проход скрипта ничего не повторяет
      settingsPage.querySelector(".e2e-append").append(document.createElement("span"));
      await frame();
      await frame();
      arranged.groups = groups().length;
      arranged.opened = opened.map(([url]) => url);
      await check(
        "настройки: группы боковой панели переставлены, «О программе» и «О клиенте» на месте",
        arranged.user === "Profile,Sessions,My Bots" &&
          arranged.stoatHidden &&
          arranged.about === "What's New,Source Code,Feedback,Advanced,Donate,Log Out" &&
          ["О программе", "About"].includes(arranged.aboutTitle) &&
          arranged.aboutTitleClass === "e2e-group-title" &&
          arranged.clientBefore &&
          ["О клиенте", "About the Client"].includes(arranged.clientTitle) &&
          groupLabels(clientGroup).length === 3 &&
          arranged.groups === 7 &&
          opened.length === 3 &&
          opened.every(([url, target]) => url.startsWith("https://github.com/sssHpion007/") && target === "_blank") &&
          arranged.opened[1].endsWith("/releases") &&
          arranged.opened[2].endsWith("/issues"),
        arranged,
      );
      // «Внешний вид», как его строит for-web: заголовок страницы (Text с
      // Breadcrumbs) — первый в колонке, за ним блок страницы с приветствием и
      // «Colours». В штатном клиенте действия стоят в строке заголовка, а
      // Arachnid переносит их под него в начало содержимого.
      const settingsColumn = settingsPage.querySelector(".settings_cont > div");
      const pageTitle = document.createElement("span");
      // for-web's Text consumes the "title" prop as a typography variant;
      // its emitted span uses a generated CSS class, not class="title".
      pageTitle.className = "e2e-generated-text-typography";
      pageTitle.style.cssText = "font-size:22px;line-height:28px;letter-spacing:0;font-weight:550";
      pageTitle.innerHTML = '<div class="e2e-breadcrumbs" style="display:flex;align-items:center;gap:8px"><div class="e2e-breadcrumb-link" style="cursor:pointer">Settings</div><div class="e2e-breadcrumb-current">Appearance</div></div>';
      const appearancePage = document.createElement("div");
      const appearanceRoot = document.createElement("div");
      const welcome = document.createElement("div");
      welcome.textContent = "Welcome to the new appearance menu! Pick a theme.";
      const colours = document.createElement("div");
      // Имитируем штатный блок Colours вместе с режимами и нативной палитрой.
      // Метка скрытия моделирует старую регрессию: активная CSS-тема прятала
      // выбор цвета целиком.
      colours.dataset.arachnidHidden = "";
      colours.innerHTML = `<span>Colours</span><div><button aria-pressed="true">Light</button><button aria-pressed="false">Dark</button><button aria-pressed="false">System</button></div><input type="color" value="#6750a4">`;
      appearanceRoot.append(welcome, colours);
      appearancePage.append(appearanceRoot);

      const activatedTheme = await invoke("extensions_set_theme", { file: "arachnid" });
      settingsColumn.append(pageTitle, appearancePage);
      const appearanceActions = await waitFor(() => settingsPage.querySelector('[data-arachnid-appearance="actions"]'), 3000, 50);
      const activeThemeShown = await waitFor(
        () => appearancePage.querySelector('[data-arachnid-appearance="picker"]')?.textContent.includes("Arachnid"),
        3000,
        50,
      );
      const expectedThemeVersion = window.__arachnidI18n.text("settings").version("1.6.33");
      const themeDetailsSelector = '[data-arachnid-appearance="picker"] > .arachnid-label';
      const themeVersionOnly = await waitFor(
        () => appearancePage.querySelector(themeDetailsSelector)?.textContent.trim() === expectedThemeVersion,
        3000,
        50,
      );
      await check(
        "тема Arachnid в настройках показывает только версию",
        activeThemeShown && themeVersionOnly,
        {
          activeThemeShown,
          themeDetails: appearancePage.querySelector(themeDetailsSelector)?.textContent.trim() ?? null,
          expectedThemeVersion,
        },
      );
      const themeStyle = await waitFor(() => document.querySelector('style[data-arachnid-style="theme:arachnid"]'), 3000, 50);
      await frame();
      await frame();

      const savedEmojiFavourites = [...emojiPickerState.favourites];
      const savedEmojiUses = [...emojiPickerState.used];
      emojiPickerState.favourites.add("😂");
      emojiPickerState.used.add("😀");
      const themedEmojiPicker = emojiPicker();
      document.getElementById("floating").append(themedEmojiPicker.base);
      const themedPickerEnhanced = await waitFor(
        () => themedEmojiPicker.input.dataset.arachnidEmoji !== undefined,
        5000,
        25,
      );
      const themedNativeFavourite = themedEmojiPicker.railList.querySelector('[data-e2e-section="favourites"]');
      const themedNativeFrequent = themedEmojiPicker.railList.querySelector('[data-e2e-section="top"]');
      const themedFavouriteHeading = themedEmojiPicker.gridList.querySelector('[data-e2e-native-section="favourites"]');
      const themedFrequentHeading = themedEmojiPicker.gridList.querySelector('[data-e2e-native-section="top"]');
      const themedStar = themedNativeFavourite?.querySelector(".material-symbols-outlined");
      const themedHistory = themedNativeFrequent?.querySelector(".material-symbols-outlined");
      const themedFavouriteHeadingIcon = themedFavouriteHeading?.querySelector('[class*="material-symbols-"]');
      const themedFrequentHeadingIcon = themedFrequentHeading?.querySelector('[class*="material-symbols-"]');
      const themedCategoryBlock = themedEmojiPicker.rail.querySelector('[data-arachnid-emoji-rail="categories"]');
      const themedStandardButton = themedEmojiPicker.base.querySelector(".arachnid-emoji-dock > .arachnid-emoji-rail-button");
      const themedDockSurface = themedStandardButton?.parentElement;
      const themedDockSlot = themedDockSurface?.parentElement;
      const themedStandardIcon = themedStandardButton?.firstElementChild;
      const themedDockShown = await waitFor(
        () => themedStandardButton && themedDockSurface && themedDockSlot && !themedDockSlot.hidden && !themedDockSurface.hidden,
        3000,
        25,
      );
      await Promise.all(themedStandardButton?.getAnimations().map((animation) => animation.finished) ?? []);
      const themedDockRect = themedStandardButton?.getBoundingClientRect();
      const themedDockHit = themedDockRect
        ? document.elementFromPoint(themedDockRect.left + themedDockRect.width / 2, themedDockRect.top + themedDockRect.height / 2)
        : null;
      const themedDockHitTest = Boolean(themedDockHit && themedStandardButton?.contains(themedDockHit));
      const themedInitialRailScroll = themedEmojiPicker.rail.scrollTop;
      const firstThemedCategory = themedCategoryBlock.querySelector(".arachnid-emoji-rail-button");
      const themedPartialOffset =
        firstThemedCategory.getBoundingClientRect().top - themedEmojiPicker.rail.getBoundingClientRect().bottom + 1;
      themedEmojiPicker.rail.scrollTop = Math.max(0, themedInitialRailScroll + themedPartialOffset);
      const themedBoundary = await waitFor(() => {
        const rail = themedEmojiPicker.rail.getBoundingClientRect();
        const category = firstThemedCategory.getBoundingClientRect();
        const exposedPixels = Math.max(0, Math.min(category.bottom, rail.bottom) - Math.max(category.top, rail.top));
        return exposedPixels > 0 && exposedPixels <= 1.5
          ? { exposedPixels, railBottom: rail.bottom, categoryTop: category.top, hidden: themedDockSlot.hidden }
          : null;
      }, 3000, 25);
      const themedDockAtEdge = Boolean(
        themedBoundary && await waitFor(() => !themedDockSlot.hidden && !themedDockSurface.hidden, 1000, 25),
      );
      themedEmojiPicker.rail.scrollTop = themedInitialRailScroll;
      const themedDockRestored = await waitFor(() => !themedDockSlot.hidden && !themedDockSurface.hidden, 3000, 25);
      await check(
        "тема Arachnid оставляет кнопку стандартных эмодзи видимой и доступной даже при касании разделами края рейки",
        themedDockShown && themedDockHitTest && themedDockAtEdge && themedDockRestored,
        {
          shown: themedDockShown,
          hitTarget: themedDockHit?.className ?? themedDockHit?.tagName,
          rect: themedDockRect && { top: themedDockRect.top, bottom: themedDockRect.bottom, height: themedDockRect.height },
          boundary: themedBoundary,
          availableAtEdge: themedDockAtEdge,
          restored: themedDockRestored,
        },
      );
      // Compare the actual visible dock and native preview with and without
      // the installed theme. Geometry-only checks without the theme cannot
      // catch theme rules that change the apparent footer height.
      const themedPreviewSlot = themedEmojiPicker.base.querySelector(".arachnid-emoji-preview-slot");
      const themedPreviewSurface = themedEmojiPicker.base.querySelector(".arachnid-emoji-preview-surface");
      await frame();
      await frame();
      const themedPreviewCell = themedEmojiPicker.gridList.querySelector("img.emoji")?.parentElement;
      const themedPreviewCellBox = themedPreviewCell?.getBoundingClientRect();
      themedPreviewCell?.dispatchEvent(new MouseEvent("mouseover", {
        bubbles: true,
        clientX: themedPreviewCellBox.left + themedPreviewCellBox.width / 2,
        clientY: themedPreviewCellBox.top + themedPreviewCellBox.height / 2,
      }));
      const themedPreviewShown = await waitFor(
        () => themedPreviewSlot && themedPreviewSurface && !themedPreviewSlot.hidden && !themedPreviewSurface.hidden &&
          !themedEmojiPicker.preview.hasAttribute("data-arachnid-emoji-hidden"),
        3000,
        25,
      );
      const footerGeometry = () => {
        const dock = themedDockSurface.getBoundingClientRect();
        const preview = themedPreviewSurface.getBoundingClientRect();
        return {
          dockHeight: dock.height,
          previewHeight: preview.height,
          topDelta: preview.top - dock.top,
          bottomDelta: preview.bottom - dock.bottom,
        };
      };
      let geometryWithTheme = null;
      let geometryWithoutTheme = null;
      if (themeStyle?.sheet && themedPreviewShown) {
        const wasDisabled = themeStyle.sheet.disabled;
        try {
          await frame();
          geometryWithTheme = footerGeometry();
          themeStyle.sheet.disabled = true;
          await frame();
          geometryWithoutTheme = footerGeometry();
        } finally {
          themeStyle.sheet.disabled = wasDisabled;
          await frame();
        }
      }
      const equalFooterGeometry = (geometry) => geometry &&
        Math.abs(geometry.dockHeight - geometry.previewHeight) <= 0.1 &&
        Math.abs(geometry.topDelta) <= 0.1 &&
        Math.abs(geometry.bottomDelta) <= 0.1;
      await check(
        "тема Arachnid не меняет высоту и выравнивание кнопки стандартных эмодзи и preview",
        Boolean(themedPreviewShown && equalFooterGeometry(geometryWithTheme) && equalFooterGeometry(geometryWithoutTheme) &&
          Math.abs(geometryWithTheme.dockHeight - geometryWithoutTheme.dockHeight) <= 0.1 &&
          Math.abs(geometryWithTheme.previewHeight - geometryWithoutTheme.previewHeight) <= 0.1),
        { themedPreviewShown, geometryWithTheme, geometryWithoutTheme },
      );
      const pseudoStyle = (element) => element && getComputedStyle(element, "::before");
      const nativeIconStyles = {
        favourite: themedStar && {
          sourceGlyph: themedStar.textContent.trim(),
          glyph: pseudoStyle(themedStar).content,
          size: pseudoStyle(themedStar).fontSize,
          variation: pseudoStyle(themedStar).fontVariationSettings,
          marker: themedStar.getAttribute("data-arachnid-emoji-section-icon"),
        },
        frequent: themedHistory && {
          sourceGlyph: themedHistory.textContent.trim(),
          glyph: pseudoStyle(themedHistory).content,
          size: pseudoStyle(themedHistory).fontSize,
          variation: pseudoStyle(themedHistory).fontVariationSettings,
          marker: themedHistory.getAttribute("data-arachnid-emoji-section-icon"),
        },
        favouriteHeading: themedFavouriteHeadingIcon && {
          sourceGlyph: themedFavouriteHeadingIcon.textContent.trim(),
          glyph: pseudoStyle(themedFavouriteHeadingIcon).content,
          size: pseudoStyle(themedFavouriteHeadingIcon).fontSize,
          variation: pseudoStyle(themedFavouriteHeadingIcon).fontVariationSettings,
          marker: themedFavouriteHeadingIcon.getAttribute("data-arachnid-emoji-section-heading-icon"),
        },
        frequentHeading: themedFrequentHeadingIcon && {
          sourceGlyph: themedFrequentHeadingIcon.textContent.trim(),
          glyph: pseudoStyle(themedFrequentHeadingIcon).content,
          size: pseudoStyle(themedFrequentHeadingIcon).fontSize,
          variation: pseudoStyle(themedFrequentHeadingIcon).fontVariationSettings,
          marker: themedFrequentHeadingIcon.getAttribute("data-arachnid-emoji-section-heading-icon"),
        },
        standard: themedStandardIcon && {
          sourceGlyph: themedStandardIcon.textContent.trim(),
          glyph: pseudoStyle(themedStandardIcon).content,
          size: pseudoStyle(themedStandardIcon).fontSize,
          variation: pseudoStyle(themedStandardIcon).fontVariationSettings,
          marker: themedStandardIcon.getAttribute("data-arachnid-emoji-section-icon"),
        },
      };
      themedNativeFavourite?.click();
      const nativeFavouriteActive = {
        active: themedNativeFavourite?.hasAttribute("data-active"),
        background: themedStar && getComputedStyle(themedStar).backgroundColor,
      };
      themedNativeFrequent?.click();
      const nativeFrequentActive = {
        active: themedNativeFrequent?.hasAttribute("data-active"),
        background: themedHistory && getComputedStyle(themedHistory).backgroundColor,
        previousCleared: !themedNativeFavourite?.hasAttribute("data-active"),
      };
      const themedCategories = themedEmojiPicker.rail.querySelectorAll('[data-arachnid-emoji-rail="categories"] .arachnid-emoji-rail-button');
      const themedPeople = themedEmojiPicker.rail.querySelector('.arachnid-emoji-rail-button[title="People"], .arachnid-emoji-rail-button[title="Люди"]');
      const peopleOffset = themedPeople
        ? themedPeople.getBoundingClientRect().top - themedEmojiPicker.rail.getBoundingClientRect().top + themedEmojiPicker.rail.scrollTop
        : 0;
      themedEmojiPicker.rail.scrollTop = Math.max(0, peopleOffset - 8);
      await frame();
      const peopleRect = themedPeople?.getBoundingClientRect();
      const peopleHit = peopleRect
        ? document.elementFromPoint(peopleRect.left + peopleRect.width / 2, peopleRect.top + peopleRect.height / 2)
        : null;
      const peopleHitTest = Boolean(peopleHit && themedPeople?.contains(peopleHit));
      themedPeople?.click();
      const themedPeopleActive = await waitFor(
        () => themedPeople?.hasAttribute("data-active") ? themedPeople : null,
        3000,
        25,
      );
      await check(
        "Arachnid theme: «Люди» доступна по hit-testing и переводит к началу стандартных эмодзи",
        peopleHitTest && Boolean(themedPeopleActive),
        {
          hitTarget: peopleHit?.className ?? peopleHit?.tagName,
          active: Boolean(themedPeopleActive),
          gridTop: themedEmojiPicker.grid.scrollTop,
        },
      );
      const themedLastCategory = themedCategories[themedCategories.length - 1];
      themedLastCategory?.click();
      const themedActiveCategory = await waitFor(
        () => themedLastCategory?.hasAttribute("data-active") ? themedLastCategory : null,
        3000,
        25,
      );
      const activeCategoryIcon = themedActiveCategory?.firstElementChild;
      await Promise.allSettled(activeCategoryIcon?.getAnimations().map((animation) => animation.finished) ?? []);
      const activeCategoryStyle = activeCategoryIcon && {
        active: themedActiveCategory?.hasAttribute("data-active"),
        background: getComputedStyle(activeCategoryIcon).backgroundColor,
        color: getComputedStyle(activeCategoryIcon).color,
      };
      const nativeClearedByCategory = !themedNativeFrequent?.hasAttribute("data-active");
      const themeEmojiRules =
        themeStyle?.textContent.includes('.arachnid-emoji-rail-button[data-active] > span') &&
        themeStyle?.textContent.includes('[data-arachnid-emoji-section-icon="favourites"]::before') &&
        themeStyle?.textContent.includes('[data-arachnid-emoji-section-heading-icon="favourites"]::before') &&
        themeStyle?.textContent.includes('[data-arachnid-emoji-section-heading-icon="top"]::before') &&
        themeStyle?.textContent.includes('content: "star";') &&
        themeStyle?.textContent.includes('content: "schedule";') &&
        themeStyle?.textContent.includes('content: "emoji_emotions";') &&
        themeStyle?.textContent.includes('[data-arachnid-emoji-section][data-active]');
      const gifFavoritesSearch = picker.container.querySelector(".arachnid-gifs-view .arachnid-gifs-bar > .arachnid-gifs-field");
      const searchFieldStyle = (field) => {
        if (!field) return null;
        const style = getComputedStyle(field);
        return {
          height: style.height,
          borderWidth: style.borderTopWidth,
          borderRadius: style.borderTopLeftRadius,
          fontSize: style.fontSize,
          lineHeight: style.lineHeight,
          paddingLeft: style.paddingLeft,
          textIndent: style.textIndent,
        };
      };
      const themedSearchFields = {
        emoji: searchFieldStyle(themedEmojiPicker.input),
        gifs: searchFieldStyle(picker.input),
        gifFavorites: searchFieldStyle(gifFavoritesSearch),
      };
      const searchOffset = (field, tabs) => field.getBoundingClientRect().top - tabs.getBoundingClientRect().bottom;
      const emojiTabs = themedEmojiPicker.base.querySelector('[role="tablist"]');
      const favoriteVisible = Boolean(view && !view.hidden && gifFavoritesSearch);
      const favoriteSearchTop = favoriteVisible ? searchOffset(gifFavoritesSearch, picker.tabList) : null;
      const emojiSearchTop = searchOffset(themedEmojiPicker.input, emojiTabs);
      view?.querySelector(".arachnid-gifs-bar > :first-child")?.click();
      const gifSearchShown = await waitFor(() => view?.hidden && getComputedStyle(picker.stack).display !== "none", 3000, 25);
      await frame();
      const gifSearchTop = gifSearchShown ? searchOffset(picker.input, picker.tabList) : null;
      const themedSearchRowHeight = picker.input.parentElement.getBoundingClientRect().height;
      let nativeSearchRowHeight = null;
      if (themeStyle?.sheet) {
        const wasDisabled = themeStyle.sheet.disabled;
        try {
          themeStyle.sheet.disabled = true;
          await frame();
          nativeSearchRowHeight = picker.input.parentElement.getBoundingClientRect().height;
        } finally {
          themeStyle.sheet.disabled = wasDisabled;
          await frame();
        }
      }
      nativeCategory?.click();
      const favoritesRestored = await waitFor(() => view && !view.hidden, 3000, 25);
      await check(
        "поиск GIF, избранных GIF и эмодзи расположен на одной высоте под вкладками",
        favoriteVisible && gifSearchShown && favoritesRestored &&
          Math.abs(gifSearchTop - favoriteSearchTop) <= 1 &&
          Math.abs(gifSearchTop - emojiSearchTop) <= 1 &&
          Math.abs(themedSearchRowHeight - 40) <= 1 &&
          Math.abs(nativeSearchRowHeight - 54) <= 1,
        { favoriteSearchTop, gifSearchTop, emojiSearchTop, themedSearchRowHeight, nativeSearchRowHeight, favoritesRestored },
      );
      const matchingSearchStyle = (field) =>
        field?.height === "40px" &&
        field.borderWidth === "1px" &&
        field.borderRadius === "12px" &&
        field.fontSize === "14px" &&
        field.lineHeight === "20px" &&
        field.paddingLeft === "12px" &&
        field.textIndent === "0px";
      const themeSearchRules =
        themeStyle?.textContent.includes('mdui-text-field[data-arachnid-emoji]') &&
        themeStyle?.textContent.includes('mdui-text-field[data-arachnid-gifs]') &&
        themeStyle?.textContent.includes('::part(container)') &&
        themeStyle?.textContent.includes('::part(input)') &&
        themeStyle?.textContent.includes('input[placeholder="Search for emojis..."]') &&
        themeStyle?.textContent.includes('input[placeholder="Search for GIFs..."]');
      await check(
        "поиск эмодзи и GIF оформлен как поле поиска канала",
        themeSearchRules &&
          matchingSearchStyle(themedSearchFields.emoji) &&
          matchingSearchStyle(themedSearchFields.gifs) &&
          matchingSearchStyle(themedSearchFields.gifFavorites),
        { themeSearchRules, themedSearchFields },
      );
      const opaque = (color) => color !== "rgba(0, 0, 0, 0)" && color !== "transparent";
      const activeBackground = opaque(activeCategoryStyle?.background);
      await check(
        "тема Arachnid согласует значки рейки и заголовков, сохраняя контурную звезду и активную категорию",
        themedPickerEnhanced &&
          themeEmojiRules &&
          nativeIconStyles.favourite?.sourceGlyph === "star" &&
          nativeIconStyles.favourite.glyph === '"star"' &&
          nativeIconStyles.favourite.size === "22px" &&
          /FILL.{0,5}0/.test(nativeIconStyles.favourite.variation) &&
          nativeIconStyles.favourite.marker === "favourites" &&
          nativeIconStyles.frequent?.sourceGlyph === "history" &&
          nativeIconStyles.frequent.glyph === '"schedule"' &&
          nativeIconStyles.frequent.size === "22px" &&
          /FILL.{0,5}0/.test(nativeIconStyles.frequent.variation) &&
          nativeIconStyles.frequent.marker === "top" &&
          nativeIconStyles.favouriteHeading?.sourceGlyph === "star" &&
          nativeIconStyles.favouriteHeading.glyph === '"star"' &&
          nativeIconStyles.favouriteHeading.size === "22px" &&
          /FILL.{0,5}0/.test(nativeIconStyles.favouriteHeading.variation) &&
          nativeIconStyles.favouriteHeading.marker === "favourites" &&
          nativeIconStyles.frequentHeading?.sourceGlyph === "history" &&
          nativeIconStyles.frequentHeading.glyph === '"schedule"' &&
          nativeIconStyles.frequentHeading.size === "22px" &&
          /FILL.{0,5}0/.test(nativeIconStyles.frequentHeading.variation) &&
          nativeIconStyles.frequentHeading.marker === "top" &&
          nativeIconStyles.standard?.sourceGlyph === "mood" &&
          nativeIconStyles.standard.glyph === '"emoji_emotions"' &&
          nativeIconStyles.standard.size === "22px" &&
          /FILL.{0,5}0/.test(nativeIconStyles.standard.variation) &&
          nativeIconStyles.standard.marker === "standard" &&
          nativeFavouriteActive.active &&
          opaque(nativeFavouriteActive.background) &&
          nativeFrequentActive.active &&
          opaque(nativeFrequentActive.background) &&
          nativeFrequentActive.previousCleared &&
          nativeClearedByCategory &&
          Boolean(themedActiveCategory && activeBackground),
        {
          themedPickerEnhanced,
          nativeIconStyles,
          nativeFavouriteActive,
          nativeFrequentActive,
          activeCategoryStyle,
          nativeClearedByCategory,
          themeEmojiRules,
        },
      );
      themedEmojiPicker.base.remove();
      emojiPickerState.favourites.clear();
      emojiPickerState.used.clear();
      for (const alt of savedEmojiFavourites) emojiPickerState.favourites.add(alt);
      for (const alt of savedEmojiUses) emojiPickerState.used.add(alt);

      const currentTabListProbe = document.createElement("nav");
      currentTabListProbe.setAttribute("role", "tablist");
      currentTabListProbe.style.cssText = "position:fixed;left:-10000px;top:0;width:400px;visibility:hidden;";
      for (const [title, selected] of [["GIFs", true], ["Emoji", false]]) {
        const tab = document.createElement("button");
        tab.type = "button";
        tab.setAttribute("role", "tab");
        tab.setAttribute("data-title", title);
        tab.setAttribute("aria-selected", String(selected));
        tab.textContent = title;
        currentTabListProbe.append(tab);
      }
      document.getElementById("floating").append(currentTabListProbe);
      await waitFor(
        () => {
          const style = getComputedStyle(currentTabListProbe);
          return style.display === "grid" && style.height === "56px";
        },
        3000,
        25,
      );
      const currentTabListStyle = getComputedStyle(currentTabListProbe);
      const currentTabStyle = getComputedStyle(currentTabListProbe.firstElementChild);
      await check(
        "окно GIF: современный TabGroup без legacy-класса оформлен как segmented control",
        currentTabListStyle.display === "grid" &&
          currentTabListStyle.height === "56px" &&
          currentTabListStyle.borderTopLeftRadius === "18px" &&
          currentTabStyle.height === "46px",
        {
          display: currentTabListStyle.display,
          height: currentTabListStyle.height,
          radius: currentTabListStyle.borderTopLeftRadius,
          tabHeight: currentTabStyle.height,
        },
      );
      currentTabListProbe.remove();
      const tabsStyle = getComputedStyle(picker.tabList);
      const gifTabStyle = getComputedStyle(picker.gifTab);
      const tabColumns = tabsStyle.gridTemplateColumns.trim().split(/\s+/).length;
      const indicatorX = (value) => {
        const matrix = /^matrix(?:3d)?\(([^)]+)\)$/.exec(value);
        if (!matrix) return value === "none" ? 0 : Number.NaN;
        const values = matrix[1].split(",").map(Number);
        return values.length === 16 ? values[12] : values[4];
      };
      const gifIndicatorX = indicatorX(getComputedStyle(picker.tabList, "::before").transform);
      await check(
        "окно GIF: активные GIF и Emoji оформлены как двухпозиционный segmented control",
        tabsStyle.display === "grid" &&
          tabsStyle.height === "56px" &&
          tabsStyle.borderTopLeftRadius === "18px" &&
          tabsStyle.padding === "5px" &&
          tabColumns === 2 &&
          picker.gifTab.getAttribute("aria-selected") === "true" &&
          picker.emojiTab.getAttribute("aria-selected") === "false" &&
          gifTabStyle.height === "46px" &&
          gifIndicatorX === 0,
        {
          display: tabsStyle.display,
          height: tabsStyle.height,
          radius: tabsStyle.borderTopLeftRadius,
          padding: tabsStyle.padding,
          columns: tabsStyle.gridTemplateColumns,
          gifTabHeight: gifTabStyle.height,
          gifIndicatorX,
        },
      );
      picker.emojiTab.click();
      await sleep(360);
      const emojiIndicatorX = indicatorX(getComputedStyle(picker.tabList, "::before").transform);
      await check(
        "окно GIF: после выбора Emoji сегмент перемещается вправо",
        picker.gifTab.getAttribute("aria-selected") === "false" &&
          picker.emojiTab.getAttribute("aria-selected") === "true" &&
          !picker.panel.contains(picker.stack) &&
          picker.panel.contains(picker.emojiPanel) &&
          emojiIndicatorX >= (picker.tabList.clientWidth - 10) / 2 - 1,
        {
          selected: [picker.gifTab.getAttribute("aria-selected"), picker.emojiTab.getAttribute("aria-selected")],
          gifPanelMounted: picker.panel.contains(picker.stack),
          emojiPanelMounted: picker.panel.contains(picker.emojiPanel),
          indicatorX: emojiIndicatorX,
        },
      );
      picker.gifTab.click();
      await sleep(360);
      const restoredIndicatorX = indicatorX(getComputedStyle(picker.tabList, "::before").transform);
      await check(
        "окно GIF: повторный выбор возвращает содержимое и сегмент GIF",
        picker.gifTab.getAttribute("aria-selected") === "true" &&
          picker.emojiTab.getAttribute("aria-selected") === "false" &&
          picker.panel.contains(picker.stack) &&
          !picker.panel.contains(picker.emojiPanel) &&
          Math.abs(restoredIndicatorX) < 1,
        {
          selected: [picker.gifTab.getAttribute("aria-selected"), picker.emojiTab.getAttribute("aria-selected")],
          gifPanelMounted: picker.panel.contains(picker.stack),
          emojiPanelMounted: picker.panel.contains(picker.emojiPanel),
          indicatorX: restoredIndicatorX,
        },
      );
      const [installedThemeCss, themeProvenance, activeStyles] = await Promise.all([
        fetch("/e2e/arachnid.css", { cache: "no-store" }).then((response) => {
          if (!response.ok) throw new Error(`Не удалось прочитать установленный theme.css: ${response.status}`);
          return response.text();
        }),
        fetch("/e2e/theme-provenance.json", { cache: "no-store" }).then((response) => {
          if (!response.ok) throw new Error(`Не удалось прочитать происхождение темы: ${response.status}`);
          return response.json();
        }),
        invoke("extensions_styles"),
      ]);
      const activeThemeCss = activeStyles.find((style) => style.id === "theme:arachnid")?.css;
      const themeCssProvenance = {
        artifactTheme: themeProvenance.artifactTheme,
        installedTheme: themeProvenance.installedTheme,
        dataDirectory: themeProvenance.dataDirectory,
        logDirectory: themeProvenance.logDirectory,
        artifactLogDirectory: themeProvenance.artifactLogDirectory,
        artifactCssSha256: themeProvenance.artifactCssSha256,
        installedCssSha256: themeProvenance.installedCssSha256,
        artifactThemeTreeSha256: themeProvenance.artifactThemeTreeSha256,
        installedThemeTreeSha256: themeProvenance.installedThemeTreeSha256,
        artifactAndInstalledHashesMatch:
          themeProvenance.artifactCssSha256 === themeProvenance.installedCssSha256 &&
          themeProvenance.artifactThemeTreeSha256 === themeProvenance.installedThemeTreeSha256,
        installedCssEqualsActiveStyles: installedThemeCss === activeThemeCss,
        activeStylesEqualsInjectedTag: activeThemeCss === themeStyle?.textContent,
      };
      await check(
        "arachnid: WebView2 применяет тот же CSS, что упакован в Windows-артефакт",
        themeCssProvenance.artifactAndInstalledHashesMatch &&
          themeCssProvenance.installedCssEqualsActiveStyles &&
          themeCssProvenance.activeStylesEqualsInjectedTag,
        themeCssProvenance,
        { measured: true },
      );
      // Mirror the current for-web TextChannel component tree: optional
      // ViewAsBanner, Header, then Content > main + member sidebar. This
      // structural probe verifies the production theme selectors in WebView2;
      // it is not a screenshot of the remote for-web page.
      const chatFrameProbe = document.createElement("div");
      chatFrameProbe.className = "app_body";
      chatFrameProbe.style.cssText =
        "position:fixed;left:-10000px;top:0;display:flex;width:800px;height:600px;" +
        "--gap-sm:8px;--gap-md:12px;--gap-lg:16px;" +
        "--md-sys-color-outline-variant:rgb(80 80 80 / 0.5);" +
        "--md-sys-color-on-surface:rgb(30 30 30);" +
        "--md-sys-color-on-surface-variant:rgb(120 120 120);" +
        "--md-sys-color-primary:rgb(120 160 220);" +
        "--md-sys-color-on-primary:rgb(250 250 250);" +
        "--md-sys-color-surface:rgb(250 250 250);" +
        "--md-sys-color-surface-container-high:rgb(230 230 230);" +
        "--md-sys-color-surface-container-lowest:rgb(250 250 250);" +
        "--borderRadius-full:999px;box-sizing:border-box;padding-left:12px;";
      const chatPageProbe = document.createElement("div");
      chatPageProbe.style.cssText =
        "box-sizing:border-box;flex:1 1 auto;flex-direction:column;min-width:0;min-height:0;";
      const viewAsBannerProbe = document.createElement("div");
      viewAsBannerProbe.style.cssText = "height:32px;flex:0 0 32px;";
      const chatHeaderProbe = document.createElement("div");
      chatHeaderProbe.style.cssText =
        "box-sizing:border-box;display:flex;gap:10px;flex:0 0 48px;height:48px;" +
        "margin:12px 12px 12px 0;border-radius:16px;background-color:rgb(220 0 0);";
      chatHeaderProbe.textContent = "# e2e — channel description";
      const chatHeaderSpacerProbe = document.createElement("div");
      chatHeaderSpacerProbe.style.cssText = "flex:1 1 auto;min-width:0;";
      chatHeaderProbe.append(chatHeaderSpacerProbe);
      for (let index = 0; index < 3; index++) {
        const actionProbe = document.createElement("button");
        actionProbe.type = "button";
        actionProbe.setAttribute("aria-label", `test action ${index + 1}`);
        actionProbe.style.cssText = "box-sizing:border-box;flex:0 0 40px;width:40px;height:40px;";
        chatHeaderProbe.append(actionProbe);
      }
      const chatSearchProbe = document.createElement("input");
      chatSearchProbe.placeholder = "Search messages...";
      chatHeaderProbe.append(chatSearchProbe);
      const chatContentProbe = document.createElement("div");
      chatContentProbe.style.cssText = "flex:1 1 auto;flex-direction:row;min-width:0;min-height:0;";
      const chatMainProbe = document.createElement("main");
      chatMainProbe.style.cssText =
        "box-sizing:border-box;display:flex;flex:1 1 auto;flex-direction:column;overflow:hidden;" +
        "min-width:0;min-height:0;padding-inline:12px;margin:0 12px 12px 0;" +
        "border-radius:24px;background-color:rgb(220 0 0);";
      const floatingIndicatorProbe = (position, marginBottom) => {
        const anchor = document.createElement("div");
        // Leave out a scrollbar-width strip in the top banner's containing
        // block to ensure NewMessages expands back to the chat's full bounds.
        // The bottom anchor keeps its native stretched width; main padding and
        // borders make that containing block narrower than the chat itself.
        anchor.style.cssText =
          `position:relative;height:0;flex:0 0 0;z-index:10;${position === "top" ? "width:calc(100% - 14px);" : ""}`;
        const wrapper = document.createElement("div");
        wrapper.style.cssText =
          `position:absolute;width:100%;${position === "bottom" ? "bottom:0" : "top:8px"}`;
        const pill = document.createElement("div");
        pill.style.cssText =
          "box-sizing:border-box;position:relative;display:flex;align-items:center;width:100%;height:32px;" +
          `gap:8px;padding:8px;margin-bottom:${marginBottom};animation:none;`;
        const ripple = document.createElement("md-ripple");
        const label = document.createElement("span");
        label.style.flex = "1 1 auto";
        label.textContent = "Messages";
        const action = document.createElement("span");
        action.textContent = position === "top" ? "Jump to the beginning" : "Jump to present";
        pill.append(ripple, label, action);
        if (position === "top") {
          const cancel = document.createElement("div");
          const close = document.createElement("span");
          close.className = "material-symbols-outlined";
          close.textContent = "close";
          cancel.append(close);
          pill.append(cancel);
        } else {
          // JumpToBottom's trailing Symbol differs from NewMessages' close icon.
          const arrow = document.createElement("span");
          arrow.className = "material-symbols-outlined";
          arrow.textContent = "arrow_forward";
          pill.append(arrow);
        }
        wrapper.append(pill);
        anchor.append(wrapper);
        return { anchor, pill };
      };
      // The media player may precede NewMessages; the theme must not confuse
      // that top fallback with the later JumpToBottom component.
      const chatMediaAnchorProbe = document.createElement("div");
      chatMediaAnchorProbe.className = "ap-now-anchor";
      chatMediaAnchorProbe.style.cssText = "position:relative;height:0;flex:0 0 0;";
      // A sentinel margin proves the bottom-banner fix leaves NewMessages alone.
      const chatNewMessagesProbe = floatingIndicatorProbe("top", "7px");
      const chatMessagesProbe = document.createElement("div");
      chatMessagesProbe.style.cssText = "flex:1 1 auto;min-height:0;";
      const chatJumpToBottomProbe = floatingIndicatorProbe("bottom", "var(--gap-md)");
      chatJumpToBottomProbe.anchor.style.zIndex = "30";

      const chatComposerProbe = document.createElement("div");
      // Keep the upstream composer bottom inset as a baseline; the theme only
      // removes JumpToBottom's extra margin above the composer.
      chatComposerProbe.style.cssText =
        "display:flex;flex:0 0 auto;gap:var(--gap-md);margin:0 0 12px 0;";
      const chatComposerSurfaceProbe = document.createElement("div");
      // Keep a taller cross-axis than the 40px controls so bottom alignment
      // would produce measurable offsets instead of a false-positive center.
      chatComposerSurfaceProbe.style.cssText =
        "box-sizing:border-box;display:flex;align-items:stretch;flex:1 1 auto;min-width:0;" +
        "height:56px;min-height:56px;padding:4px 12px;border-radius:28px;" +
        "background-color:rgb(220 0 0);";
      const chatStartControlProbe = document.createElement("div");
      chatStartControlProbe.style.cssText =
        "box-sizing:border-box;display:flex;align-items:flex-end;justify-content:center;flex:0 0 42px;width:42px;";
      const chatStartButtonProbe = document.createElement("button");
      chatStartButtonProbe.style.cssText = "box-sizing:border-box;width:40px;height:40px;";
      chatStartControlProbe.append(chatStartButtonProbe);
      const chatEditorRootProbe = document.createElement("div");
      chatEditorRootProbe.style.cssText =
        "box-sizing:border-box;display:flex;flex:1 1 auto;height:24px;min-width:0;";
      const chatEditorProbe = document.createElement("div");
      chatEditorProbe.className = "cm-editor";
      chatEditorProbe.style.cssText = "box-sizing:border-box;width:100%;height:24px;";
      chatEditorRootProbe.append(chatEditorProbe);
      const chatEndControlProbe = document.createElement("div");
      chatEndControlProbe.style.cssText =
        "box-sizing:border-box;display:flex;align-items:flex-end;justify-content:center;flex:0 0 42px;width:42px;";
      const chatEndButtonProbe = document.createElement("button");
      chatEndButtonProbe.style.cssText = "box-sizing:border-box;width:40px;height:40px;";
      chatEndControlProbe.append(chatEndButtonProbe);
      chatComposerSurfaceProbe.append(
        chatStartControlProbe,
        chatEditorRootProbe,
        chatEndControlProbe,
      );

      const chatSendButtonProbe = document.createElement("button");
      chatSendButtonProbe.type = "button";
      chatSendButtonProbe.style.cssText =
        "box-sizing:border-box;flex:0 0 48px;width:48px;height:56px;border-radius:28px;" +
        "background-color:rgb(120 160 220);";
      const chatSendSymbolProbe = document.createElement("span");
      chatSendSymbolProbe.className = "material-symbols-outlined";
      chatSendSymbolProbe.textContent = "send";
      chatSendButtonProbe.append(chatSendSymbolProbe);
      chatComposerProbe.append(chatComposerSurfaceProbe, chatSendButtonProbe);
      chatMainProbe.append(
        chatMediaAnchorProbe,
        chatNewMessagesProbe.anchor,
        chatMessagesProbe,
        chatJumpToBottomProbe.anchor,
        chatComposerProbe,
      );
      const memberSidebarProbe = document.createElement("div");
      memberSidebarProbe.style.cssText =
        "box-sizing:border-box;width:160px;flex:0 0 160px;overflow-y:auto;";
      const memberContentProbe = document.createElement("div");
      memberContentProbe.style.cssText =
        "box-sizing:border-box;width:100%;min-height:100%;display:flex;flex-direction:column;";
      const memberHeadingProbe = document.createElement("div");
      memberHeadingProbe.style.cssText = "margin-top:12px;margin-left:14px;margin-bottom:-12px;";
      memberHeadingProbe.textContent = "3 members online";
      const memberListProbe = document.createElement("div");
      memberListProbe.style.cssText = "box-sizing:border-box;width:100%;padding-top:28px;";
      const memberCategoryProbe = document.createElement("div");
      memberCategoryProbe.style.cssText = "height:18px;line-height:18px;";
      memberCategoryProbe.textContent = "Online — 1";
      memberListProbe.append(memberCategoryProbe);
      memberContentProbe.append(memberHeadingProbe, memberListProbe);
      memberSidebarProbe.append(memberContentProbe);

      // Exercise the injected document-level click bridge against the same
      // Header > Content > main + sidebar shape as TextChannel. The small
      // controlled-state adapter models the real SearchBox onChange contract:
      // nonempty header input opens search, and each committed query refreshes
      // the results area.
      let channelSearchState = { state: "default", query: "" };
      let searchResultsProbe = null;
      let searchWideProbe = null;
      let lateSearchResultProbe = null;
      const renderChannelSidebar = (query) => {
        const wasSearch = channelSearchState.state === "search";
        channelSearchState = query === "" ? { state: "default", query: "" } : { state: "search", query };
        memberSidebarProbe.style.width = channelSearchState.state === "search" ? "360px" : "160px";
        if (channelSearchState.state === "default") {
          searchResultsProbe = null;
          memberSidebarProbe.replaceChildren(memberContentProbe);
          return;
        }
        if (wasSearch && searchResultsProbe?.isConnected) {
          searchResultsProbe.textContent = `Result for: ${query}`;
          lateSearchResultProbe = document.createElement("div");
          lateSearchResultProbe.textContent = `Additional result for: ${query}`;
          searchWideProbe?.append(lateSearchResultProbe);
          return;
        }
        const wideSidebar = document.createElement("div");
        wideSidebar.style.cssText =
          "box-sizing:border-box;width:360px;min-height:100%;padding-right:12px;";
        const sidebarTitle = document.createElement("div");
        sidebarTitle.style.cssText = "box-sizing:border-box;padding:12px;";
        sidebarTitle.textContent = "Search Results";
        const sortRow = document.createElement("div");
        sortRow.style.cssText = "display:flex;gap:4px;";
        for (const [index, label] of ["Актуальные", "Последние", "Старые"].entries()) {
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = label;
          if (index === 1) button.setAttribute("aria-pressed", "true");
          sortRow.append(button);
        }
        const searchResults = document.createElement("div");
        searchResults.dataset.e2eSearchResults = "";
        searchResults.style.minHeight = "700px";
        searchResults.textContent = `Result for: ${query}`;
        searchResultsProbe = searchResults;
        searchWideProbe = wideSidebar;
        wideSidebar.append(sidebarTitle, sortRow, searchResults);
        memberSidebarProbe.replaceChildren(wideSidebar);
      };
      chatSearchProbe.addEventListener("change", () => renderChannelSidebar(chatSearchProbe.value));
      const voiceCallCardProbe = document.createElement("div");
      // TextChannel may render this before <main>; sidebar discovery must use
      // the sibling after <main>, not the first non-main child.
      voiceCallCardProbe.style.display = "none";
      chatContentProbe.append(voiceCallCardProbe, chatMainProbe, memberSidebarProbe);
      chatPageProbe.append(viewAsBannerProbe, chatHeaderProbe, chatContentProbe);
      chatFrameProbe.append(chatPageProbe);
      document.body.append(chatFrameProbe);
      await frame();
      await frame();
      const hasSvgMask = (style) =>
        [style.getPropertyValue("mask-image"), style.getPropertyValue("-webkit-mask-image")].some(
          (image) => image.includes("data:image/svg+xml"),
        );
      const readChatFrameMetrics = () => {
        const chatPageStyle = getComputedStyle(chatPageProbe);
        const chatContentStyle = getComputedStyle(chatContentProbe);
        const chatHeaderStyle = getComputedStyle(chatHeaderProbe);
        const chatMainStyle = getComputedStyle(chatMainProbe);
        const memberSidebarStyle = getComputedStyle(memberSidebarProbe);
        const memberContentStyle = getComputedStyle(memberContentProbe);
        const memberListStyle = getComputedStyle(memberListProbe);
        const chatComposerStyle = getComputedStyle(chatComposerProbe);
        const chatComposerSurfaceStyle = getComputedStyle(chatComposerSurfaceProbe);
        const chatNewMessagesStyle = getComputedStyle(chatNewMessagesProbe.pill);
        const chatJumpToBottomStyle = getComputedStyle(chatJumpToBottomProbe.pill);
        const chatStartControlStyle = getComputedStyle(chatStartControlProbe);
        const chatEndControlStyle = getComputedStyle(chatEndControlProbe);
        const chatSendButtonStyle = getComputedStyle(chatSendButtonProbe);
        const searchButtonStyle = getComputedStyle(chatSearchProbe);
        const searchIconStyle = getComputedStyle(chatHeaderProbe, "::after");
        const actionGroupStyle = getComputedStyle(chatHeaderProbe, "::before");
        const headerBox = chatHeaderProbe.getBoundingClientRect();
        const mainBox = chatMainProbe.getBoundingClientRect();
        const newMessagesBox = chatNewMessagesProbe.pill.getBoundingClientRect();
        const newMessagesContainerBox = chatNewMessagesProbe.pill.parentElement.getBoundingClientRect();
        const memberBox = memberSidebarProbe.getBoundingClientRect();
        const memberContentBox = memberContentProbe.getBoundingClientRect();
        const memberHeadingBox = memberHeadingProbe.getBoundingClientRect();
        const memberListBox = memberListProbe.getBoundingClientRect();
        const memberCategoryBox = memberCategoryProbe.getBoundingClientRect();
        const composerBox = chatComposerProbe.getBoundingClientRect();
        const composerSurfaceBox = chatComposerSurfaceProbe.getBoundingClientRect();
        const jumpToBottomBox = chatJumpToBottomProbe.pill.getBoundingClientRect();
        const jumpToBottomContainer =
          chatJumpToBottomProbe.pill.offsetParent ?? chatJumpToBottomProbe.pill.parentElement;
        const jumpToBottomContainerBox = jumpToBottomContainer.getBoundingClientRect();
        const startButtonBox = chatStartButtonProbe.getBoundingClientRect();
        const editorBox = chatEditorProbe.getBoundingClientRect();
        const endButtonBox = chatEndButtonProbe.getBoundingClientRect();
        const sendButtonBox = chatSendButtonProbe.getBoundingClientRect();
        const searchButtonBox = chatSearchProbe.getBoundingClientRect();
        const verticalCenterOffset = (box, container) =>
          Math.round(
            (box.top + box.height / 2 - container.top - container.height / 2) * 100,
          ) / 100;
        const composerMarginBottom = Number.parseFloat(chatComposerStyle.marginBottom);
        const composerFootprintHeight = composerBox.height + composerMarginBottom;
        const composerFootprintCenter = composerBox.top + composerFootprintHeight / 2;
        return {
          hostPaddingLeft: getComputedStyle(chatFrameProbe).paddingLeft,
          pageDisplay: chatPageStyle.display,
          pageBorderWidth: chatPageStyle.borderTopWidth,
          pageColumnGap: chatPageStyle.columnGap,
          contentDisplay: chatContentStyle.display,
          headerGridRow: chatHeaderStyle.gridRowStart,
          headerGridColumn: chatHeaderStyle.gridColumnStart,
          headerBorderWidths: [
            chatHeaderStyle.borderTopWidth,
            chatHeaderStyle.borderRightWidth,
            chatHeaderStyle.borderBottomWidth,
            chatHeaderStyle.borderLeftWidth,
          ],
          headerMargins: [
            chatHeaderStyle.marginTop,
            chatHeaderStyle.marginRight,
            chatHeaderStyle.marginBottom,
            chatHeaderStyle.marginLeft,
          ],
          headerRadii: [
            chatHeaderStyle.borderTopLeftRadius,
            chatHeaderStyle.borderTopRightRadius,
          ],
          headerHeight: Math.round(headerBox.height * 100) / 100,
          composerSurfaceHeight: Math.round(composerSurfaceBox.height * 100) / 100,
          headerMatchesComposerSurface:
            Math.abs(headerBox.height - composerSurfaceBox.height) < 0.5,
          actionGroupSize: [
            Number.parseFloat(actionGroupStyle.width),
            Number.parseFloat(actionGroupStyle.height),
          ],
          actionGroupRadius: actionGroupStyle.borderTopLeftRadius,
          actionGroupBackground: actionGroupStyle.backgroundColor,
          actionGroupBorderWidth: actionGroupStyle.borderTopWidth,
          actionGroupEndInset:
            Number.parseFloat(actionGroupStyle.right) +
            Number.parseFloat(chatHeaderStyle.borderRightWidth),
          actionGroupDividerVisible:
            actionGroupStyle.backgroundImage.includes("linear-gradient"),
          searchButtonEndInset:
            Math.round((headerBox.right - searchButtonBox.right) * 100) / 100,
          searchIconRightInset: Number.parseFloat(searchIconStyle.right),
          searchButtonSize: [
            Math.round(searchButtonBox.width * 100) / 100,
            Math.round(searchButtonBox.height * 100) / 100,
          ],
          searchButtonRadius: [
            searchButtonStyle.borderTopLeftRadius,
            searchButtonStyle.borderTopRightRadius,
          ],
          searchButtonCursor: searchButtonStyle.cursor,
          searchButtonIconVisible: hasSvgMask(searchIconStyle),
          mainGridRow: chatMainStyle.gridRowStart,
          mainGridColumn: chatMainStyle.gridColumnStart,
          mainBorderWidths: [
            chatMainStyle.borderTopWidth,
            chatMainStyle.borderRightWidth,
            chatMainStyle.borderBottomWidth,
            chatMainStyle.borderLeftWidth,
          ],
          mainMargins: [
            chatMainStyle.marginTop,
            chatMainStyle.marginRight,
            chatMainStyle.marginBottom,
            chatMainStyle.marginLeft,
          ],
          mainBottomRadii: [
            chatMainStyle.borderBottomLeftRadius,
            chatMainStyle.borderBottomRightRadius,
          ],
          mainBackground: chatMainStyle.backgroundColor,
          mainPaddingTop: chatMainStyle.paddingTop,
          mainPanelHeight: Math.round(mainBox.height * 100) / 100,
          memberGridRow: memberSidebarStyle.gridRowStart,
          memberGridRowEnd: memberSidebarStyle.gridRowEnd,
          memberGridColumn: memberSidebarStyle.gridColumnStart,
          memberBorderWidths: [
            memberSidebarStyle.borderTopWidth,
            memberSidebarStyle.borderRightWidth,
            memberSidebarStyle.borderBottomWidth,
            memberSidebarStyle.borderLeftWidth,
          ],
          memberRadii: [
            memberSidebarStyle.borderTopLeftRadius,
            memberSidebarStyle.borderTopRightRadius,
            memberSidebarStyle.borderBottomRightRadius,
            memberSidebarStyle.borderBottomLeftRadius,
          ],
          memberBackground: memberSidebarStyle.backgroundColor,
          memberPanelWidth: Math.round(memberBox.width * 100) / 100,
          memberPanelHeight: Math.round(memberBox.height * 100) / 100,
          memberPanelTopDelta: Math.round((memberBox.top - headerBox.top) * 100) / 100,
          memberPanelBottomDelta: Math.round((memberBox.bottom - mainBox.bottom) * 100) / 100,
          memberPanelHeightMatchesHeaderAndMain:
            Math.abs(memberBox.height - headerBox.height - mainBox.height) < 0.5,
          memberContentTop: memberContentStyle.top,
          memberContentTopOffset: Math.round((memberContentBox.top - memberBox.top) * 100) / 100,
          memberHeadingTopOffset: Math.round((memberHeadingBox.top - memberBox.top) * 100) / 100,
          memberHeadingTopFromHeader: Math.round((memberHeadingBox.top - headerBox.top) * 100) / 100,
          memberListMarginTop: memberListStyle.marginTop,
          memberListGapAfterHeading: Math.round((memberListBox.top - memberHeadingBox.bottom) * 100) / 100,
          memberCategoryTopAfterHeading: Math.round((memberCategoryBox.top - memberHeadingBox.top) * 100) / 100,
          memberPanelMarked: memberSidebarProbe.hasAttribute("data-arachnid-member-sidebar"),
          memberHeadingMarked: memberHeadingProbe.hasAttribute("data-arachnid-member-heading"),
          memberListMarked: memberListProbe.hasAttribute("data-arachnid-member-list"),
          headerAndMainAligned:
            Math.abs(headerBox.left - mainBox.left) < 0.5 &&
            Math.abs(headerBox.right - mainBox.right) < 0.5,
          headerTouchesMain: Math.abs(headerBox.bottom - mainBox.top) < 0.5,
          memberStartsBesideHeader: Math.abs(memberBox.top - headerBox.top) < 0.5,
          memberEndsBesideMain: Math.abs(memberBox.bottom - mainBox.bottom) < 0.5,
          memberGap: Math.round((memberBox.left - mainBox.right) * 100) / 100,
          composerSeparator: chatComposerStyle.borderTopWidth,
          composerHeight: Math.round(composerBox.height * 100) / 100,
          composerFootprintHeight: Math.round(composerFootprintHeight * 100) / 100,
          composerPaddingTop: chatComposerStyle.paddingTop,
          composerMarginBottom: chatComposerStyle.marginBottom,
          composerSurfaceHeight: Math.round(composerSurfaceBox.height * 100) / 100,
          composerSurfaceTopInset: Math.round((composerSurfaceBox.top - composerBox.top) * 100) / 100,
          composerFootprintCenterOffset:
            Math.round(
              (composerSurfaceBox.top + composerSurfaceBox.height / 2 - composerFootprintCenter) *
                100,
            ) / 100,
          composerBottomGap:
            Math.round(
              (mainBox.bottom - Number.parseFloat(chatMainStyle.borderBottomWidth) -
                composerSurfaceBox.bottom) *
                100,
            ) / 100,
          jumpToComposerGap:
            Math.round((composerBox.top - jumpToBottomBox.bottom) * 100) / 100,
          jumpToInputGap:
            Math.round((composerSurfaceBox.top - jumpToBottomBox.bottom) * 100) / 100,
          jumpToBottomMargin: chatJumpToBottomStyle.marginBottom,
          jumpToBottomMarked: chatJumpToBottomProbe.pill.hasAttribute("data-arachnid-jump-to-bottom"),
          jumpToBottomPosition: chatJumpToBottomStyle.position,
          jumpToBottomFillsMain:
            Math.abs(jumpToBottomBox.left - mainBox.left) < 0.5 &&
            Math.abs(jumpToBottomBox.right - mainBox.right) < 0.5,
          jumpToBottomFillsHeader:
            Math.abs(jumpToBottomBox.left - headerBox.left) < 0.5 &&
            Math.abs(jumpToBottomBox.right - headerBox.right) < 0.5,
          jumpToBottomWidth: Math.round(jumpToBottomBox.width * 100) / 100,
          jumpToBottomContainerWidth:
            Math.round(jumpToBottomContainerBox.width * 100) / 100,
          newMessagesMargin: chatNewMessagesStyle.marginBottom,
          newMessagesMarked: chatNewMessagesProbe.pill.hasAttribute("data-arachnid-new-messages"),
          newMessagesPosition: chatNewMessagesStyle.position,
          newMessagesFillsMain:
            Math.abs(newMessagesBox.left - mainBox.left) < 0.5 &&
            Math.abs(newMessagesBox.right - mainBox.right) < 0.5,
          newMessagesFillsHeader:
            Math.abs(newMessagesBox.left - headerBox.left) < 0.5 &&
            Math.abs(newMessagesBox.right - headerBox.right) < 0.5,
          newMessagesWidth: Math.round(newMessagesBox.width * 100) / 100,
          newMessagesContainerWidth: Math.round(newMessagesContainerBox.width * 100) / 100,
          mainWidth: Math.round(mainBox.width * 100) / 100,
          composerAlignItems: chatComposerStyle.alignItems,
          composerSurfaceAlignItems: chatComposerSurfaceStyle.alignItems,
          composerSurfaceRadius: chatComposerSurfaceStyle.borderTopLeftRadius,
          composerSurfaceBackground: chatComposerSurfaceStyle.backgroundColor,
          composerControlAlignItems: [
            chatStartControlStyle.alignItems,
            chatEndControlStyle.alignItems,
          ],
          composerControlCenterOffsets: [
            verticalCenterOffset(startButtonBox, composerSurfaceBox),
            verticalCenterOffset(editorBox, composerSurfaceBox),
            verticalCenterOffset(endButtonBox, composerSurfaceBox),
            verticalCenterOffset(sendButtonBox, composerSurfaceBox),
          ],
          sendButtonSize: [
            Math.round(sendButtonBox.width * 100) / 100,
            Math.round(sendButtonBox.height * 100) / 100,
          ],
          sendButtonRadii: [
            chatSendButtonStyle.borderTopLeftRadius,
            chatSendButtonStyle.borderTopRightRadius,
            chatSendButtonStyle.borderBottomRightRadius,
            chatSendButtonStyle.borderBottomLeftRadius,
          ],
        };
      };
      const chatFrameMetrics = readChatFrameMetrics();
      viewAsBannerProbe.remove();
      await frame();
      await frame();
      const chatFrameNoBannerMetrics = readChatFrameMetrics();

      // Click the real icon-shaped header input, then type only in the newly
      // inserted side-panel field. Its change is forwarded through the native
      // SearchBox contract and refreshes the modeled result list.
      chatSearchProbe.click();
      let channelSearchInput = await waitFor(
        () => memberSidebarProbe.querySelector("[data-arachnid-channel-search-input]"),
        3000,
        25,
      );
      const sidebarOpenedByClick = Boolean(channelSearchInput) &&
        channelSearchState.state === "search" &&
        memberSidebarProbe.hasAttribute("data-arachnid-search-sidebar") &&
        channelSearchInput.value === "" &&
        document.activeElement === channelSearchInput &&
        channelSearchInput.closest("[data-arachnid-search-sidebar]") === memberSidebarProbe;
      const sidebarOpenDetails = {
        inputFound: Boolean(channelSearchInput),
        state: channelSearchState.state,
        initialQuery: channelSearchState.query,
        fieldIsInSidebar: channelSearchInput?.closest("[data-arachnid-search-sidebar]") === memberSidebarProbe,
        fieldValue: channelSearchInput?.value,
        fieldFocused: document.activeElement === channelSearchInput,
      };
      await check(
        "поиск: нажатие на кнопку-лупу открывает боковую панель с пустым полем",
        sidebarOpenedByClick,
        sidebarOpenDetails,
      );

      const sidebarQuery = "stoat search query 42";
      if (channelSearchInput) {
        channelSearchInput.value = sidebarQuery;
        channelSearchInput.dispatchEvent(new Event("input", { bubbles: true }));
      }
      const sidebarQueryUpdated = await waitFor(
        () =>
          channelSearchState.state === "search" &&
          channelSearchState.query === sidebarQuery &&
          searchResultsProbe?.textContent === `Result for: ${sidebarQuery}`,
        3000,
        25,
      );
      channelSearchInput = memberSidebarProbe.querySelector("[data-arachnid-channel-search-input]");
      const searchPanelStyle = getComputedStyle(memberSidebarProbe);
      const searchPanelBox = memberSidebarProbe.getBoundingClientRect();
      const searchHeaderBox = chatHeaderProbe.getBoundingClientRect();
      const searchMainBox = chatMainProbe.getBoundingClientRect();
      const searchFieldBox = channelSearchInput?.closest("[data-arachnid-channel-search-field]")?.getBoundingClientRect();
      const searchInputBox = channelSearchInput?.getBoundingClientRect();
      const searchCloseButton = memberSidebarProbe.querySelector("[data-arachnid-channel-search-close]");
      const searchCloseStyle = searchCloseButton ? getComputedStyle(searchCloseButton) : null;
      const searchCloseBox = searchCloseButton?.getBoundingClientRect();
      const searchTitleProbe = memberSidebarProbe.querySelector("[data-arachnid-search-title]");
      const searchTitleStyle = searchTitleProbe ? getComputedStyle(searchTitleProbe) : null;
      const searchTitleBox = searchTitleProbe?.getBoundingClientRect();
      const searchSortProbe = memberSidebarProbe.querySelector("[data-arachnid-search-sort]");
      const searchSortStyle = searchSortProbe ? getComputedStyle(searchSortProbe) : null;
      const searchSortBox = searchSortProbe?.getBoundingClientRect();
      const searchSortTrackStyle = searchSortProbe ? getComputedStyle(searchSortProbe, "::before") : null;
      const searchSortButtons = searchSortProbe ? [...searchSortProbe.children] : [];
      const searchSortButtonBoxes = searchSortButtons.map((button) => button.getBoundingClientRect());
      const searchSortActiveIndex = searchSortButtons.findIndex(
        (button) => button.getAttribute("aria-pressed") === "true",
      );
      const searchSortActiveStyle = searchSortActiveIndex >= 0
        ? getComputedStyle(searchSortButtons[searchSortActiveIndex])
        : null;
      const searchWideStyle = searchSortProbe?.parentElement
        ? getComputedStyle(searchSortProbe.parentElement)
        : null;
      const searchResultsContainer = await waitFor(() => {
        const container = memberSidebarProbe.querySelector("[data-arachnid-search-results]");
        return container && (!lateSearchResultProbe || container.contains(lateSearchResultProbe))
          ? container
          : null;
      }, 1500, 25);
      const searchResultsStyle = searchResultsContainer ? getComputedStyle(searchResultsContainer) : null;
      const searchResultsBox = searchResultsContainer?.getBoundingClientRect();
      const searchPanelCenter = (searchPanelBox.left + searchPanelBox.right) / 2;
      const searchSortTopBeforeScroll = searchSortBox?.top ?? 0;
      if (searchResultsContainer) searchResultsContainer.scrollTop = 48;
      await frame();
      const resultsScrollIsolated = Boolean(
        searchResultsContainer?.scrollTop > 0 &&
        memberSidebarProbe.scrollTop === 0 &&
        Math.abs((searchSortProbe?.getBoundingClientRect().top ?? 0) - searchSortTopBeforeScroll) < 0.5,
      );
      if (searchResultsContainer) searchResultsContainer.scrollTop = 0;
      const searchGeometry = {
        state: channelSearchState.state,
        query: channelSearchState.query,
        result: searchResultsProbe?.textContent,
        panelWidth: Math.round(searchPanelBox.width * 100) / 100,
        panelHeight: Math.round(searchPanelBox.height * 100) / 100,
        panelTopDelta: Math.round((searchPanelBox.top - searchHeaderBox.top) * 100) / 100,
        panelBottomDelta: Math.round((searchPanelBox.bottom - searchMainBox.bottom) * 100) / 100,
        panelHeightMatchesHeaderAndMain:
          Math.abs(searchPanelBox.height - searchHeaderBox.height - searchMainBox.height) < 0.5,
        resultsTopInset: searchResultsBox
          ? Math.round((searchResultsBox.top - searchPanelBox.top) * 100) / 100
          : null,
        resultsTopDeltaFromHeader: searchResultsBox
          ? Math.round((searchResultsBox.top - searchHeaderBox.top) * 100) / 100
          : null,
        panelGap: Math.round((searchPanelBox.left - searchMainBox.right) * 100) / 100,
        panelBorderWidths: [
          searchPanelStyle.borderTopWidth,
          searchPanelStyle.borderRightWidth,
          searchPanelStyle.borderBottomWidth,
          searchPanelStyle.borderLeftWidth,
        ],
        panelRadius: searchPanelStyle.borderTopLeftRadius,
        panelBackground: searchPanelStyle.backgroundColor,
        panelOverflowY: searchPanelStyle.overflowY,
        panelScrollbarGutter: searchPanelStyle.scrollbarGutter,
        panelScrollHeight: memberSidebarProbe.scrollHeight,
        panelClientHeight: memberSidebarProbe.clientHeight,
        resultsOverflowY: searchResultsStyle?.overflowY ?? null,
        resultsScrollbarGutter: searchResultsStyle?.scrollbarGutter ?? null,
        resultsBorderTopWidth: searchResultsStyle?.borderTopWidth ?? null,
        resultsBorderTopColor: searchResultsStyle?.borderTopColor ?? null,
        resultsScrollHeight: searchResultsContainer?.scrollHeight ?? 0,
        resultsClientHeight: searchResultsContainer?.clientHeight ?? 0,
        resultsScrollIsolated,
        resultsInResultsContainer: searchResultsProbe?.parentElement === searchResultsContainer,
        lateResultInResultsContainer: lateSearchResultProbe?.parentElement === searchResultsContainer,
        sortResultsGap: searchResultsBox && searchSortBox
          ? Math.round((searchResultsBox.top - searchSortBox.bottom) * 100) / 100
          : null,
        widePaddingRight: searchWideStyle?.paddingRight ?? null,
        fieldCenterOffset: searchFieldBox
          ? Math.round(((searchFieldBox.left + searchFieldBox.right) / 2 - searchPanelCenter) * 100) / 100
          : null,
        titleCenterOffset: searchTitleBox
          ? Math.round(((searchTitleBox.left + searchTitleBox.right) / 2 - searchPanelCenter) * 100) / 100
          : null,
        titleTextAlign: searchTitleStyle?.textAlign ?? null,
        sortCenterOffset: searchSortBox
          ? Math.round(((searchSortBox.left + searchSortBox.right) / 2 - searchPanelCenter) * 100) / 100
          : null,
        sortMarked: Boolean(searchSortProbe),
        sortDisplay: searchSortStyle?.display ?? null,
        sortHeight: searchSortBox ? Math.round(searchSortBox.height * 100) / 100 : null,
        sortRadius: searchSortStyle?.borderTopLeftRadius ?? null,
        sortBackground: searchSortStyle?.backgroundColor ?? null,
        sortTrackBackground: searchSortTrackStyle?.backgroundColor ?? null,
        sortActiveIndex: searchSortActiveIndex,
        sortActiveColor: searchSortActiveStyle?.color ?? null,
        sortButtonLabels: searchSortButtons.map((button) => button.textContent.trim()),
        sortButtonHeights: searchSortButtonBoxes.map((box) => Math.round(box.height * 100) / 100),
        sortButtonWidths: searchSortButtonBoxes.map((box) => Math.round(box.width * 100) / 100),
        fieldTopInset: searchFieldBox ? Math.round((searchFieldBox.top - searchPanelBox.top) * 100) / 100 : null,
        inputTopInset: searchInputBox ? Math.round((searchInputBox.top - searchPanelBox.top) * 100) / 100 : null,
        inputSize: searchInputBox
          ? [Math.round(searchInputBox.width * 100) / 100, Math.round(searchInputBox.height * 100) / 100]
          : null,
        inputInSearchPanel: channelSearchInput?.closest("[data-arachnid-search-sidebar]") === memberSidebarProbe,
        resultsInSearchPanel: searchResultsProbe?.closest("[data-arachnid-search-sidebar]") === memberSidebarProbe,
        resultsTopMovesWithPanel:
          searchResultsBox !== null &&
          searchResultsBox !== undefined &&
          Math.abs(
            searchResultsBox.top - searchPanelBox.top -
              (searchResultsBox.top - searchHeaderBox.top),
          ) < 0.5,
        resultsVisibleBeforeMainBottom:
          searchResultsBox !== null &&
          searchResultsBox !== undefined &&
          searchResultsBox.top < searchMainBox.bottom,
        closeButtonVisible:
          Boolean(searchCloseButton) &&
          searchCloseStyle?.display === "flex" &&
          Boolean(searchCloseBox?.width && searchCloseBox?.height),
        closeButtonSize: searchCloseBox
          ? [Math.round(searchCloseBox.width * 100) / 100, Math.round(searchCloseBox.height * 100) / 100]
          : null,
        closeButtonBorderWidth: searchCloseStyle?.borderTopWidth ?? null,
        closeButtonRadius: searchCloseStyle?.borderTopLeftRadius ?? null,
        closeButtonCursor: searchCloseStyle?.cursor ?? null,
        closeButtonLabel: searchCloseButton?.getAttribute("aria-label") ?? null,
        closeIconText: searchCloseButton?.querySelector(".material-symbols-outlined")?.textContent.trim() ?? null,
      };
      await check(
        "поиск: запрос из поля панели передаётся поиску и обновляет результаты",
        sidebarQueryUpdated && channelSearchInput?.value === sidebarQuery,
        { ...searchGeometry, forwarded: sidebarQueryUpdated },
      );
      await check(
        "поиск: сортировка и содержимое центрированы с учётом скроллбара; крестик видим",
        searchGeometry.panelWidth === 360 &&
          searchGeometry.panelHeightMatchesHeaderAndMain &&
          Math.abs(searchGeometry.panelTopDelta) < 0.5 &&
          Math.abs(searchGeometry.panelBottomDelta) < 0.5 &&
          searchGeometry.panelGap === 12 &&
          searchGeometry.panelBorderWidths.every((width) => width === "1px") &&
          searchGeometry.panelRadius === "18px" &&
          searchGeometry.panelBackground === "rgb(250, 250, 250)" &&
          searchGeometry.panelOverflowY === "hidden" &&
          searchGeometry.panelScrollbarGutter === "auto" &&
          searchGeometry.resultsOverflowY === "auto" &&
          searchGeometry.resultsScrollbarGutter === "stable" &&
          searchGeometry.resultsBorderTopWidth === "1px" &&
          searchGeometry.resultsBorderTopColor !== "rgba(0, 0, 0, 0)" &&
          searchGeometry.resultsScrollHeight > searchGeometry.resultsClientHeight &&
          searchGeometry.resultsScrollIsolated &&
          searchGeometry.resultsInResultsContainer &&
          searchGeometry.lateResultInResultsContainer &&
          searchGeometry.sortResultsGap >= 8 &&
          searchGeometry.sortResultsGap <= 20 &&
          searchGeometry.widePaddingRight === "0px" &&
          Math.abs(searchGeometry.fieldCenterOffset) < 0.5 &&
          Math.abs(searchGeometry.titleCenterOffset) < 0.5 &&
          searchGeometry.titleTextAlign === "center" &&
          Math.abs(searchGeometry.sortCenterOffset) < 0.5 &&
          searchGeometry.sortMarked &&
          searchGeometry.sortDisplay === "grid" &&
          searchGeometry.sortHeight === 56 &&
          searchGeometry.sortRadius === "18px" &&
          searchGeometry.sortTrackBackground === "rgb(120, 160, 220)" &&
          searchGeometry.sortActiveIndex === 1 &&
          searchGeometry.sortActiveColor === "rgb(250, 250, 250)" &&
          searchGeometry.sortButtonLabels.join() === "Актуальные,Последние,Старые" &&
          searchGeometry.sortButtonHeights.every((height) => height === 46) &&
          Math.max(...searchGeometry.sortButtonWidths) - Math.min(...searchGeometry.sortButtonWidths) < 0.5 &&
          searchGeometry.fieldTopInset === 1 &&
          searchGeometry.inputTopInset === 13 &&
          searchGeometry.inputSize?.[0] >= 240 &&
          searchGeometry.inputSize?.[1] === 40 &&
          searchGeometry.inputInSearchPanel &&
          searchGeometry.resultsInSearchPanel &&
          searchGeometry.resultsTopMovesWithPanel &&
          Math.abs(searchGeometry.resultsTopDeltaFromHeader - searchGeometry.resultsTopInset) < 0.5 &&
          searchGeometry.resultsTopInset < 180 &&
          searchGeometry.resultsVisibleBeforeMainBottom &&
          searchGeometry.resultsTopInset > searchGeometry.inputTopInset + searchGeometry.inputSize[1] &&
          searchGeometry.closeButtonVisible &&
          searchGeometry.closeButtonSize?.[0] === 40 &&
          searchGeometry.closeButtonSize?.[1] === 40 &&
          searchGeometry.closeButtonBorderWidth === "1px" &&
          searchGeometry.closeButtonRadius === "14px" &&
          searchGeometry.closeButtonCursor === "pointer" &&
          searchGeometry.closeButtonLabel === "Close search" &&
          searchGeometry.closeIconText === "close",
        searchGeometry,
        { measured: true },
      );

      searchCloseButton?.click();
      const membersRestored = await waitFor(
        () =>
          channelSearchState.state === "default" &&
          channelSearchState.query === "" &&
          chatSearchProbe.value === "" &&
          memberSidebarProbe.hasAttribute("data-arachnid-member-sidebar") &&
          !memberSidebarProbe.querySelector("[data-arachnid-channel-search-field]"),
        3000,
        25,
      );
      await check("поиск: видимый крестик закрывает меню и возвращает список участников", membersRestored, {
        state: channelSearchState.state,
        query: channelSearchState.query,
        headerQuery: chatSearchProbe.value,
        memberPanelMarked: memberSidebarProbe.hasAttribute("data-arachnid-member-sidebar"),
        searchFieldPresent: Boolean(memberSidebarProbe.querySelector("[data-arachnid-channel-search-field]")),
      });

      chatJumpToBottomProbe.anchor.remove();
      await frame();
      await frame();
      const newMessagesMarginWithoutJumpWithMedia =
        getComputedStyle(chatNewMessagesProbe.pill).marginBottom;
      chatMediaAnchorProbe.remove();
      await frame();
      await frame();
      const newMessagesMarginWithoutJumpAtTop =
        getComputedStyle(chatNewMessagesProbe.pill).marginBottom;
      chatMainProbe.insertBefore(chatMediaAnchorProbe, chatNewMessagesProbe.anchor);
      chatMainProbe.insertBefore(chatJumpToBottomProbe.anchor, chatComposerProbe);
      await frame();
      await frame();
      memberSidebarProbe.remove();
      await frame();
      await frame();
      const noSidebarPageStyle = getComputedStyle(chatPageProbe);
      const noSidebarPageBox = chatPageProbe.getBoundingClientRect();
      const noSidebarHeaderBox = chatHeaderProbe.getBoundingClientRect();
      const noSidebarMainBox = chatMainProbe.getBoundingClientRect();
      const noSidebarMetrics = {
        columnGap: noSidebarPageStyle.columnGap,
        headerAndMainAligned:
          Math.abs(noSidebarHeaderBox.left - noSidebarMainBox.left) < 0.5 &&
          Math.abs(noSidebarHeaderBox.right - noSidebarMainBox.right) < 0.5,
        headerAndMainFillPage:
          Math.abs(noSidebarHeaderBox.left - noSidebarPageBox.left) < 0.5 &&
          Math.abs(noSidebarHeaderBox.right - noSidebarPageBox.right) < 0.5,
      };
      const mobileSearchProbe = document.createElement("button");
      mobileSearchProbe.type = "button";
      mobileSearchProbe.setAttribute("aria-label", "mobile search probe");
      mobileSearchProbe.style.cssText =
        "box-sizing:border-box;flex:0 0 40px;width:40px;height:40px;padding:0;border:0;";
      const mobileSearchSymbolProbe = document.createElement("span");
      mobileSearchSymbolProbe.className = "material-symbols-outlined";
      mobileSearchSymbolProbe.textContent = "search";
      mobileSearchProbe.append(mobileSearchSymbolProbe);
      chatSearchProbe.replaceWith(mobileSearchProbe);
      await frame();
      await frame();
      const mobileActionGroupStyle = getComputedStyle(chatHeaderProbe, "::before");
      const mobileHeaderStyle = getComputedStyle(chatHeaderProbe);
      const mobileHeaderBox = chatHeaderProbe.getBoundingClientRect();
      const mobileSearchButtonStyle = getComputedStyle(mobileSearchProbe);
      const mobileSearchButtonBox = mobileSearchProbe.getBoundingClientRect();
      const mobileSearchIconStyle = getComputedStyle(mobileSearchProbe, "::after");
      const mobileSearchSymbolStyle = getComputedStyle(mobileSearchSymbolProbe);
      const mobileActionMetrics = {
        actionGroupSize: [
          Number.parseFloat(mobileActionGroupStyle.width),
          Number.parseFloat(mobileActionGroupStyle.height),
        ],
        actionGroupRadius: mobileActionGroupStyle.borderTopLeftRadius,
        actionGroupBackground: mobileActionGroupStyle.backgroundColor,
        actionGroupBorderWidth: mobileActionGroupStyle.borderTopWidth,
        actionGroupEndInset:
          Number.parseFloat(mobileActionGroupStyle.right) +
          Number.parseFloat(mobileHeaderStyle.borderRightWidth),
        actionGroupDividerVisible:
          mobileActionGroupStyle.backgroundImage.includes("linear-gradient"),
        searchButtonEndInset:
          Math.round((mobileHeaderBox.right - mobileSearchButtonBox.right) * 100) / 100,
        searchButtonSize: [
          Math.round(mobileSearchButtonBox.width * 100) / 100,
          Math.round(mobileSearchButtonBox.height * 100) / 100,
        ],
        searchButtonMarginEnd: mobileSearchButtonStyle.marginInlineEnd,
        searchIconVisible: hasSvgMask(mobileSearchIconStyle),
        originalSearchIconHidden: mobileSearchSymbolStyle.display === "none",
      };
      mobileSearchProbe.replaceWith(chatSearchProbe);
      await frame();
      await frame();
      chatFrameProbe.remove();
      await frame();
      await frame();

      // Mirror for-web's AppRoot > Titlebar Motion wrapper > Base DOM and the
      // real Sidebar > ServerList > scroll viewport > server rail structure.
      // This catches accidental placement in the native window title or on the
      // scroll viewport instead of inside the custom titlebar/ordered rail.
      const serverIdProbe = "e2e-server";
      const serverNameProbe = "Arachnid ⛏️ E2E Server";
      const originalRouteProbe = `${location.pathname}${location.search}${location.hash}`;
      const titlebarRootProbe = document.createElement("div");
      titlebarRootProbe.className = "app_root";
      titlebarRootProbe.style.cssText =
        "position:fixed;left:-10000px;top:0;display:flex;flex-direction:column;width:800px;height:200px;" +
        "--gap-md:12px;" +
        "--md-sys-color-outline-variant:rgb(80 80 80 / 0.5);" +
        "--md-sys-color-surface-container-lowest:rgb(250 250 250);" +
        "--md-sys-color-surface-container-high:rgb(230 230 230);" +
        "--md-sys-color-on-surface:rgb(30 30 30);";
      const titlebarMotionProbe = document.createElement("div");
      titlebarMotionProbe.style.cssText = "width:800px;height:29px;flex:0 0 29px;";
      const titlebarBaseProbe = document.createElement("div");
      titlebarBaseProbe.style.cssText =
        "box-sizing:border-box;display:flex;align-items:center;width:800px;height:29px;";
      titlebarMotionProbe.append(titlebarBaseProbe);
      const appBodyProbe = document.createElement("div");
      appBodyProbe.style.cssText = "box-sizing:border-box;display:flex;flex:1 1 auto;min-width:0;min-height:0;";
      const chatContainerProbe = document.createElement("div");
      chatContainerProbe.style.cssText =
        "box-sizing:border-box;flex:1 1 auto;min-width:0;min-height:0;margin-block-start:var(--gap-md);";
      appBodyProbe.append(chatContainerProbe);
      titlebarRootProbe.append(titlebarMotionProbe, appBodyProbe);

      const serverMainBarProbe = document.createElement("div");
      serverMainBarProbe.className = "main_bar";
      serverMainBarProbe.style.cssText =
        "position:fixed;left:-10000px;top:48px;display:flex;width:305px;height:420px;" +
        "--layout-width-server-sidebar:56px;--layout-width-channel-sidebar:240px;--gap-md:8px;" +
        "--md-sys-color-outline-variant:rgb(80 80 80 / 0.5);" +
        "--md-sys-color-surface-container-lowest:rgb(250 250 250);";
      const serverListBaseProbe = document.createElement("div");
      serverListBaseProbe.style.cssText =
        "box-sizing:border-box;display:flex;flex-direction:column;width:65px;height:404px;flex:none;";
      const serverScrollProbe = document.createElement("div");
      serverScrollProbe.style.cssText =
        "box-sizing:border-box;display:flex;flex:1 1 auto;flex-direction:column;width:56px;min-height:0;";
      const navigationSymbol = (name) => {
        const symbol = document.createElement("span");
        symbol.className = "material-symbols-outlined";
        symbol.textContent = name;
        symbol.style.fontVariationSettings = '"FILL" 1, "wght" 400, "GRAD" 0';
        return symbol;
      };
      const homeIconProbe = navigationSymbol("home");
      const createIconProbe = navigationSymbol("add");
      const discoverIconProbe = navigationSymbol("explore");
      const settingsIconProbe = navigationSymbol("settings");
      const homeEntryProbe = document.createElement("a");
      homeEntryProbe.href = "/app";
      homeEntryProbe.append(homeIconProbe);
      const profileTooltipProbe = document.createElement("div");
      profileTooltipProbe.dataset.e2eAccount = "";
      const profileEntryProbe = document.createElement("a");
      profileEntryProbe.href = "#account";
      profileEntryProbe.textContent = "Profile";
      profileTooltipProbe.append(profileEntryProbe);
      const conversationEntryProbe = document.createElement("a");
      conversationEntryProbe.dataset.e2eConversation = "";
      conversationEntryProbe.href = "/channel/e2e-conversation";
      conversationEntryProbe.textContent = "Conversation";
      const serverRailProbe = document.createElement("div");
      serverRailProbe.style.width = "56px";
      const makeServerEntry = (id, name) => {
        const tooltip = document.createElement("div");
        tooltip.setAttribute("aria-label", name);
        const link = document.createElement("a");
        link.href = `/server/${id}`;
        const avatar = document.createElement("img");
        avatar.src = "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=";
        link.append(avatar);
        tooltip.append(link);
        serverRailProbe.append(tooltip);
        return { tooltip, link, avatar };
      };
      const serverEntry = makeServerEntry(serverIdProbe, serverNameProbe);
      const serverEntryProbe = serverEntry.link;
      const serverAvatarProbe = serverEntry.avatar;
      const nextServerIdProbe = "e2e-next-server";
      const nextServerNameProbe = "Instant ⛏️ E2E Server";
      const nextServerEntry = makeServerEntry(nextServerIdProbe, nextServerNameProbe);
      const nextServerLinkProbe = nextServerEntry.link;
      const createTooltipProbe = document.createElement("div");
      createTooltipProbe.setAttribute("aria-label", "Create or join a server");
      const createServerEntryProbe = document.createElement("a");
      createServerEntryProbe.append(createIconProbe);
      createTooltipProbe.append(createServerEntryProbe);
      const discoverTooltipProbe = document.createElement("div");
      discoverTooltipProbe.setAttribute("aria-label", "Find new servers to join");
      const discoverEntryProbe = document.createElement("a");
      discoverEntryProbe.href = "/discover";
      discoverEntryProbe.append(discoverIconProbe);
      discoverTooltipProbe.append(discoverEntryProbe);
      serverScrollProbe.append(
        homeEntryProbe,
        profileTooltipProbe,
        conversationEntryProbe,
        serverRailProbe,
        createTooltipProbe,
        discoverTooltipProbe,
      );
      serverListBaseProbe.append(serverScrollProbe);
      const serverShadowProbe = document.createElement("div");
      const serverSettingsTooltipProbe = document.createElement("div");
      serverSettingsTooltipProbe.setAttribute("aria-label", "Settings");
      const serverSettingsProbe = document.createElement("a");
      serverSettingsProbe.dataset.e2eSettings = "";
      serverSettingsProbe.append(settingsIconProbe);
      serverSettingsTooltipProbe.append(serverSettingsProbe);
      serverListBaseProbe.append(serverShadowProbe, serverSettingsTooltipProbe);
      const serverPanelProbe = document.createElement("div");
      serverPanelProbe.className = "channel_bar server";
      serverPanelProbe.style.cssText =
        "box-sizing:border-box;display:flex;flex-direction:column;width:240px;height:404px;";
      const serverPanelHeaderProbe = document.createElement("div");
      serverPanelHeaderProbe.style.cssText = "box-sizing:border-box;height:56px;flex:0 0 56px;";
      const serverNameLinkProbe = document.createElement("a");
      const setServerNameContent = (link, name) => {
        const emoji = "⛏️";
        const emojiIndex = name.indexOf(emoji);
        if (emojiIndex < 0) {
          link.textContent = name;
          return;
        }
        const emojiImage = document.createElement("img");
        emojiImage.alt = emoji;
        emojiImage.src = "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=";
        emojiImage.width = 16;
        emojiImage.height = 16;
        link.replaceChildren(
          document.createTextNode(name.slice(0, emojiIndex)),
          emojiImage,
          document.createTextNode(name.slice(emojiIndex + emoji.length)),
        );
      };
      serverNameLinkProbe.href = `/server/${serverIdProbe}`;
      setServerNameContent(serverNameLinkProbe, serverNameProbe);
      serverPanelHeaderProbe.append(serverNameLinkProbe);
      const serverConversationPanelProbe = document.createElement("div");
      serverConversationPanelProbe.className = "channel_bar home";
      serverConversationPanelProbe.dataset.e2eConversationPanel = "";
      const serverChannelListProbe = document.createElement("div");
      serverChannelListProbe.style.cssText = "box-sizing:border-box;min-height:0;flex:1 1 auto;";
      const serverChannelLinkProbe = document.createElement("a");
      serverChannelLinkProbe.href = `/server/${serverIdProbe}/channel/e2e-channel`;
      serverChannelListProbe.append(serverChannelLinkProbe);
      serverPanelProbe.append(serverPanelHeaderProbe, serverChannelListProbe);
      serverMainBarProbe.append(serverListBaseProbe, serverConversationPanelProbe, serverPanelProbe);

      let titlebarMetrics = null;
      let serverRailMetrics = null;
      try {
        history.replaceState(null, "", `/server/${serverIdProbe}/channel/e2e-channel`);
        document.body.prepend(serverMainBarProbe, titlebarRootProbe);
        // Check before MutationObserver runs: the native server DOM already
        // gets its card styling even though theme markers do not exist yet.
        const earlyPanelStyle = getComputedStyle(serverPanelProbe);
        const earlyHeaderStyle = getComputedStyle(serverPanelHeaderProbe);
        const earlyListStyle = getComputedStyle(serverChannelListProbe);
        const earlyServerCards = {
          panelMarked: serverPanelProbe.hasAttribute("data-arachnid-server-sidebar"),
          listMarked: serverChannelListProbe.hasAttribute("data-arachnid-channel-list"),
          panelBackground: earlyPanelStyle.backgroundColor,
          headerRadius: earlyHeaderStyle.borderTopLeftRadius,
          listRadius: earlyListStyle.borderTopLeftRadius,
          headerBorder: earlyHeaderStyle.borderTopWidth,
          listBorder: earlyListStyle.borderTopWidth,
        };
        await check(
          "сервер: карточки оформлены CSS до разметки наблюдателем",
          !earlyServerCards.panelMarked && !earlyServerCards.listMarked &&
            earlyServerCards.panelBackground === "rgba(0, 0, 0, 0)" &&
            earlyServerCards.headerRadius === "18px" && earlyServerCards.listRadius === "18px" &&
            earlyServerCards.headerBorder === "1px" && earlyServerCards.listBorder === "1px",
          earlyServerCards,
          { measured: true },
        );
        const titlebarBadgeProbe = await waitFor(
          () => titlebarBaseProbe.querySelector("[data-arachnid-window-server-title]"),
          2000,
          25,
        );
        const serverRailMarked = await waitFor(
          () => serverRailProbe.hasAttribute("data-arachnid-server-list"),
          2000,
          25,
        );
        await frame();
        const titlebarBadgeStyle = titlebarBadgeProbe ? getComputedStyle(titlebarBadgeProbe) : null;
        const titlebarBadgeBox = titlebarBadgeProbe?.getBoundingClientRect();
        const titlebarBaseBox = titlebarBaseProbe.getBoundingClientRect();
        const titlebarRootBox = titlebarRootProbe.getBoundingClientRect();
        const chatContainerBox = chatContainerProbe.getBoundingClientRect();
        const titlebarGap = Number.parseFloat(getComputedStyle(titlebarRootProbe).getPropertyValue("--gap-md"));
        const titlebarTargetGap = titlebarBadgeBox
          ? Math.round(((chatContainerBox.top - titlebarRootBox.top - titlebarBadgeBox.height) / 2) * 100) / 100
          : null;
        const titlebarTrailingMargin = getComputedStyle(titlebarMotionProbe).marginBlockEnd;
        const titlebarIconProbe = titlebarBadgeProbe?.querySelector("[data-arachnid-window-server-icon]");
        const titlebarNameProbe = titlebarBadgeProbe?.querySelector("[data-arachnid-window-server-name]");
        const serverMainBarStyle = getComputedStyle(serverMainBarProbe);
        const serverListBaseStyle = getComputedStyle(serverListBaseProbe);
        const serverMainBarBox = serverMainBarProbe.getBoundingClientRect();
        const serverListBaseBox = serverListBaseProbe.getBoundingClientRect();
        const serverRailStyle = getComputedStyle(serverRailProbe);
        const serverPanelStyle = getComputedStyle(serverPanelProbe);
        const serverPanelHeaderStyle = getComputedStyle(serverPanelHeaderProbe);
        const serverChannelListStyle = getComputedStyle(serverChannelListProbe);
        const navigationIconMetrics = Object.fromEntries(
          Object.entries({
            home: homeIconProbe,
            create: createIconProbe,
            discover: discoverIconProbe,
            settings: settingsIconProbe,
          }).map(([name, icon]) => [name, getComputedStyle(icon).fontVariationSettings]),
        );
        titlebarMetrics = {
          customFrame: window.desktopConfig?.get?.()?.customFrame === true,
          titlebarMarked: titlebarBaseProbe.hasAttribute("data-arachnid-window-titlebar"),
          badgeInCustomTitlebar: titlebarBadgeProbe?.parentElement === titlebarBaseProbe,
          title: titlebarNameProbe?.textContent ?? null,
          iconMirrorsServer: Boolean(
            titlebarIconProbe &&
              !titlebarIconProbe.hidden &&
              titlebarIconProbe.getAttribute("src") === serverAvatarProbe.getAttribute("src"),
          ),
          centerOffset: titlebarBadgeBox
            ? Math.round(
                ((titlebarBadgeBox.left + titlebarBadgeBox.right) / 2 -
                  (titlebarBaseBox.left + titlebarBaseBox.right) / 2) *
                  100,
              ) / 100
            : null,
          windowToBadgeGap: titlebarBadgeBox
            ? Math.round((titlebarBadgeBox.top - titlebarRootBox.top) * 100) / 100
            : null,
          badgeToChatGap: titlebarBadgeBox
            ? Math.round((chatContainerBox.top - titlebarBadgeBox.bottom) * 100) / 100
            : null,
          badgeCenterOffset: titlebarBadgeBox
            ? Math.round(
                ((titlebarBadgeBox.top + titlebarBadgeBox.bottom) / 2 -
                  (titlebarRootBox.top + chatContainerBox.top) / 2) *
                  100,
              ) / 100
            : null,
          equalGapTarget: titlebarTargetGap,
          titlebarTrailingMargin,
          themeGap: titlebarGap,
          badgeBorderWidth: titlebarBadgeStyle?.borderTopWidth ?? null,
          badgeRadius: titlebarBadgeStyle?.borderTopLeftRadius ?? null,
          badgePosition: titlebarBadgeStyle?.position ?? null,
          badgeAriaHidden: titlebarBadgeProbe?.getAttribute("aria-hidden") ?? null,
        };
        serverRailMetrics = {
          marked: serverRailMarked && serverRailProbe.hasAttribute("data-arachnid-server-list"),
          shellStartInset:
            Math.round((serverListBaseBox.left - serverMainBarBox.left) * 100) / 100,
          shellBorderWidths: [
            serverListBaseStyle.borderTopWidth,
            serverListBaseStyle.borderRightWidth,
            serverListBaseStyle.borderBottomWidth,
            serverListBaseStyle.borderLeftWidth,
          ],
          shellRadius: serverListBaseStyle.borderTopLeftRadius,
          shellBackground: serverListBaseStyle.backgroundColor,
          shellShadow: serverListBaseStyle.boxShadow,
          shellOutline: {
            width: serverListBaseStyle.outlineWidth,
            style: serverListBaseStyle.outlineStyle,
            color: serverListBaseStyle.outlineColor,
            offset: serverListBaseStyle.outlineOffset,
          },
          channelListBorderColor: serverChannelListStyle.borderTopColor,
          mainBarBorderWidths: [
            serverMainBarStyle.borderTopWidth,
            serverMainBarStyle.borderRightWidth,
            serverMainBarStyle.borderBottomWidth,
            serverMainBarStyle.borderLeftWidth,
          ],
          serverRailBorderWidths: [
            serverRailStyle.borderTopWidth,
            serverRailStyle.borderRightWidth,
            serverRailStyle.borderBottomWidth,
            serverRailStyle.borderLeftWidth,
          ],
          serverRailRadius: serverRailStyle.borderTopLeftRadius,
          serverRailBackground: serverRailStyle.backgroundColor,
          serverRailPadding: [serverRailStyle.paddingTop, serverRailStyle.paddingBottom],
          serverRailMargin: [serverRailStyle.marginTop, serverRailStyle.marginBottom],
          serverPanelMarked: serverPanelProbe.hasAttribute("data-arachnid-server-sidebar"),
          serverPanelBorderWidths: [
            serverPanelStyle.borderTopWidth,
            serverPanelStyle.borderRightWidth,
            serverPanelStyle.borderBottomWidth,
            serverPanelStyle.borderLeftWidth,
          ],
          serverPanelRadius: serverPanelStyle.borderTopLeftRadius,
          serverPanelBackground: serverPanelStyle.backgroundColor,
          serverPanelHeaderBorderWidths: [
            serverPanelHeaderStyle.borderTopWidth,
            serverPanelHeaderStyle.borderRightWidth,
            serverPanelHeaderStyle.borderBottomWidth,
            serverPanelHeaderStyle.borderLeftWidth,
          ],
          serverPanelHeaderRadius: serverPanelHeaderStyle.borderTopLeftRadius,
          serverPanelHeaderBackground: serverPanelHeaderStyle.backgroundColor,
          channelListMarked: serverChannelListProbe.hasAttribute("data-arachnid-channel-list"),
          channelListBorderWidths: [
            serverChannelListStyle.borderTopWidth,
            serverChannelListStyle.borderRightWidth,
            serverChannelListStyle.borderBottomWidth,
            serverChannelListStyle.borderLeftWidth,
          ],
          channelListRadius: serverChannelListStyle.borderTopLeftRadius,
          channelListBackground: serverChannelListStyle.backgroundColor,
          serverNavigationInsideShell: [
            serverScrollProbe,
            homeEntryProbe,
            profileTooltipProbe,
            conversationEntryProbe,
            serverRailProbe,
            createTooltipProbe,
            createServerEntryProbe,
            discoverTooltipProbe,
            discoverEntryProbe,
            serverShadowProbe,
            serverSettingsTooltipProbe,
            serverSettingsProbe,
          ].every((element) => serverListBaseProbe.contains(element)),
          conversationPanelSeparate:
            serverMainBarProbe.contains(serverConversationPanelProbe) &&
            !serverListBaseProbe.contains(serverConversationPanelProbe),
          channelPanelSeparate:
            serverMainBarProbe.contains(serverPanelProbe) &&
            !serverListBaseProbe.contains(serverPanelProbe),
          containsServerEntry: serverRailProbe.contains(serverEntryProbe),
          containsSecondServerEntry: serverRailProbe.contains(nextServerLinkProbe),
        };
        await check(
          "заголовок окна: плашка центрирована между окном и чатом без пустой полосы",
          titlebarMetrics.customFrame &&
            titlebarMetrics.titlebarMarked &&
            titlebarMetrics.badgeInCustomTitlebar &&
            titlebarMetrics.title === serverNameProbe &&
            titlebarMetrics.iconMirrorsServer &&
            Math.abs(titlebarMetrics.centerOffset) < 0.5 &&
            Math.abs(titlebarMetrics.windowToBadgeGap - titlebarMetrics.equalGapTarget) < 0.5 &&
            Math.abs(titlebarMetrics.badgeToChatGap - titlebarMetrics.equalGapTarget) < 0.5 &&
            titlebarMetrics.titlebarTrailingMargin === "0px" &&
            Math.abs(titlebarMetrics.badgeCenterOffset) < 0.5 &&
            titlebarMetrics.badgeBorderWidth === "1px" &&
            titlebarMetrics.badgeRadius === "10px" &&
            titlebarMetrics.badgePosition === "absolute" &&
            titlebarMetrics.badgeAriaHidden === null,
          titlebarMetrics,
          { measured: true },
        );
        await check(
          "рейка: главная, обзор, создание сервера и настройки используют контурные значки",
          Object.values(navigationIconMetrics).every((value) => /"FILL"\s*0/.test(value)),
          navigationIconMetrics,
        );
        await check(
          "рейка серверов и настройки в контейнере с левым отступом; панели бесед и каналов отдельно",
          serverRailMetrics.marked &&
            serverRailMetrics.containsServerEntry &&
            serverRailMetrics.containsSecondServerEntry &&
            serverRailMetrics.serverNavigationInsideShell &&
            Math.abs(serverRailMetrics.shellStartInset - 8) < 0.5 &&
            serverRailMetrics.shellBorderWidths.every((width) => width === "0px") &&
            serverRailMetrics.shellRadius === "18px" &&
            serverRailMetrics.shellBackground === "rgb(250, 250, 250)" &&
            serverRailMetrics.shellShadow === "none" &&
            serverRailMetrics.shellOutline.width === "1px" &&
            serverRailMetrics.shellOutline.style === "solid" &&
            serverRailMetrics.shellOutline.offset === "-1px" &&
            serverRailMetrics.shellOutline.color === serverRailMetrics.channelListBorderColor &&
            serverRailMetrics.mainBarBorderWidths.every((width) => width === "0px") &&
            serverRailMetrics.serverRailBorderWidths.every((width) => width === "0px") &&
            serverRailMetrics.serverRailRadius === "0px" &&
            serverRailMetrics.serverRailBackground === "rgba(0, 0, 0, 0)" &&
            serverRailMetrics.serverRailPadding.join() === "4px,4px" &&
            serverRailMetrics.serverRailMargin.join() === "4px,4px" &&
            serverRailMetrics.conversationPanelSeparate &&
            serverRailMetrics.channelPanelSeparate &&
            serverRailMetrics.serverPanelMarked &&
            serverRailMetrics.serverPanelBorderWidths.every((width) => width === "0px") &&
            serverRailMetrics.serverPanelRadius === "0px" &&
            serverRailMetrics.serverPanelBackground === "rgba(0, 0, 0, 0)" &&
            serverRailMetrics.serverPanelHeaderBorderWidths.every((width) => width === "1px") &&
            serverRailMetrics.serverPanelHeaderRadius === "18px" &&
            serverRailMetrics.serverPanelHeaderBackground === "rgb(250, 250, 250)" &&
            serverRailMetrics.channelListMarked &&
            serverRailMetrics.channelListBorderWidths.every((width) => width === "1px") &&
            serverRailMetrics.channelListRadius === "18px" &&
            serverRailMetrics.channelListBackground === "rgb(250, 250, 250)",
          serverRailMetrics,
          { measured: true },
        );

        // Model a real image banner (120px, not the 56px no-banner header).
        // Measure actual outer edges rather than inferring alignment from margins.
        // The upstream header can be content-box; the theme must override it.
        const upstreamHeaderStyleProbe = document.createElement("style");
        upstreamHeaderStyleProbe.textContent = ".e2e-server-header { box-sizing: content-box; }";
        document.head.append(upstreamHeaderStyleProbe);
        serverPanelHeaderProbe.classList.add("e2e-server-header");
        serverPanelHeaderProbe.style.removeProperty("box-sizing");
        serverPanelHeaderProbe.style.height = "120px";
        serverPanelHeaderProbe.style.flex = "0 0 120px";
        serverPanelHeaderProbe.style.backgroundImage = 'url("data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=")';
        serverPanelHeaderProbe.setAttribute("data-arachnid-server-banner", "");
        const cardScales = [];
        for (const scale of [1, 1.25, 1.5]) {
          serverMainBarProbe.style.zoom = String(scale);
          await frame();
          const rail = serverListBaseProbe.getBoundingClientRect();
          const banner = serverPanelHeaderProbe.getBoundingClientRect();
          const channels = serverChannelListProbe.getBoundingClientRect();
          const railStyle = getComputedStyle(serverListBaseProbe);
          const bannerStyle = getComputedStyle(serverPanelHeaderProbe);
          const channelsStyle = getComputedStyle(serverChannelListProbe);
          cardScales.push({
            scale,
            topDelta: banner.top - rail.top,
            bottomDelta: channels.bottom - rail.bottom,
            horizontalGap: banner.left - rail.right,
            verticalGap: channels.top - banner.bottom,
            bannerHeight: banner.height,
            railRadius: railStyle.borderTopLeftRadius,
            bannerRadius: bannerStyle.borderTopLeftRadius,
            channelsRadius: channelsStyle.borderTopLeftRadius,
            railShadow: railStyle.boxShadow,
            railFilter: railStyle.filter,
            railBackdrop: railStyle.backdropFilter,
            railOutlineColor: railStyle.outlineColor,
            bannerBorderColor: bannerStyle.borderTopColor,
            channelsBorderColor: channelsStyle.borderTopColor,
            bannerFrameWidth: bannerStyle.borderTopWidth,
            bannerBoxSizing: bannerStyle.boxSizing,
            bannerBackgroundClip: bannerStyle.backgroundClip,
            bannerPadding: bannerStyle.paddingTop,
          });
        }
        serverMainBarProbe.style.removeProperty("zoom");
        await check(
          "основные карточки: общие края, одинаковые промежутки и чёткая рамка при разных масштабах",
          cardScales.every((metric) =>
            Math.abs(metric.topDelta) <= 0.5 &&
            Math.abs(metric.bottomDelta) <= 0.5 &&
            Math.abs(metric.horizontalGap - 8 * metric.scale) <= 0.5 &&
            Math.abs(metric.verticalGap - 8 * metric.scale) <= 0.5 &&
            Math.abs(metric.bannerHeight - 120 * metric.scale) <= 0.5 &&
            metric.railRadius === metric.bannerRadius &&
            metric.bannerRadius === metric.channelsRadius &&
            metric.railShadow === "none" && metric.railFilter === "none" && metric.railBackdrop === "none" &&
            metric.railOutlineColor === metric.bannerBorderColor &&
            metric.railOutlineColor === metric.channelsBorderColor &&
            Math.abs(Number.parseFloat(metric.bannerFrameWidth) * metric.scale - metric.scale) <= 0.5 &&
            metric.bannerBoxSizing === "border-box" &&
            metric.bannerBackgroundClip === "padding-box" && metric.bannerPadding === "0px"),
          cardScales,
          { measured: true },
        );
        upstreamHeaderStyleProbe.remove();

        // Solid may mount the new channel before committing the URL. A route
        // commit must update the marker immediately, without waiting for an
        // unrelated DOM mutation or a popstate event.
        const nextChannelProbe = document.createElement("a");
        nextChannelProbe.href = `/server/${nextServerIdProbe}/channel/e2e-next-channel`;
        nextChannelProbe.style.setProperty("--md-sys-color-on-primary-container", "rgb(210, 240, 230)");
        serverChannelListProbe.append(nextChannelProbe);
        await frame();
        history.pushState(null, "", `/server/${nextServerIdProbe}/channel/e2e-next-channel`);
        const routeCommitMetrics = {
          selectedImmediately: nextChannelProbe.hasAttribute("data-arachnid-active-channel"),
          oldDeselected: !serverChannelLinkProbe.hasAttribute("data-arachnid-active-channel"),
          selectedColor: getComputedStyle(nextChannelProbe).backgroundColor,
        };
        await check("тема: канал нового сервера выделяется сразу при записи маршрута без poststate и сторонних изменений",
          routeCommitMetrics.selectedImmediately && routeCommitMetrics.oldDeselected &&
          routeCommitMetrics.selectedColor === "rgb(210, 240, 230)",
          routeCommitMetrics, { measured: true });
        history.replaceState(null, "", `/server/${serverIdProbe}/channel/e2e-channel`);
        nextChannelProbe.remove();
        await frame();

        // Message-like mutations outside navigation should not repeatedly read
        // sidebar geometry and force a layout for every mutation delivery.
        const unrelatedMutationRoot = document.createElement("div");
        document.body.append(unrelatedMutationRoot);
        await frame();
        await frame();
        let sidebarReads = 0;
        const nativeSidebarRect = serverMainBarProbe.getBoundingClientRect;
        serverMainBarProbe.getBoundingClientRect = function (...args) {
          sidebarReads++;
          return nativeSidebarRect.apply(this, args);
        };
        for (let i = 0; i < 30; i++) {
          unrelatedMutationRoot.append(document.createElement("span"));
          await Promise.resolve();
        }
        await frame();
        await frame();
        delete serverMainBarProbe.getBoundingClientRect;
        unrelatedMutationRoot.remove();
        await check("тема: посторонние изменения страницы не запускают повторные измерения навигации",
          sidebarReads <= 1, { sidebarReads, mutations: 30 }, { measured: true });

        const stopProbeServerNavigation = (event) => {
          const target = event.target instanceof Element ? event.target : event.target?.parentElement;
          if (!target?.closest('[data-arachnid-server-list] a[href*="/server/"]')) return;
          event.preventDefault();
          event.stopImmediatePropagation();
        };
        document.addEventListener("click", stopProbeServerNavigation, true);
        try {
          const titleSwitchStarted = performance.now();
          nextServerLinkProbe.click();
          const instantTitleSwitchMetrics = {
            title: titlebarNameProbe?.textContent ?? null,
            routeUnchanged: location.pathname === `/server/${serverIdProbe}/channel/e2e-channel`,
            panelStillShowsPreviousServer:
              serverNameLinkProbe.getAttribute("href") === `/server/${serverIdProbe}` &&
              serverChannelLinkProbe.getAttribute("href") ===
                `/server/${serverIdProbe}/channel/e2e-channel`,
            elapsedMs: Math.round((performance.now() - titleSwitchStarted) * 100) / 100,
          };
          await check(
            "заголовок окна: имя сервера переключается сразу по клику, не дожидаясь рендера панели",
            instantTitleSwitchMetrics.title === nextServerNameProbe &&
              instantTitleSwitchMetrics.routeUnchanged &&
              instantTitleSwitchMetrics.panelStillShowsPreviousServer &&
              instantTitleSwitchMetrics.elapsedMs < 100,
            instantTitleSwitchMetrics,
            { measured: true },
          );

          nextServerEntry.tooltip.removeAttribute("aria-label");
          history.replaceState(
            null,
            "",
            `/server/${nextServerIdProbe}/channel/e2e-next-channel`,
          );
          serverNameLinkProbe.href = `/server/${nextServerIdProbe}`;
          serverChannelLinkProbe.href =
            `/server/${nextServerIdProbe}/channel/e2e-next-channel`;
          setServerNameContent(serverNameLinkProbe, nextServerNameProbe);
          await waitFor(
            () => titlebarNameProbe?.textContent === nextServerNameProbe,
            2000,
            25,
          );
          await sleep(2100);
          const persistentTitleMetrics = {
            title: titlebarNameProbe?.textContent ?? null,
            routeMatchesServer: location.pathname ===
              `/server/${nextServerIdProbe}/channel/e2e-next-channel`,
            panelMatchesServer:
              serverChannelLinkProbe.getAttribute("href") ===
              `/server/${nextServerIdProbe}/channel/e2e-next-channel`,
          };
          await check(
            "заголовок окна: кирка сохраняется после синхронизации панели и задержки",
            persistentTitleMetrics.title === nextServerNameProbe &&
              persistentTitleMetrics.routeMatchesServer &&
              persistentTitleMetrics.panelMatchesServer,
            persistentTitleMetrics,
            { measured: true },
          );
        } finally {
          document.removeEventListener("click", stopProbeServerNavigation, true);
        }
      } finally {
        history.replaceState(null, "", originalRouteProbe);
        serverMainBarProbe.remove();
        titlebarRootProbe.remove();
        await frame();
      }

      // Reproduce for-web's HomeSidebar without moving its original controls or
      // changing the virtual list's scroll target, including the no-notes case.
      const homeRouteBeforeProbe = `${location.pathname}${location.search}${location.hash}`;
      const homeLayoutProbe = document.createElement("div");
      homeLayoutProbe.style.cssText = "position:fixed;left:-10000px;top:0;display:flex;width:1000px;height:360px;--gap-md:8px;--layout-width-channel-sidebar:240px;--md-sys-color-outline-variant:rgb(80 80 80);--md-sys-color-outline:rgb(110 110 110);--md-sys-color-surface-container-lowest:rgb(20 20 20);--md-sys-color-surface:rgb(30 30 30);--md-sys-color-on-surface:rgb(240 240 240);--md-sys-color-primary:rgb(100 220 190);--md-sys-color-on-primary:rgb(0 0 0);--md-sys-color-primary-container:rgb(60 90 80);--md-sys-color-on-primary-container:rgb(210 240 230);";
      const homeMainProbe = document.createElement("div");
      homeMainProbe.className = "main_bar";
      homeMainProbe.style.cssText = "display:flex;flex:none;";
      const homeAppProbe = document.createElement("div");
      homeAppProbe.className = "app_body";
      homeAppProbe.style.cssText = "display:flex;flex:1;min-width:0;";
      const homeContentProbe = document.createElement("div");
      homeContentProbe.style.cssText = "width:100%;min-height:0;display:flex;flex-direction:column;";
      const homePageHeaderProbe = document.createElement("div");
      const homeHeaderIconProbe = document.createElement("div");
      const homeNativeChevron = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      const homeChevronPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
      const setHomeChevronClosed = (closed) => homeChevronPath.setAttribute("d", closed
        ? "M10.707 17.707 16.414 12l-5.707-5.707-1.414 1.414L13.586 12l-4.293 4.293z"
        : "M13.293 6.293 7.586 12l5.707 5.707 1.414-1.414L10.414 12l4.293-4.293z");
      setHomeChevronClosed(false);
      homeNativeChevron.append(homeChevronPath);
      const homeNativeGlyph = document.createElement("span");
      homeNativeGlyph.className = "material-symbols-outlined";
      homeHeaderIconProbe.append(homeNativeChevron, homeNativeGlyph);
      homePageHeaderProbe.append(homeHeaderIconProbe, document.createTextNode("Home"));
      homeContentProbe.append(homePageHeaderProbe, document.createElement("main"));
      homeAppProbe.append(homeContentProbe);
      const homeRailProbe = document.createElement("div");
      homeRailProbe.style.width = "56px";
      const homePanelProbe = document.createElement("div");
      homePanelProbe.className = "channel_bar home";
      homePanelProbe.style.cssText = "display:flex;flex-direction:column;width:240px;overflow:hidden;";
      const homeScrollProbe = document.createElement("div");
      homeScrollProbe.style.cssText = "overflow:auto;flex:1;";
      const homeListProbe = document.createElement("div");
      const homeHeadingProbe = document.createElement("div");
      homeHeadingProbe.textContent = "Conversations";
      const homeLinkProbe = document.createElement("a");
      homeLinkProbe.href = "/app";
      const homeIconVisualProbe = document.createElement("span");
      homeIconVisualProbe.textContent = "⌂";
      homeIconVisualProbe.style.cssText = "display:inline-block;width:20px;";
      const homeLabelVisualProbe = document.createElement("div");
      homeLabelVisualProbe.style.flexGrow = "1";
      homeLabelVisualProbe.textContent = "Home";
      homeLinkProbe.append(homeIconVisualProbe, homeLabelVisualProbe);
      const friendsLinkProbe = document.createElement("a");
      friendsLinkProbe.href = "/friends";
      friendsLinkProbe.textContent = "Friends";
      const badgeProbe = document.createElement("span");
      badgeProbe.textContent = "2 requests";
      friendsLinkProbe.append(badgeProbe);
      const notesLinkProbe = document.createElement("a");
      notesLinkProbe.href = "/channel/e2e-notes";
      notesLinkProbe.textContent = "Saved Notes";
      const dmHeadingProbe = document.createElement("div");
      dmHeadingProbe.textContent = "Direct Messages";
      const dmVirtualProbe = document.createElement("div");
      dmVirtualProbe.style.height = "500px";
      const dmLinkProbe = document.createElement("a");
      dmLinkProbe.href = "/channel/e2e-dm";
      const dmAvatarProbe = document.createElement("img");
      dmAvatarProbe.src = "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=";
      dmAvatarProbe.style.cssText = "width:32px;height:32px;border-radius:50%;";
      const dmStatusProbe = document.createElement("span");
      dmStatusProbe.textContent = "Online";
      const dmLabelProbe = document.createElement("div");
      dmLabelProbe.append("Alice", dmStatusProbe);
      dmLinkProbe.append(dmAvatarProbe, dmLabelProbe);
      const secondDmLinkProbe = document.createElement("a");
      secondDmLinkProbe.href = "/channel/e2e-dm-2";
      secondDmLinkProbe.textContent = "Bob";
      const dmRowProbe = document.createElement("div");
      const secondDmRowProbe = document.createElement("div");
      dmRowProbe.append(dmLinkProbe);
      secondDmRowProbe.append(secondDmLinkProbe);
      dmVirtualProbe.append(dmRowProbe, secondDmRowProbe);
      homeListProbe.append(homeHeadingProbe, homeLinkProbe, document.createElement("div"), friendsLinkProbe, document.createElement("div"), notesLinkProbe, dmHeadingProbe, dmVirtualProbe);
      homeScrollProbe.append(homeListProbe);
      homePanelProbe.append(homeScrollProbe);
      homeMainProbe.append(homeRailProbe, homePanelProbe);
      let nativeToggleClicks = 0;
      let delayedSidebarMountMs = 0;
      homeHeaderIconProbe.addEventListener("click", () => {
        nativeToggleClicks++;
        if (homePanelProbe.isConnected) {
          homePanelProbe.remove();
          setHomeChevronClosed(true);
        } else if (delayedSidebarMountMs) {
          const delay = delayedSidebarMountMs;
          delayedSidebarMountMs = 0;
          setTimeout(() => {
            homeMainProbe.append(homePanelProbe);
            setHomeChevronClosed(false);
          }, delay);
        } else {
          homeMainProbe.append(homePanelProbe);
          setHomeChevronClosed(false);
        }
      });
      homeLayoutProbe.append(homeMainProbe, homeAppProbe);
      try {
        history.replaceState(null, "", "/app");
        document.body.prepend(homeLayoutProbe);
        const homeMarked = await waitFor(() => homeListProbe.hasAttribute("data-arachnid-home-list"), 2000, 25);
        await frame();
        const toolbarProbe = document.querySelector("body > [data-arachnid-home-toolbar]");
        const tabsProbe = toolbarProbe.querySelector("[data-arachnid-home-tabs]");
        const toolbarBox = toolbarProbe.getBoundingClientRect();
        const sidebarBox = homePanelProbe.getBoundingClientRect();
        const contentBox = homeContentProbe.getBoundingClientRect();
        const buttonBoxes = [...tabsProbe.children].map((item) => item.getBoundingClientRect());
        const homeVisualIcon = tabsProbe.children[0].querySelector("span").getBoundingClientRect();
        const homeVisualLabel = tabsProbe.children[0].querySelector("div").getBoundingClientRect();
        let homeClicks = 0;
        homeLinkProbe.addEventListener("click", (event) => { event.preventDefault(); homeClicks++; });
        tabsProbe.children[0].click();
        const homeMetrics = {
          marked: Boolean(homeMarked),
          originalControlsHidden: [homeLinkProbe, friendsLinkProbe, notesLinkProbe].every((item) => getComputedStyle(item).display === "none"),
          toolbarOnRight: toolbarBox.left >= sidebarBox.right,
          toolbarAboveContent: toolbarBox.bottom <= contentBox.top,
          centered: Math.abs((toolbarBox.left + toolbarBox.right) / 2 - (homeAppProbe.getBoundingClientRect().left + homeAppProbe.getBoundingClientRect().right) / 2) < 1,
          buttonContentCentered: Math.abs((homeVisualIcon.left + homeVisualLabel.right) / 2 - (buttonBoxes[0].left + buttonBoxes[0].right) / 2) < 1,
          separateCards: getComputedStyle(toolbarProbe).borderTopWidth === "1px" && getComputedStyle(homeAppProbe).borderTopWidth === "0px" && getComputedStyle(homeContentProbe.lastElementChild).borderTopWidth === "1px",
          matchingHomeEdges: Math.abs(toolbarBox.left - contentBox.left) < 1 && Math.abs(toolbarBox.right - contentBox.right) < 1,
          cardGap: contentBox.top - toolbarBox.bottom,
          homeHeaderHidden: getComputedStyle(homePageHeaderProbe).visibility === "hidden",
          horizontalButtons: buttonBoxes.every((box) => Math.abs(box.top - buttonBoxes[0].top) < 0.1 && Math.abs(box.height - buttonBoxes[0].height) < 0.1) && buttonBoxes[0].right <= buttonBoxes[1].left && buttonBoxes[1].right <= buttonBoxes[2].left,
          initialActive: tabsProbe.children[0].getAttribute("aria-current") === "page",
          clickForwarded: homeClicks === 1,
          badgePresent: tabsProbe.children[1].textContent.includes("2 requests"),
          dmStillInScrollTarget: homeScrollProbe.contains(dmLinkProbe),
          scrollable: homeScrollProbe.scrollHeight > homeScrollProbe.clientHeight,
        };
        history.replaceState(null, "", "/friends");
        window.dispatchEvent(new PopStateEvent("popstate"));
        homeMetrics.friendsActive = tabsProbe.children[1].getAttribute("aria-current") === "page";
        homeMetrics.friendsHeaderHidden = getComputedStyle(homePageHeaderProbe).visibility === "hidden";
        await frame();
        // Stoat can update the DOM before its route catches up. Its old route
        // must not pull the indicator back after the user presses Home.
        tabsProbe.children[0].click();
        badgeProbe.textContent = "2 requests ";
        await frame();
        homeMetrics.pendingHomeStable = location.pathname === "/friends" &&
          toolbarProbe.getAttribute("data-position") === "0" && homeAppProbe.getAttribute("data-arachnid-home-view") === "home";
        badgeProbe.textContent = "2 requests";
        history.replaceState(null, "", "/app");
        window.dispatchEvent(new PopStateEvent("popstate"));
        await frame();
        homeMetrics.homeAnimationPosition = toolbarProbe.getAttribute("data-position");
        homeMetrics.homeAnimationDuration = getComputedStyle(tabsProbe, "::before").transitionDuration;
        homeMetrics.reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
        homeMetrics.homeAnimationTarget = homeMetrics.homeAnimationPosition === "0" &&
          (homeMetrics.reducedMotion || homeMetrics.homeAnimationDuration !== "0s");
        const toggleProbe = homeHeaderIconProbe;
        const glyphBox = homeNativeChevron.getBoundingClientRect();
        const anchorBox = toggleProbe.getBoundingClientRect();
        homeMetrics.nativeToggleUsed = toggleProbe.hasAttribute("data-arachnid-sidebar-toggle") &&
          !document.querySelector("[data-arachnid-home-toggle]");
        homeMetrics.tooltipAnchoredToArrow = Math.abs(anchorBox.left - glyphBox.left) < 0.1 &&
          Math.abs(anchorBox.top - glyphBox.top) < 0.1 && Math.abs(anchorBox.width - glyphBox.width) < 0.1;
        homeMetrics.oldHitAreaDisabled = getComputedStyle(toggleProbe).pointerEvents === "none" &&
          getComputedStyle(homeNativeChevron).pointerEvents === "auto";
        homeNativeChevron.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        await frame();
        await frame();
        const collapsedToolbarBox = toolbarProbe.getBoundingClientRect();
        const collapsedContentBox = homeContentProbe.getBoundingClientRect();
        homeMetrics.sidebarCollapsed = !homePanelProbe.isConnected && nativeToggleClicks === 1 && toolbarProbe.isConnected;
        homeMetrics.cardsExpandTogether = collapsedToolbarBox.width > toolbarBox.width &&
          Math.abs(collapsedToolbarBox.left - collapsedContentBox.left) < 1 &&
          Math.abs(collapsedToolbarBox.right - collapsedContentBox.right) < 1;
        let hiddenNavigationClicks = 0;
        friendsLinkProbe.addEventListener("click", (event) => { event.preventDefault(); hiddenNavigationClicks++; });
        tabsProbe.children[1].click();
        await waitFor(() => hiddenNavigationClicks === 1 && !homePanelProbe.isConnected, 2000, 25);
        homeMetrics.hiddenNavigationUsesNativeControl = hiddenNavigationClicks === 1 && !homePanelProbe.isConnected && nativeToggleClicks === 3;
        homeNativeChevron.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        await frame();
        homeMetrics.sidebarReopened = homePanelProbe.isConnected && nativeToggleClicks === 4;
        homePanelProbe.remove();
        await frame();
        homeMetrics.toolbarRetainedDuringSidebarRemount = toolbarProbe.isConnected && homeAppProbe.hasAttribute("data-arachnid-home-body");
        homeMainProbe.append(homePanelProbe);
        await waitFor(() => homeListProbe.hasAttribute("data-arachnid-home-list"), 2000, 25);
        await frame();
        homeMetrics.toolbarReusedAfterSidebarRemount = document.querySelector("body > [data-arachnid-home-toolbar]") === toolbarProbe;
        history.replaceState(null, "", "/channel/e2e-notes");
        window.dispatchEvent(new PopStateEvent("popstate"));
        homeMetrics.notesActive = tabsProbe.children[2].getAttribute("aria-current") === "page";
        const notesPageProbe = document.createElement("div");
        notesPageProbe.style.cssText = "flex:1 1 auto;min-width:0;min-height:0;";
        const notesHeaderProbe = document.createElement("div");
        const notesIconProbe = document.createElement("div");
        notesIconProbe.append(document.createElementNS("http://www.w3.org/2000/svg", "svg"));
        const notesGlyphProbe = document.createElement("span");
        notesGlyphProbe.className = "material-symbols-outlined";
        notesIconProbe.append(notesGlyphProbe);
        const notesActionProbe = document.createElement("button");
        notesHeaderProbe.append(notesIconProbe, document.createTextNode("Saved Notes"), notesActionProbe);
        const notesContentProbe = document.createElement("div");
        notesContentProbe.append(document.createElement("main"));
        notesPageProbe.append(notesHeaderProbe, notesContentProbe);
        homeAppProbe.replaceChildren(notesPageProbe);
        await frame();
        const notesToolbarBox = toolbarProbe.getBoundingClientRect();
        const notesCardBox = notesHeaderProbe.getBoundingClientRect();
        homeMetrics.chatEdgesMatchToolbar = Math.abs(notesToolbarBox.left - notesCardBox.left) < 1 &&
          Math.abs(notesToolbarBox.right - notesCardBox.right) < 1 &&
          Math.abs(notesCardBox.top - notesToolbarBox.bottom - 8) < 1;
        homeMetrics.notesTitleHiddenActionsKept = getComputedStyle(notesHeaderProbe).fontSize === "0px" &&
          getComputedStyle(notesGlyphProbe).display === "none" && getComputedStyle(notesActionProbe).display !== "none";
        history.replaceState(null, "", "/channel/e2e-dm");
        window.dispatchEvent(new PopStateEvent("popstate"));
        homeMetrics.dmHasNoNavSelection = !toolbarProbe.querySelector('[aria-current="page"]');
        homeMetrics.dmHeaderRestored = getComputedStyle(notesHeaderProbe).fontSize !== "0px" && getComputedStyle(notesIconProbe).display !== "none";
        homeMetrics.nativeDmChevronMoved = getComputedStyle(notesIconProbe.firstElementChild).position === "fixed";
        let fallbackClicks = 0;
        const notesFallbackProbe = document.createElement("div");
        notesFallbackProbe.textContent = "Saved Notes";
        notesFallbackProbe.addEventListener("click", () => fallbackClicks++);
        notesLinkProbe.replaceWith(notesFallbackProbe);
        await waitFor(() => notesFallbackProbe.hasAttribute("data-arachnid-home-nav"), 2000, 25);
        tabsProbe.children[2].click();
        homeMetrics.fallbackMarked = notesFallbackProbe.hasAttribute("data-arachnid-home-nav");
        homeMetrics.fallbackClicks = fallbackClicks;
        badgeProbe.textContent = "3 requests";
        await waitFor(() => tabsProbe.children[1].textContent.includes("3 requests"), 2000, 25);
        homeMetrics.badgeUpdates = tabsProbe.children[1].textContent.includes("3 requests");
        // Simulate repeated SPA route reconciliation: the app-owned range must
        // contain exactly one page, while our toolbar remains outside it.
        homeMetrics.toolbarOutsideManagedRoot = toolbarProbe.parentElement === document.body && !homeAppProbe.contains(toolbarProbe);
        for (const page of ["home", "friends", "notes", "friends", "home"]) {
          const nextPage = document.createElement("div");
          nextPage.dataset.e2eHomePage = page;
          nextPage.style.cssText = "width:100%;min-height:0;";
          homeAppProbe.replaceChildren(nextPage);
          await frame();
        }
        homeMetrics.singlePageAfterSwitches = homeAppProbe.children.length === 1 && homeAppProbe.firstElementChild?.dataset.e2eHomePage === "home";
        homeMetrics.toolbarSurvivedSwitches = toolbarProbe.isConnected;
        history.replaceState(null, "", "/server/e2e/channel/e2e");
        homePanelProbe.remove();
        window.dispatchEvent(new PopStateEvent("popstate"));
        await waitFor(() => !document.querySelector("body > [data-arachnid-home-toolbar]"), 2000, 25);
        homeMetrics.toolbarRemovedOnLeavingHome = !document.querySelector("body > [data-arachnid-home-toolbar]");
        await check("беседы: горизонтальная навигация над контентом и отдельный список сообщений",
          homeMetrics.marked && homeMetrics.originalControlsHidden && homeMetrics.toolbarOnRight &&
          homeMetrics.toolbarAboveContent && homeMetrics.centered && homeMetrics.buttonContentCentered && homeMetrics.separateCards && homeMetrics.matchingHomeEdges && Math.abs(homeMetrics.cardGap - 8) < 1 && homeMetrics.homeHeaderHidden &&
          homeMetrics.horizontalButtons && homeMetrics.initialActive && homeMetrics.pendingHomeStable && homeMetrics.homeAnimationTarget &&
          homeMetrics.nativeToggleUsed && homeMetrics.tooltipAnchoredToArrow && homeMetrics.oldHitAreaDisabled && homeMetrics.cardsExpandTogether && homeMetrics.hiddenNavigationUsesNativeControl &&
          homeMetrics.sidebarCollapsed && homeMetrics.sidebarReopened && homeMetrics.toolbarRetainedDuringSidebarRemount && homeMetrics.toolbarReusedAfterSidebarRemount &&
          homeMetrics.clickForwarded && homeMetrics.badgePresent && homeMetrics.dmStillInScrollTarget &&
          homeMetrics.scrollable && homeMetrics.friendsActive && homeMetrics.friendsHeaderHidden && homeMetrics.notesActive &&
          homeMetrics.chatEdgesMatchToolbar && homeMetrics.notesTitleHiddenActionsKept && homeMetrics.dmHeaderRestored && homeMetrics.nativeDmChevronMoved &&
          homeMetrics.dmHasNoNavSelection && homeMetrics.fallbackMarked && homeMetrics.fallbackClicks === 1 &&
          homeMetrics.badgeUpdates && homeMetrics.toolbarOutsideManagedRoot && homeMetrics.singlePageAfterSwitches &&
          homeMetrics.toolbarSurvivedSwitches && homeMetrics.toolbarRemovedOnLeavingHome,
          homeMetrics, { measured: true });

        // Solid Router renders the destination inside a transition before it
        // commits pushState. Keep the old server URL throughout this probe;
        // unlike popstate, a normal pushState emits no route event.
        setHomeChevronClosed(true);
        homeNativeGlyph.textContent = "home";
        delayedSidebarMountMs = 250;
        const oldServerPath = location.pathname;
        const beforeTransitionClicks = nativeToggleClicks;
        homeAppProbe.replaceChildren(homeContentProbe);
        await frame();
        const transitionMetrics = {
          serverUrlStillPresent: location.pathname === oldServerPath,
          homeLayoutOnFirstFrame: homeAppProbe.hasAttribute("data-arachnid-home-body"),
          headerHiddenOnFirstFrame: getComputedStyle(homePageHeaderProbe).visibility === "hidden",
          arrowMovedOnFirstFrame: homeHeaderIconProbe.hasAttribute("data-arachnid-sidebar-toggle"),
          initializationStarted: nativeToggleClicks === beforeTransitionClicks + 1,
        };
        const transitionToolbar = await waitFor(() => {
          const toolbar = document.querySelector("body > [data-arachnid-home-toolbar]");
          return toolbar && !homePanelProbe.isConnected && nativeToggleClicks === beforeTransitionClicks + 2 ? toolbar : null;
        }, 1200, 25);
        transitionMetrics.toolbarBeforeHistoryCommit = Boolean(transitionToolbar) && location.pathname === oldServerPath;
        transitionMetrics.sidebarStillClosed = !homePanelProbe.isConnected;
        transitionMetrics.noRelayLeft = !homeMainProbe.hasAttribute("data-arachnid-home-relay");
        await check("беседы: оформление до обновления адреса при переходе со скрытой панели сервера",
          Object.values(transitionMetrics).every(Boolean), transitionMetrics, { measured: true });

        // Restore a server page before testing an ordinary committed Home URL.
        const serverTransitionPage = document.createElement("div");
        homeAppProbe.replaceChildren(serverTransitionPage);
        await waitFor(() => !document.querySelector("body > [data-arachnid-home-toolbar]"), 2000, 25);
        homeNativeGlyph.textContent = "";
        // Enter Home after a server left the native primary sidebar closed.
        // Start without a HomeSidebar or cached toolbar, as in a fresh load.
        homeAppProbe.replaceChildren(homeContentProbe);
        setHomeChevronClosed(false);
        const beforeBootstrapClicks = nativeToggleClicks;
        history.replaceState(null, "", "/app");
        window.dispatchEvent(new PopStateEvent("popstate"));
        await frame();
        const delayedOpenWasNotToggled = nativeToggleClicks === beforeBootstrapClicks &&
          !document.querySelector("body > [data-arachnid-home-toolbar]");
        setHomeChevronClosed(true);
        delayedSidebarMountMs = 250;
        window.dispatchEvent(new PopStateEvent("popstate"));
        // Before the delayed native sidebar exists, the theme must already
        // reserve and paint the final layout instead of showing Stoat's header.
        const earlyBootstrapMetrics = {
          sidebarStillAbsent: !homePanelProbe.isConnected,
          themeApplied: homeAppProbe.hasAttribute("data-arachnid-home-body"),
          placeholderVisible: getComputedStyle(homeAppProbe, "::before").content !== "none",
          headerHidden: getComputedStyle(homePageHeaderProbe).visibility === "hidden",
          nativeArrowMarked: homeHeaderIconProbe.hasAttribute("data-arachnid-sidebar-toggle"),
        };
        await frame();
        earlyBootstrapMetrics.stillThemedNextFrame = homeAppProbe.hasAttribute("data-arachnid-home-initializing") &&
          getComputedStyle(homePageHeaderProbe).visibility === "hidden";
        const bootstrappedToolbar = await waitFor(() => {
          const toolbar = document.querySelector("body > [data-arachnid-home-toolbar]");
          return toolbar && !homePanelProbe.isConnected && nativeToggleClicks >= beforeBootstrapClicks + 2 ? toolbar : null;
        }, 3000, 25);
        const bootstrapMetrics = {
          ...earlyBootstrapMetrics,
          delayedOpenWasNotToggled,
          toolbarCreated: Boolean(bootstrappedToolbar),
          sidebarRemainsClosed: !homePanelProbe.isConnected,
          temporaryNativeToggles: nativeToggleClicks - beforeBootstrapClicks,
          noRelayLeft: !homeMainProbe.hasAttribute("data-arachnid-home-relay"),
          selected: bootstrappedToolbar?.querySelector('[aria-current="page"]')?.textContent ?? null,
          headerHidden: getComputedStyle(homePageHeaderProbe).visibility === "hidden",
          arrowAvailable: homeHeaderIconProbe.hasAttribute("data-arachnid-sidebar-toggle"),
        };
        const previousHiddenNavClicks = hiddenNavigationClicks;
        bootstrappedToolbar?.querySelectorAll("button")[1]?.click();
        await waitFor(() => hiddenNavigationClicks > previousHiddenNavClicks && !homePanelProbe.isConnected, 3000, 25);
        bootstrapMetrics.navigationWorksWhileClosed = hiddenNavigationClicks === previousHiddenNavClicks + 1 && !homePanelProbe.isConnected;
        await check("беседы: вход с уже скрытой панелью сохраняет тему и штатную навигацию",
          bootstrapMetrics.delayedOpenWasNotToggled && bootstrapMetrics.sidebarStillAbsent && bootstrapMetrics.themeApplied &&
          bootstrapMetrics.placeholderVisible && bootstrapMetrics.headerHidden && bootstrapMetrics.nativeArrowMarked &&
          bootstrapMetrics.stillThemedNextFrame && bootstrapMetrics.toolbarCreated && bootstrapMetrics.sidebarRemainsClosed &&
          bootstrapMetrics.temporaryNativeToggles === 2 && bootstrapMetrics.noRelayLeft &&
          bootstrapMetrics.selected?.includes("Home") && bootstrapMetrics.headerHidden &&
          bootstrapMetrics.arrowAvailable && bootstrapMetrics.navigationWorksWhileClosed,
          bootstrapMetrics, { measured: true });

        // Conversation rows are virtualized; keep their native avatars,
        // status and links while matching the server-channel selection.
        dmLinkProbe.addEventListener("click", (event) => event.preventDefault());
        secondDmLinkProbe.addEventListener("click", (event) => event.preventDefault());
        history.replaceState(null, "", "/channel/e2e-dm");
        window.dispatchEvent(new PopStateEvent("popstate"));
        homeNativeChevron.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        await waitFor(() => homePanelProbe.isConnected && dmLinkProbe.hasAttribute("data-arachnid-active-channel"), 2000, 25);
        const dmSelectionMetrics = {
          selectedByRoute: dmLinkProbe.hasAttribute("data-arachnid-active-channel"),
          selectedBackground: getComputedStyle(dmLinkProbe).backgroundColor,
          selectedText: getComputedStyle(dmLinkProbe).color,
          selectedRadius: getComputedStyle(dmLinkProbe).borderRadius,
          inactiveBackground: getComputedStyle(secondDmLinkProbe).backgroundColor,
          avatarUnchanged: dmAvatarProbe.isConnected && getComputedStyle(dmAvatarProbe).width === "32px" &&
            getComputedStyle(dmAvatarProbe).borderRadius === "50%",
          statusIntact: dmStatusProbe.textContent === "Online" && homeScrollProbe.contains(dmStatusProbe),
          nativeScrollUnchanged: homeScrollProbe.contains(dmVirtualProbe),
          notesNotMarked: !notesFallbackProbe.hasAttribute("data-arachnid-active-channel"),
        };
        secondDmLinkProbe.click();
        dmSelectionMetrics.immediateClickSelection = secondDmLinkProbe.hasAttribute("data-arachnid-active-channel") &&
          !dmLinkProbe.hasAttribute("data-arachnid-active-channel") && location.pathname === "/channel/e2e-dm";
        await frame();
        dmSelectionMetrics.selectionSurvivesDelayedRoute = secondDmLinkProbe.hasAttribute("data-arachnid-active-channel");
        history.replaceState(null, "", "/channel/e2e-dm-2");
        window.dispatchEvent(new PopStateEvent("popstate"));
        dmLinkProbe.className = "native-attention-updated";
        await frame();
        dmSelectionMetrics.committedSelection = secondDmLinkProbe.hasAttribute("data-arachnid-active-channel") &&
          !dmLinkProbe.hasAttribute("data-arachnid-active-channel");
        const recycledDmLink = secondDmLinkProbe.cloneNode(true);
        secondDmLinkProbe.replaceWith(recycledDmLink);
        await waitFor(() => recycledDmLink.hasAttribute("data-arachnid-active-channel"), 2000, 25);
        dmSelectionMetrics.virtualizedRowRestored = recycledDmLink.hasAttribute("data-arachnid-active-channel") &&
          homeScrollProbe.contains(recycledDmLink);
        await check("беседы: выбранный контакт оформлен как канал без изменения аватаров и виртуального списка",
          dmSelectionMetrics.selectedByRoute && dmSelectionMetrics.selectedBackground === "rgb(210, 240, 230)" &&
          dmSelectionMetrics.selectedText === "rgb(60, 90, 80)" && dmSelectionMetrics.selectedRadius === "14px" &&
          dmSelectionMetrics.inactiveBackground === "rgba(0, 0, 0, 0)" && dmSelectionMetrics.avatarUnchanged &&
          dmSelectionMetrics.statusIntact && dmSelectionMetrics.nativeScrollUnchanged && dmSelectionMetrics.notesNotMarked &&
          dmSelectionMetrics.immediateClickSelection && dmSelectionMetrics.selectionSurvivesDelayedRoute &&
          dmSelectionMetrics.committedSelection && dmSelectionMetrics.virtualizedRowRestored,
          dmSelectionMetrics, { measured: true });
      } finally {
        homeLayoutProbe.remove();
        history.replaceState(null, "", homeRouteBeforeProbe);
        window.dispatchEvent(new PopStateEvent("popstate"));
      }

      const chatFrameMatches = (metrics, headerRow, contentRow) =>
        metrics.hostPaddingLeft === "0px" &&
        metrics.pageDisplay === "grid" &&
        metrics.pageBorderWidth === "0px" &&
        metrics.pageColumnGap === "12px" &&
        metrics.contentDisplay === "contents" &&
        metrics.headerGridRow === headerRow &&
        metrics.headerGridColumn === "1" &&
        metrics.headerBorderWidths.every((width) => width === "1px") &&
        metrics.headerMargins.every((margin) => margin === "0px") &&
        metrics.headerRadii.every((radius) => radius === "18px") &&
        metrics.headerHeight === 56 &&
        metrics.composerSurfaceHeight === 56 &&
        metrics.headerMatchesComposerSurface &&
        metrics.actionGroupSize[0] === 190 &&
        metrics.actionGroupSize[1] === 40 &&
        metrics.actionGroupRadius === "12px" &&
        metrics.actionGroupBackground === "rgb(250, 250, 250)" &&
        metrics.actionGroupBorderWidth === "1px" &&
        metrics.actionGroupEndInset === 27 &&
        metrics.actionGroupDividerVisible &&
        metrics.searchButtonEndInset === 35 &&
        metrics.searchIconRightInset === 43 &&
        metrics.searchButtonSize[0] === 36 &&
        metrics.searchButtonSize[1] === 36 &&
        metrics.searchButtonRadius.every((radius) => radius === "14px") &&
        metrics.searchButtonCursor === "pointer" &&
        metrics.searchButtonIconVisible &&
        metrics.mainGridRow === contentRow &&
        metrics.mainGridColumn === "1" &&
        metrics.mainBorderWidths.join() === "0px,1px,1px,1px" &&
        metrics.mainMargins.every((margin) => margin === "0px") &&
        metrics.mainBottomRadii.every((radius) => radius === "18px") &&
        metrics.mainBackground === "rgb(250, 250, 250)" &&
        metrics.mainPaddingTop === "0px" &&
        metrics.memberGridRow === headerRow &&
        metrics.memberGridColumn === "2" &&
        metrics.memberBorderWidths.every((width) => width === "1px") &&
        metrics.memberRadii.every((radius) => radius === "18px") &&
        metrics.memberBackground === "rgb(250, 250, 250)" &&
        metrics.memberPanelWidth === 160 &&
        metrics.memberPanelHeightMatchesHeaderAndMain &&
        Math.abs(metrics.memberPanelTopDelta) < 0.5 &&
        Math.abs(metrics.memberPanelBottomDelta) < 0.5 &&
        metrics.memberContentTop === "-4px" &&
        metrics.memberContentTopOffset === -3 &&
        metrics.memberHeadingTopOffset === 9 &&
        metrics.memberListMarginTop === "12px" &&
        Math.abs(metrics.memberListGapAfterHeading) < 0.5 &&
        metrics.memberCategoryTopAfterHeading >= 40 &&
        metrics.memberPanelMarked &&
        metrics.memberHeadingMarked &&
        metrics.memberListMarked &&
        metrics.headerAndMainAligned &&
        metrics.headerTouchesMain &&
        metrics.memberStartsBesideHeader &&
        metrics.memberEndsBesideMain &&
        metrics.memberGap === 12 &&
        metrics.composerSeparator === "1px" &&
        metrics.composerSurfaceRadius === "0px" &&
        metrics.composerSurfaceBackground === "rgba(0, 0, 0, 0)" &&
        metrics.sendButtonSize[0] === 48 &&
        metrics.sendButtonSize[1] === 56 &&
        metrics.sendButtonRadii.every((radius) => radius === "12px");
      const mobileActionsMatch =
        mobileActionMetrics.actionGroupSize[0] === 190 &&
        mobileActionMetrics.actionGroupSize[1] === 40 &&
        mobileActionMetrics.actionGroupRadius === "12px" &&
        mobileActionMetrics.actionGroupBackground === "rgb(250, 250, 250)" &&
        mobileActionMetrics.actionGroupBorderWidth === "1px" &&
        mobileActionMetrics.actionGroupEndInset === 27 &&
        mobileActionMetrics.actionGroupDividerVisible &&
        mobileActionMetrics.searchButtonEndInset === 35 &&
        mobileActionMetrics.searchButtonSize[0] === 36 &&
        mobileActionMetrics.searchButtonSize[1] === 36 &&
        mobileActionMetrics.searchButtonMarginEnd === "22px" &&
        mobileActionMetrics.searchIconVisible &&
        mobileActionMetrics.originalSearchIconHidden;
      const memberSidebarContentMatches = (metrics, headerRow) =>
        metrics.memberGridRow === headerRow &&
        metrics.memberGridColumn === "2" &&
        metrics.memberPanelWidth === 160 &&
        metrics.memberPanelHeightMatchesHeaderAndMain &&
        Math.abs(metrics.memberPanelTopDelta) < 0.5 &&
        Math.abs(metrics.memberPanelBottomDelta) < 0.5 &&
        metrics.memberContentTop === "-4px" &&
        metrics.memberContentTopOffset === -3 &&
        metrics.memberHeadingTopOffset === 9 &&
        metrics.memberHeadingTopFromHeader === 9 &&
        metrics.memberListMarginTop === "12px" &&
        Math.abs(metrics.memberListGapAfterHeading) < 0.5 &&
        metrics.memberCategoryTopAfterHeading >= 40 &&
        metrics.memberPanelMarked &&
        metrics.memberHeadingMarked &&
        metrics.memberListMarked &&
        metrics.memberStartsBesideHeader &&
        metrics.memberEndsBesideMain;
      await check(
        "участники: счётчик у заголовка, список начинается ниже с проверенным отступом",
        memberSidebarContentMatches(chatFrameMetrics, "2") &&
          memberSidebarContentMatches(chatFrameNoBannerMetrics, "1"),
        { withViewAsBanner: chatFrameMetrics, withoutViewAsBanner: chatFrameNoBannerMetrics },
        { measured: true },
      );
      await check(
        "arachnid: компактные действия и скруглённый квадрат кнопки отправки",
        chatFrameMatches(chatFrameMetrics, "2", "3") &&
          chatFrameMatches(chatFrameNoBannerMetrics, "1", "2") &&
          mobileActionsMatch &&
          noSidebarMetrics.columnGap === "0px" &&
          noSidebarMetrics.headerAndMainAligned &&
          noSidebarMetrics.headerAndMainFillPage,
        {
          withViewAsBanner: chatFrameMetrics,
          withoutViewAsBanner: chatFrameNoBannerMetrics,
          mobileActions: mobileActionMetrics,
          withoutMemberSidebar: noSidebarMetrics,
        },
        { measured: true },
      );
      const composerGeometryMatches = (metrics) =>
        metrics.jumpToComposerGap === 0 &&
        Math.abs(metrics.jumpToInputGap - 10.5) < 0.5 &&
        metrics.jumpToBottomMargin === "0px" &&
        metrics.newMessagesMargin === "7px" &&
        metrics.composerHeight === 65 &&
        metrics.composerFootprintHeight === 77 &&
        metrics.composerPaddingTop === "8px" &&
        metrics.composerMarginBottom === "12px" &&
        metrics.composerSurfaceHeight === 56 &&
        Math.abs(metrics.composerSurfaceTopInset - 10.5) < 0.5 &&
        Math.abs(metrics.composerBottomGap - 10.5) < 0.5 &&
        Math.abs(metrics.composerFootprintCenterOffset) < 0.5 &&
        metrics.composerAlignItems === "center" &&
        metrics.composerSurfaceAlignItems === "center" &&
        metrics.composerControlAlignItems.every((value) => value === "center") &&
        metrics.composerControlCenterOffsets.every((offset) => Math.abs(offset) < 0.5);
      await check(
        "arachnid: высота composer сохранена, содержимое сдвинуто вниз и центрировано по вертикали",
        composerGeometryMatches(chatFrameMetrics) &&
          composerGeometryMatches(chatFrameNoBannerMetrics) &&
          newMessagesMarginWithoutJumpWithMedia === "7px" &&
          newMessagesMarginWithoutJumpAtTop === "7px",
        {
          withViewAsBanner: chatFrameMetrics,
          withoutViewAsBanner: chatFrameNoBannerMetrics,
          newMessagesMarginWithoutJumpWithMedia,
          newMessagesMarginWithoutJumpAtTop,
        },
        { measured: true },
      );
      const newMessagesFillsChat = (metrics) =>
        metrics.newMessagesMarked &&
        metrics.newMessagesPosition === "absolute" &&
        metrics.newMessagesContainerWidth < metrics.mainWidth &&
        metrics.newMessagesFillsMain &&
        metrics.newMessagesFillsHeader;
      await check(
        "плашка новых сообщений: заполняет чат, не сжимаясь из-за узкой области прокрутки",
        newMessagesFillsChat(chatFrameMetrics) && newMessagesFillsChat(chatFrameNoBannerMetrics),
        { withViewAsBanner: chatFrameMetrics, withoutViewAsBanner: chatFrameNoBannerMetrics },
        { measured: true },
      );
      const jumpToBottomFillsChat = (metrics) =>
        metrics.jumpToBottomMarked &&
        metrics.jumpToBottomPosition === "relative" &&
        metrics.jumpToBottomContainerWidth < metrics.mainWidth &&
        Math.abs(metrics.jumpToBottomWidth - metrics.mainWidth) < 0.5 &&
        metrics.jumpToBottomFillsMain &&
        metrics.jumpToBottomFillsHeader;
      await check(
        "плашка «Просмотр старых сообщений»: доходит до краёв чата при узком контейнере",
        jumpToBottomFillsChat(chatFrameMetrics) &&
          jumpToBottomFillsChat(chatFrameNoBannerMetrics),
        { withViewAsBanner: chatFrameMetrics, withoutViewAsBanner: chatFrameNoBannerMetrics },
        { measured: true },
      );
      // Measure the full mobile panel at the reported 272x1038 viewport. The
      // baseline deliberately leaves ActionRail in flow; the theme must remove
      // that 56px strip so the scroller reaches the panel edge.
      const compactFrame = document.createElement("iframe");
      compactFrame.setAttribute("aria-hidden", "true");
      compactFrame.tabIndex = -1;
      compactFrame.style.cssText = "position:fixed;left:-10000px;top:0;width:272px;height:1038px;border:0;";
      document.body.append(compactFrame);
      const compactDocument = await waitFor(() => {
        const current = compactFrame.contentDocument;
        return current?.body ? current : null;
      }, 3000, 25);
      compactDocument.documentElement.style.cssText = "width:100%;height:100%;";
      compactDocument.body.style.cssText = "width:100%;height:100%;margin:0;";
      const compactThemeStyle = compactDocument.createElement("style");
      compactThemeStyle.textContent = installedThemeCss;
      const compactOverlay = compactDocument.createElement("div");
      compactOverlay.className = "settings_overlay";
      compactOverlay.style.cssText = "box-sizing:border-box;position:relative;display:flex;width:100%;height:100%;overflow:hidden;";
      const compactSidebar = compactDocument.createElement("div");
      compactSidebar.className = "settings_sidebar";
      compactSidebar.style.cssText = "box-sizing:border-box;position:absolute;inset:0 auto 0 0;display:flex;flex:1 0 218px;width:100%;padding-inline-start:12px;";
      const compactContent = compactDocument.createElement("div");
      compactContent.style.cssText = "box-sizing:border-box;position:relative;display:flex;flex:1 1 800px;min-width:0;height:100%;overflow:hidden;";
      const compactScroller = compactDocument.createElement("div");
      compactScroller.className = "settings_cont";
      compactScroller.style.cssText = "box-sizing:border-box;display:flex;flex:1 1 auto;width:100%;max-width:740px;min-width:0;height:100%;padding:12px;overflow:auto;";
      const compactColumn = compactDocument.createElement("div");
      compactColumn.style.cssText = "box-sizing:border-box;display:flex;flex:1 1 auto;flex-direction:column;min-width:0;";
      const compactTitle = compactDocument.createElement("div");
      compactTitle.className = "title";
      const compactBody = compactDocument.createElement("div");
      compactBody.style.cssText = "height:1600px;flex:0 0 auto;";
      compactColumn.append(compactTitle, compactBody);
      compactScroller.append(compactColumn);
      const compactRail = compactDocument.createElement("div");
      compactRail.className = "e2e-action-rail";
      compactRail.style.cssText = "box-sizing:border-box;position:sticky;top:0;display:flex;flex:0 0 56px;min-width:56px;width:56px;height:100%;padding:80px 8px 16px;";
      const compactClose = compactDocument.createElement("div");
      compactClose.className = "close";
      const compactCloseButton = compactDocument.createElement("button");
      compactCloseButton.type = "button";
      compactCloseButton.textContent = "close";
      compactClose.append(compactCloseButton);
      compactRail.append(compactClose);
      compactContent.append(compactScroller, compactRail);
      compactOverlay.append(compactSidebar, compactContent);
      compactDocument.body.append(compactOverlay);

      const compactBaselineScrollerRect = compactScroller.getBoundingClientRect();
      const compactBaselineContentRect = compactContent.getBoundingClientRect();
      const compactBaselinePanelRect = compactOverlay.getBoundingClientRect();
      const compactBaselineGap = Math.round(compactBaselineContentRect.right - compactBaselineScrollerRect.right);
      compactDocument.head.append(compactThemeStyle);
      await frame();
      await frame();
      const compactScrollerRect = compactScroller.getBoundingClientRect();
      const compactContentRect = compactContent.getBoundingClientRect();
      const compactPanelRect = compactOverlay.getBoundingClientRect();
      const compactRailRect = compactRail.getBoundingClientRect();
      const compactCloseRect = compactCloseButton.getBoundingClientRect();
      const compactCloseHit = compactDocument.elementFromPoint(
        compactCloseRect.left + compactCloseRect.width / 2,
        compactCloseRect.top + compactCloseRect.height / 2,
      );
      const compactMetrics = {
        viewportSize: [compactFrame.contentWindow.innerWidth, compactFrame.contentWindow.innerHeight],
        compactMediaActive: compactFrame.contentWindow.matchMedia("(max-width: 840px)").matches,
        panelSize: [Math.round(compactPanelRect.width), Math.round(compactPanelRect.height)],
        baselinePanelSize: [Math.round(compactBaselinePanelRect.width), Math.round(compactBaselinePanelRect.height)],
        scrollerWidth: Math.round(compactScrollerRect.width),
        scrollerRight: Math.round(compactScrollerRect.right),
        contentRight: Math.round(compactContentRect.right),
        panelRight: Math.round(compactPanelRect.right),
        emptyStripBefore: compactBaselineGap,
        emptyStripAfter: Math.round(compactContentRect.right - compactScrollerRect.right),
        stripReduction: compactBaselineGap - Math.round(compactContentRect.right - compactScrollerRect.right),
        scrollerEndsAtPanelEdge: Math.abs(compactScrollerRect.right - compactPanelRect.right) <= 1,
        railPosition: compactFrame.contentWindow.getComputedStyle(compactRail).position,
        railSize: [Math.round(compactRailRect.width), Math.round(compactRailRect.height)],
        scrollerPaddingEnd: compactFrame.contentWindow.getComputedStyle(compactScroller).paddingInlineEnd,
        titlePaddingEnd: compactFrame.contentWindow.getComputedStyle(compactTitle).paddingInlineEnd,
        closeRemainsClickable: compactClose.contains(compactCloseHit),
      };
      compactFrame.remove();
      await check(
        "arachnid: при 272×1038 окно заканчивается у скроллбара, без правого рельса",
        compactMetrics.viewportSize[0] === 272 &&
          compactMetrics.viewportSize[1] === 1038 &&
          compactMetrics.compactMediaActive &&
          compactMetrics.panelSize[0] === 272 &&
          compactMetrics.panelSize[1] === 1038 &&
          compactMetrics.emptyStripBefore >= 55 &&
          compactMetrics.stripReduction >= 54 &&
          compactMetrics.emptyStripAfter <= 1 &&
          compactMetrics.scrollerEndsAtPanelEdge &&
          compactMetrics.railPosition === "absolute" &&
          compactMetrics.railSize[0] === 56 &&
          compactMetrics.railSize[1] === 72 &&
          compactMetrics.scrollerPaddingEnd === "8px" &&
          compactMetrics.titlePaddingEnd === "56px" &&
          compactMetrics.closeRemainsClickable,
        compactMetrics,
        { measured: true },
      );

      // The fixture follows for-web's SettingsSidebar + SettingsContent +
      // ActionRail structure. It runs the production settings.js and theme in
      // WebView2, but is not the live for-web page; do not treat it as visual
      // proof for the upstream app DOM. The header itself is never prebuilt.
      const settingsHeader = await waitFor(() => settingsPage.querySelector(":scope > .arachnid-settings-header"), 3000, 50);
      const headerAccountCard = await waitFor(
        () => settingsHeader?.querySelector(".arachnid-settings-header-account > .arachnid-settings-header-account-card"),
        3000,
        50,
      );
      const waitForStableHeaderTitle = () =>
        waitFor(async () => {
          const current = settingsHeader?.querySelector(".arachnid-settings-header-main > .arachnid-settings-header-title");
          if (!current?.isConnected) return null;
          await frame();
          const next = settingsHeader?.querySelector(".arachnid-settings-header-main > .arachnid-settings-header-title");
          return current === next && next?.isConnected ? next : null;
        }, 3000, 25);
      const appearanceHeaderTitle = await waitForStableHeaderTitle();
      const appearanceActionsInContent = await waitFor(
        () => settingsColumn.querySelector(":scope > [data-arachnid-appearance=actions]"),
        3000,
        50,
      );
      const appearanceActionsInHeader = settingsHeader.querySelector("[data-arachnid-appearance=actions]");
      const headerClose = await waitFor(() => settingsHeader?.querySelector(".arachnid-settings-header-close .close > button"), 3000, 50);

      // Measure the actual .settings_overlay box in the desktop WebView, not
      // just its scroller. Removing the empty 56px ActionRail allowance narrows
      // the surface, and its right edge must now coincide with the scroller.
      const settingsWindowBox = settingsPage.getBoundingClientRect();
      const settingsContentBox = headerContent.getBoundingClientRect();
      const settingsScrollerBox = headerScrollPane.getBoundingClientRect();
      const settingsWindowViewportWidth = window.innerWidth;
      const settingsWindowMetrics = {
        desktopMode: window.matchMedia("(min-width: 841px) and (min-height: 601px)").matches,
        viewportWidth: settingsWindowViewportWidth,
        actualWidth: Math.round(settingsWindowBox.width),
        expectedWidth: Math.round(Math.min(900, settingsWindowViewportWidth - 48)),
        previousWidth: Math.round(Math.min(1060, settingsWindowViewportWidth - 48)),
        scrollerToContentGap: Math.round(settingsContentBox.right - settingsScrollerBox.right),
        scrollerToWindowGap: Math.round(settingsWindowBox.right - settingsScrollerBox.right),
        actionRailPosition: getComputedStyle(headerActionRail).position,
        actionRailWidth: Math.round(headerActionRail.getBoundingClientRect().width),
        closeIsMirrored: headerClose.closest(".close")?.dataset.arachnidHeaderMirror === "close",
      };
      await check(
        "arachnid: само окно настроек стало уже, пустой рельс не отнимает ширину скроллера",
        settingsWindowMetrics.desktopMode &&
          settingsWindowMetrics.viewportWidth > 948 &&
          settingsWindowMetrics.actualWidth === settingsWindowMetrics.expectedWidth &&
          settingsWindowMetrics.actualWidth < settingsWindowMetrics.previousWidth &&
          Math.abs(settingsWindowMetrics.scrollerToContentGap) <= 1 &&
          Math.abs(settingsWindowMetrics.scrollerToWindowGap) <= 1 &&
          settingsWindowMetrics.actionRailPosition === "absolute" &&
          settingsWindowMetrics.actionRailWidth === 56 &&
          settingsWindowMetrics.closeIsMirrored,
        settingsWindowMetrics,
        { measured: true },
      );

      const accountSource = settingsPage.querySelector('.settings_sidebar a.button[data-arachnid-header-source="account"]');
      const titleSource = settingsPage.querySelector('.settings_cont > div > span[data-arachnid-header-source="title"]');
      const closeSource = settingsPage.querySelector('.e2e-action-rail .close[data-arachnid-header-source="close"] > button');
      const headerMain = settingsHeader.querySelector(".arachnid-settings-header-main");
      const headerTitleLink = appearanceHeaderTitle.querySelector(".e2e-breadcrumb-link");
      let accountForwarded = false;
      let titleLinkForwarded = false;
      let closeForwarded = false;
      accountSource?.addEventListener("click", () => (accountForwarded = true));
      titleSource?.querySelector(".e2e-breadcrumb-link")?.addEventListener("click", () => (titleLinkForwarded = true));
      closeSource?.addEventListener("click", () => (closeForwarded = true));
      headerAccountCard.click();
      headerTitleLink?.click();
      headerClose.click();

      const accountBox = headerAccountCard.getBoundingClientRect();
      const appearanceTitleBox = appearanceHeaderTitle.getBoundingClientRect();
      const appearanceActionsBox = appearanceActionsInContent.getBoundingClientRect();
      const appearanceColumnBox = settingsColumn.getBoundingClientRect();
      const accountStyle = getComputedStyle(headerAccountCard);
      const titleStyle = getComputedStyle(appearanceHeaderTitle);
      const closeStyle = getComputedStyle(headerClose);
      const headerBandStyle = getComputedStyle(settingsHeader);
      const appearanceHeaderLayout = {
        bandHeight: Math.round(Number.parseFloat(headerBandStyle.height)),
        headerDisplay: getComputedStyle(settingsPage).display,
        accountMinHeight: accountStyle.minHeight,
        accountRadius: accountStyle.borderTopLeftRadius,
        accountText: headerAccountCard.textContent.trim(),
        accountToTitleCenter: Math.round(Math.abs(accountBox.top + accountBox.height / 2 - (appearanceTitleBox.top + appearanceTitleBox.height / 2))),
        accountIsInDedicatedSlot: headerAccountCard.parentElement === settingsHeader.querySelector(".arachnid-settings-header-account") &&
          accountSource?.parentElement.classList.contains("e2e-prepend") &&
          settingsPage.querySelectorAll(".e2e-group").length >= 4,
        sourceAccountHidden: accountSource && getComputedStyle(accountSource).display === "none" && accountSource.getAttribute("aria-hidden") === "true",
        titlePosition: titleStyle.position,
        titleFont: {
          family: titleStyle.fontFamily,
          size: titleStyle.fontSize,
          lineHeight: titleStyle.lineHeight,
          weight: titleStyle.fontWeight,
          letterSpacing: titleStyle.letterSpacing,
        },
        titleIsInHeader: appearanceHeaderTitle.parentElement === headerMain && titleSource?.getAttribute("aria-hidden") === "true" &&
          getComputedStyle(titleSource).display === "none",
        titleHeight: Math.round(appearanceTitleBox.height),
        actionsInContent: appearanceActionsInContent.parentElement === settingsColumn &&
          appearanceActionsInContent.previousElementSibling === titleSource,
        actionsAbsentFromHeader: !appearanceActionsInHeader,
        actionsCenterOffset: Math.round(Math.abs(
          appearanceActionsBox.left + appearanceActionsBox.width / 2 - (appearanceColumnBox.left + appearanceColumnBox.width / 2),
        )),
        closeSize: [closeStyle.width, closeStyle.height],
        closeRadius: closeStyle.borderTopLeftRadius,
        nativeAccountClick: accountForwarded,
        nativeBreadcrumbClick: titleLinkForwarded,
        nativeCloseClick: closeForwarded,
      };
      await check(
        "arachnid: зеркала аккаунта и заголовка в шапке, кнопки внешнего вида — под заголовком в содержимом",
        appearanceHeaderLayout.bandHeight === 72 &&
          appearanceHeaderLayout.headerDisplay === "grid" &&
          appearanceHeaderLayout.accountMinHeight === "56px" &&
          appearanceHeaderLayout.accountRadius === "16px" &&
          appearanceHeaderLayout.accountText.includes("My Account") &&
          appearanceHeaderLayout.accountToTitleCenter <= 8 &&
          appearanceHeaderLayout.accountIsInDedicatedSlot &&
          appearanceHeaderLayout.sourceAccountHidden &&
          appearanceHeaderLayout.titlePosition === "static" &&
          appearanceHeaderLayout.titleFont.size === "22px" &&
          appearanceHeaderLayout.titleFont.lineHeight === "28px" &&
          appearanceHeaderLayout.titleFont.weight === "550" &&
          ["0px", "normal"].includes(appearanceHeaderLayout.titleFont.letterSpacing) &&
          appearanceHeaderLayout.titleIsInHeader &&
          appearanceHeaderLayout.titleHeight >= 56 &&
          appearanceHeaderLayout.actionsInContent &&
          appearanceHeaderLayout.actionsAbsentFromHeader &&
          appearanceHeaderLayout.actionsCenterOffset <= 1 &&
          appearanceHeaderLayout.closeSize[0] === "40px" &&
          appearanceHeaderLayout.closeSize[1] === "40px" &&
          appearanceHeaderLayout.closeRadius === "14px" &&
          appearanceHeaderLayout.nativeAccountClick &&
          appearanceHeaderLayout.nativeBreadcrumbClick &&
          appearanceHeaderLayout.nativeCloseClick,
        appearanceHeaderLayout,
        { measured: true },
      );

      // Simulate the stock client, where the Arachnid layout marker is
      // absent, without replacing the live settings header or app stylesheet.
      settingsPage.style.setProperty("--arachnid-theme-settings-action-layout", "inline");
      triggerSettingsScan();
      const clientAppearanceActions = await waitFor(() => {
        const actions = pageTitle.querySelector(':scope > [data-arachnid-appearance="actions"]');
        return actions && pageTitle.hasAttribute("data-arachnid-title-row") ? actions : null;
      }, 3000, 50);
      const clientAppearanceInlineMetrics = clientAppearanceActions
        ? await measureInlineHeadingActions(pageTitle, ".e2e-breadcrumb-current", '[data-arachnid-appearance="actions"]')
        : null;
      const clientAppearanceLayout = {
        actionsInTitle: clientAppearanceActions?.parentElement === pageTitle,
        themeOnlyRowClassRemoved: !clientAppearanceActions?.classList.contains("arachnid-page-actions"),
        titleRowMarker: pageTitle.hasAttribute("data-arachnid-title-row"),
        labels: [...(clientAppearanceActions?.querySelectorAll(".arachnid-button") ?? [])].map((button) => button.lastChild.textContent),
        inline: clientAppearanceInlineMetrics,
      };
      await check(
        "клиент: каталог тем, папка и QuickCSS стоят напротив заголовка «Внешний вид»",
        clientAppearanceLayout.actionsInTitle &&
          clientAppearanceLayout.themeOnlyRowClassRemoved &&
          clientAppearanceLayout.titleRowMarker &&
          ["Каталог,Папка,QuickCSS", "Catalog,Folder,QuickCSS"].includes(clientAppearanceLayout.labels.join()) &&
          clientAppearanceInlineMetrics?.display === "flex" &&
          clientAppearanceInlineMetrics.actionsInHeading &&
          clientAppearanceInlineMetrics.headingAndActionsCentered &&
          clientAppearanceInlineMetrics.actionsAfterHeading &&
          clientAppearanceInlineMetrics.actionsRightAligned &&
          clientAppearanceInlineMetrics.buttonCount === 3 &&
          clientAppearanceInlineMetrics.buttonRows === 1,
        clientAppearanceLayout,
        { measured: true },
      );
      settingsPage.style.removeProperty("--arachnid-theme-settings-action-layout");
      triggerSettingsScan();
      const themeAppearanceRestored = await waitFor(
        () =>
          appearanceActions.parentElement === settingsColumn &&
          appearanceActions.previousElementSibling === pageTitle &&
          appearanceActions.classList.contains("arachnid-page-actions"),
        3000,
        50,
      );
      await check(
        "arachnid: после проверки штатной раскладки кнопки остаются под заголовком",
        Boolean(themeAppearanceRestored),
        { restored: Boolean(themeAppearanceRestored) },
      );

      const filler = document.createElement("div");
      filler.className = "e2e-settings-filler";
      filler.style.cssText = "height:1200px;flex:none;";
      settingsColumn.append(filler);
      headerScrollPane.scrollTop = 0;
      headerSidebarViewport.scrollTop = 0;
      await frame();
      const titleBeforeScroll = await waitForStableHeaderTitle();
      const headerTopBeforeScroll = settingsHeader.getBoundingClientRect().top;
      const accountTopBeforeScroll = headerAccountCard.getBoundingClientRect().top;
      const titleTopBeforeScroll = titleBeforeScroll?.getBoundingClientRect().top ?? null;
      const contentTopBeforeScroll = filler.getBoundingClientRect().top;
      const sidebarTopBeforeScroll = settingsPage.querySelector(".e2e-group").getBoundingClientRect().top;
      headerScrollPane.scrollTop = 180;
      await frame();
      const sidebarStayedIndependent = headerSidebarViewport.scrollTop === 0;
      headerSidebarViewport.scrollTop = 180;
      await frame();
      await frame();
      const headerTopAfterScroll = settingsHeader.getBoundingClientRect().top;
      const headerMotionStart = themeStyle.textContent.lastIndexOf("@media (prefers-reduced-motion: reduce) {");
      const headerMotionRuleEnd = themeStyle.textContent.indexOf("}", headerMotionStart);
      const headerMotionAccessible =
        headerMotionStart >= 0 &&
        themeStyle.textContent.slice(headerMotionStart, headerMotionRuleEnd).includes(".settings_overlay .close > button");
      const titleAfterScroll = await waitForStableHeaderTitle();
      const independentScroll = {
        headerStable: Math.abs(headerTopAfterScroll - headerTopBeforeScroll) <= 1,
        accountStable: Math.abs(headerAccountCard.getBoundingClientRect().top - accountTopBeforeScroll) <= 1,
        titleStable: Boolean(
          titleBeforeScroll?.isConnected &&
            titleAfterScroll?.isConnected &&
            titleTopBeforeScroll !== null &&
            Math.abs(titleAfterScroll.getBoundingClientRect().top - titleTopBeforeScroll) <= 1,
        ),
        titleTopBeforeScroll,
        titleTopAfterScroll: titleAfterScroll?.getBoundingClientRect().top ?? null,
        titleReplacedDuringScroll: titleAfterScroll !== titleBeforeScroll,
        settingsScrollTop: headerScrollPane.scrollTop,
        sidebarScrollTop: headerSidebarViewport.scrollTop,
        settingsContentMoved: filler.getBoundingClientRect().top < contentTopBeforeScroll - 100,
        sidebarContentMoved: settingsPage.querySelector(".e2e-group").getBoundingClientRect().top < sidebarTopBeforeScroll - 100,
        sidebarStayedIndependent,
        outerPaneDoesNotScroll: headerContent.scrollTop === 0,
        headerMotionAccessible,
      };
      await check(
        "arachnid: заголовок неподвижен; область настроек и боковая панель прокручиваются независимо",
        independentScroll.headerStable &&
          independentScroll.accountStable &&
          independentScroll.titleStable &&
          !independentScroll.titleReplacedDuringScroll &&
          independentScroll.settingsScrollTop === 180 &&
          independentScroll.sidebarScrollTop === 180 &&
          independentScroll.settingsContentMoved &&
          independentScroll.sidebarContentMoved &&
          independentScroll.sidebarStayedIndependent &&
          independentScroll.outerPaneDoesNotScroll &&
          independentScroll.headerMotionAccessible,
        independentScroll,
        { measured: true },
      );
      headerScrollPane.scrollTop = 0;
      headerSidebarViewport.scrollTop = 0;
      await frame();
      filler.remove();

      // for-web Switch.Override uses three native div[role=radio] elements.
      // Its flex parent stretches when a permission description wraps; model
      // the upstream styles and keep the actual radio click/state semantics.
      const permissionProbeStyles = document.createElement("style");
      permissionProbeStyles.textContent = `
        .e2e-permission-row { display:flex; gap:8px; }
        .e2e-permission-description { flex-grow:1; }
        .e2e-permission-switch { flex-shrink:0; display:inline-flex; margin:4px 0; overflow:hidden; border-radius:8px; background:rgb(0, 60, 0); }
        .e2e-permission-switch[aria-disabled=true] { opacity:0.38; }
        .e2e-permission-radio { position:relative; width:36px; height:36px; flex:0 0 36px; display:flex; align-items:center; justify-content:center; background:rgb(40, 45, 40); cursor:pointer; }
        .e2e-permission-radio[aria-checked=true] { background:rgb(0, 255, 0); color:rgb(255, 0, 0); }
      `;
      document.head.append(permissionProbeStyles);
      const permissionFixture = document.createElement("div");
      permissionFixture.style.cssText = "--md-sys-color-surface:rgb(30,30,30);--md-sys-color-on-surface:rgb(240,240,240);--md-sys-color-on-surface-variant:rgb(160,160,160);--md-sys-color-primary:rgb(100,220,190);--md-sys-color-on-primary:rgb(0,0,0);";
      const makePermission = (descriptionHeight, initial, disabled = false) => {
        const row = document.createElement("div");
        row.className = "e2e-permission-row";
        const description = document.createElement("div");
        description.className = "e2e-permission-description";
        description.style.minHeight = `${descriptionHeight}px`;
        description.textContent = "Permission with description";
        const group = document.createElement("div");
        group.className = "e2e-permission-switch";
        group.setAttribute("role", "radiogroup");
        group.setAttribute("aria-disabled", String(disabled));
        let changes = 0;
        for (const [index, name] of ["check", "remove", "close"].entries()) {
          const radio = document.createElement("div");
          radio.className = "e2e-permission-radio";
          radio.setAttribute("role", "radio");
          radio.setAttribute("aria-checked", String(index === initial));
          radio.setAttribute("aria-disabled", String(disabled));
          const ripple = document.createElement("md-ripple");
          const symbol = document.createElement("span");
          symbol.className = "material-symbols-outlined";
          symbol.textContent = name;
          radio.append(ripple, symbol);
          radio.addEventListener("click", () => {
            if (disabled) return;
            changes++;
            for (const item of group.children) item.setAttribute("aria-checked", String(item === radio));
          });
          group.append(radio);
        }
        row.append(description, group);
        permissionFixture.append(row);
        return { row, group, changes: () => changes };
      };
      const longPermission = makePermission(100, 0);
      const shortPermission = makePermission(56, 2);
      const disabledPermission = makePermission(100, 1, true);
      const unrelatedRadioGroup = document.createElement("div");
      unrelatedRadioGroup.setAttribute("role", "radiogroup");
      unrelatedRadioGroup.style.height = "30px";
      unrelatedRadioGroup.innerHTML = '<div role="radio">One</div><div role="radio">Two</div><div role="radio">Three</div>';
      permissionFixture.append(unrelatedRadioGroup);
      settingsColumn.append(permissionFixture);
      await frame();
      const permissionGroup = longPermission.group;
      const permissionRadios = [...permissionGroup.children];
      const groupBox = permissionGroup.getBoundingClientRect();
      const rowBox = longPermission.row.getBoundingClientRect();
      const radioBoxes = permissionRadios.map((radio) => radio.getBoundingClientRect());
      const groupStyle = getComputedStyle(permissionGroup);
      const sliderStyle = () => getComputedStyle(permissionGroup, "::before");
      const sliderX = () => new DOMMatrixReadOnly(sliderStyle().transform === "none" ? undefined : sliderStyle().transform).m41;
      const permissionMetrics = {
        groupSize: [Math.round(groupBox.width), Math.round(groupBox.height)],
        centeredOnLongDescription: Math.abs((groupBox.top + groupBox.bottom - rowBox.top - rowBox.bottom) / 2) < 1,
        shortGroupHeight: Math.round(shortPermission.group.getBoundingClientRect().height),
        equalRadioHeight: radioBoxes.every((box) => Math.abs(box.height - 46) < 0.1),
        noExtraColoredStrip: radioBoxes.every((box) => Math.abs(groupBox.bottom - box.bottom - 5) < 0.1) && groupStyle.backgroundColor !== "rgb(0, 60, 0)",
        radioBackgroundsTransparent: permissionRadios.every((radio) => getComputedStyle(radio).backgroundColor === "rgba(0, 0, 0, 0)"),
        sliderDuration: sliderStyle().transitionDuration,
        sliderStartsAllow: Math.abs(sliderX()) < 0.5,
        iconsUnchanged: permissionRadios.map((radio) => radio.querySelector(".material-symbols-outlined")?.textContent).join() === "check,remove,close",
        ripplesKept: permissionRadios.every((radio) => radio.querySelector("md-ripple")),
        unrelatedUnchanged: Math.round(unrelatedRadioGroup.getBoundingClientRect().height) === 30,
        reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
      };
      permissionRadios[1].click();
      await sleep(380);
      permissionMetrics.neutralSelected = permissionRadios[1].getAttribute("aria-checked") === "true" &&
        permissionRadios[0].getAttribute("aria-checked") === "false" && longPermission.changes() === 1;
      permissionMetrics.sliderMovesNeutral = Math.abs(sliderX() - 44) < 1;
      permissionRadios[2].click();
      await sleep(380);
      permissionMetrics.denySelected = permissionRadios[2].getAttribute("aria-checked") === "true" && longPermission.changes() === 2;
      permissionMetrics.sliderMovesDeny = Math.abs(sliderX() - 88) < 1;
      disabledPermission.group.firstElementChild.click();
      permissionMetrics.disabledUnchanged = disabledPermission.changes() === 0 &&
        disabledPermission.group.children[1].getAttribute("aria-checked") === "true" &&
        getComputedStyle(disabledPermission.group).opacity === "0.38";
      await check("права: компактный анимированный трёхпозиционный переключатель без цветной полосы",
        permissionMetrics.groupSize.join() === "142,56" && permissionMetrics.centeredOnLongDescription &&
        permissionMetrics.shortGroupHeight === 56 && permissionMetrics.equalRadioHeight && permissionMetrics.noExtraColoredStrip &&
        permissionMetrics.radioBackgroundsTransparent && permissionMetrics.sliderStartsAllow && permissionMetrics.iconsUnchanged &&
        permissionMetrics.ripplesKept && permissionMetrics.unrelatedUnchanged &&
        (permissionMetrics.reducedMotion || permissionMetrics.sliderDuration.includes("0.32s")) &&
        permissionMetrics.neutralSelected && permissionMetrics.sliderMovesNeutral && permissionMetrics.denySelected &&
        permissionMetrics.sliderMovesDeny && permissionMetrics.disabledUnchanged,
        permissionMetrics, { measured: true });

      // Both override editors and on/off permission editors use the same
      // native sticky two-button action row. Preserve layout and disabled
      // behaviour while changing only the pill-shaped corners.
      const makePermissionActions = (parent) => {
        const sticky = document.createElement("div");
        sticky.style.cssText = "position:sticky;bottom:16px;padding:8px;border-radius:999px;background:rgb(30,40,50);";
        const row = document.createElement("div");
        row.style.cssText = "display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;";
        const reset = document.createElement("button");
        const save = document.createElement("button");
        reset.textContent = "Reset";
        save.textContent = "Save";
        for (const button of [reset, save]) button.style.cssText = "height:40px;border-radius:999px;background:rgb(70,80,90);";
        reset.disabled = true;
        row.append(reset, save);
        sticky.append(row);
        parent.append(sticky);
        return { sticky, row, reset, save };
      };
      const overrideActions = makePermissionActions(permissionFixture);
      const booleanPermissionFixture = document.createElement("div");
      booleanPermissionFixture.append(document.createElement("mdui-checkbox"));
      const booleanActions = makePermissionActions(booleanPermissionFixture);
      settingsColumn.append(booleanPermissionFixture);
      const unrelatedActionsFixture = document.createElement("div");
      const unrelatedActions = makePermissionActions(unrelatedActionsFixture);
      settingsColumn.append(unrelatedActionsFixture);
      let resetClicks = 0, saveClicks = 0;
      overrideActions.reset.addEventListener("click", () => resetClicks++);
      overrideActions.save.addEventListener("click", () => saveClicks++);
      overrideActions.reset.click();
      overrideActions.save.click();
      const disabledResetIgnored = resetClicks === 0 && overrideActions.reset.disabled;
      overrideActions.reset.disabled = false;
      overrideActions.reset.click();
      const permissionActionsMetrics = {
        overrideRadii: [overrideActions.reset, overrideActions.save].map((button) => getComputedStyle(button).borderRadius),
        booleanRadii: [booleanActions.reset, booleanActions.save].map((button) => getComputedStyle(button).borderRadius),
        containerRadii: [overrideActions.sticky, booleanActions.sticky].map((panel) => getComputedStyle(panel).borderRadius),
        containerBackground: getComputedStyle(overrideActions.sticky).backgroundColor,
        unrelatedRadius: getComputedStyle(unrelatedActions.save).borderRadius,
        unrelatedContainerRadius: getComputedStyle(unrelatedActions.sticky).borderRadius,
        disabledResetIgnored,
        actionsWork: resetClicks === 1 && saveClicks === 1,
        originalBackground: getComputedStyle(overrideActions.save).backgroundColor,
        originalHeight: getComputedStyle(overrideActions.save).height,
        equalColumns: Math.abs(overrideActions.reset.getBoundingClientRect().width - overrideActions.save.getBoundingClientRect().width) < 1,
      };
      await check("права: кнопки сброса и сохранения прямоугольные со скруглением и штатными состояниями",
        permissionActionsMetrics.overrideRadii.every((radius) => radius === "14px") &&
        permissionActionsMetrics.booleanRadii.every((radius) => radius === "14px") &&
        permissionActionsMetrics.containerRadii.every((radius) => radius === "18px") &&
        permissionActionsMetrics.containerBackground === "rgb(30, 40, 50)" &&
        permissionActionsMetrics.unrelatedRadius === "14px" && permissionActionsMetrics.unrelatedContainerRadius === "999px" &&
        permissionActionsMetrics.disabledResetIgnored &&
        permissionActionsMetrics.actionsWork && permissionActionsMetrics.originalBackground === "rgb(70, 80, 90)" &&
        permissionActionsMetrics.originalHeight === "40px" && permissionActionsMetrics.equalColumns,
        permissionActionsMetrics, { measured: true });

      // Cover representative actions from the chat, settings, floating dialogs
      // and the client's formatting toolbar, not just one permission screen.
      const actionGeometryFixture = document.createElement("div");
      actionGeometryFixture.innerHTML = `<div class="app_body"><button class="chat-action" style="width:40px;height:40px;border-radius:999px;background:rgb(40,50,60)">A</button></div>
        <div class="settings_overlay"><button class="arachnid-button" style="border-radius:999px">Settings</button><a class="button" style="border-radius:999px">Native settings</a></div>
        <div class="floating-fixture"><button class="arachnid-gifs-text-button" style="border-radius:999px">Save</button><button disabled style="border-radius:999px">Disabled</button></div>
        <div class="arachnid-format-menu" style="border-radius:999px"><button style="border-radius:999px">Format</button></div>
        <button data-swatch style="border-radius:50%"></button><button data-column="1" data-row="1" style="border-radius:4px"></button>
        <button role="switch" style="border-radius:999px"></button>`;
      document.body.append(actionGeometryFixture);
      let genericActionClicks = 0;
      const genericAction = actionGeometryFixture.querySelector(".chat-action");
      genericAction.addEventListener("click", () => genericActionClicks++);
      genericAction.click();
      const actionGeometryMetrics = {
        radii: [...actionGeometryFixture.querySelectorAll(".chat-action, .arachnid-button, a.button, .arachnid-gifs-text-button, button:disabled, .arachnid-format-menu > button")].map((element) => getComputedStyle(element).borderRadius),
        formatContainerRadius: getComputedStyle(actionGeometryFixture.querySelector(".arachnid-format-menu")).borderRadius,
        colorSwatchRadius: getComputedStyle(actionGeometryFixture.querySelector("[data-swatch]")).borderRadius,
        tableCellRadius: getComputedStyle(actionGeometryFixture.querySelector("[data-column][data-row]")).borderRadius,
        switchRadius: getComputedStyle(actionGeometryFixture.querySelector('[role="switch"]')).borderRadius,
        actionSize: [getComputedStyle(genericAction).width, getComputedStyle(genericAction).height],
        actionBackground: getComputedStyle(genericAction).backgroundColor,
        nativeClick: genericActionClicks === 1,
        disabledPreserved: actionGeometryFixture.querySelector("button:disabled").disabled,
      };
      await check("тема: единая геометрия обычных кнопок и панели форматирования без изменения переключателей и палитры",
        actionGeometryMetrics.radii.length === 6 && actionGeometryMetrics.radii.every((radius) => radius === "14px") &&
        actionGeometryMetrics.formatContainerRadius === "18px" && actionGeometryMetrics.colorSwatchRadius === "50%" &&
        actionGeometryMetrics.tableCellRadius === "4px" && actionGeometryMetrics.switchRadius === "999px" &&
        actionGeometryMetrics.actionSize.join() === "40px,40px" && actionGeometryMetrics.actionBackground === "rgb(40, 50, 60)" &&
        actionGeometryMetrics.nativeClick && actionGeometryMetrics.disabledPreserved,
        actionGeometryMetrics, { measured: true });
      actionGeometryFixture.remove();
      booleanPermissionFixture.remove();
      unrelatedActionsFixture.remove();
      permissionFixture.remove();
      permissionProbeStyles.remove();

      // Server and channel settings use the same upstream SettingsSidebar and
      // SettingsContent components, but have a BackCard instead of an account
      // card. Exercise the real bridge against both variants, including a
      // breadcrumb, floating action and independently scrolling panes.
      for (const [kind, contextName] of [["server", "Example server"], ["channel", "Example channel"]]) {
        const otherSettings = document.createElement("div");
        otherSettings.className = "settings_overlay";
        otherSettings.style.cssText = "position:fixed;left:-10000px;top:0;animation:none!important;";
        otherSettings.innerHTML = `<div class="settings_sidebar"><div><div class="content"><div class="other-column">
          <a class="button other-back">Back</a>
          <div class="other-category"><span class="other-context">${contextName}</span><div class="other-links">
            ${Array.from({ length: 30 }, (_, index) => `<a class="button" ${index === 0 ? 'aria-selected="true"' : ''} style="display:flex;min-height:40px">Section ${index}</a>`).join("")}
          </div></div></div></div></div></div>
          <div class="other-content"><div class="settings_cont"><div class="other-page-column">
            <span class="other-title"><span class="other-breadcrumb" role="button">Overview</span></span>
            <div class="other-page" style="height:1600px;flex:none">Settings content</div>
          </div></div><div class="other-rail"><div class="close"><button type="button">Close</button></div>
            <div class="other-actions"><button type="button">Save</button></div></div></div>`;
        document.body.append(otherSettings);
        const otherSidebar = otherSettings.querySelector(".settings_sidebar");
        const otherSidebarScroller = otherSidebar.firstElementChild;
        const otherScroller = otherSettings.querySelector(".settings_cont");
        const otherTitle = otherSettings.querySelector(".other-title");
        const otherContext = otherSettings.querySelector(".other-context");
        const otherClose = otherSettings.querySelector(".other-rail .close button");
        const otherAction = otherSettings.querySelector(".other-actions button");
        let breadcrumbClicks = 0, closeClicks = 0, actionClicks = 0;
        otherTitle.querySelector(".other-breadcrumb").addEventListener("click", () => breadcrumbClicks++);
        otherClose.addEventListener("click", () => closeClicks++);
        otherAction.addEventListener("click", () => actionClicks++);
        const otherHeader = await waitFor(() => otherSettings.querySelector(":scope > .arachnid-settings-header"), 3000, 25);
        const otherHeaderTitle = await waitFor(() => otherHeader?.querySelector(".arachnid-settings-header-title"), 3000, 25);
        const otherHeaderContext = otherHeader?.querySelector(".arachnid-settings-header-context");
        const otherHeaderClose = otherHeader?.querySelector(".arachnid-settings-header-close .close button");
        const beforeScroll = otherHeader?.getBoundingClientRect().top;
        otherHeaderTitle?.querySelector(".other-breadcrumb")?.click();
        otherHeaderClose?.click();
        otherAction.click();
        otherScroller.scrollTop = 180;
        await frame();
        const otherIndependent = otherSidebarScroller.scrollTop === 0;
        otherSidebarScroller.scrollTop = 180;
        await frame();
        const otherMetrics = {
          headerHeight: Math.round(otherHeader?.getBoundingClientRect().height ?? 0),
          headerFixed: Math.abs((otherHeader?.getBoundingClientRect().top ?? 0) - beforeScroll) <= 1,
          context: otherHeaderContext?.textContent.trim(),
          contextSourceHidden: getComputedStyle(otherContext).display === "none",
          titleInHeader: otherHeaderTitle?.textContent.trim() === "Overview" && getComputedStyle(otherTitle).display === "none",
          contentScroll: otherScroller.scrollTop,
          sidebarScroll: otherSidebarScroller.scrollTop,
          independent: otherIndependent,
          overflow: getComputedStyle(otherScroller).overflowY,
          scrollbarWidth: getComputedStyle(otherScroller).scrollbarWidth,
          breadcrumbClicks, closeClicks, actionClicks,
          actionInteractive: getComputedStyle(otherSettings.querySelector(".other-actions")).pointerEvents === "auto",
          noUserOnlyEntries: !otherSidebar.querySelector('[data-arachnid-entry]'),
        };
        otherContext.textContent = `${contextName} updated`;
        otherMetrics.contextUpdates = Boolean(await waitFor(() =>
          otherHeader.querySelector(".arachnid-settings-header-context")?.textContent.trim() === `${contextName} updated`, 2000, 25));
        const nextOtherTitle = document.createElement("span");
        nextOtherTitle.textContent = "Permissions";
        otherTitle.replaceWith(nextOtherTitle);
        otherMetrics.titleUpdates = Boolean(await waitFor(() =>
          otherHeader.querySelector(".arachnid-settings-header-title")?.textContent.trim() === "Permissions", 2000, 25));
        otherMetrics.oldTitleRestored = !otherTitle.hasAttribute("data-arachnid-header-source") && !otherTitle.hasAttribute("aria-hidden");
        otherSettings.style.setProperty("--arachnid-theme-settings-header", "disabled");
        triggerSettingsScan();
        otherMetrics.restoredWhenDisabled = Boolean(await waitFor(() =>
          !otherSettings.querySelector(":scope > .arachnid-settings-header") &&
          !otherContext.hasAttribute("data-arachnid-header-source") &&
          !nextOtherTitle.hasAttribute("data-arachnid-header-source") &&
          !otherClose.parentElement.hasAttribute("data-arachnid-header-source"), 2000, 25));
        await check(`настройки ${kind}: единая шапка, независимая прокрутка и штатные действия`,
          otherMetrics.headerHeight === 72 && otherMetrics.headerFixed && otherMetrics.context === contextName &&
          otherMetrics.contextSourceHidden && otherMetrics.titleInHeader && otherMetrics.contentScroll === 180 &&
          otherMetrics.sidebarScroll === 180 && otherMetrics.independent && otherMetrics.overflow === "auto" &&
          otherMetrics.scrollbarWidth === "thin" && otherMetrics.breadcrumbClicks === 1 && otherMetrics.closeClicks === 1 &&
          otherMetrics.actionClicks === 1 && otherMetrics.actionInteractive && otherMetrics.noUserOnlyEntries &&
          otherMetrics.contextUpdates && otherMetrics.titleUpdates && otherMetrics.oldTitleRestored && otherMetrics.restoredWhenDisabled,
          otherMetrics, { measured: true });
        otherSettings.remove();
      }

      // for-web CategoryButton.Select calls scrollIntoView() on the active row
      // of a long menu. With the theme's out-of-flow panel, opening a language
      // or audio-output menu must not move the settings pane itself.
      for (const label of ["Select your language"]) {
        const dropdown = document.createElement("div");
        dropdown.style.cssText = "margin-block-start:900px;flex:0 0 auto;";
        const triggerRow = document.createElement("summary");
        const trigger = document.createElement("a");
        trigger.className = "button";
        trigger.textContent = label;
        triggerRow.append(trigger);
        const optionsPane = document.createElement("div");
        optionsPane.style.cssText = "display:flex;flex-direction:column;";
        let selectedOption;
        for (let index = 0; index < 12; index++) {
          const option = document.createElement("a");
          option.className = "button";
          option.style.cssText = "display:flex;min-height:60px;flex:0 0 auto;";
          option.textContent = `${label} option ${index + 1}`;
          if (index === 9) {
            selectedOption = option;
            option.setAttribute("aria-checked", "true");
          }
          optionsPane.append(option);
        }
        dropdown.append(triggerRow, optionsPane);
        settingsColumn.append(dropdown);
        let dropdownOpen = false;
        let scrollIntoViewCalled = false;
        dropdown.addEventListener("click", (event) => {
          if (event.target !== trigger) return;
          if (!dropdownOpen && optionsPane.scrollHeight > 340) {
            scrollIntoViewCalled = true;
            selectedOption.scrollIntoView();
          }
          dropdownOpen = !dropdownOpen;
          dropdown.classList.toggle("open", dropdownOpen);
        });

        headerScrollPane.scrollTop = 60;
        await frame();
        const scrollBeforeOpen = headerScrollPane.scrollTop;
        const outerScrollBeforeOpen = headerContent.scrollTop;
        const windowScrollBeforeOpen = window.scrollY;
        trigger.click();
        await frame();
        await frame();
        const scrollAfterOpen = headerScrollPane.scrollTop;
        const outerScrollAfterOpen = headerContent.scrollTop;
        const windowScrollAfterOpen = window.scrollY;
        trigger.click();
        await frame();
        await frame();
        const scrollAfterClose = headerScrollPane.scrollTop;
        const outerScrollAfterClose = headerContent.scrollTop;
        const windowScrollAfterClose = window.scrollY;
        const dropdownScrollState = {
          label,
          scrollIntoViewCalled,
          openScroll: scrollAfterOpen,
          closeScroll: scrollAfterClose,
          outerOpenScroll: outerScrollAfterOpen,
          outerCloseScroll: outerScrollAfterClose,
          windowOpenScroll: windowScrollAfterOpen,
          windowCloseScroll: windowScrollAfterClose,
          scrollBeforeOpen,
          outerScrollBeforeOpen,
          windowScrollBeforeOpen,
          closed: !dropdown.classList.contains("open"),
          themeOptIn: getComputedStyle(settingsPage).getPropertyValue("--arachnid-theme-settings-dropdown-scroll").trim(),
        };
        await check(
          `arachnid: шторка «${label}» не прокручивает страницу настроек при открытии и закрытии`,
          dropdownScrollState.scrollIntoViewCalled &&
            dropdownScrollState.themeOptIn === "preserve" &&
            dropdownScrollState.openScroll === dropdownScrollState.scrollBeforeOpen &&
            dropdownScrollState.closeScroll === dropdownScrollState.scrollBeforeOpen &&
            dropdownScrollState.outerOpenScroll === dropdownScrollState.outerScrollBeforeOpen &&
            dropdownScrollState.outerCloseScroll === dropdownScrollState.outerScrollBeforeOpen &&
            dropdownScrollState.windowOpenScroll === dropdownScrollState.windowScrollBeforeOpen &&
            dropdownScrollState.windowCloseScroll === dropdownScrollState.windowScrollBeforeOpen &&
            dropdownScrollState.closed,
          dropdownScrollState,
        );
        dropdown.remove();
        headerScrollPane.scrollTop = 0;
      }

      // Recreate the production tree from VoiceSettings -> VoiceInputOptions ->
      // Column -> CategoryButton.Group -> three CategoryButton.Select controls.
      // The only base component CSS below is transcribed from for-web's
      // CategoryButton/Column; the app's settings.js and the packaged theme run
      // against it in this same WebView2 document.
      const nativeVoiceStyle = document.createElement("style");
      nativeVoiceStyle.dataset.arachnidE2eForWebVoice = "";
      nativeVoiceStyle.textContent = `
        .e2e-forweb-column { display:flex; flex-direction:column; flex-grow:initial; margin:0; align-items:initial; justify-content:initial; }
        .e2e-category-group { display:flex; flex-direction:column; gap:var(--gap-xs, 6px); border-radius:var(--borderRadius-xl, 28px); overflow:hidden; }
        .e2e-category-details > summary { transition:0.3s; list-style:none; }
        .e2e-category-details > summary::marker, .e2e-category-details > summary::-webkit-details-marker { display:none; }
        .e2e-category-details.open > summary { margin-bottom:var(--gap-xs, 6px); }
        .e2e-category-trigger { position:relative; display:flex; align-items:center; flex-direction:row; gap:16px; padding:13px; border-radius:var(--borderRadius-md, 12px); user-select:none; cursor:pointer; color:var(--md-sys-color-on-surface, #222); }
        .e2e-category-icon { width:36px; height:36px; flex:0 0 36px; display:flex; align-items:center; justify-content:center; }
        .e2e-category-content { min-width:0; display:flex; flex:1 1 auto; flex-direction:column; gap:2px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:14px; font-weight:500; }
        .e2e-category-description { font-size:12px; line-height:16px; }
        .e2e-category-action { width:24px; height:24px; flex:0 0 24px; display:grid; place-items:center; }
        .e2e-category-menu { display:flex; flex-direction:column; gap:var(--gap-xs, 6px); border-radius:var(--borderRadius-md, 12px); transition:0.3s; scrollbar-width:none; overflow-x:hidden; overflow-y:auto; will-change:transform; }
        .e2e-category-option { position:relative; display:flex; align-items:center; gap:16px; width:100%; min-width:0; min-height:60px; flex:0 0 auto; padding:13px; border-radius:var(--borderRadius-md, 12px); }
        .e2e-voice-rest { height:900px; flex:0 0 auto; }
      `;
      document.head.append(nativeVoiceStyle);

      const previousPagePosition = { left: settingsPage.style.left, top: settingsPage.style.top, zIndex: settingsPage.style.zIndex };
      const previousAppearanceDisplay = appearancePage.style.display;
      const voicePage = document.createElement("div");
      voicePage.className = "e2e-forweb-column";
      voicePage.style.cssText = "gap:16px;min-width:0;padding-bottom:80px;";
      voicePage.dataset.arachnidViewEnter = "forward";
      const voiceSettings = document.createElement("div");
      voiceSettings.className = "e2e-forweb-column";
      voiceSettings.style.gap = "16px"; // VoiceSettings: <Column gap="lg">
      const inputOptions = document.createElement("div");
      inputOptions.className = "e2e-forweb-column";
      inputOptions.style.gap = "12px"; // VoiceInputOptions: <Column>
      const voiceGroup = document.createElement("div");
      voiceGroup.className = "e2e-category-group";
      voiceGroup.style.width = "100%";
      const voiceSelects = [];

      for (const [kind, label, iconName] of [
        ["audioinput", "Select audio input", "mic"],
        ["audiooutput", "Select audio output", "speaker"],
        ["videoinput", "Select video input", "camera_video"],
      ]) {
        const dropdown = document.createElement("div"); // CategoryButton.Select's Details
        dropdown.className = "e2e-category-details";
        const summary = document.createElement("summary");
        const trigger = document.createElement("a"); // CategoryButton's Base
        trigger.className = "e2e-category-trigger";
        trigger.setAttribute("role", "button");
        trigger.setAttribute("aria-expanded", "false");
        const icon = document.createElement("div");
        icon.className = "e2e-category-icon";
        icon.textContent = iconName;
        const content = document.createElement("div");
        content.className = "e2e-category-content";
        const title = document.createElement("span");
        title.textContent = label;
        const description = document.createElement("span");
        description.className = "e2e-category-description";
        description.textContent = `${label} option 7`;
        content.append(title, description);
        const action = document.createElement("div");
        action.className = "e2e-category-action";
        action.textContent = "expand_more";
        trigger.append(icon, content, action);
        summary.append(trigger);

        const optionsPane = document.createElement("div"); // scrollable InnerColumn
        optionsPane.className = "e2e-category-menu";
        optionsPane.style.height = "0px"; // updatedHeight() from CategoryButton.Select
        const selectedIndex = 6; // A real device need not be the default/first row.
        let selectedOption;
        for (let index = 0; index < 8; index++) {
          const option = document.createElement("a");
          option.className = "e2e-category-option";
          const blankIcon = document.createElement("div");
          blankIcon.className = "e2e-category-icon"; // icon="blank"
          const optionTitle = document.createElement("div");
          optionTitle.className = "e2e-category-content";
          optionTitle.textContent = `${label} option ${index + 1}`;
          const radioAction = document.createElement("div");
          radioAction.className = "e2e-category-action";
          const radio = document.createElement("mdui-radio");
          if (index === selectedIndex) {
            selectedOption = option;
            radio.setAttribute("checked", "");
          }
          radioAction.append(radio);
          option.append(blankIcon, optionTitle, radioAction);
          optionsPane.append(option);
        }
        dropdown.append(summary, optionsPane);
        voiceGroup.append(dropdown);

        // Same handler order as CategoryButton.Select: scroll the selected
        // child into view BEFORE adding .open, then update the inline height.
        dropdown.addEventListener("click", () => {
          const opening = !dropdown.classList.contains("open");
          if (opening && optionsPane && optionsPane.scrollHeight > 340) selectedOption.scrollIntoView();
          dropdown.classList.toggle("open", opening);
          trigger.setAttribute("aria-expanded", String(opening));
          optionsPane.style.height = `${opening ? Math.min(optionsPane.scrollHeight, 340) : 0}px`;
        });
        voiceSelects.push({ kind, label, dropdown, trigger, optionsPane });
      }

      const volumeSliders = document.createElement("div");
      volumeSliders.className = "e2e-forweb-column";
      volumeSliders.style.gap = "12px";
      for (const label of ["Input Volume", "Output Volume"]) {
        const row = document.createElement("label");
        row.style.cssText = "display:flex;align-items:center;gap:12px;min-height:40px;";
        row.append(document.createTextNode(label));
        const slider = document.createElement("input");
        slider.type = "range";
        slider.style.flex = "1 1 auto";
        row.append(slider);
        volumeSliders.append(row);
      }
      const cardSpacingProbe = document.createElement("div");
      cardSpacingProbe.className = "e2e-category-group";
      cardSpacingProbe.dataset.arachnidE2eSpacingProbe = "";
      for (let index = 0; index < 3; index++) {
        const card = document.createElement("a");
        card.className = "e2e-category-option";
        card.textContent = `Setting card ${index + 1}`;
        cardSpacingProbe.append(card);
      }
      inputOptions.append(voiceGroup, volumeSliders, cardSpacingProbe);
      voiceSettings.append(inputOptions);
      const voiceRest = document.createElement("div");
      voiceRest.className = "e2e-voice-rest"; // VoiceProcessing/Channels/ScreenShare follow this section.
      voiceSettings.append(voiceRest);
      voicePage.append(voiceSettings);

      // Keep the appearance fixture connected while the voice fixture occupies
      // its slot. Replacing it would make settings.js tear down the live theme
      // actions that the appearance/header checks below still exercise.
      settingsPage.style.left = "24px";
      settingsPage.style.top = "24px";
      settingsPage.style.zIndex = "50000";
      appearancePage.style.display = "none";
      settingsColumn.insertBefore(voicePage, appearancePage);
      headerScrollPane.scrollTop = 0;
      await sleep(260); // let the production page transition and title mirror settle
      await frame();
      await frame();

      const roundMetric = (value) => Math.round(value * 100) / 100;
      const describeElement = (element) => {
        if (!element) return null;
        const classes = typeof element.className === "string" ? element.className.trim().replace(/\s+/g, ".") : "";
        return `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ""}${classes ? `.${classes}` : ""}`;
      };
      const voiceScrollMetrics = () => ({
        settingsPane: roundMetric(headerScrollPane.scrollTop),
        contentPane: roundMetric(headerContent.scrollTop),
        windowX: roundMetric(window.scrollX),
        windowY: roundMetric(window.scrollY),
      });
      const voiceClipMetrics = (trigger) => {
        const rect = trigger.getBoundingClientRect();
        const visible = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
        const ancestors = [];
        for (let node = trigger.parentElement; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
          const style = getComputedStyle(node);
          const clipX = ["hidden", "clip", "auto", "scroll"].includes(style.overflowX);
          const clipY = ["hidden", "clip", "auto", "scroll"].includes(style.overflowY);
          if (!clipX && !clipY) continue;
          const box = node.getBoundingClientRect();
          const clip = {
            left: box.left + node.clientLeft,
            top: box.top + node.clientTop,
            right: box.left + node.clientLeft + node.clientWidth,
            bottom: box.top + node.clientTop + node.clientHeight,
          };
          if (clipX) {
            visible.left = Math.max(visible.left, clip.left);
            visible.right = Math.min(visible.right, clip.right);
          }
          if (clipY) {
            visible.top = Math.max(visible.top, clip.top);
            visible.bottom = Math.min(visible.bottom, clip.bottom);
          }
          ancestors.push({
            element: describeElement(node),
            overflowX: style.overflowX,
            overflowY: style.overflowY,
            clip: Object.fromEntries(Object.entries(clip).map(([key, value]) => [key, roundMetric(value)])),
          });
        }
        const insetX = Math.min(8, rect.width / 4);
        const insetY = Math.min(6, rect.height / 4);
        const points = [
          [rect.left + rect.width / 2, rect.top + rect.height / 2],
          [rect.left + insetX, rect.top + rect.height / 2],
          [rect.right - insetX, rect.top + rect.height / 2],
          [rect.left + rect.width / 2, rect.top + insetY],
          [rect.left + rect.width / 2, rect.bottom - insetY],
        ];
        const hitTests = points.map(([x, y]) => {
          const hit = document.elementFromPoint(x, y);
          return { point: [roundMetric(x), roundMetric(y)], hit: describeElement(hit), triggerOnTop: Boolean(hit && trigger.contains(hit)) };
        });
        const headerRect = settingsPage.querySelector(":scope > .arachnid-settings-header")?.getBoundingClientRect();
        const fullyInsideClips =
          rect.left >= visible.left - 1 && rect.right <= visible.right + 1 &&
          rect.top >= visible.top - 1 && rect.bottom <= visible.bottom + 1;
        return {
          visibleBounds: Object.fromEntries(Object.entries(visible).map(([key, value]) => [key, roundMetric(value)])),
          clippedPixels: {
            left: roundMetric(Math.max(0, visible.left - rect.left)),
            top: roundMetric(Math.max(0, visible.top - rect.top)),
            right: roundMetric(Math.max(0, rect.right - visible.right)),
            bottom: roundMetric(Math.max(0, rect.bottom - visible.bottom)),
          },
          fullyInsideClips,
          unobscured: hitTests.every((test) => test.triggerOnTop),
          blockingSamples: hitTests.filter((test) => !test.triggerOnTop).map(({ point, hit }) => ({ point, hit })),
          ancestors,
          overlapsFixedHeader: Boolean(headerRect && rect.left < headerRect.right && rect.right > headerRect.left && rect.top < headerRect.bottom && rect.bottom > headerRect.top),
        };
      };
      const measureVoiceSelect = (select) => {
        const rect = select.trigger.getBoundingClientRect();
        const style = getComputedStyle(select.trigger);
        const groupStyle = getComputedStyle(voiceGroup);
        const detailsStyle = getComputedStyle(select.dropdown);
        const menuStyle = getComputedStyle(select.optionsPane);
        const menuRect = select.optionsPane.getBoundingClientRect();
        return {
          label: select.label,
          open: select.dropdown.classList.contains("open"),
          trigger: {
            left: roundMetric(rect.left),
            top: roundMetric(rect.top),
            right: roundMetric(rect.right),
            bottom: roundMetric(rect.bottom),
            width: roundMetric(rect.width),
            height: roundMetric(rect.height),
            borderRadius: [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius],
            overflow: [style.overflowX, style.overflowY],
            flex: style.flex,
          },
          clipping: voiceClipMetrics(select.trigger),
          group: {
            top: roundMetric(voiceGroup.getBoundingClientRect().top),
            height: roundMetric(voiceGroup.getBoundingClientRect().height),
            gap: groupStyle.rowGap,
            overflow: [groupStyle.overflowX, groupStyle.overflowY],
            position: groupStyle.position,
            zIndex: groupStyle.zIndex,
          },
          details: { position: detailsStyle.position, zIndex: detailsStyle.zIndex },
          menu: {
            top: roundMetric(menuRect.top),
            height: roundMetric(menuRect.height),
            gap: menuStyle.rowGap,
            maxHeight: menuStyle.maxHeight,
            visibility: menuStyle.visibility,
            opacity: menuStyle.opacity,
            position: menuStyle.position,
            overflow: [menuStyle.overflowX, menuStyle.overflowY],
            scrollTop: select.optionsPane.scrollTop,
            scrollHeight: select.optionsPane.scrollHeight,
          },
          scroll: voiceScrollMetrics(),
        };
      };
      const settleVoiceSelect = async () => {
        await frame();
        await frame();
        await sleep(220);
        await frame();
      };
      const sameTriggerGeometry = (left, right) =>
        ["left", "top", "width", "height"].every((key) => Math.abs(left.trigger[key] - right.trigger[key]) <= 1) &&
        JSON.stringify(left.trigger.borderRadius) === JSON.stringify(right.trigger.borderRadius);
      const passesVoiceGeometry = (measurement) =>
        measurement.clipping.fullyInsideClips &&
        measurement.group.overflow.every((value) => value === "visible") &&
        measurement.trigger.borderRadius.every((value) => value === "14px");
      const passesVoiceVisibility = (measurement) =>
        passesVoiceGeometry(measurement) && measurement.clipping.unobscured;

      const voiceDomMatchesForWeb =
        voiceSettings.parentElement === voicePage &&
        inputOptions.parentElement === voiceSettings &&
        voiceGroup.parentElement === inputOptions &&
        voiceGroup.children.length === 3 &&
        voiceSelects.every(({ dropdown, trigger, optionsPane }) =>
          dropdown.parentElement === voiceGroup &&
          dropdown.firstElementChild?.tagName === "SUMMARY" &&
          dropdown.firstElementChild.firstElementChild === trigger &&
          dropdown.lastElementChild === optionsPane &&
          optionsPane.children.length === 8,
        );
      const voiceBaseline = voiceSelects.map(measureVoiceSelect);
      const voiceScrollBaseline = voiceScrollMetrics();
      const spacing = {
        buttonCards: getComputedStyle(cardSpacingProbe).rowGap,
        deviceSelectors: getComputedStyle(voiceGroup).rowGap,
        deviceOptions: getComputedStyle(voiceSelects[0].optionsPane).rowGap,
      };
      await check(
        "arachnid: карточки и селекторы разделены ритмичным интервалом, пункты шторок — компактным",
        spacing.buttonCards === "12px" && spacing.deviceSelectors === "12px" && spacing.deviceOptions === "8px",
        spacing,
      );
      const voicePairResults = [];

      // Exercise every ordered pair; the first two cases reproduce the user's
      // exact mic -> audio-output close cycle and the mic -> video-input cycle.
      for (const [targetIndex, siblingIndex] of [[0, 1], [0, 2], [1, 0], [1, 2], [2, 0], [2, 1]]) {
        const target = voiceSelects[targetIndex];
        const sibling = voiceSelects[siblingIndex];
        headerScrollPane.scrollTop = 0;
        await frame();
        const before = measureVoiceSelect(target);
        target.trigger.click();
        await settleVoiceSelect();
        const targetOpen = measureVoiceSelect(target);
        sibling.trigger.click();
        await settleVoiceSelect();
        const siblingOpen = measureVoiceSelect(target);
        const siblingState = measureVoiceSelect(sibling);
        sibling.trigger.click();
        await settleVoiceSelect();
        const afterSiblingClose = measureVoiceSelect(target);
        const afterScroll = voiceScrollMetrics();
        // An earlier selector's downward-opening menu may legitimately cover
        // the trigger of a later selector; later menus cannot cover above.
        const siblingMenuMayCoverTarget = siblingIndex < targetIndex;
        const pairState = {
          target: target.label,
          sibling: sibling.label,
          selectedOptionIndex: 6,
          targetOpenedFirst: targetOpen.open,
          targetClosedWhenSiblingOpened: !siblingOpen.open,
          siblingOpened: siblingState.open,
          siblingClosed: !sibling.dropdown.classList.contains("open"),
          before,
          targetOpen,
          siblingOpen: { ...siblingOpen, siblingPanel: siblingState.menu },
          afterSiblingClose,
          scrollBefore: before.scroll,
          scrollWhileSiblingOpen: siblingOpen.scroll,
          scrollAfter: afterScroll,
          stableAfterOpen: sameTriggerGeometry(before, targetOpen),
          stableAfterSiblingOpen: sameTriggerGeometry(before, siblingOpen),
          stableAfterSiblingClose: sameTriggerGeometry(before, afterSiblingClose),
          visibleBefore: passesVoiceVisibility(before),
          visibleWhileTargetOpen: passesVoiceVisibility(targetOpen),
          siblingMenuMayCoverTarget,
          visibleWhileSiblingOpen:
            passesVoiceGeometry(siblingOpen) && (siblingMenuMayCoverTarget || siblingOpen.clipping.unobscured),
          visibleAfterSiblingClose: passesVoiceVisibility(afterSiblingClose),
          pageScrollStayedPut:
            before.scroll.settingsPane === targetOpen.scroll.settingsPane &&
            before.scroll.settingsPane === siblingOpen.scroll.settingsPane &&
            before.scroll.settingsPane === afterScroll.settingsPane &&
            before.scroll.contentPane === afterScroll.contentPane &&
            before.scroll.windowY === afterScroll.windowY,
        };
        voicePairResults.push(pairState);
        await check(
          `arachnid: ${target.label} остаётся целой при цикле ${sibling.label} open/close`,
          voiceDomMatchesForWeb &&
            pairState.targetOpenedFirst &&
            pairState.targetClosedWhenSiblingOpened &&
            pairState.siblingOpened &&
            pairState.siblingClosed &&
            pairState.stableAfterOpen &&
            pairState.stableAfterSiblingOpen &&
            pairState.stableAfterSiblingClose &&
            pairState.visibleBefore &&
            pairState.visibleWhileTargetOpen &&
            pairState.visibleWhileSiblingOpen &&
            pairState.visibleAfterSiblingClose &&
            pairState.pageScrollStayedPut,
          { voiceDomMatchesForWeb, ...pairState },
          { measured: true },
        );
      }
      await check(
        "arachnid: разметка трёх аудио-/видеоселекторов совпадает со структурой for-web",
        voiceDomMatchesForWeb && voicePairResults.length === 6 &&
          voiceScrollBaseline.settingsPane === 0,
        { voiceDomMatchesForWeb, voiceScrollBaseline, pairs: voicePairResults.map(({ target, sibling }) => [target, sibling]) },
      );

      voicePage.remove();
      appearancePage.style.display = previousAppearanceDisplay;
      settingsPage.style.left = previousPagePosition.left;
      settingsPage.style.top = previousPagePosition.top;
      settingsPage.style.zIndex = previousPagePosition.zIndex;
      headerScrollPane.scrollTop = 0;
      nativeVoiceStyle.remove();
      await frame();
      await frame();

      // Reproduce the real SettingsContent wrapper (its outer scroll pane owns
      // the seam radius) and the inline plugin page, not only the legacy dialog.
      const settingsThemeProbe = document.createElement("div");
      settingsThemeProbe.className = "settings_overlay";
      for (const [name, value] of Object.entries(settingCardThemeTokens)) settingsThemeProbe.style.setProperty(name, value);
      const probeSidebar = document.createElement("div");
      probeSidebar.className = "settings_sidebar";
      const probePane = document.createElement("div");
      probePane.style.borderRadius = "30px";
      const probeInner = document.createElement("div");
      probeInner.className = "settings_cont";
      const probePluginPage = document.createElement("div");
      probePluginPage.className = "arachnid-page";
      probePluginPage.dataset.arachnidViewEnter = "forward";
      const motionProbe = probePluginPage.animate(
        [{ transform: "translateY(50px)" }, { transform: "none" }],
        { duration: 1000, fill: "both" },
      );
      const probePluginSettings = document.createElement("div");
      probePluginSettings.className = "arachnid-column";
      probePluginSettings.dataset.arachnidPluginSettings = "builtin:qol";
      const makeProbeCheckbox = (label) => {
        if (customElements.get("mdui-checkbox")) {
          const checkbox = document.createElement("mdui-checkbox");
          checkbox.textContent = label;
          return { checkbox, control: null };
        }
        const row = document.createElement("label");
        row.className = "arachnid-checkbox-row";
        row.append(document.createTextNode(label));
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.className = "arachnid-checkbox";
        row.append(checkbox);
        return { checkbox: row, control: checkbox };
      };
      const probeSettingRow = document.createElement("div");
      probeSettingRow.className = "arachnid-column";
      probeSettingRow.style.gap = "0";
      const describedCheckbox = makeProbeCheckbox("Example setting");
      const probeHint = document.createElement("span");
      probeHint.className = "arachnid-label arachnid-setting-hint";
      probeHint.textContent = "A short description for this setting.";
      probeSettingRow.append(describedCheckbox.checkbox, probeHint);
      const probePlainRow = document.createElement("div");
      probePlainRow.className = "arachnid-column";
      probePlainRow.append(makeProbeCheckbox("Setting without a description").checkbox);
      probePluginSettings.append(probeSettingRow, probePlainRow);
      probePluginPage.append(probePluginSettings);
      probePane.append(probeInner, probePluginPage);
      settingsThemeProbe.append(probeSidebar, probePane);
      document.body.append(settingsThemeProbe);
      await frame();
      const probeControl = describedCheckbox.control ?? describedCheckbox.checkbox.shadowRoot?.querySelector('[part~="control"]');
      const probeTitle = describedCheckbox.control
        ? describedCheckbox.checkbox
        : describedCheckbox.checkbox.shadowRoot?.querySelector('[part~="label"]');
      const probeStyle = getComputedStyle(probePane);
      const hintStyle = getComputedStyle(probeHint);
      const settingRowStyle = getComputedStyle(probeSettingRow);
      const plainRowStyle = getComputedStyle(probePlainRow);
      const settingRowRect = probeSettingRow.getBoundingClientRect();
      const checkboxRect = probeControl?.getBoundingClientRect();
      const titleRect = probeTitle?.getBoundingClientRect();
      const settingsThemeLayout = {
        seamTopLeft: probeStyle.borderTopLeftRadius,
        seamBottomLeft: probeStyle.borderBottomLeftRadius,
        hintPaddingEnd: hintStyle.paddingInlineEnd,
        settingCardRadius: settingRowStyle.borderTopLeftRadius,
        settingCardPadding: settingRowStyle.padding,
        settingCardMinHeight: settingRowStyle.minHeight,
        settingCardBackground: settingRowStyle.backgroundColor,
        titleTopOffset: titleRect ? roundMetric(titleRect.top - settingRowRect.top) : null,
        checkboxPosition: probeControl ? getComputedStyle(probeControl).position : null,
        checkboxCenterDelta: checkboxRect
          ? roundMetric(
              Math.abs(
                checkboxRect.top + checkboxRect.height / 2 - (settingRowRect.top + settingRowRect.height / 2),
              ),
            )
          : null,
        plainRowPadding: plainRowStyle.padding,
        plainRowRadius: plainRowStyle.borderTopLeftRadius,
        plainRowBackground: plainRowStyle.backgroundColor,
        motionTransform: getComputedStyle(probePluginPage).transform,
      };
      motionProbe.cancel();
      settingsThemeProbe.remove();
      await check(
        "arachnid: текст карточки начинается сверху, переключатель остаётся по центру",
        settingsThemeLayout.seamTopLeft === "0px" &&
          settingsThemeLayout.seamBottomLeft === "0px" &&
          settingsThemeLayout.hintPaddingEnd === "56px" &&
          settingsThemeLayout.settingCardRadius === "14px" &&
          settingsThemeLayout.settingCardPadding === "13px" &&
          settingsThemeLayout.settingCardMinHeight === "86px" &&
          settingsThemeLayout.settingCardBackground !== "rgba(0, 0, 0, 0)" &&
          settingsThemeLayout.titleTopOffset >= 12 &&
          settingsThemeLayout.titleTopOffset <= 14 &&
          settingsThemeLayout.checkboxPosition === "absolute" &&
          settingsThemeLayout.checkboxCenterDelta <= 1 &&
          settingsThemeLayout.plainRowPadding === "0px" &&
          settingsThemeLayout.plainRowRadius === "0px" &&
          settingsThemeLayout.plainRowBackground === "rgba(0, 0, 0, 0)" &&
          settingsThemeLayout.motionTransform === "none",
        settingsThemeLayout,
      );
      const clientStyle = document.querySelector("style[data-arachnid-settings]")?.textContent ?? "";
      const themeCss = themeStyle?.textContent ?? "";
      const hasCheckboxOrder = (css) => /mdui-checkbox::part\(control\)\s*\{[^}]*\border\s*:\s*1\s*;/i.test(css);
      const appearanceControls = {
        activeTheme: activatedTheme.theme === "arachnid" && activeThemeShown,
        colourControlsVisible: !colours.hasAttribute("data-arachnid-hidden") && getComputedStyle(colours).display !== "none",
        modes: colours.querySelectorAll("button").length,
        colourPicker: Boolean(colours.querySelector('input[type="color"]')),
        clientReordersCheckboxes: hasCheckboxOrder(clientStyle),
        themeReordersCheckboxes: hasCheckboxOrder(themeCss),
      };
      // The mirrored title is rebuilt when for-web mutates its source. Always
      // measure the currently connected title and the action row below it.
      const liveAppearanceHeaderTitle = await waitForStableHeaderTitle();
      const liveAppearanceActions = settingsColumn.querySelector(':scope > [data-arachnid-appearance="actions"]');
      const actionsBox = liveAppearanceActions?.getBoundingClientRect();
      const actionColumnBox = settingsColumn.getBoundingClientRect();
      const buttonMetrics = (button) => {
        const rect = button.getBoundingClientRect();
        const style = getComputedStyle(button);
        return {
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          padding: style.padding,
          fontSize: style.fontSize,
          borderRadius: style.borderRadius,
        };
      };
      const measureCenteredActionRows = async (actions, host, width = 248) => {
        const probe = document.createElement("div");
        probe.style.cssText = `box-sizing:border-box;position:absolute;inset:0 auto auto 0;width:${width}px;min-width:0;visibility:hidden;pointer-events:none;`;
        const clone = actions.cloneNode(true);
        probe.append(clone);
        host.append(probe);
        await frame();
        const probeBox = probe.getBoundingClientRect();
        const buttons = [...clone.querySelectorAll(".arachnid-button")];
        const rows = new Map();
        for (const button of buttons) {
          const rect = button.getBoundingClientRect();
          const key = Math.round(rect.top);
          if (!rows.has(key)) rows.set(key, []);
          rows.get(key).push(rect);
        }
        const rowMetrics = [...rows.entries()].map(([top, rects]) => {
          const left = Math.min(...rects.map((rect) => rect.left));
          const right = Math.max(...rects.map((rect) => rect.right));
          return {
            top,
            left: Math.round(left),
            right: Math.round(right),
            centerOffset: Math.round(Math.abs((left + right) / 2 - (probeBox.left + probeBox.width / 2))),
            fits: left >= probeBox.left - 1 && right <= probeBox.right + 1,
          };
        });
        const result = {
          width: Math.round(probeBox.width),
          buttonCount: buttons.length,
          rowCount: rowMetrics.length,
          rows: rowMetrics,
          maxCenterOffset: Math.max(0, ...rowMetrics.map((row) => row.centerOffset)),
          allButtonsFit: rowMetrics.every((row) => row.fits),
          scrollWidth: clone.scrollWidth,
          clientWidth: clone.clientWidth,
        };
        probe.remove();
        return result;
      };
      const compactAppearanceActions = await measureCenteredActionRows(appearanceActions, appearanceRoot);
      const themeActionMetrics = [...(appearanceActions?.querySelectorAll(".arachnid-button") ?? [])]
        .slice(0, 2)
        .map(buttonMetrics);
      const appearanceHeader = {
        labels: [...(liveAppearanceActions?.querySelectorAll(".arachnid-button") ?? [])].map((button) => button.lastChild.textContent),
        accessibleLabels: [...(liveAppearanceActions?.querySelectorAll(".arachnid-button") ?? [])].map((button) => button.getAttribute("aria-label")),
        titleConnected: Boolean(liveAppearanceHeaderTitle?.isConnected),
        titleWasRebuilt: liveAppearanceHeaderTitle !== appearanceHeaderTitle,
        actionsConnected: Boolean(liveAppearanceActions?.isConnected),
        actionsFollowTitle: liveAppearanceActions?.parentElement === settingsColumn &&
          liveAppearanceActions.previousElementSibling === pageTitle,
        actionsInHeader: Boolean(liveAppearanceActions?.closest(".arachnid-settings-header")),
        actionsBelowHeader: Boolean(actionsBox && actionsBox.top >= settingsHeader.getBoundingClientRect().bottom),
        actionsCenterOffset: actionsBox
          ? Math.round(Math.abs(actionsBox.left + actionsBox.width / 2 - (actionColumnBox.left + actionColumnBox.width / 2)))
          : null,
        inPage: appearancePage.querySelectorAll(".arachnid-button").length,
        picker: Boolean(appearancePage.querySelector('[data-arachnid-appearance="picker"] .arachnid-collapse')),
        compactActionLayout: compactAppearanceActions,
        actionMetrics: themeActionMetrics,
      };
      await check(
        "CSS-тема переставляет флажки; штатные режим и выбор акцента остаются доступны",
        appearanceControls.activeTheme &&
          appearanceControls.colourControlsVisible &&
          appearanceControls.modes === 3 &&
          appearanceControls.colourPicker &&
          !appearanceControls.clientReordersCheckboxes &&
          appearanceControls.themeReordersCheckboxes,
        appearanceControls,
      );
      // for-web uses the same generated-class Text heading for every ordinary
      // settings route (except account). Cycle through those headings so this
      // WebView2 probe would fail if it depended on a literal `.title` class.
      const ordinarySettingsHeadings = [
        "Profile",
        "Sessions",
        "My Bots",
        "Feedback",
        "Voice & Video",
        "Appearance",
        "Language",
        "Advanced",
        "Desktop",
        "Sample Bot",
        "Notifications",
      ];
      for (const label of ordinarySettingsHeadings) {
        pageTitle.querySelector(".e2e-breadcrumb-current").textContent = label;
        const mirroredTitle = await waitFor(
          async () => {
            const current = settingsHeader.querySelector(".arachnid-settings-header-main > .arachnid-settings-header-title");
            if (!current?.textContent.trim().endsWith(label)) return null;
            await frame();
            const next = settingsHeader.querySelector(".arachnid-settings-header-main > .arachnid-settings-header-title");
            return current === next && next?.textContent.trim().endsWith(label) ? current : null;
          },
          3000,
          25,
        );
        const headingState = {
          label,
          generatedTextClass: pageTitle.classList.contains("e2e-generated-text-typography") && !pageTitle.classList.contains("title"),
          mirroredText: mirroredTitle?.textContent.trim(),
          inSharedHeader: mirroredTitle?.parentElement === headerMain,
          sourceHidden: titleSource?.getAttribute("aria-hidden") === "true" &&
            getComputedStyle(titleSource).display === "none",
          cloneVisible: mirroredTitle ? getComputedStyle(mirroredTitle).display !== "none" : false,
        };
        await check(
          `обычный раздел «${label}»: заголовок Text без класса title отображается в общей шапке`,
          headingState.generatedTextClass &&
            headingState.mirroredText?.endsWith(label) &&
            headingState.inSharedHeader &&
            headingState.sourceHidden &&
            headingState.cloneVisible,
          headingState,
        );
      }
      // переход на другую страницу: for-web сразу меняет заголовок, страница
      // уходит после анимации
      appearanceHeader.leftOnNavigate = await waitFor(() => !appearanceActions.isConnected, 3000, 50);
      appearanceHeader.titleOnNavigate = await waitFor(
        () => settingsHeader.querySelector(".arachnid-settings-header-title")?.textContent.includes("Notifications"),
        3000,
        50,
      );
      appearancePage.remove();
      pageTitle.remove();
      await check(
        "arachnid: каталог тем, папка тем и QuickCSS под заголовком, по центру",
        ["Каталог,Папка,QuickCSS", "Catalog,Folder,QuickCSS"].includes(appearanceHeader.labels.join()) &&
          ["Каталог тем,Папка тем,QuickCSS", "Theme Catalog,Themes Folder,QuickCSS"].includes(appearanceHeader.accessibleLabels.join()) &&
          appearanceHeader.titleConnected &&
          appearanceHeader.actionsConnected &&
          appearanceHeader.actionsFollowTitle &&
          !appearanceHeader.actionsInHeader &&
          appearanceHeader.actionsBelowHeader &&
          appearanceHeader.actionsCenterOffset <= 1 &&
          appearanceHeader.compactActionLayout.width === 248 &&
          appearanceHeader.compactActionLayout.buttonCount === 3 &&
          appearanceHeader.compactActionLayout.rowCount >= 2 &&
          appearanceHeader.compactActionLayout.maxCenterOffset <= 1 &&
          appearanceHeader.compactActionLayout.allButtonsFit &&
          appearanceHeader.compactActionLayout.scrollWidth <= appearanceHeader.compactActionLayout.clientWidth &&
          appearanceHeader.inPage === 0 &&
          appearanceHeader.picker &&
          appearanceHeader.leftOnNavigate &&
          appearanceHeader.titleOnNavigate,
        appearanceHeader,
        { measured: true },
      );
      accountSource.setAttribute("aria-selected", "true");
      const accountFallbackTitle = await waitFor(
        () => settingsHeader.querySelector('.arachnid-settings-header-title[data-arachnid-header-fallback="account"]'),
        3000,
        50,
      );
      const accountTitleStyle = accountFallbackTitle ? getComputedStyle(accountFallbackTitle) : null;
      const accountTitleFont = accountTitleStyle
        ? {
            family: accountTitleStyle.fontFamily,
            size: accountTitleStyle.fontSize,
            lineHeight: accountTitleStyle.lineHeight,
            weight: accountTitleStyle.fontWeight,
            letterSpacing: accountTitleStyle.letterSpacing,
          }
        : null;
      const accountHeaderState = {
        title: accountFallbackTitle?.textContent.trim(),
        accountSelected: settingsHeader.querySelector(".arachnid-settings-header-account-card")?.hasAttribute("data-arachnid-account-active"),
        hasBreadcrumb: settingsHeader.querySelector(".arachnid-settings-header-title a") !== null,
        font: accountTitleFont,
        fontMatchesRegularHeading:
          accountTitleFont && Object.keys(appearanceHeaderLayout.titleFont).every((key) => accountTitleFont[key] === appearanceHeaderLayout.titleFont[key]),
      };
      await check(
        "arachnid: на странице аккаунта шапка показывает «Мой аккаунт» и выделяет карточку",
        accountHeaderState.title === "My Account" &&
          accountHeaderState.accountSelected &&
          !accountHeaderState.hasBreadcrumb &&
          accountHeaderState.fontMatchesRegularHeading,
        accountHeaderState,
      );
      accountSource.setAttribute("aria-selected", "false");
      await waitFor(
        () => !settingsHeader.querySelector(".arachnid-settings-header-account-card")?.hasAttribute("data-arachnid-account-active"),
        3000,
        50,
      );

      // Имитируем открытую штатную вкладку Stoat: у ссылки есть
      // aria-selected=true, но класс у неё такой же, как у остальных.
      // Собственная страница плагинов должна заменить её визуально и скрыть
      // содержимое прежней вкладки, а не выглядеть как вторая страница поверх.
      const previousTab = [...settingsPage.querySelectorAll(".settings_sidebar a.button")].find((link) =>
        link.textContent.includes("Appearance"),
      );
      previousTab?.setAttribute("aria-selected", "true");
      previousTab.style.setProperty("--md-sys-color-primary-container", "rgb(60, 90, 80)");
      previousTab.style.setProperty("--md-sys-color-on-primary-container", "rgb(210, 240, 230)");
      const nativeSettingsSelection = {
        selectedAttributeIntact: previousTab.getAttribute("aria-selected") === "true",
        background: getComputedStyle(previousTab).backgroundColor,
        color: getComputedStyle(previousTab).color,
        iconFill: getComputedStyle(previousTab.querySelector("svg")).fill,
        radius: getComputedStyle(previousTab).borderRadius,
        accountCardRadius: getComputedStyle(accountSource).borderRadius,
      };
      await check("настройки: штатный выбранный пункт оформлен как выбранный канал, карточка аккаунта отдельно",
        nativeSettingsSelection.selectedAttributeIntact && nativeSettingsSelection.background === "rgb(210, 240, 230)" &&
          nativeSettingsSelection.color === "rgb(60, 90, 80)" && nativeSettingsSelection.iconFill === "rgb(60, 90, 80)" &&
          nativeSettingsSelection.radius === "14px" && nativeSettingsSelection.accountCardRadius === "16px",
        nativeSettingsSelection, { measured: true });
      const activeTabProbe = document.createElement("style");
      activeTabProbe.textContent = `
        :root { --md-sys-color-on-surface: rgb(20, 30, 40); }
        .settings_sidebar a.button:not([data-arachnid-entry])[aria-selected="true"],
        .settings_sidebar a.button:not([data-arachnid-entry])[data-arachnid-muted] {
          background: rgb(255, 0, 0); color: rgb(255, 0, 0); fill: rgb(255, 0, 0);
        }
      `;
      document.head.append(activeTabProbe);
      const previousContent = document.createElement("div");
      previousContent.textContent = "Previous native settings page";
      settingsColumn.append(previousContent);

      const pluginsEntry = await waitFor(() => settingsPage.querySelector('a.button[data-arachnid-entry="plugins"]'), 3000, 50);
      pluginsEntry.style.setProperty("--md-sys-color-primary-container", "rgb(60, 90, 80)");
      pluginsEntry.style.setProperty("--md-sys-color-on-primary-container", "rgb(210, 240, 230)");
      pluginsEntry?.click();
      const qolRow = await waitFor(
        () =>
          [...settingsPage.querySelectorAll("[data-arachnid-panel] .arachnid-item")].find(
            (item) =>
              item.querySelector(".arachnid-item-title")?.textContent ===
              window.__arachnidI18n.messages("settings").builtinName["builtin:qol"],
          ),
        3000,
        50,
      );
      const panelText = settingsPage.querySelector("[data-arachnid-panel]")?.textContent ?? "";
      const previousTabStyle = previousTab ? getComputedStyle(previousTab) : null;
      const pluginPageState = {
        previousTabMuted: previousTab?.hasAttribute("data-arachnid-muted"),
        previousTabStillSelectedInStoat: previousTab?.getAttribute("aria-selected") === "true",
        previousTabColor: previousTabStyle?.color,
        previousTabFill: previousTabStyle?.fill,
        previousTabBackground: previousTabStyle?.backgroundColor,
        previousContentDisplay: getComputedStyle(previousContent).display,
        pluginTabSelected: pluginsEntry?.getAttribute("aria-selected") === "true",
        pluginPanelDisplay: getComputedStyle(settingsPage.querySelector("[data-arachnid-panel]")).display,
      };
      await check(
        "раздел «Плагины»: нативный выбор сохранён в состоянии Stoat, но визуально приглушён",
        pluginPageState.previousTabMuted &&
          pluginPageState.previousTabStillSelectedInStoat &&
          pluginPageState.previousTabColor === "rgb(20, 30, 40)" &&
          pluginPageState.previousTabFill === "rgb(20, 30, 40)" &&
          pluginPageState.previousTabBackground !== "rgb(255, 0, 0)" &&
          pluginPageState.previousContentDisplay === "none" &&
          pluginPageState.pluginTabSelected &&
          pluginPageState.pluginPanelDisplay !== "none",
        pluginPageState,
      );
      const pluginSelectionStyle = getComputedStyle(pluginsEntry);
      await check("настройки: раздел клиента выделен как штатный, прежняя вкладка приглушена",
        pluginPageState.pluginTabSelected && pluginPageState.previousTabMuted &&
          pluginSelectionStyle.backgroundColor === "rgb(210, 240, 230)" &&
          pluginSelectionStyle.color === "rgb(60, 90, 80)" && pluginSelectionStyle.fill === "rgb(60, 90, 80)" &&
          pluginSelectionStyle.borderRadius === "14px" && pluginPageState.previousTabBackground !== "rgb(210, 240, 230)",
        { background: pluginSelectionStyle.backgroundColor, color: pluginSelectionStyle.color,
          fill: pluginSelectionStyle.fill, radius: pluginSelectionStyle.borderRadius, ...pluginPageState }, { measured: true });
      previousTab.style.removeProperty("--md-sys-color-primary-container");
      previousTab.style.removeProperty("--md-sys-color-on-primary-container");
      pluginsEntry.style.removeProperty("--md-sys-color-primary-container");
      pluginsEntry.style.removeProperty("--md-sys-color-on-primary-container");
      await check(
        "раздел «Плагины»: без «null» и «undefined»",
        qolRow && !/\b(null|undefined)\b/.test(panelText),
        panelText.slice(0, 400),
      );
      // В Arachnid кнопки плагинов — в начале содержимого под заголовком;
      // автор клиента и QoL — _sssHpion007.
      const pluginsHeader = await waitFor(
        () => settingsPage.querySelector(".arachnid-settings-header-main > .arachnid-page-header"),
        3000,
        50,
      );
      const pluginPanel = settingsPage.querySelector("[data-arachnid-panel]");
      const pluginHeaderSource = pluginPanel?.querySelector(":scope > .arachnid-page-header");
      const pluginActions = await waitFor(
        () => pluginPanel?.querySelector(":scope > [data-arachnid-plugin-actions]"),
        3000,
        50,
      );
      const headerTitle = pluginsHeader?.querySelector(".arachnid-title")?.getBoundingClientRect();
      const headerButtons = [...(pluginsHeader?.querySelectorAll(".arachnid-button") ?? [])];
      const pluginButtons = [...(pluginActions?.querySelectorAll(".arachnid-button") ?? [])];
      const pluginButtonMetrics = pluginButtons.map(buttonMetrics);
      const pluginActionsBox = pluginActions?.getBoundingClientRect();
      const pluginPanelBox = pluginPanel?.getBoundingClientRect();
      const compactPluginActions = await measureCenteredActionRows(pluginActions, pluginPanel);
      const settingsText = window.__arachnidI18n.text("settings");
      const pluginButtonsMatchTheme =
        pluginButtonMetrics.length === 2 &&
        themeActionMetrics.length === 2 &&
        pluginButtonMetrics.every((metric, index) =>
          metric.height === themeActionMetrics[index].height &&
          metric.padding === themeActionMetrics[index].padding &&
          metric.fontSize === themeActionMetrics[index].fontSize &&
          metric.borderRadius === themeActionMetrics[index].borderRadius &&
          metric.width <= themeActionMetrics[index].width,
        );
      // автор, версия и папка — в нижней строке плашки, отдельно от описания
      const qolFooter = qolRow?.querySelector(".arachnid-item-footer")?.textContent ?? "";
      const pluginCard = pluginPanel?.querySelector(":scope > .arachnid-card");
      const pluginsLayout = {
        header: Boolean(pluginsHeader && headerTitle),
        headerHasNoButtons: headerButtons.length === 0,
        actionsFollowHeader: pluginActions?.parentElement === pluginPanel && pluginActions.previousElementSibling === pluginHeaderSource,
        actionsBeforeContent: pluginActions?.nextElementSibling === pluginCard,
        actionsInHeader: Boolean(pluginActions?.closest(".arachnid-settings-header")),
        actionsCenterOffset: pluginActionsBox && pluginPanelBox
          ? Math.round(Math.abs(pluginActionsBox.left + pluginActionsBox.width / 2 - (pluginPanelBox.left + pluginPanelBox.width / 2)))
          : null,
        catalogButton:
          pluginButtons.length === 2 &&
          pluginButtons[0].textContent.includes("download") &&
          pluginButtons[0].lastElementChild.textContent === settingsText.pluginCatalogButton,
        folderButton: pluginButtons[1]?.lastElementChild.textContent === settingsText.pluginsFolderButton,
        accessibleLabels:
          pluginButtons[0]?.getAttribute("aria-label") === settingsText.catalog &&
          pluginButtons[1]?.getAttribute("aria-label") === settingsText.openPlugins,
        buttonMetrics: pluginButtonMetrics,
        themeButtonMetrics: themeActionMetrics,
        buttonsMatchTheme: pluginButtonsMatchTheme,
        compactActionLayout: compactPluginActions,
        actionRows: settingsPage.querySelectorAll("[data-arachnid-panel] > [data-arachnid-plugin-actions]").length,
        cardAuthor: pluginCard?.textContent.includes("_sssHpion007"),
        qolAuthor: qolFooter.includes("_sssHpion007"),
      };
      await check(
        "arachnid: каталог и папка плагинов под заголовком, по центру; автор — _sssHpion007",
        pluginsLayout.header &&
          pluginsLayout.headerHasNoButtons &&
          pluginsLayout.actionsFollowHeader &&
          pluginsLayout.actionsBeforeContent &&
          !pluginsLayout.actionsInHeader &&
          pluginsLayout.actionsCenterOffset <= 1 &&
          pluginsLayout.catalogButton &&
          pluginsLayout.folderButton &&
          pluginsLayout.accessibleLabels &&
          pluginsLayout.buttonsMatchTheme &&
          pluginsLayout.compactActionLayout.width === 248 &&
          pluginsLayout.compactActionLayout.buttonCount === 2 &&
          pluginsLayout.compactActionLayout.rowCount >= 1 &&
          pluginsLayout.compactActionLayout.maxCenterOffset <= 1 &&
          pluginsLayout.compactActionLayout.allButtonsFit &&
          pluginsLayout.compactActionLayout.scrollWidth <= pluginsLayout.compactActionLayout.clientWidth &&
          pluginsLayout.actionRows === 1 &&
          pluginsLayout.cardAuthor &&
          pluginsLayout.qolAuthor,
        pluginsLayout,
        { measured: true },
      );

      // The unthemed client keeps the plugin catalog and folder buttons in the
      // same heading row; Arachnid uses the centered row verified above.
      settingsPage.style.setProperty("--arachnid-theme-settings-action-layout", "inline");
      triggerSettingsScan();
      const clientPluginActions = await waitFor(() => {
        const actions = pluginHeaderSource?.querySelector(':scope > [data-arachnid-plugin-actions]');
        return actions && !actions.classList.contains("arachnid-page-actions") ? actions : null;
      }, 3000, 50);
      const clientPluginInlineMetrics = clientPluginActions
        ? await measureInlineHeadingActions(pluginHeaderSource, ".arachnid-title", '[data-arachnid-plugin-actions]')
        : null;
      const clientPluginLayout = {
        actionsInHeading: clientPluginActions?.parentElement === pluginHeaderSource,
        themeOnlyRowClassRemoved: !clientPluginActions?.classList.contains("arachnid-page-actions"),
        inline: clientPluginInlineMetrics,
      };
      await check(
        "клиент: каталог плагинов и папка стоят напротив заголовка «Плагины»",
        clientPluginLayout.actionsInHeading &&
          clientPluginLayout.themeOnlyRowClassRemoved &&
          clientPluginInlineMetrics?.display === "flex" &&
          clientPluginInlineMetrics.actionsInHeading &&
          clientPluginInlineMetrics.headingAndActionsCentered &&
          clientPluginInlineMetrics.actionsAfterHeading &&
          clientPluginInlineMetrics.actionsRightAligned &&
          clientPluginInlineMetrics.buttonCount === 2 &&
          clientPluginInlineMetrics.buttonRows === 1,
        clientPluginLayout,
        { measured: true },
      );
      settingsPage.style.removeProperty("--arachnid-theme-settings-action-layout");
      triggerSettingsScan();
      const themePluginRestored = await waitFor(
        () =>
          pluginActions.parentElement === pluginPanel &&
          pluginActions.previousElementSibling === pluginHeaderSource &&
          pluginActions.classList.contains("arachnid-page-actions"),
        3000,
        50,
      );
      await check(
        "arachnid: каталог плагинов после штатной раскладки остаётся под заголовком",
        Boolean(themePluginRestored),
        { restored: Boolean(themePluginRestored) },
      );

      // The shared-header checks above use the desktop layout fixture. Restore
      // the unstyled functional fixture so later plugin probes remain independent
      // of the presentation-only header layout.
      settingsPage.classList.remove("settings_overlay");
      settingsPage.removeAttribute("style");
      accountSource.remove();
      const backCard = settingsPage.querySelector(".settings_sidebar a.button.back");
      backCard.className = "button";
      backCard.removeAttribute("aria-hidden");
      backCard.removeAttribute("style");
      backCard.innerHTML = '<span class="material-symbols-outlined">arrow_back</span><div><span>Back</span></div>';
      await waitFor(() => !settingsPage.querySelector(":scope > .arachnid-settings-header"), 3000, 50);
      for (const element of [
        headerSidebar,
        headerSidebarViewport,
        sidebarContent,
        sidebarColumn,
        settingsPage.querySelector(".e2e-prepend"),
        ...settingsPage.querySelectorAll(".e2e-group, .e2e-list"),
        headerContent,
        headerScrollPane,
        headerMainColumn,
        headerActionRail,
      ]) {
        element.removeAttribute("style");
      }
      for (const link of settingsPage.querySelectorAll(".settings_sidebar a.button")) link.removeAttribute("style");
      let nativeTabNavigationCount = 0;
      previousTab.addEventListener("click", () => nativeTabNavigationCount++);
      for (let cycle = 1; cycle <= 3; cycle++) {
        if (cycle > 1) {
          pluginsEntry.click();
          await waitFor(() => settingsPage.querySelector("[data-arachnid-panel] .arachnid-item"), 3000, 50);
        }

        const nativeTabMutedAgain =
          previousTab.getAttribute("aria-selected") === "true" && previousTab.hasAttribute("data-arachnid-muted");
        previousTab.click();
        const pluginsPageClosed = await waitFor(() => !settingsPage.querySelector("[data-arachnid-panel]"), 3000, 50);
        await frame();
        await frame();
        const restoredStyle = getComputedStyle(previousTab);
        const previousTabRestored =
          previousTab.getAttribute("aria-selected") === "true" &&
          !previousTab.hasAttribute("data-arachnid-muted") &&
          restoredStyle.backgroundColor === "rgb(255, 0, 0)" &&
          restoredStyle.color === "rgb(255, 0, 0)";
        const previousContentRestored = getComputedStyle(previousContent).display !== "none";
        const cycleResult = {
          cycle,
          nativeTabMutedAgain,
          pluginsPageClosed,
          previousTabRestored,
          previousContentRestored,
          nativeTabNavigationCount,
          pluginEntrySelected: pluginsEntry.getAttribute("aria-selected"),
          restoredBackground: restoredStyle.backgroundColor,
        };
        await check(
          `раздел «Плагины»: цикл ${cycle}/3 возвращает выделенный нативный раздел без навигации мимо него`,
          nativeTabMutedAgain &&
            pluginsPageClosed &&
            previousTabRestored &&
            previousContentRestored &&
            nativeTabNavigationCount === 0 &&
            pluginsEntry.getAttribute("aria-selected") === "false",
          cycleResult,
        );
      }
      activeTabProbe.remove();
      previousContent.remove();
      pluginsEntry.click();
      await waitFor(() => settingsPage.querySelector("[data-arachnid-panel] .arachnid-item"), 3000, 50);
      // плашки плагинов одной высоты; длинное описание — подсказкой при наведении.
      // Раздел может перерисоваться (события плагинов) — плашку ищем заново
      const pluginRows = [...settingsPage.querySelectorAll("[data-arachnid-panel] .arachnid-item[data-fixed]")];
      const rowHeights = [...new Set(pluginRows.map((row) => Math.round(row.getBoundingClientRect().height)))];
      // нижняя строка видна целиком по высоте и прижата к низу плашки
      const footersShown = pluginRows.every((row) => {
        const footer = row.querySelector(".arachnid-item-footer")?.getBoundingClientRect();
        const box = row.getBoundingClientRect();
        return footer && footer.height >= 14 && footer.bottom <= box.bottom - 8 && footer.bottom >= box.bottom - 16;
      });
      const qolNow = () =>
        [...settingsPage.querySelectorAll("[data-arachnid-panel] .arachnid-item[data-fixed]")].find(
          (row) => row.querySelector(".arachnid-item-title")?.textContent === qolRow?.querySelector(".arachnid-item-title")?.textContent,
        );
      const longText = Array.from({ length: 8 }, (_, index) => `e2e длинное описание, строка ${index + 1}`).join("\n");
      let tipRow = null;
      let clipped = null;
      let tipText = "";
      let restoreText = null;
      for (let attempt = 0; attempt < 3 && !tipText; attempt++) {
        tipRow = qolNow();
        const span = tipRow?.querySelector(".arachnid-item-details > .arachnid-item-description");
        if (!span) break;
        restoreText = span.textContent;
        span.textContent = longText;
        clipped = await waitFor(() => tipRow.querySelector(".arachnid-item-details[data-overflow]"), 1000, 20);
        tipRow.dispatchEvent(new MouseEvent("mouseenter"));
        const tip = await waitFor(() => document.querySelector(".arachnid-tooltip[data-shown]"), 2000, 20);
        tipText = tip?.textContent ?? "";
      }
      tipRow?.dispatchEvent(new MouseEvent("mouseleave"));
      const tipGone = await waitFor(() => !document.querySelector(".arachnid-tooltip"), 1000, 20);
      await check(
        "раздел «Плагины»: плашки одной высоты, длинное описание — подсказкой",
        pluginRows.length > 0 &&
          rowHeights.length === 1 &&
          rowHeights[0] === 98 &&
          footersShown &&
          Boolean(clipped) &&
          tipText.includes("строка 8") &&
          Boolean(tipGone),
        { rows: pluginRows.length, rowHeights, footersShown, found: Boolean(tipRow), clipped: Boolean(clipped), tipText: tipText.slice(0, 120), tipGone },
      );
      // длинный текст — только для проверки: вернуть как было
      if (tipRow && restoreText !== null) {
        const span = tipRow.querySelector(".arachnid-item-details > .arachnid-item-description");
        if (span) span.textContent = restoreText;
      }
      // каталог: плитки в сетке одной высоты, у плитки — версия и папка внизу
      const livePluginCatalogButton = await waitFor(
        () => settingsPage.querySelector("[data-arachnid-plugin-actions] > .arachnid-button"),
        3000,
        50,
      );
      livePluginCatalogButton?.click();
      const catalogDialog = await waitFor(() => document.querySelector("[data-arachnid-catalog] .arachnid-dialog"), 3000, 50);
      const firstPaint = catalogDialog?.querySelector(".arachnid-catalog-grid .arachnid-tile") ? "tiles" : "none";
      const tiles = await waitFor(
        () => {
          const found = [...(catalogDialog?.querySelectorAll(".arachnid-tile[data-arachnid-catalog-plugin]") ?? [])];
          return found.length && !catalogDialog.querySelector(".arachnid-catalog-status:not([data-error])") ? found : null;
        },
        30000,
        100,
      );
      const tileHeights = [...new Set((tiles ?? []).map((tile) => Math.round(tile.getBoundingClientRect().height)))];
      const translatorTile = tiles?.find((tile) => tile.dataset.arachnidCatalogPlugin === "translator");
      const catalogUi = {
        firstPaint,
        tiles: tiles?.length ?? 0,
        tileHeights,
        columns: catalogDialog ? getComputedStyle(catalogDialog.querySelector(".arachnid-catalog-grid") ?? catalogDialog).gridTemplateColumns : null,
        meta: translatorTile?.querySelector(".arachnid-tile-meta")?.textContent ?? null,
        intro: catalogDialog?.querySelector(".arachnid-catalog > .arachnid-label")?.textContent ?? null,
        error: catalogDialog?.querySelector(".arachnid-catalog-status[data-error]")?.textContent ?? null,
      };
      await check(
        "каталог плагинов: плитки в сетке одной высоты, версия и папка внизу",
        catalogUi.firstPaint === "tiles" &&
          catalogUi.tiles > 0 &&
          tileHeights.length === 1 &&
          tileHeights[0] === 236 &&
          String(catalogUi.columns).trim().split(/\s+/).length >= 2 &&
          /translator$/.test(catalogUi.meta ?? "") &&
          catalogUi.intro === null &&
          !catalogUi.error,
        catalogUi,
      );
      catalogDialog?.querySelector(".arachnid-dialog-actions > :last-child")?.click();
      await sleep(250);
      const gear = qolRow && [...qolRow.querySelectorAll(".arachnid-icon-button")].find((button) => button.textContent === "settings");
      gear?.click();
      const qolDialog = await waitFor(() => document.querySelector('[data-arachnid-plugin-settings="builtin:qol"]'), 3000, 50);
      const qolInputs = qolDialog ? [...qolDialog.querySelectorAll("[data-arachnid-setting]")] : [];
      const qolInput = (name) => qolInputs.find((input) => input.dataset.arachnidSetting === name);
      const qolBoxes = qolInputs.filter((input) => !input.classList.contains("arachnid-select"));
      await check(
        "«Quality of Life»: шестерёнка открывает окно с настройкой каждой части",
        qolBoxes.map((input) => `${input.dataset.arachnidSetting}=${input.checked}`).join() ===
          "interface=true,history=true,media_player=true,emoji_picker=true,format_menu=true,live_formatting=true,colored_text_font=true,favorite_gifs=true,gifs_open_favorites=false" &&
          !qolInput("gifs_open_favorites").disabled &&
          qolDialog.querySelectorAll(".arachnid-setting-hint").length === 9,
        qolInputs.map((input) => [input.dataset.arachnidSetting, input.checked, input.disabled]),
      );
      // Model Stoat's GifFavouriter in both the chat and picker. Keep a
      // non-GIF star alongside it to ensure unrelated controls are untouched.
      const makeStarHolder = (wide = false) => {
        const holder = document.createElement("div");
        holder.style.cssText = wide ? "position:relative;width:230px;height:150px" : "position:relative;width:100px;height:80px";
        holder.innerHTML = '<span role="button" aria-label="Favourite GIF" style="position:absolute;width:16px;height:16px;margin:4px"><span class="material-symbols-outlined">star</span></span><div><video style="display:block;width:100px;height:80px"></video></div>';
        if (wide) holder.querySelector("div").style.cssText = "margin-left:17px;margin-top:11px";
        return holder;
      };
      const chatStarHolder = makeStarHolder(true);
      const pickerStarHolder = makeStarHolder();
      const unrelatedStar = makeStarHolder();
      unrelatedStar.querySelector("video").remove();
      document.body.append(chatStarHolder, unrelatedStar);
      document.getElementById("floating").append(pickerStarHolder);
      if (favoriteStarProbe) {
        favoriteStarProbe.style.cssText = "position:relative;width:140px;height:100px;translate:none";
        document.getElementById("floating").append(favoriteStarProbe);
      }
      const favoriteTileStar = favoriteStarProbe?.querySelector(".arachnid-gifs-tile-star");
      const chatStar = chatStarHolder.querySelector('[role="button"]');
      const pickerStar = pickerStarHolder.querySelector('[role="button"]');
      const markedStars = await waitFor(() => chatStar.hasAttribute("data-arachnid-gif-star") &&
        pickerStar.hasAttribute("data-arachnid-gif-star"), 3000, 25);
      const starSelect = qolInput("gif_star_position");
      const positions = ["top-left", "top-right", "bottom-left", "bottom-right", "hidden"];
      const positionResults = [];
      for (const position of [...positions.slice(1), positions[0]]) {
        starSelect?.click();
        const options = await waitFor(() => document.querySelectorAll('.arachnid-select-menu [role="option"]').length === 5
          ? [...document.querySelectorAll('.arachnid-select-menu [role="option"]')] : null, 3000, 25);
        const index = positions.indexOf(position);
        options?.[index]?.click();
        const applied = await waitFor(async () => {
          const saved = (await invoke("extensions_overview"))?.plugins?.find((p) => p.file === "builtin:qol");
          const marker = document.documentElement.getAttribute("data-arachnid-gif-star-position");
          return saved?.values.gif_star_position === position && marker === position;
        }, 3000, 25);
        const fits = (holder, star) => {
          const style = getComputedStyle(star);
          if (position === "hidden") return style.display === "none";
          const box = holder.querySelector("video").getBoundingClientRect();
          const icon = star.getBoundingClientRect();
          return style.display !== "none" &&
            Math.abs(position.startsWith("top") ? icon.top - box.top - 4 : box.bottom - icon.bottom - 4) <= 1 &&
            Math.abs(position.endsWith("left") ? icon.left - box.left - 4 : box.right - icon.right - 4) <= 1;
        };
        let resized = true;
        if (position === "bottom-right") {
          const media = chatStarHolder.querySelector("video");
          media.style.width = "130px";
          media.style.height = "70px";
          resized = Boolean(await waitFor(() => fits(chatStarHolder, chatStar), 3000, 25));
        }
        favoriteStarProbe?.focus({ preventScroll: true });
        const favoriteStyle = favoriteTileStar && getComputedStyle(favoriteTileStar);
        const favoriteBox = favoriteStarProbe?.getBoundingClientRect();
        const favoriteIcon = favoriteTileStar?.getBoundingClientRect();
        const margin = favoriteStyle ? parseFloat(favoriteStyle.marginTop) || 0 : 0;
        const favorite = Boolean(favoriteStyle && (position === "hidden"
          ? favoriteStyle.display === "none"
          : favoriteStyle.display !== "none" && favoriteBox && favoriteIcon &&
            Math.abs(position.startsWith("top") ? favoriteIcon.top - favoriteBox.top - margin : favoriteBox.bottom - favoriteIcon.bottom - margin) <= 1 &&
            Math.abs(position.endsWith("left") ? favoriteIcon.left - favoriteBox.left - margin : favoriteBox.right - favoriteIcon.right - margin) <= 1));
        positionResults.push({ position, applied: Boolean(applied), resized, chat: fits(chatStarHolder, chatStar), picker: fits(pickerStarHolder, pickerStar), favorite });
      }
      await check(
        "настройка положения звезды GIF работает в чате и picker, не затрагивая другие звёзды",
        Boolean(markedStars && starSelect && positionResults.every((result) => result.applied && result.resized && result.chat && result.picker && result.favorite) &&
          !unrelatedStar.querySelector('[role="button"]').hasAttribute("data-arachnid-gif-star")),
        { markedStars, positionResults },
      );
      chatStarHolder.remove();
      pickerStarHolder.remove();
      favoriteStarProbe?.remove();
      unrelatedStar.remove();
      const qolDescribedRows = [...qolDialog.querySelectorAll(".arachnid-column:has(> .arachnid-setting-hint)")];
      const qolCardMetrics = qolDescribedRows.map((row) => {
        const nativeCheckbox = row.querySelector(":scope > .arachnid-checkbox-row > .arachnid-checkbox");
        const mduiCheckbox = row.querySelector(":scope > mdui-checkbox");
        const control =
          nativeCheckbox ?? mduiCheckbox?.shadowRoot?.querySelector('[part~="control"]') ?? null;
        const title =
          nativeCheckbox?.closest(".arachnid-checkbox-row") ??
          mduiCheckbox?.shadowRoot?.querySelector('[part~="label"]') ??
          null;
        const card = row.getBoundingClientRect();
        const toggle = control?.getBoundingClientRect();
        const titleBox = title?.getBoundingClientRect();
        const style = getComputedStyle(row);
        return {
          radius: style.borderTopLeftRadius,
          padding: style.padding,
          minHeight: style.minHeight,
          background: style.backgroundColor,
          containerToken: style.getPropertyValue("--md-sys-color-secondary-container").trim(),
          checkboxKind: nativeCheckbox ? "native" : mduiCheckbox ? "mdui" : null,
          position: control ? getComputedStyle(control).position : null,
          titleTopOffset: titleBox ? roundMetric(titleBox.top - card.top) : null,
          centerDelta: toggle
            ? roundMetric(Math.abs(toggle.top + toggle.height / 2 - (card.top + card.height / 2)))
            : null,
        };
      });
      await check(
        "«Quality of Life»: текст вверху каждой карточки, переключатель по центру всего пункта",
        qolCardMetrics.length === 9 &&
          qolCardMetrics.every(
            (metric) =>
              metric.radius === "14px" &&
              metric.padding === "13px" &&
              metric.minHeight === "86px" &&
              metric.background !== "rgba(0, 0, 0, 0)" &&
              metric.position === "absolute" &&
              metric.titleTopOffset >= 12 &&
              metric.titleTopOffset <= 14 &&
              metric.centerDelta <= 1,
          ),
        { cardCount: qolCardMetrics.length, rows: qolCardMetrics },
      );

      await check(
        "локальный список GIF-превью больше не управляется отдельной настройкой",
        !qolInput("gif_previews"),
        qolInputs.map((input) => input.dataset.arachnidSetting),
      );

      // надёжная загрузка истории: повисший запрос и ответ 429 for-web не
      // видит — получает ответ после повтора (сервер считает запросы)
      const runId = Date.now();
      const historyCount = async (channel) => (await (await fetch("/e2e/history")).json())[channel] ?? 0;
      const fetchHistory = async (channel) => {
        const started = performance.now();
        try {
          const response = await fetch(`/api/channels/${channel}/messages?limit=50`, { method: "GET", headers: {} });
          return { status: response.status, body: await response.json(), ms: Math.round(performance.now() - started) };
        } catch (error) {
          return { error: String(error), ms: Math.round(performance.now() - started) };
        }
      };
      const [stalled, limited] = await Promise.all([
        fetchHistory(`E2ESTALL${runId}`),
        fetchHistory(`E2ELIMIT${runId}`),
      ]);
      await check(
        "история чата: без ответа 5 с запрос отправляется ещё раз, берётся первый ответ",
        stalled.status === 200 && stalled.body?.request === 2 && stalled.ms >= 4900 && stalled.ms < 9000,
        stalled,
      );
      await check(
        "история чата: после 429 запрос ждёт освобождения корзины и повторяется",
        limited.status === 200 && limited.body?.request === 2 && limited.ms >= 650 && limited.ms < 5000,
        limited,
      );
      // Disable while a request is stuck: the original caller must receive a
      // normal response immediately, without waiting for the retry timer.
      const cancelledChannel = `E2ESTALLDISABLED${runId}`;
      const cancelledRequest = fetchHistory(cancelledChannel);
      await waitFor(async () => (await historyCount(cancelledChannel)) === 1, 3000, 25);
      qolInput("history")?.click();
      await waitFor(async () => (await pluginInfo("builtin:qol"))?.values.history === "0", 3000, 50);
      const disabledInFlight = await cancelledRequest;
      await check("история: выключение освобождает уже ожидающий запрос без пятисекундного повтора",
        disabledInFlight.status === 200 && disabledInFlight.body?.request === 2 && disabledInFlight.ms < 4000,
        disabledInFlight, { measured: true });
      await sleep(500); // значение доходит до страницы вызовом из клиента
      const unguarded = await fetchHistory(`E2ELIMITOFF${runId}`);
      await check(
        "история чата: выключенная настройка — ответ 429 приходит как есть",
        unguarded.status === 429 && (await historyCount(`E2ELIMITOFF${runId}`)) === 1,
        unguarded,
      );
      qolInput("history")?.click();
      await waitFor(async () => (await pluginInfo("builtin:qol"))?.values.history === "1", 3000, 50);
      await sleep(500); // значение доходит до страницы вызовом из клиента

      // подгрузка без прыжков: ответ на подгрузку (запрос с before или after)
      // for-web получает, когда лента чата перестала прокручиваться; в покое и
      // первая загрузка канала (без before/after) — сразу
      const feedBody = document.createElement("div");
      feedBody.className = "app_body";
      const feedMain = document.createElement("main");
      const feed = document.createElement("div");
      feed.style.cssText = "height:200px;overflow-y:auto";
      const feedContent = document.createElement("div");
      feedContent.style.height = "5000px";
      feed.append(feedContent);
      feedMain.append(feed);
      feedBody.append(feedMain);
      document.body.append(feedBody);
      const scrollFeed = (ms) => {
        const timer = setInterval(() => (feed.scrollTop += 10), 30);
        setTimeout(() => clearInterval(timer), ms);
      };
      const timedFetch = async (url) => {
        const started = performance.now();
        try {
          const response = await fetch(url, { method: "GET", headers: {} });
          await response.json();
          return { status: response.status, ms: Math.round(performance.now() - started) };
        } catch (error) {
          return { error: String(error), ms: Math.round(performance.now() - started) };
        }
      };
      const feedUrl = `/api/channels/E2EPAGE${runId}/messages?limit=50`;
      await sleep(300);
      const idlePage = await timedFetch(`${feedUrl}&before=01J0000000000000000000AAAA`);
      // ответ сервера приходит за миллисекунды: запрос — когда лента уже едет
      scrollFeed(1000);
      await sleep(150);
      const scrolledPage = await timedFetch(`${feedUrl}&after=01J0000000000000000000AAAA&sort=Oldest`);
      await sleep(300);
      scrollFeed(1000);
      await sleep(150);
      const scrolledFirst = await timedFetch(feedUrl);
      await sleep(1000);
      feedBody.remove();
      await check(
        "история чата: подгрузка ждёт остановки прокрутки ленты, в покое и первая загрузка — нет",
        idlePage.status === 200 &&
          idlePage.ms < 900 &&
          scrolledPage.status === 200 &&
          scrolledPage.ms >= 800 &&
          scrolledPage.ms < 4000 &&
          scrolledFirst.status === 200 &&
          scrolledFirst.ms < 900,
        { idlePage, scrolledPage, scrolledFirst },
      );

      // свой плеер: у видео (сетка SizedContent) и аудио (карточка под
      // FileInfo) вместо кнопок браузера — полоса плеера, у аудио обложка на
      // месте значка; GIF (видео без controls) не трогается; выключенная
      // настройка возвращает элементы for-web как были
      const mediaMock = document.createElement("div");
      const videoBox = document.createElement("div");
      videoBox.style.cssText = "display:grid;width:320px;aspect-ratio:16/9";
      const mockVideo = document.createElement("video");
      mockVideo.controls = true;
      videoBox.append(mockVideo);
      const gifBox = document.createElement("div");
      gifBox.style.cssText = "display:grid;width:160px;aspect-ratio:16/9";
      const mockGif = document.createElement("video");
      mockGif.loop = mockGif.muted = true;
      gifBox.append(mockGif);
      const audioCard = document.createElement("div");
      const fileInfo = document.createElement("div");
      fileInfo.append(document.createElementNS("http://www.w3.org/2000/svg", "svg"), document.createElement("div"));
      const mockAudio = document.createElement("audio");
      mockAudio.controls = true;
      audioCard.append(fileInfo, mockAudio);
      mediaMock.append(videoBox, gifBox, audioCard);
      document.body.append(mediaMock);
      const playerShown = () =>
        !mockVideo.controls &&
        !mockAudio.controls &&
        videoBox.querySelector(".ap-video .ap-bottom .ap-progress") &&
        videoBox.querySelector(".ap-corner") &&
        audioCard.querySelector(".ap-audio .ap-speed-button") &&
        fileInfo.firstElementChild?.classList.contains("ap-cover") &&
        !gifBox.querySelector(".ap-video");
      const playerOn = Boolean(await waitFor(playerShown, 3000, 50));
      qolInput("media_player")?.click();
      const playerOff = await waitFor(
        () => mockVideo.controls && mockAudio.controls && !mediaMock.querySelector("[class*=ap-]") && !document.getElementById("arachnid-player-style"),
        3000,
        50,
      );
      qolInput("media_player")?.click();
      const playerBack = Boolean(await waitFor(playerShown, 3000, 50));
      mediaMock.remove();
      await check("«Улучшенный медиаплеер»: встаёт вместо кнопок браузера, выключается и включается сразу", playerOn && playerOff && playerBack, {
        playerOn,
        playerOff,
        playerBack,
      });

      // панель воспроизведения: играющее аудио — панель поверх ленты чата
      // (main for-web), не над списком участников и не сдвигая сообщения, с
      // названием трека из тегов (LIST INFO у WAV); for-web убрал сообщение
      // (сменили канал) — элемент играет дальше вне чата; сообщение вернулось
      // — на место нового элемента for-web встаёт играющий; ✕ останавливает
      // воспроизведение и убирает панель
      const silence = (() => {
        const rate = 8000;
        const length = rate * 4;
        const buffer = new ArrayBuffer(68 + length);
        const view = new DataView(buffer);
        const ascii = (offset, value) => [...value].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
        ascii(0, "RIFF");
        view.setUint32(4, 60 + length, true);
        ascii(8, "WAVEfmt ");
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, 1, true);
        view.setUint32(24, rate, true);
        view.setUint32(28, rate, true);
        view.setUint16(32, 1, true);
        view.setUint16(34, 8, true);
        ascii(36, "LIST");
        view.setUint32(40, 16, true);
        ascii(44, "INFOINAM");
        view.setUint32(52, 4, true);
        ascii(56, "e2e\0");
        ascii(60, "data");
        view.setUint32(64, length, true);
        new Uint8Array(buffer, 68).fill(128);
        return URL.createObjectURL(new Blob([buffer], { type: "audio/wav" }));
      })();
      const appBody = document.createElement("div");
      appBody.className = "app_body";
      // Match the real chat frame's tokens, including its 1px side border.
      appBody.style.cssText =
        "--gap-sm:4px;--gap-md:8px;--gap-lg:16px;--md-sys-color-outline-variant:rgb(80 80 80 / 0.5);" +
        "--md-sys-color-primary:rgb(120, 160, 220);--md-sys-color-on-primary:rgb(20, 30, 40);" +
        "--md-sys-color-surface-container-lowest:rgb(250, 250, 250)";
      const barPage = document.createElement("div");
      const barHeader = document.createElement("div");
      barHeader.textContent = "# e2e";
      // как TextChannel for-web: Content > main (лента) + список участников
      const barContent = document.createElement("div");
      barContent.style.display = "flex";
      const barMain = document.createElement("main");
      barMain.style.cssText =
        "box-sizing:border-box;flex-grow:1;display:flex;flex-direction:column;padding-inline:var(--gap-md,8px)";
      // Структура NewMessages в for-web: BelowFloatingHeader > div > FloatingIndicator.
      const newMessagesAnchor = document.createElement("div");
      newMessagesAnchor.style.cssText = "position:relative;z-index:10;height:0";
      const newMessagesSlot = document.createElement("div");
      const newMessagesStyle = document.createElement("style");
      newMessagesStyle.textContent = `
        [data-e2e-new-messages] {
          position: absolute;
          top: var(--gap-md, 8px);
          width: 100%;
          height: 32px;
          box-sizing: border-box;
          display: flex;
          align-items: center;
          gap: var(--gap-md, 8px);
          padding: var(--gap-md, 8px);
          border-radius: 16px;
          backdrop-filter: blur(8px);
          background-color: color-mix(in srgb, var(--md-sys-color-primary) 55%, transparent);
          color: var(--md-sys-color-on-primary);
          box-shadow: 0 2px 8px rgb(0 0 0 / 0.35);
        }
        [data-e2e-new-messages] > md-ripple {
          position: absolute;
          inset: 0;
          pointer-events: none;
        }
      `;
      document.head.append(newMessagesStyle);
      const newMessagesPill = document.createElement("div");
      newMessagesPill.dataset.e2eNewMessages = "";
      const newMessagesRipple = document.createElement("md-ripple");
      const newMessagesText = document.createElement("span");
      newMessagesText.style.flex = "1 1 auto";
      newMessagesText.textContent = "New messages";
      const newMessagesJump = document.createElement("span");
      newMessagesJump.textContent = "Jump to the beginning";
      const newMessagesCancel = document.createElement("div");
      const newMessagesClose = document.createElement("span");
      newMessagesClose.className = "material-symbols-outlined";
      newMessagesClose.textContent = "close";
      newMessagesCancel.append(newMessagesClose);
      newMessagesPill.append(newMessagesRipple, newMessagesText, newMessagesJump, newMessagesCancel);
      let newMessagesJumps = 0;
      let newMessagesDismissals = 0;
      newMessagesPill.addEventListener("click", () => newMessagesJumps++);
      newMessagesCancel.addEventListener("click", (event) => {
        event.stopPropagation();
        newMessagesDismissals++;
        newMessagesPill.remove();
      });
      newMessagesSlot.append(newMessagesPill);
      newMessagesAnchor.append(newMessagesSlot);
      const chatList = document.createElement("div");
      chatList.style.minHeight = "200px";
      barMain.append(newMessagesAnchor, chatList);
      const barMembers = document.createElement("div");
      barMembers.style.cssText = "flex-shrink:0;width:200px";
      barContent.append(barMain, barMembers);
      barPage.append(barHeader, barContent);
      appBody.append(barPage);
      document.body.append(appBody);
      const audioMessage = () => {
        const message = document.createElement("div");
        message.id = "01E2EAUDIOMESSAGE000000000";
        const card = document.createElement("div");
        const info = document.createElement("div");
        info.append(document.createElementNS("http://www.w3.org/2000/svg", "svg"), document.createElement("div"));
        const audio = document.createElement("audio");
        audio.controls = true;
        audio.src = silence;
        card.append(info, audio);
        message.append(card);
        chatList.append(message);
        return { message, audio };
      };
      const nowBar = () => barMain.querySelector(".ap-now");
      const readBannerMetrics = (element) => {
        const style = getComputedStyle(element);
        return {
          top: style.top,
          left: style.left,
          right: style.right,
          width: style.width,
          paddingLeft: style.paddingLeft,
          paddingRight: style.paddingRight,
          backgroundColor: style.backgroundColor,
          gap: style.gap,
          boxShadow: style.boxShadow,
          backdropFilter: style.backdropFilter,
          borderTopLeftRadius: style.borderTopLeftRadius,
          borderTopRightRadius: style.borderTopRightRadius,
          borderBottomRightRadius: style.borderBottomRightRadius,
          borderBottomLeftRadius: style.borderBottomLeftRadius,
        };
      };
      const firstTrack = audioMessage();
      const listTop = chatList.getBoundingClientRect().top;
      const headerBoxBefore = barHeader.getBoundingClientRect();
      const mainBoxBefore = barMain.getBoundingClientRect();
      const newMessagesBoxBefore = newMessagesPill.getBoundingClientRect();
      const newMessagesTextBoxBefore = newMessagesText.getBoundingClientRect();
      const newMessagesJumpBoxBefore = newMessagesJump.getBoundingClientRect();
      const newMessagesCloseBoxBefore = newMessagesCancel.getBoundingClientRect();
      const newMessagesStyleBefore = readBannerMetrics(newMessagesPill);
      const newMessagesPrimary = getComputedStyle(appBody).getPropertyValue("--md-sys-color-primary").trim();
      (await waitFor(() => firstTrack.message.querySelector(".ap-cover"), 3000, 50))?.click();
      const barState = {
        shown: Boolean(await waitFor(() => nowBar() && !firstTrack.audio.paused, 5000, 50)),
        title: await waitFor(() => (nowBar()?.querySelector(".ap-now-title")?.textContent === "e2e" ? "e2e" : null), 3000, 50),
      };
      await sleep(220); // дать завершиться входной анимации .ap-now
      const mediaAtHeader = Boolean(
        await waitFor(() => {
          const box = nowBar()?.getBoundingClientRect();
          return Boolean(box && Math.abs(box.top - barHeader.getBoundingClientRect().bottom) <= 0.5);
        }, 1000, 50),
      );
      const bar = nowBar();
      const barBox = bar?.getBoundingClientRect();
      const mediaStyle = bar ? readBannerMetrics(bar) : null;
      const headerBox = barHeader.getBoundingClientRect();
      const mainBox = barMain.getBoundingClientRect();
      const mainStyle = getComputedStyle(barMain);
      const mediaAnchorBox = bar?.parentElement?.getBoundingClientRect();
      const newMessagesAnchorBox = newMessagesAnchor.getBoundingClientRect();
      const newMessagesBoxAfter = newMessagesPill.getBoundingClientRect();
      const newMessagesStyleAfter = readBannerMetrics(newMessagesPill);
      const squareCorners = (style) =>
        Boolean(
          style &&
            ["borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius"].every(
              (corner) => style[corner] === "0px",
            ),
        );
      const fillsWidth = (box, reference) =>
        Boolean(box && reference && Math.abs(box.left - reference.left) <= 0.5 && Math.abs(box.right - reference.right) <= 0.5);
      const rectMetrics = (box) =>
        box && {
          left: Math.round(box.left * 100) / 100,
          right: Math.round(box.right * 100) / 100,
          top: Math.round(box.top * 100) / 100,
          bottom: Math.round(box.bottom * 100) / 100,
          width: Math.round(box.width * 100) / 100,
        };
      barState.inChat = Boolean(barBox && barBox.left >= mainBox.left - 0.5 && barBox.right <= mainBox.right + 0.5 && barBox.width > 0);
      barState.notShifted = Math.abs(chatList.getBoundingClientRect().top - listTop) < 0.5;
      barState.mediaAtHeader = Boolean(
        mediaAtHeader && barBox && Math.abs(barBox.top - headerBox.bottom) <= 0.5,
      );
      barState.mediaFillsChannel = Boolean(fillsWidth(barBox, headerBox) && fillsWidth(barBox, mainBox));
      barState.mediaSquareCorners = squareCorners(mediaStyle);
      barState.mediaNoShadow = mediaStyle?.boxShadow === "none";
      barState.newMessagesAtHeader =
        Math.abs(newMessagesBoxBefore.top - headerBoxBefore.bottom) <= 0.5;
      barState.newMessagesFillsChannelBefore =
        fillsWidth(newMessagesBoxBefore, headerBoxBefore) && fillsWidth(newMessagesBoxBefore, mainBoxBefore);
      barState.newMessagesSquareCornersBefore = squareCorners(newMessagesStyleBefore);
      barState.newMessagesNoCardEffects = [newMessagesStyleBefore, newMessagesStyleAfter].every(
        (style) => style.boxShadow === "none" && style.backdropFilter === "none",
      );
      barState.newMessagesPadded =
        newMessagesStyleBefore.paddingLeft === "16px" && newMessagesStyleBefore.paddingRight === "16px";
      barState.newMessagesTextInset = Math.abs(newMessagesTextBoxBefore.left - newMessagesBoxBefore.left - 16) <= 0.5;
      barState.newMessagesOpaque = [newMessagesStyleBefore, newMessagesStyleAfter].every(
        (style) => style.backgroundColor === newMessagesPrimary,
      );
      barState.newMessagesCloseSeparated = newMessagesCloseBoxBefore.left - newMessagesJumpBoxBefore.right >= 14;
      barState.newMessagesPosition = {
        header: rectMetrics(headerBox),
        main: rectMetrics(mainBox),
        mainPadding: [mainStyle.paddingLeft, mainStyle.paddingRight],
        mainBorders: [mainStyle.borderLeftWidth, mainStyle.borderRightWidth],
        mediaAnchor: rectMetrics(mediaAnchorBox),
        unreadAnchor: rectMetrics(newMessagesAnchorBox),
        media: rectMetrics(barBox),
        mediaStyle: mediaStyle && {
          top: mediaStyle.top,
          left: mediaStyle.left,
          right: mediaStyle.right,
          width: mediaStyle.width,
          paddingLeft: mediaStyle.paddingLeft,
          paddingRight: mediaStyle.paddingRight,
        },
        unreadBefore: rectMetrics(newMessagesBoxBefore),
        unreadBeforeStyle: newMessagesStyleBefore,
        unreadAfter: rectMetrics(newMessagesBoxAfter),
        unreadAfterStyle: newMessagesStyleAfter,
      };
      barState.newMessagesTouchesMedia = Boolean(
        barBox && Math.abs(newMessagesBoxAfter.top - barBox.bottom) <= 0.5,
      );
      barState.newMessagesFillsChannelAfter = fillsWidth(newMessagesBoxAfter, mainBox);
      barState.newMessagesSquareCornersAfter = squareCorners(newMessagesStyleAfter);
      // Capture performance only after geometry checks: running for a second
      // must not affect the earlier no-layout-shift measurement.
      barState.mediaProfile = barState.shown ? await mediaFrameProfile(firstTrack.audio) : null;
      chatList.replaceChildren();
      barState.kept = Boolean(
        await waitFor(() => firstTrack.audio.parentElement?.classList.contains("ap-keep") && !firstTrack.audio.paused && nowBar(), 3000, 50),
      );
      const secondTrack = audioMessage();
      barState.returned = Boolean(
        await waitFor(() => secondTrack.message.contains(firstTrack.audio) && !secondTrack.audio.isConnected && !firstTrack.audio.paused, 3000, 50),
      );
      nowBar()?.querySelector(":scope > .ap-edge")?.click();
      barState.closed = Boolean(await waitFor(() => !document.querySelector(".ap-now") && firstTrack.audio.paused, 3000, 50));
      await check(
        "плашки канала: без зазоров и скруглений; NewMessages непрозрачна, текст с отступом, элементы не накладываются; плеер работает",
        barState.shown &&
          barState.title === "e2e" &&
          barState.inChat &&
          barState.notShifted &&
          barState.mediaAtHeader &&
          barState.mediaFillsChannel &&
          barState.mediaSquareCorners &&
          barState.mediaNoShadow &&
          barState.newMessagesAtHeader &&
          barState.newMessagesFillsChannelBefore &&
          barState.newMessagesSquareCornersBefore &&
          barState.newMessagesNoCardEffects &&
          barState.newMessagesPadded &&
          barState.newMessagesTextInset &&
          barState.newMessagesOpaque &&
          barState.newMessagesCloseSeparated &&
          barState.newMessagesTouchesMedia &&
          barState.newMessagesFillsChannelAfter &&
          barState.newMessagesSquareCornersAfter &&
          barState.kept &&
          barState.returned &&
          barState.closed,
        barState,
        { measured: true },
      );
      await check(
        "профиль WebView2 при воспроизведении и показе медиаплашки: кадры, замены текста и placeBar",
        Boolean(
          barState.mediaProfile?.animationFrames &&
            Object.values(barState.mediaProfile.textRecordsPerSecond).every((count) => count < 5) &&
            barState.mediaProfile.placeBarMainLookupsPerSecond < 5,
        ),
        barState.mediaProfile,
        { measured: true },
      );

      // Home has no main at all, while Friends has a main that is not chat.
      // The playing element survives both transitions and the action row must
      // occupy space rather than cover the Friends navigation rail.
      const pageRouteBefore = `${location.pathname}${location.search}${location.hash}`;
      const makePlaybackPage = (friends) => {
        const page = document.createElement("div");
        page.style.cssText = "display:flex;flex-direction:column;width:100%;height:400px;min-height:0";
        const header = document.createElement("div");
        header.style.cssText = "height:40px;flex:0 0 40px";
        const content = document.createElement(friends ? "main" : "div");
        content.style.cssText = "flex:1;min-height:0;background:rgb(250,250,250)";
        const addFriend = document.createElement("button");
        addFriend.textContent = "Add friend";
        addFriend.style.cssText = "width:100px;height:40px";
        content.append(addFriend);
        page.append(header, content);
        return { page, header, content, addFriend };
      };
      const homePlayback = makePlaybackPage(false);
      const friendsPlayback = makePlaybackPage(true);
      const playbackFixtureStyle = appBody.style.cssText;
      appBody.style.cssText += ";position:fixed;left:20px;top:20px;width:600px;height:400px;";
      // The settings dialog from earlier test steps is unrelated to this page
      // and otherwise legitimately covers it during the hit test.
      const existingScrims = [...document.querySelectorAll(".arachnid-scrim")].map((element) => [element, element.style.visibility]);
      for (const [element] of existingScrims) element.style.visibility = "hidden";
      let addFriendClicks = 0;
      friendsPlayback.addFriend.addEventListener("click", () => addFriendClicks++);
      await firstTrack.audio.play();
      await waitFor(() => nowBar(), 3000, 50);
      history.replaceState(null, "", "/app");
      barPage.replaceWith(homePlayback.page);
      const homePlaybackBar = await waitFor(() => document.querySelector("body > .ap-now-page-anchor > .ap-now"), 3000, 50);
      await frame();
      const homeBarBox = homePlaybackBar?.getBoundingClientRect();
      const homeContentBox = homePlayback.content.getBoundingClientRect();
      const homePlaybackMetrics = {
        shown: Boolean(homePlaybackBar),
        stillPlaying: !firstTrack.audio.paused,
        aboveContent: Boolean(homeBarBox && homeBarBox.bottom <= homeContentBox.top),
        fillsPage: Boolean(homeBarBox && Math.abs(homeBarBox.width - homePlayback.page.getBoundingClientRect().width) < 1),
        matchingSurface: homePlaybackBar && getComputedStyle(homePlaybackBar).backgroundColor === getComputedStyle(homePlayback.content).backgroundColor,
      };
      history.replaceState(null, "", "/friends");
      homePlayback.page.replaceWith(friendsPlayback.page);
      const friendsPlaybackBar = await waitFor(() => friendsPlayback.page.hasAttribute("data-ap-playback-page") && document.querySelector("body > .ap-now-page-anchor > .ap-now"), 3000, 50);
      await frame();
      const friendsBarBox = friendsPlaybackBar?.getBoundingClientRect();
      const friendButtonBox = friendsPlayback.addFriend.getBoundingClientRect();
      const friendHit = document.elementFromPoint(friendButtonBox.left + friendButtonBox.width / 2, friendButtonBox.top + friendButtonBox.height / 2);
      friendsPlayback.addFriend.click();
      const friendsPlaybackMetrics = {
        shown: Boolean(friendsPlaybackBar),
        stillPlaying: !firstTrack.audio.paused,
        aboveButton: Boolean(friendsBarBox && friendsBarBox.bottom <= friendButtonBox.top),
        buttonUnobstructed: friendHit === friendsPlayback.addFriend,
        hitDetails: { element: friendHit?.outerHTML?.slice(0, 300) ?? null, x: friendButtonBox.left, y: friendButtonBox.top, width: friendButtonBox.width, height: friendButtonBox.height, viewport: [innerWidth, innerHeight] },
        clicked: addFriendClicks === 1,
        matchingSurface: friendsPlaybackBar && getComputedStyle(friendsPlaybackBar).backgroundColor === getComputedStyle(friendsPlayback.content).backgroundColor,
      };
      friendsPlaybackBar?.querySelector(":scope > .ap-edge")?.click();
      const pagePlaybackClosed = Boolean(await waitFor(() => !document.querySelector(".ap-now") && !friendsPlayback.page.hasAttribute("data-ap-playback-page") && firstTrack.audio.paused, 3000, 50));
      history.replaceState(null, "", pageRouteBefore);
      friendsPlayback.page.replaceWith(barPage);
      appBody.style.cssText = playbackFixtureStyle;
      for (const [element, visibility] of existingScrims) element.style.visibility = visibility;
      await check("панель воспроизведения: отдельная строка на главной и во друзьях не перекрывает действия и совпадает с цветом контейнера",
        Object.values(homePlaybackMetrics).every(Boolean) && Object.values(friendsPlaybackMetrics).every(Boolean) && pagePlaybackClosed,
        { home: homePlaybackMetrics, friends: friendsPlaybackMetrics, closed: pagePlaybackClosed }, { measured: true });

      newMessagesPill.click();
      const newMessagesDismissed = Boolean(
        await waitFor(() => !newMessagesPill.isConnected && newMessagesDismissals === 1, 1000, 50),
      );
      await check(
        "плашка «Новые сообщения»: переход по ней закрывает плашку",
        newMessagesJumps === 1 && newMessagesDismissed,
        { jumps: newMessagesJumps, dismissals: newMessagesDismissals, removed: !newMessagesPill.isConnected },
        { measured: true },
      );

      // Крестик панели останавливает видео и закрывает PiP. Событие
      // leavepictureinpicture может прийти прямо из pause — не переходить
      // к сообщению, когда панель уже закрывается.
      const videoChannel = "01J2E2E0000000000000000000";
      const previousUrl = `${location.pathname}${location.search}${location.hash}`;
      history.pushState(null, "", `/channel/${videoChannel}`);
      const videoMessage = document.createElement("div");
      videoMessage.id = "01E2EVIDEOMESSAGE000000000";
      const videoHost = document.createElement("div");
      videoHost.style.display = "grid";
      const mockPlayingVideo = document.createElement("video");
      mockPlayingVideo.controls = true;
      let mockVideoPaused = true;
      Object.defineProperty(mockPlayingVideo, "paused", { configurable: true, get: () => mockVideoPaused });
      mockPlayingVideo.play = () => {
        mockVideoPaused = false;
        mockPlayingVideo.dispatchEvent(new Event("play"));
        return Promise.resolve();
      };
      let leaveBeforePause = false;
      mockPlayingVideo.pause = () => {
        if (leaveBeforePause) {
          leaveBeforePause = false;
          mockPlayingVideo.dispatchEvent(new Event("leavepictureinpicture"));
        }
        mockVideoPaused = true;
        mockPlayingVideo.dispatchEvent(new Event("pause"));
      };
      videoHost.append(mockPlayingVideo);
      videoMessage.append(videoHost);
      chatList.append(videoMessage);
      const enhancedVideo = Boolean(await waitFor(() => videoHost.querySelector(".ap-video"), 3000, 50));
      mockPlayingVideo.play();
      const videoStarted = !mockVideoPaused;
      videoMessage.remove();
      const videoDetached = Boolean(
        await waitFor(
          () => mockPlayingVideo.parentElement?.classList.contains("ap-keep") && nowBar(),
          3000,
          50,
        ),
      );
      const videoLink = nowBar()?.querySelector(".ap-now-title")?.getAttribute("href") ?? null;
      const expectedVideoLink = `/channel/${videoChannel}/${videoMessage.id}`;
      const messageNavigations = [];
      const nativeAnchorClick = HTMLAnchorElement.prototype.click;
      let videoClosed = false;
      try {
        HTMLAnchorElement.prototype.click = function () {
          if (this.hidden && this.getAttribute("href")?.includes(expectedVideoLink)) {
            messageNavigations.push(this.getAttribute("href"));
            return;
          }
          nativeAnchorClick.call(this);
        };
        leaveBeforePause = true;
        nowBar()?.querySelector(":scope > .ap-edge")?.click();
        videoClosed = Boolean(await waitFor(() => !nowBar() && mockVideoPaused, 3000, 50));
      } finally {
        HTMLAnchorElement.prototype.click = nativeAnchorClick;
        history.pushState(null, "", previousUrl);
      }
      await check(
        "панель воспроизведения: крестик во время видео закрывает PiP без перехода к сообщению",
        enhancedVideo &&
          videoStarted &&
          videoDetached &&
          videoLink === expectedVideoLink &&
          videoClosed &&
          messageNavigations.length === 0,
        { enhancedVideo, videoStarted, videoDetached, videoLink, videoClosed, messageNavigations },
        { measured: true },
      );
      newMessagesStyle.remove();
      appBody.remove();
      URL.revokeObjectURL(silence);

      // Настройки действуют сразу: выключаем избранное у активного,
      // уже улучшенного окна GIF. Сначала ждём перемонтирования TabGroup:
      // смена вкладки и событие настроек приходят асинхронно относительно
      // клика по контролу настроек.
      picker.gifTab.click();
      const enhancedBeforeSwitchOff = await waitFor(
        () => picker.panel.contains(picker.stack) && picker.input.dataset.arachnidGifs !== undefined,
        3000,
        50,
      );
      qolInput("favorite_gifs")?.click();
      const switchedOff = await waitFor(
        () =>
          enhancedBeforeSwitchOff &&
          !picker.grid.querySelector(".arachnid-gifs-category") &&
          !picker.container.querySelector(".arachnid-gifs-view") &&
          getComputedStyle(picker.stack).display !== "none" &&
          picker.input.dataset.arachnidGifs === undefined,
        3000,
        50,
      );
      await check(
        "выключенное избранное уходит из открытого окна GIF, «Открывать на избранном» недоступно",
        switchedOff && qolInput("gifs_open_favorites").disabled,
        {
          enhancedBeforeSwitchOff,
          switchedOff,
          disabled: qolInput("gifs_open_favorites")?.disabled,
          inputMarker: picker.input.getAttribute("data-arachnid-gifs"),
        },
      );
      qolInput("favorite_gifs")?.click();
      qolInput("gifs_open_favorites")?.click();
      const tileBack = await waitFor(() => nativeCategory.isConnected, 3000, 50);
      await check(
        "включённое избранное сохраняет штатную плитку и не переключает открытое окно",
        tileBack && !picker.container.querySelector(".arachnid-gifs-view:not([hidden])"),
      );
      const savedQol = await pluginInfo("builtin:qol");
      const opensFavorites = gifPicker();
      document.getElementById("floating").append(opensFavorites.base);
      const openedView = await waitFor(
        () => opensFavorites.container.querySelector(":scope > .arachnid-gifs-view:not([hidden])"),
        3000,
        50,
      );
      await check(
        "«Открывать окно GIF сразу на избранном»: новое окно — сразу избранное",
        openedView && getComputedStyle(opensFavorites.stack).display === "none" && savedQol?.values.gifs_open_favorites === "1",
        savedQol?.values,
      );
      opensFavorites.base.remove();

      // подсветка кнопок for-web — md-ripple (Lit): стили shadow root из
      // elementStyles класса, у ::before переход opacity 15 мс
      class E2eRipple extends HTMLElement {
        static elementStyles = (() => {
          const sheet = new CSSStyleSheet();
          sheet.replaceSync('.surface::before { content: ""; position: absolute; inset: 0; transition: opacity 15ms linear; }');
          return [sheet];
        })();
        constructor() {
          super();
          const root = this.attachShadow({ mode: "open" });
          root.adoptedStyleSheets = [...E2eRipple.elementStyles];
          const surface = document.createElement("div");
          surface.className = "surface";
          root.append(surface);
        }
      }
      customElements.define("md-ripple", E2eRipple);
      const earlyRipple = document.createElement("md-ripple");
      document.body.append(earlyRipple);
      const rippleTransition = (element) =>
        getComputedStyle(element.shadowRoot.querySelector(".surface"), "::before").transitionDuration;
      await waitFor(() => rippleTransition(earlyRipple) === "0s", 2000, 50);
      const lateRipple = document.createElement("md-ripple");
      document.body.append(lateRipple);
      await check(
        "подсветка при наведении (md-ripple) — без перехода, который оставлял её на части кнопки",
        rippleTransition(earlyRipple) === "0s" && rippleTransition(lateRipple) === "0s",
        { early: rippleTransition(earlyRipple), late: rippleTransition(lateRipple) },
      );

      // Меню браузера (WebView2: «Обновить», «Печать»…) там, где у for-web
      // нет своего: только в полях ввода и при выделенном тексте
      const plainText = document.createElement("div");
      plainText.textContent = "просто текст";
      const plainField = document.createElement("input");
      const editableText = document.createElement("div");
      editableText.contentEditable = "true";
      editableText.textContent = "редактируемый";
      const menuArea = document.createElement("div");
      menuArea.append(plainText, plainField, editableText);
      document.body.append(menuArea);
      getSelection().removeAllRanges();
      const browserMenu = { plain: rightClick(plainText), field: rightClick(plainField), editable: rightClick(editableText) };
      getSelection().selectAllChildren(plainText);
      browserMenu.selected = rightClick(plainText);
      getSelection().removeAllRanges();
      await check(
        "меню браузера скрыто везде, кроме полей ввода и выделенного текста",
        !browserMenu.plain && browserMenu.field && browserMenu.editable && browserMenu.selected,
        browserMenu,
      );

      // Профиль (ProfileJoined for-web): плитка «Joined» — полоса «Участник
      // с» во всю ширину в конце профиля, даты со значками Stoat и сервера;
      // одинокая квадратная плитка в ряду — во всю ширину
      const profileServer = document.createElement("div");
      profileServer.setAttribute("aria-label", "Тестовый сервер");
      profileServer.innerHTML = '<div><a href="/server/01E2E"><img src="/icons/e2e-wide" alt=""></a></div>';
      document.body.append(profileServer);
      const profileTile = (title) =>
        `<div style="aspect-ratio:1/1;overflow:hidden;display:flex;flex-direction:column"><span>${title}</span></div>`;
      const profilePortal = document.createElement("div");
      // шапка (ProfileBanner): псевдоним, строка «имя#тег — местоимения»;
      // стили строки — классами, как у for-web (Panda CSS), а не в атрибуте
      // style, который важнее любых правил
      const bannerStyle = document.createElement("style");
      bannerStyle.textContent =
        ".e2e-names { display: flex; gap: 8px; } .e2e-pronouns { min-width: 0; flex-grow: 1; text-align: right; }";
      document.head.append(bannerStyle);
      const profileBanner = (pronouns) => `<div style="grid-column:1/3;height:120px;display:flex;flex-direction:column;justify-content:end">
          <div style="display:flex;align-items:center;gap:16px"><div style="width:48px;height:48px"></div>
            <div style="flex-grow:1;display:flex;flex-direction:column;gap:4px;line-height:1rem">
              <span>Псевдоним</span>
              <div class="e2e-names">
                <div style="flex-shrink:0"><div><span>e2e<span>#1234</span></span></div></div>
                <div class="e2e-pronouns"><div style="overflow:hidden;white-space:nowrap"><span>${pronouns}</span></div></div>
              </div>
            </div>
          </div>
        </div>`;
      profilePortal.innerHTML = `<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;width:340px">
        ${profileBanner("он/его")}
        ${profileTile("Roles")}${profileTile("Badges")}${profileTile("Status")}
        <div style="aspect-ratio:1/1;overflow:hidden;display:flex;flex-direction:column"><span>Joined</span><span><div>Stoat</div></span><span>12 Mar 2023</span><span><div>Тестовый сервер</div></span><span>05 Jan 2024</span></div>
        <div style="grid-column:1/3;height:60px"></div>
      </div>`;
      // та же шапка без местоимений (карточка по щелчку на ник)
      const bareBanner = document.createElement("div");
      bareBanner.innerHTML = profileBanner("");
      document.getElementById("floating").append(profilePortal, bareBanner);
      const profileGrid = profilePortal.firstElementChild;
      const [bannerTile, , , statusTile, joinedTile, bioTile] = profileGrid.children;
      const joinedFormat = new Intl.DateTimeFormat(/^ru\b/i.test(navigator.language) ? "ru" : undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
      const joinedDates = () =>
        Array.from(joinedTile.querySelectorAll(".arachnid-joined-date"), (date) => ({
          // за значком (картинкой или буквой в кружке) — текст даты
          text: date.lastChild?.textContent ?? "",
          icon: date.querySelector("img")?.src ?? null,
        }));
      await waitFor(() => joinedTile.querySelector(".arachnid-joined"), 3000, 50);
      const joinedSeen = {
        dates: joinedDates(),
        width: Math.round(joinedTile.getBoundingClientRect().width),
        belowBio: joinedTile.getBoundingClientRect().top > bioTile.getBoundingClientRect().top,
        hidden: Array.from(joinedTile.querySelectorAll(":scope > span"), (span) => getComputedStyle(span).display),
        lone: statusTile.hasAttribute("data-arachnid-lone") && Math.round(statusTile.getBoundingClientRect().width) === 340,
      };
      await check(
        "профиль: «Joined» — полоса во всю ширину в конце, даты со значком сервера, одинокая плитка во всю ширину",
        joinedSeen.dates.length === 2 &&
          joinedSeen.dates[0].text === joinedFormat.format(new Date(2023, 2, 12)) &&
          joinedSeen.dates[1].text === joinedFormat.format(new Date(2024, 0, 5)) &&
          joinedSeen.dates[1].icon === new URL("/icons/e2e-wide", location.href).href &&
          joinedSeen.width === 340 &&
          joinedSeen.belowBio &&
          joinedSeen.hidden.every((display) => display === "none") &&
          joinedSeen.lone,
        joinedSeen,
      );
      // Solid обновляет текст скрытых узлов — полоса следует за ним
      joinedTile.children[2].textContent = "13 Mar 2023";
      const joinedUpdated = await waitFor(
        () => joinedDates()[0]?.text === joinedFormat.format(new Date(2023, 2, 13)),
        3000,
        50,
      );
      await check("профиль: полоса «Участник с» следует за датой for-web", joinedUpdated, joinedDates());

      const bannerNames = (banner) => banner.querySelector("span").nextElementSibling;
      const namesRow = bannerNames(bannerTile);
      const bareRow = bannerNames(bareBanner.firstElementChild);
      await waitFor(() => namesRow.hasAttribute("data-arachnid-profile-names"), 3000, 50);
      const rect = (element) => element.getBoundingClientRect();
      const [nameBox, pronounsBox] = namesRow.children;
      const nicknameBox = bannerTile.querySelector("span");
      const namesSeen = {
        marked: namesRow.hasAttribute("data-arachnid-profile-names") && bareRow.hasAttribute("data-arachnid-profile-names"),
        nameBelowNickname: rect(nameBox).top >= rect(nicknameBox).bottom,
        pronounsBelowName: rect(pronounsBox).top >= rect(nameBox).bottom,
        pronounsLeft: Math.round(rect(pronounsBox.querySelector("span")).left - rect(nameBox).left),
        bareHidden: getComputedStyle(bareRow.lastElementChild).display === "none",
      };
      await check(
        "профиль: псевдоним, имя#тег и местоимения — друг под другом, пустые местоимения не занимают строку",
        namesSeen.marked && namesSeen.nameBelowNickname && namesSeen.pronounsBelowName && namesSeen.pronounsLeft === 0 && namesSeen.bareHidden,
        namesSeen,
      );

      qolInput("interface")?.click();
      const interfaceOff = await waitFor(
        () =>
          !document.getElementById("arachnid-interface-style") &&
          rippleTransition(earlyRipple) === "0.015s" &&
          rightClick(plainText) &&
          !joinedTile.hasAttribute("data-arachnid-joined") &&
          !joinedTile.querySelector(".arachnid-joined") &&
          !statusTile.hasAttribute("data-arachnid-lone") &&
          !namesRow.hasAttribute("data-arachnid-profile-names") &&
          getComputedStyle(namesRow).flexDirection === "row",
        3000,
        50,
      );
      qolInput("interface")?.click();
      const interfaceOn = await waitFor(
        () =>
          document.getElementById("arachnid-interface-style") &&
          rippleTransition(earlyRipple) === "0s" &&
          !rightClick(plainText) &&
          joinedTile.querySelector(".arachnid-joined") &&
          statusTile.hasAttribute("data-arachnid-lone") &&
          namesRow.hasAttribute("data-arachnid-profile-names"),
        3000,
        50,
      );
      menuArea.remove();
      profilePortal.remove();
      bareBanner.remove();
      bannerStyle.remove();
      profileServer.remove();
      await check("«Исправление деталей интерфейса» выключается и включается сразу", interfaceOff && interfaceOn, {
        ripple: rippleTransition(earlyRipple),
      });
      earlyRipple.remove();
      lateRipple.remove();

      // «Улучшенное меню эмодзи» выключено — в меню сообщения нет пункта
      // «Скачать изображение»
      const chatToggle = chatEmojiMock();
      document.body.append(chatToggle.base);
      qolInput("emoji_picker")?.click();
      const downloadOff = await waitFor(async () => (await chatDownloadItem(chatToggle, chatToggle.image)) === null, 3000, 50);
      qolInput("emoji_picker")?.click();
      const downloadOn = await waitFor(async () => (await chatDownloadItem(chatToggle, chatToggle.image)) !== null, 3000, 50);
      chatToggle.base.remove();
      await check("«Улучшенное меню эмодзи»: пункт в меню сообщения выключается и включается сразу", downloadOff && downloadOn, {
        downloadOff,
        downloadOn,
      });
      qolDialog?.querySelector(".arachnid-dialog-actions > :last-child")?.click();
      await invoke("extensions_reset_plugin", { file: "builtin:qol" });

      // После сброса настроек встроенного плагина открываем каталог и
      // проверяем, что выбор в окне плагина-папки виден без повторного открытия.
      settingsPage.querySelector('a.button[data-arachnid-entry="plugins"]')?.click();
      const folderRow = await waitFor(
        () =>
          [...settingsPage.querySelectorAll("[data-arachnid-panel] .arachnid-item")].find(
            (item) => item.querySelector(".arachnid-item-title")?.textContent === "E2E Folder",
          ),
        3000,
        50,
      );
      const folderGear = folderRow && [...folderRow.querySelectorAll(".arachnid-icon-button")].find((button) => button.textContent === "settings");
      folderGear?.click();
      const folderDialog = await waitFor(() => document.querySelector(`[data-arachnid-plugin-settings="${FOLDER}"]`), 3000, 50);
      const russianUi = window.__arachnidI18n.pick(["ru"]) === "ru";
      const flagHint = folderDialog?.querySelector(".arachnid-setting-hint")?.textContent;
      await check(
        "раздел «Плагины»: значок плагина-папки и пояснение настройки на языке интерфейса",
        Boolean(folderRow?.querySelector("span.arachnid-plugin-icon")) &&
          flagHint === (russianUi ? "Пояснение флажка (перевод)." : "Пояснение флажка."),
        { icon: Boolean(folderRow?.querySelector(".arachnid-plugin-icon")), flagHint },
      );
      const modeSelect = folderDialog?.querySelector(".arachnid-select");
      const modeShown = () => modeSelect?.querySelector(".arachnid-select-value")?.textContent;
      const modeBefore = modeShown();
      modeSelect?.click();
      const modeOption = await waitFor(
        () => [...document.querySelectorAll(".arachnid-select-menu .arachnid-select-item")].find((item) => item.textContent === "Второй"),
        3000,
        50,
      );
      modeOption?.click();
      const modeAfter = modeShown();
      const modeSaved = await waitFor(async () => (await pluginInfo(FOLDER))?.values.mode === "two", 3000, 50);
      await check(
        "настройки плагина: выбранный вариант виден сразу и сохранён",
        modeBefore === "Первый" && modeAfter === "Второй" && modeSelect.isConnected && modeSaved,
        { row: Boolean(folderRow), dialog: Boolean(folderDialog), modeBefore, modeAfter, connected: modeSelect?.isConnected, modeSaved },
      );
      folderDialog?.querySelector(".arachnid-dialog-actions > :last-child")?.click();
      await invoke("extensions_reset_plugin", { file: FOLDER });

      const translatorUi = await translatorControlsProbe();
      const currentTranslatorUi = translatorUi.current;
      const legacyTranslatorUi = translatorUi.legacy;
      await check(
        "переводчик: кнопка и пункт меню работают с Material Symbols и старыми SVG",
        currentTranslatorUi.button &&
          currentTranslatorUi.toolbarPlaced &&
          currentTranslatorUi.toolbarIconName === "translate" &&
          currentTranslatorUi.translationWorked &&
          currentTranslatorUi.contextMenuPlaced &&
          currentTranslatorUi.contextActionWorked &&
          currentTranslatorUi.actionIconName === "translate" &&
          legacyTranslatorUi.button &&
          legacyTranslatorUi.toolbarPlaced &&
          legacyTranslatorUi.toolbarIconName?.startsWith("m12.87 15.07") &&
          legacyTranslatorUi.contextMenuPlaced &&
          legacyTranslatorUi.contextActionWorked &&
          legacyTranslatorUi.actionIconName?.startsWith("m12.87 15.07"),
        translatorUi,
      );

      // каталог плагинов: translator из папки plugins/ репозитория скачивается,
      // отмечается установленным и удаляется вместе с настройками
      const catalogState = {};
      try {
        const list = await invoke("extensions_catalog", { language: "ru", refresh: true });
        const remote = list.find((plugin) => plugin.id === "translator");
        catalogState.listed = Boolean(remote?.version) && !remote?.error;
        // сохранённый каталог: отдаётся без сети и свежий
        const saved = await invoke("extensions_catalog_saved", { language: "ru" });
        catalogState.saved = Boolean(saved?.fresh && saved.plugins.some((plugin) => plugin.id === "translator"));
        // ход скачивания приходит странице: от 0 до всего размера
        const progressSeen = [];
        const unsubscribe = window.__arachnidDesktop.subscribe((type, detail) => {
          if (type === "catalog-progress" && detail?.id === "translator") progressSeen.push(detail);
        });
        const after = await invoke("extensions_install_plugin", { id: "translator", language: "ru" });
        unsubscribe();
        const lastProgress = progressSeen.at(-1);
        catalogState.progress =
          progressSeen.length >= 2 && progressSeen[0].received === 0 && lastProgress.total > 0 && lastProgress.received === lastProgress.total;
        catalogState.progressEvents = progressSeen.length;
        const installed = after.find((plugin) => plugin.id === "translator");
        catalogState.installed = installed?.installed && installed?.installedVersion === remote?.version && !installed?.update;
        catalogState.disabled = (await pluginInfo("translator"))?.enabled === false;
        const again = await invoke("extensions_install_plugin", { id: "translator", language: "ru" });
        catalogState.reinstalled = again.find((plugin) => plugin.id === "translator")?.installed;

        // У установленного плагина повторная установка должна быть подписана,
        // а не оставаться одним значком скачивания.
        const pluginCatalogButton = await waitFor(
          () => settingsPage.querySelector("[data-arachnid-plugin-actions] > .arachnid-button"),
          3000,
          50,
        );
        pluginCatalogButton?.click();
        const installedTile = await waitFor(
          () =>
            [...document.querySelectorAll("[data-arachnid-catalog-plugin]")].find(
              (tile) => tile.dataset.arachnidCatalogPlugin === "translator" && tile.hasAttribute("data-installed"),
            ),
          5000,
          50,
        );
        const reinstallText = window.__arachnidI18n.text("settings").reinstall;
        const reinstallButton = [...(installedTile?.querySelectorAll(".arachnid-tile-actions > .arachnid-button") ?? [])].find(
          (button) => button.textContent.trim() === reinstallText,
        );
        const downloadIcon = [...(installedTile?.querySelectorAll(".arachnid-tile-actions .arachnid-icon-button") ?? [])].some(
          (button) => button.getAttribute("aria-label") === reinstallText,
        );
        catalogState.reinstallLabel = reinstallButton?.textContent.trim() ?? null;
        catalogState.reinstallNamed = Boolean(reinstallButton && !downloadIcon);
        await check(
          "каталог плагинов: у установленного плагина повторная установка подписана",
          catalogState.reinstallNamed,
          { installedTile: Boolean(installedTile), label: catalogState.reinstallLabel, downloadIcon },
        );
        document.querySelector("[data-arachnid-catalog] .arachnid-dialog-actions > :last-child")?.click();
        await waitFor(() => !document.querySelector("[data-arachnid-catalog]"), 3000, 50);
        settingsPage.remove();

        await invoke("extensions_remove_plugin", { file: "translator" });
        const removed = await invoke("extensions_catalog", { language: "ru", refresh: false });
        catalogState.removed = removed.find((plugin) => plugin.id === "translator")?.installed === false;
        catalogState.gone = !(await pluginInfo("translator"));
      } catch (error) {
        catalogState.error = error?.message ?? String(error);
      }
      await check(
        "каталог плагинов: translator скачивается, скачивается заново и удаляется",
        Boolean(catalogState.listed && catalogState.saved && catalogState.progress && catalogState.installed && catalogState.disabled && catalogState.reinstalled && catalogState.removed && catalogState.gone),
        catalogState,
      );

      picker.base.remove();

      // имя сессии: вход for-web (stoat-api: fetch, тело — строка JSON)
      const login = (body) =>
        fetch(`${origin}/api/auth/session/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }).then((response) => response.json());
      await login({ email: "e2e@example.com", password: "секрет", friendly_name: "Stoat for Web (edge-chromium on Windows 10)" });
      await login({ mfa_ticket: "ticket", mfa_response: { totp_code: "123456" }, friendly_name: "Stoat for Web (Unknown Device)" });
      await login({ email: "e2e@example.com", password: "секрет", friendly_name: "Мой ноутбук" });
      const logins = await (await fetch("/e2e/logins")).json();
      await check(
        "вход: сессия сразу называется «Arachnid Client», остальное в запросе то же",
        logins.length === 3 &&
          logins[0].friendly_name === "Arachnid Client" &&
          logins[0].email === "e2e@example.com" &&
          logins[0].password === "секрет" &&
          logins[1].friendly_name === "Arachnid Client" &&
          logins[1].mfa_response?.totp_code === "123456" &&
          logins[2].friendly_name === "Мой ноутбук",
        logins,
      );
      const mediaProfile = results.find(
        (result) => result.name === "профиль WebView2 при воспроизведении и показе медиаплашки: кадры, замены текста и placeBar",
      );
      if (mediaProfile) await log(`ИТОГ ПРОФИЛЯ МЕДИАПЛАШКИ: ${JSON.stringify(mediaProfile.details)}`);
      return finish();
    }
  } catch (error) {
    await log(`исключение: ${error?.stack || error}`);
    return finish(error);
  }
})();
