// Небольшой desktop-мост к штатной боковой панели поиска for-web.
// Веб-клиент сам открывает её по непустому SearchBox, а в desktop-раскладке
// этот SearchBox выглядит как кнопка-иконка. По клику открываем штатную панель,
// показываем в ней настоящее поле ввода и передаём текст штатному обработчику.
(() => {
  "use strict";

  const THEME = 'style[data-arachnid-style="theme:arachnid"]';
  const SEARCH = 'input[placeholder="Search messages..."]';
  const SEARCH_FIELD = "data-arachnid-channel-search-field";
  const SEARCH_INPUT = "data-arachnid-channel-search-input";
  const SEARCH_CLOSE = "data-arachnid-channel-search-close";
  const SEARCH_TITLE = "data-arachnid-search-title";
  const SEARCH_SORT_ROW = "data-arachnid-search-sort";
  const SEARCH_RESULTS = "data-arachnid-search-results";
  const SEARCH_SIDEBAR = "data-arachnid-search-sidebar";
  const MEMBER_SIDEBAR = "data-arachnid-member-sidebar";
  const MEMBER_HEADING = "data-arachnid-member-heading";
  const MEMBER_LIST = "data-arachnid-member-list";
  const HOME_LIST = "data-arachnid-home-list";
  const HOME_NAV = "data-arachnid-home-nav";
  const HOME_ACTIVE = "data-arachnid-home-active";
  const HOME_DM_HEADING = "data-arachnid-home-dm-heading";
  const HOME_DM_LIST = "data-arachnid-home-dm-list";
  const HOME_TOOLBAR = "data-arachnid-home-toolbar";
  const HOME_TABS = "data-arachnid-home-tabs";
  const HOME_BODY = "data-arachnid-home-body";
  const HOME_INITIALIZING = "data-arachnid-home-initializing";
  const HOME_VIEW = "data-arachnid-home-view";
  const HOME_RELAY = "data-arachnid-home-relay";
  const SERVER_SIDEBAR = "data-arachnid-server-sidebar";
  const SERVER_BANNER = "data-arachnid-server-banner";
  const SERVER_LIST = "data-arachnid-server-list";
  const CHANNEL_LIST = "data-arachnid-channel-list";
  const CHANNEL_GROUP = "data-arachnid-channel-group";
  const ACTIVE_CHANNEL = "data-arachnid-active-channel";
  const PENDING_CHANNEL = "data-arachnid-pending-channel";
  const SIDEBAR_TOGGLE = "data-arachnid-sidebar-toggle";
  const WINDOW_TITLEBAR = "data-arachnid-window-titlebar";
  const WINDOW_SERVER_TITLE = "data-arachnid-window-server-title";
  const WINDOW_SERVER_ICON = "data-arachnid-window-server-icon";
  const WINDOW_SERVER_NAME = "data-arachnid-window-server-name";
  const NEW_MESSAGES = "data-arachnid-new-messages";
  const NEW_MESSAGES_LEFT = "--arachnid-new-messages-left";
  const NEW_MESSAGES_RIGHT = "--arachnid-new-messages-right";
  const JUMP_TO_BOTTOM = "data-arachnid-jump-to-bottom";
  const JUMP_TO_BOTTOM_LEFT = "--arachnid-jump-to-bottom-left";
  const JUMP_TO_BOTTOM_WIDTH = "--arachnid-jump-to-bottom-width";
  // Непустой невидимый запрос нужен только чтобы перевести sidebarState
  // в штатное состояние `search`; видимое поле при этом остаётся пустым.
  const OPEN_QUERY = "\u200b";

  let enabled = false;
  let context = null;
  let sidebar = null;
  let field = null;
  let contentObserver = null;
  let sidebarObserver = null;
  let searchResultsObserver = null;
  let searchResultsHost = null;
  let searchResultsRoot = null;
  let searchResultsSortRow = null;
  let documentObserver = null;
  let navigationObserver = null;
  let navigationResizeObserver = null;
  let navigationRoot = null;
  let navigationPanel = null;
  let navigationFrame = 0;
  let restoreRouteEvents = null;
  let homeToolbar = null;
  let homeTabs = null;
  let homeBody = null;
  let homeMainBar = null;
  let homeResizeObserver = null;
  let homeSources = [];
  let homeSignatures = [];
  let pendingHomeNavigation = null;
  let deferredHomeClick = null;
  let pendingHomeTimer = 0;
  let homeRemovalTimer = 0;
  let homeBootstrap = null;
  let homeBootstrapAttempted = new WeakSet();
  let anchoredToggle = null;
  let originalToggleRect = null;
  let newMessagesResizeObserver = null;
  let newMessagesMain = null;
  let newMessagesParent = null;
  let newMessagesPill = null;
  let jumpToBottomResizeObserver = null;
  let jumpToBottomMain = null;
  let jumpToBottomParent = null;
  let jumpToBottomPill = null;
  let titlebarBase = null;
  let titlebarCard = null;
  let titlebarIcon = null;
  let titlebarName = null;
  let titlebarMainBar = null;
  let titlebarRoute = null;
  let titlebarCustomFrame = null;
  let titlebarDirty = true;
  let pendingWindowServerTitle = null;
  // Keep the clicked row selected until the SPA route catches up; neutralize
  // the old MenuButton variant until Solid updates its attention state.
  const makeChannelSelection = () => ({ link: null, className: "", pending: null, stale: new Map() });
  const serverChannelSelection = makeChannelSelection();
  const homeChannelSelection = makeChannelSelection();
  let pendingFocus = false;
  let allowEmptySearch = false;
  let openRequested = false;
  let inputTimer = 0;

  function channelContext(header) {
    if (!header) return null;
    const page = header.parentElement;
    const appBody = page?.parentElement;
    const content = header.nextElementSibling;
    if (!appBody?.classList.contains("app_body") || !content) return null;

    const main = [...content.children].find((child) => child.tagName === "MAIN");
    if (!main) return null;
    return { appBody, page, header, content, main };
  }

  function contextFromTarget(target) {
    const input = target.closest?.(SEARCH);
    if (input && !input.hasAttribute(SEARCH_INPUT)) {
      const ctx = channelContext(input.parentElement);
      if (ctx) return { ...ctx, input };
    }

    const button = target.closest?.("button");
    if (!button) return null;
    const ctx = channelContext(button.parentElement);
    if (!ctx) return null;
    return { ...ctx, button };
  }

  function headerSearchInput(ctx) {
    return ctx?.header.querySelector(SEARCH) ?? null;
  }

  function findSidebar(ctx) {
    // TextChannel can render a voice-call card before <main>; the member/search
    // sidebar is always the next direct sibling after the message column.
    return ctx.main.nextElementSibling;
  }

  function findSearchSortRow(root) {
    return [...root.querySelectorAll("div")].find((row) => {
      const children = [...row.children];
      return children.length === 3 && children.every((child) => child.tagName === "BUTTON");
    }) ?? null;
  }

  /** Put the live search-result nodes in their own scrollable region. */
  function ensureSearchResults(root, sortRow) {
    if (!root?.contains(sortRow) || !sortRow.parentElement) return null;
    const host = sortRow.parentElement;
    let results = [...host.children].find((item) => item.hasAttribute(SEARCH_RESULTS)) ?? null;
    if (!results) {
      results = document.createElement("div");
      results.setAttribute(SEARCH_RESULTS, "");
      results.setAttribute("role", "region");
      results.tabIndex = 0;
      sortRow.after(results);
    }

    const title = root.querySelector(`[${SEARCH_TITLE}]`)?.textContent.trim();
    if (title && results.getAttribute("aria-label") !== title) {
      results.setAttribute("aria-label", title);
    }

    // Solid can reconcile new siblings against the original host. Keep such
    // insertions in the result viewport as well, preserving their DOM order.
    const before = [];
    const after = [];
    let passedResults = false;
    for (let node = sortRow.nextSibling; node; node = node.nextSibling) {
      if (node === results) {
        passedResults = true;
        continue;
      }
      (passedResults ? after : before).push(node);
    }
    for (let index = before.length - 1; index >= 0; index--) results.prepend(before[index]);
    for (const node of after) results.append(node);
    return results;
  }

  function stopWatchingSearchResults(root = searchResultsRoot, restore = true) {
    searchResultsObserver?.disconnect();
    searchResultsObserver = null;
    searchResultsHost = null;
    searchResultsRoot = null;
    searchResultsSortRow = null;

    for (const results of root?.querySelectorAll(`[${SEARCH_RESULTS}]`) ?? []) {
      const parent = results.parentNode;
      if (restore && parent) {
        while (results.firstChild) parent.insertBefore(results.firstChild, results);
      }
      results.remove();
    }
  }

  function watchSearchResults(root, sortRow) {
    const host = sortRow?.parentElement;
    if (!host) {
      stopWatchingSearchResults(root);
      return;
    }
    if (host !== searchResultsHost) {
      searchResultsObserver?.disconnect();
      searchResultsHost = host;
      searchResultsObserver = new MutationObserver(() => {
        if (!searchResultsRoot?.isConnected || !searchResultsSortRow?.isConnected) {
          stopWatchingSearchResults();
          return;
        }
        ensureSearchResults(searchResultsRoot, searchResultsSortRow);
      });
      searchResultsObserver.observe(host, { childList: true });
    }
    searchResultsRoot = root;
    searchResultsSortRow = sortRow;
    ensureSearchResults(root, sortRow);
  }

  function isSearchSidebar(ctx, root) {
    if (!root) return false;
    if (findSearchSortRow(root)) return true;

    const input = headerSearchInput(ctx);
    return (
      root.style.width.trim() === "360px" &&
      openRequested &&
      (Boolean(input?.value) || allowEmptySearch)
    );
  }

  function setHeaderQuery(input, value) {
    if (!input?.isConnected) return;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    if (setter) setter.call(input, value);
    else input.value = value;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function stopWatchingSidebar() {
    sidebarObserver?.disconnect();
    sidebarObserver = null;
    stopWatchingSearchResults();
    sidebar = null;
  }

  function removeField() {
    if (inputTimer) clearTimeout(inputTimer);
    inputTimer = 0;
    field?.remove();
    field = null;
  }

  function makeField(ctx, root) {
    const wide = root.firstElementChild;
    if (!wide) return;

    const existing = wide.querySelector(`:scope > [${SEARCH_FIELD}]`);
    if (existing) {
      field = existing;
      const input = existing.querySelector(`[${SEARCH_INPUT}]`);
      const headerInput = headerSearchInput(ctx);
      if (input && headerInput && document.activeElement !== input) {
        input.value = headerInput.value === OPEN_QUERY ? "" : headerInput.value;
      }
      if (input && pendingFocus) {
        pendingFocus = false;
        input.focus({ preventScroll: true });
      }
      return;
    }

    const row = document.createElement("div");
    row.setAttribute(SEARCH_FIELD, "");
    const input = document.createElement("input");
    input.type = "text";
    input.placeholder = headerSearchInput(ctx)?.placeholder || "Search messages...";
    input.setAttribute("aria-label", input.placeholder);
    input.setAttribute(SEARCH_INPUT, "");
    const headerInput = headerSearchInput(ctx);
    input.value = headerInput?.value === OPEN_QUERY ? "" : (headerInput?.value ?? "");

    const close = document.createElement("button");
    close.type = "button";
    close.setAttribute(SEARCH_CLOSE, "");
    close.setAttribute("aria-label", "Close search");
    close.title = "Close search";
    const closeIcon = document.createElement("span");
    closeIcon.className = "material-symbols-outlined";
    closeIcon.textContent = "close";
    close.append(closeIcon);
    row.append(input, close);

    close.addEventListener("click", (event) => {
      event.preventDefault();
      if (inputTimer) clearTimeout(inputTimer);
      inputTimer = 0;
      openRequested = false;
      allowEmptySearch = false;
      pendingFocus = false;
      const current = headerSearchInput(ctx);
      if (current) setHeaderQuery(current, "");
    });

    input.addEventListener("input", () => {
      if (inputTimer) clearTimeout(inputTimer);
      inputTimer = window.setTimeout(() => {
        inputTimer = 0;
        const current = headerSearchInput(ctx);
        if (current) setHeaderQuery(current, input.value || OPEN_QUERY);
      }, 180);
    });
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      if (inputTimer) clearTimeout(inputTimer);
      inputTimer = 0;
      const current = headerSearchInput(ctx);
      if (current) setHeaderQuery(current, input.value || OPEN_QUERY);
    });

    wide.prepend(row);
    field = row;
    if (pendingFocus) {
      pendingFocus = false;
      input.focus({ preventScroll: true });
    }
  }

  function markPanel(root, search) {
    const sortRow = search ? findSearchSortRow(root) : null;
    const title = sortRow?.previousElementSibling ?? null;
    root.querySelectorAll(`[${SEARCH_SORT_ROW}]`).forEach((item) => {
      if (item !== sortRow) item.removeAttribute(SEARCH_SORT_ROW);
    });
    root.querySelectorAll(`[${SEARCH_TITLE}]`).forEach((item) => {
      if (item !== title) item.removeAttribute(SEARCH_TITLE);
    });
    root.querySelectorAll(`[${MEMBER_HEADING}], [${MEMBER_LIST}]`).forEach((item) => {
      item.removeAttribute(MEMBER_HEADING);
      item.removeAttribute(MEMBER_LIST);
    });

    if (search) {
      root.setAttribute(SEARCH_SIDEBAR, "");
      root.removeAttribute(MEMBER_SIDEBAR);
      sortRow?.setAttribute(SEARCH_SORT_ROW, "");
      title?.setAttribute(SEARCH_TITLE, "");
      if (sortRow) watchSearchResults(root, sortRow);
      else stopWatchingSearchResults(root);
      return;
    }

    stopWatchingSearchResults(root);
    root.removeAttribute(SEARCH_SIDEBAR);
    if (root.style.width.trim() === "360px") {
      root.removeAttribute(MEMBER_SIDEBAR);
      return;
    }

    root.setAttribute(MEMBER_SIDEBAR, "");
    const heading = root.firstElementChild?.firstElementChild;
    if (heading && getComputedStyle(heading).marginTop === "12px") {
      heading.setAttribute(MEMBER_HEADING, "");
      heading.nextElementSibling?.setAttribute(MEMBER_LIST, "");
    }
  }

  function normalizedRoute(pathname = window.location.pathname) {
    let path = pathname.replace(/\/+$/, "") || "/";
    if (path === "/app") return "/";
    if (path.startsWith("/app/")) path = path.slice(4) || "/";
    return path;
  }

  function findSidebarToggle(header) {
    return [...(header?.children ?? [])].find((child) =>
      child.firstElementChild?.localName === "svg" &&
      child.firstElementChild.nextElementSibling?.classList.contains("material-symbols-outlined"),
    ) ?? null;
  }

  function mark(element, attribute, active) {
    if (!element) return;
    if (active && !element.hasAttribute(attribute)) element.setAttribute(attribute, "");
    else if (!active && element.hasAttribute(attribute)) element.removeAttribute(attribute);
  }

  function serverIdFromPath(pathname = window.location.pathname) {
    return /^\/server\/([^/]+)/.exec(normalizedRoute(pathname))?.[1] ?? null;
  }

  function serverIdFromHref(href) {
    try {
      return serverIdFromPath(new URL(href, window.location.href).pathname);
    } catch {
      return null;
    }
  }

  function serverLinkForId(mainBar, serverId) {
    for (const link of mainBar?.querySelectorAll(`[${SERVER_LIST}] a[href*="/server/"]`) ?? []) {
      if (serverIdFromHref(link.getAttribute("href") ?? link.href) === serverId) return link;
    }
    return null;
  }

  function serverIconUrl(mainBar, serverId) {
    const rail = mainBar?.firstElementChild;
    for (const link of rail?.querySelectorAll('a[href*="/server/"]') ?? []) {
      if (serverIdFromHref(link.getAttribute("href") ?? link.href) !== serverId) continue;
      const image = link.querySelector("img");
      if (image) return image.currentSrc || image.src || image.getAttribute("src") || "";
    }
    return "";
  }

  function clearWindowServerTitle(removeBase = true) {
    titlebarCard?.remove();
    titlebarCard = null;
    titlebarIcon = null;
    titlebarName = null;
    if (removeBase) {
      titlebarBase?.removeAttribute(WINDOW_TITLEBAR);
      titlebarBase = null;
      titlebarMainBar = null;
      titlebarRoute = null;
      titlebarCustomFrame = null;
      titlebarDirty = true;
    }
  }

  function clearPendingWindowServerTitle() {
    pendingWindowServerTitle = null;
  }

  function renderWindowServerTitle(name, iconUrl) {
    if (!titlebarBase || !name) return;
    if (!titlebarCard) {
      titlebarCard = document.createElement("div");
      titlebarCard.setAttribute(WINDOW_SERVER_TITLE, "");
      titlebarIcon = document.createElement("img");
      titlebarIcon.setAttribute(WINDOW_SERVER_ICON, "");
      titlebarIcon.alt = "";
      titlebarIcon.draggable = false;
      titlebarName = document.createElement("span");
      titlebarName.setAttribute(WINDOW_SERVER_NAME, "");
      titlebarCard.append(titlebarIcon, titlebarName);
    }
    if (titlebarCard.parentElement !== titlebarBase) titlebarBase.append(titlebarCard);

    titlebarName.textContent = name;
    if (iconUrl) {
      if (titlebarIcon.getAttribute("src") !== iconUrl) titlebarIcon.src = iconUrl;
      titlebarIcon.hidden = false;
    } else {
      titlebarIcon.removeAttribute("src");
      titlebarIcon.hidden = true;
    }
  }

  function serverNameFromContent(link) {
    if (!link) return "";
    const content = link.cloneNode(true);
    for (const image of content.querySelectorAll("img")) {
      const alt = image.getAttribute("alt")?.trim() ?? "";
      if (alt) image.replaceWith(document.createTextNode(alt));
      else image.remove();
    }
    content.querySelectorAll(".material-symbols-outlined").forEach((icon) => icon.remove());
    return content.textContent.replace(/\s+/g, " ").trim();
  }

  function serverNameFromLink(link) {
    if (!link) return "";
    const accessibleName = link.closest("[aria-label]")?.getAttribute("aria-label")?.trim();
    return accessibleName || serverNameFromContent(link);
  }

  function setPendingWindowServerTitle(serverId, name, iconUrl) {
    const fromServerId = serverIdFromPath();
    clearPendingWindowServerTitle();
    if (serverId === fromServerId) {
      titlebarDirty = true;
      syncWindowServerTitle(navigationRoot);
      return;
    }

    pendingWindowServerTitle = { serverId, name, iconUrl, fromServerId };
    titlebarDirty = true;
    syncWindowServerTitle(navigationRoot);
  }

  function syncWindowServerTitle(mainBar) {
    const customFrame = window.desktopConfig?.get?.()?.customFrame === true;
    const route = normalizedRoute();
    if (!customFrame) {
      clearPendingWindowServerTitle();
      if (titlebarBase || titlebarCard) clearWindowServerTitle();
      titlebarMainBar = mainBar;
      titlebarRoute = route;
      titlebarCustomFrame = customFrame;
      titlebarDirty = false;
      return;
    }

    const appRoot = document.querySelector(".app_root");
    // Interface.tsx renders AppRoot > Titlebar's Motion wrapper > Base.
    const base = appRoot?.firstElementChild?.firstElementChild ?? null;
    if (!base) {
      if (titlebarBase || titlebarCard) clearWindowServerTitle();
      titlebarMainBar = mainBar;
      titlebarRoute = route;
      titlebarCustomFrame = customFrame;
      titlebarDirty = false;
      return;
    }
    if (base !== titlebarBase) {
      clearWindowServerTitle();
      titlebarBase = base;
      titlebarBase.setAttribute(WINDOW_TITLEBAR, "");
      titlebarDirty = true;
    }
    if (
      !titlebarDirty &&
      titlebarMainBar === mainBar &&
      titlebarRoute === route &&
      titlebarCustomFrame === customFrame &&
      (!titlebarCard || titlebarCard.parentElement === titlebarBase)
    ) {
      return;
    }
    titlebarMainBar = mainBar;
    titlebarRoute = route;
    titlebarCustomFrame = customFrame;
    titlebarDirty = false;

    const routeServerId = serverIdFromPath();
    const routeServerLink = routeServerId ? serverLinkForId(mainBar, routeServerId) : null;
    const routeServerName = routeServerLink ? serverNameFromLink(routeServerLink) : "";
    const panel = mainBar?.querySelector(".channel_bar.server");
    const nameSource = panel?.firstElementChild?.querySelector("a");
    const name = serverNameFromContent(nameSource);
    const channelLink = panel?.querySelector('a[href*="/channel/"]');
    const panelServerId = channelLink
      ? serverIdFromHref(channelLink.getAttribute("href") ?? channelLink.href)
      : null;

    let pending = pendingWindowServerTitle;
    if (pending) {
      const routeReachedServer = routeServerId === pending.serverId;
      if (routeReachedServer) {
        const resolvedName = routeServerName || (panelServerId === routeServerId ? name : "");
        if (resolvedName) {
          clearPendingWindowServerTitle();
          renderWindowServerTitle(resolvedName, serverIconUrl(mainBar, routeServerId));
          return;
        }
      } else if (routeServerId !== pending.fromServerId) {
        clearPendingWindowServerTitle();
        pending = null;
      }
    }

    if (pending) {
      renderWindowServerTitle(
        pending.name,
        pending.iconUrl || serverIconUrl(mainBar, pending.serverId),
      );
      return;
    }

    if (routeServerName) {
      renderWindowServerTitle(routeServerName, serverIconUrl(mainBar, routeServerId));
      return;
    }

    if (!routeServerId || !name || (panelServerId && panelServerId !== routeServerId)) {
      clearWindowServerTitle(false);
      return;
    }
    renderWindowServerTitle(name, serverIconUrl(mainBar, routeServerId));
  }

  function findNewMessagesPill(main) {
    if (!main) return null;
    for (const ripple of main.querySelectorAll("md-ripple")) {
      const pill = ripple.parentElement;
      if (pill?.firstElementChild !== ripple) continue;
      const close = pill.lastElementChild?.querySelector(".material-symbols-outlined");
      if (close?.textContent.trim() === "close") return pill;
    }
    return null;
  }

  function clearNewMessagesWidth() {
    newMessagesResizeObserver?.disconnect();
    newMessagesResizeObserver = null;
    if (newMessagesPill) {
      newMessagesPill.removeAttribute(NEW_MESSAGES);
      newMessagesPill.style.removeProperty(NEW_MESSAGES_LEFT);
      newMessagesPill.style.removeProperty(NEW_MESSAGES_RIGHT);
    }
    newMessagesMain = null;
    newMessagesParent = null;
    newMessagesPill = null;
  }

  function syncNewMessagesWidth(main) {
    if (!main?.isConnected) {
      clearNewMessagesWidth();
      return;
    }
    const pill =
      newMessagesMain === main && newMessagesPill?.isConnected && main.contains(newMessagesPill)
        ? newMessagesPill
        : findNewMessagesPill(main);
    const parent = pill?.offsetParent ?? pill?.parentElement ?? null;
    if (!pill || !parent) {
      clearNewMessagesWidth();
      return;
    }

    if (main !== newMessagesMain || parent !== newMessagesParent || pill !== newMessagesPill) {
      clearNewMessagesWidth();
      newMessagesMain = main;
      newMessagesParent = parent;
      newMessagesPill = pill;
      newMessagesPill.setAttribute(NEW_MESSAGES, "");
      if (typeof ResizeObserver !== "undefined") {
        newMessagesResizeObserver = new ResizeObserver(() => {
          if (newMessagesMain) syncNewMessagesWidth(newMessagesMain);
        });
        newMessagesResizeObserver.observe(main);
        newMessagesResizeObserver.observe(parent);
      }
    }

    const chat = main.getBoundingClientRect();
    const containingBlock = parent.getBoundingClientRect();
    if (!chat.width || !containingBlock.width) return;
    const left = Math.round((chat.left - containingBlock.left) * 100) / 100;
    const right = Math.round((containingBlock.right - chat.right) * 100) / 100;
    pill.style.setProperty(NEW_MESSAGES_LEFT, `${left}px`);
    pill.style.setProperty(NEW_MESSAGES_RIGHT, `${right}px`);
  }

  function findJumpToBottomPill(main) {
    if (!main) return null;
    let composer = main.lastElementChild;
    while (composer && !composer.querySelector(".cm-editor")) {
      composer = composer.previousElementSibling;
    }
    const anchor = composer?.previousElementSibling;
    const ripple = anchor?.querySelector("md-ripple");
    const pill = ripple?.parentElement;
    if (
      pill?.firstElementChild !== ripple ||
      pill.parentElement?.parentElement !== anchor
    ) {
      return null;
    }
    const symbols = pill.querySelectorAll(".material-symbols-outlined");
    const action = symbols[symbols.length - 1];
    return action?.textContent.trim() === "arrow_forward" ? pill : null;
  }

  function clearJumpToBottomWidth() {
    jumpToBottomResizeObserver?.disconnect();
    jumpToBottomResizeObserver = null;
    if (jumpToBottomPill) {
      jumpToBottomPill.removeAttribute(JUMP_TO_BOTTOM);
      jumpToBottomPill.style.removeProperty(JUMP_TO_BOTTOM_LEFT);
      jumpToBottomPill.style.removeProperty(JUMP_TO_BOTTOM_WIDTH);
    }
    jumpToBottomMain = null;
    jumpToBottomParent = null;
    jumpToBottomPill = null;
  }

  function syncJumpToBottomWidth(main) {
    if (!main?.isConnected) {
      clearJumpToBottomWidth();
      return;
    }
    const pill =
      jumpToBottomMain === main && jumpToBottomPill?.isConnected && main.contains(jumpToBottomPill)
        ? jumpToBottomPill
        : findJumpToBottomPill(main);
    const parent = pill?.offsetParent ?? pill?.parentElement ?? null;
    if (!pill || !parent) {
      clearJumpToBottomWidth();
      return;
    }

    if (main !== jumpToBottomMain || parent !== jumpToBottomParent || pill !== jumpToBottomPill) {
      clearJumpToBottomWidth();
      jumpToBottomMain = main;
      jumpToBottomParent = parent;
      jumpToBottomPill = pill;
      jumpToBottomPill.setAttribute(JUMP_TO_BOTTOM, "");
      if (typeof ResizeObserver !== "undefined") {
        jumpToBottomResizeObserver = new ResizeObserver(() => {
          if (jumpToBottomMain) syncJumpToBottomWidth(jumpToBottomMain);
        });
        jumpToBottomResizeObserver.observe(main);
        jumpToBottomResizeObserver.observe(parent);
      }
    }

    const chat = main.getBoundingClientRect();
    const containingBlock = parent.getBoundingClientRect();
    if (!chat.width || !containingBlock.width) return;
    const left = Math.round((chat.left - containingBlock.left) * 100) / 100;
    const width = Math.round(chat.width * 100) / 100;
    pill.style.setProperty(JUMP_TO_BOTTOM_LEFT, `${left}px`);
    pill.style.setProperty(JUMP_TO_BOTTOM_WIDTH, `${width}px`);
  }

  function channelPath(link) {
    try {
      return normalizedRoute(new URL(link.href, window.location.href).pathname);
    } catch {
      return "";
    }
  }

  function clearPendingChannelLinks(state) {
    for (const link of state.stale.keys()) {
      link.removeAttribute(PENDING_CHANNEL);
    }
    state.stale.clear();
  }

  function clearPendingChannelTransition(state) {
    state.pending = null;
  }

  function syncActiveChannel(panel, selectedLink = null, state = serverChannelSelection) {
    const links = [...panel.querySelectorAll('a[href*="/channel/"]')];
    const currentPath = normalizedRoute();

    for (const [link, previousClass] of state.stale) {
      if (!link.isConnected || link.className !== previousClass) {
        state.stale.delete(link);
        link.removeAttribute(PENDING_CHANNEL);
      }
    }

    const previousActiveLink = links.find((link) => link.hasAttribute(ACTIVE_CHANNEL));
    const previousClassIsCurrent =
      previousActiveLink === state.link &&
      previousActiveLink?.className === state.className;
    if (selectedLink && links.includes(selectedLink)) {
      const previousLink =
        previousActiveLink ?? links.find((link) => channelPath(link) === currentPath);
      const selectedPath = channelPath(selectedLink);

      if (previousLink && previousLink !== selectedLink && selectedPath !== currentPath) {
        state.stale.set(previousLink, previousLink.className);
        mark(previousLink, PENDING_CHANNEL, true);
      }
      if (state.stale.delete(selectedLink)) {
        mark(selectedLink, PENDING_CHANNEL, false);
      }
      for (const link of links) mark(link, ACTIVE_CHANNEL, link === selectedLink);
      state.link = selectedLink;
      state.className = selectedLink.className;

      clearPendingChannelTransition(state);
      if (selectedPath && selectedPath !== currentPath) {
        state.pending = { fromPath: currentPath, toPath: selectedPath };
      }
      return;
    }

    const optimisticPath =
      state.pending && currentPath === state.pending.fromPath
        ? state.pending.toPath
        : null;
    if (!optimisticPath) {
      clearPendingChannelTransition(state);
      if (
        previousActiveLink &&
        previousClassIsCurrent &&
        channelPath(previousActiveLink) !== currentPath
      ) {
        state.stale.set(previousActiveLink, previousActiveLink.className);
        mark(previousActiveLink, PENDING_CHANNEL, true);
      }
    }

    const activePath = optimisticPath ?? currentPath;
    for (const link of links) {
      const active = channelPath(link) === activePath;
      if (active && state.stale.delete(link)) {
        mark(link, PENDING_CHANNEL, false);
      }
      mark(link, ACTIVE_CHANNEL, active);
    }
    state.link = links.find((link) => link.hasAttribute(ACTIVE_CHANNEL)) ?? null;
    state.className = state.link?.className ?? "";
  }

  function findChannelGroups(channelList) {
    // The default CategorySection is a direct child of the scroller; the
    // reorder zone contains the remaining sections. Each section owns a
    // channel-level drop zone, unlike the channel rows themselves.
    const scroller = channelList?.lastElementChild;
    if (!scroller) return new Set();

    const groups = new Set();
    const hasChannelZone = (element) =>
      [...element.children].some((child) => child.hasAttribute("data-drop-zone"));

    for (const child of scroller.children) {
      if (child.hasAttribute("data-drop-zone")) {
        for (const group of child.children) {
          if (hasChannelZone(group)) groups.add(group);
        }
      } else if (hasChannelZone(child)) {
        groups.add(child);
      }
    }

    return groups;
  }

  function updateSidebarTogglePosition(mainBar, panel) {
    if (!mainBar) return;

    const mainRect = mainBar.getBoundingClientRect();
    const railRect = mainBar.firstElementChild?.getBoundingClientRect();
    const panelRect = panel?.getBoundingClientRect();
    const panelVisible = panelRect && panelRect.width > 0 && panelRect.height > 0;
    const x = panelVisible ? panelRect.right : (railRect?.right ?? mainRect.left + 56);
    const y = panelVisible
      ? panelRect.top + panelRect.height / 2
      : mainRect.top + mainRect.height / 2;

    document.documentElement.style.setProperty("--arachnid-sidebar-toggle-x", `${x}px`);
    document.documentElement.style.setProperty("--arachnid-sidebar-toggle-y", `${y}px`);
  }

  // Floating UI anchors its tooltip to HeaderIcon, while the themed chevron
  // is positioned independently. Expose the chevron's real rect to the
  // native tooltip, without changing global DOM APIs or matching translations.
  function anchorSidebarToggle(toggle) {
    if (toggle === anchoredToggle) return;
    if (anchoredToggle) {
      if (originalToggleRect) Object.defineProperty(anchoredToggle, "getBoundingClientRect", originalToggleRect);
      else delete anchoredToggle.getBoundingClientRect;
    }
    anchoredToggle = toggle;
    originalToggleRect = toggle ? Object.getOwnPropertyDescriptor(toggle, "getBoundingClientRect") : null;
    if (toggle) {
      const nativeRect = toggle.getBoundingClientRect;
      Object.defineProperty(toggle, "getBoundingClientRect", {
        configurable: true,
        value() {
          const glyph = this.firstElementChild;
          return glyph?.localName === "svg" ? glyph.getBoundingClientRect() : nativeRect.call(this);
        },
      });
    }
  }

  function syncNavigationAfterWindowChange() {
    titlebarDirty = true;
    syncNavigation();
  }

  function clearHomeToolbar() {
    clearTimeout(homeRemovalTimer);
    clearTimeout(pendingHomeTimer);
    homeRemovalTimer = 0;
    pendingHomeTimer = 0;
    pendingHomeNavigation = null;
    deferredHomeClick = null;
    homeResizeObserver?.disconnect();
    homeResizeObserver = null;
    homeBody?.removeAttribute(HOME_BODY);
    homeBody?.removeAttribute(HOME_VIEW);
    if (!homeBootstrap || homeBootstrap.bar !== homeMainBar) homeMainBar?.removeAttribute(HOME_RELAY);
    homeMainBar = null;
    homeBody = null;
    homeToolbar?.remove();
    homeToolbar = null;
    homeTabs = null;
    homeSources = [];
    homeSignatures = [];
  }

  function positionHomeToolbar(event) {
    if (!homeToolbar || !homeBody?.isConnected) return;
    if (event instanceof Event && event.target instanceof Element && !event.target.contains(homeBody)) return;
    const style = getComputedStyle(homeBody);
    const rect = homeBody.getBoundingClientRect();
    const parsedGap = Number.parseFloat(style.getPropertyValue("--arachnid-container-gap"));
    const gap = Number.isFinite(parsedGap) ? parsedGap : 8;
    const set = (property, value) => {
      if (homeToolbar.style.getPropertyValue(property) !== value) {
        homeToolbar.style.setProperty(property, value);
      }
    };
    const width = Math.max(0, rect.width - 2 * gap);
    set("left", `${rect.left + gap}px`);
    set("top", `${rect.top + gap}px`);
    set("width", `${width}px`);
    for (const property of [
      "--arachnid-container-outline", "--arachnid-container-radius",
      "--md-sys-color-outline-variant", "--md-sys-color-on-surface",
      "--md-sys-color-on-surface-variant", "--md-sys-color-surface",
      "--md-sys-color-primary", "--md-sys-color-on-primary",
      "--md-sys-color-surface-container-lowest", "--md-sys-color-surface-container-high",
    ]) {
      const value = style.getPropertyValue(property).trim();
      set(property, value);
    }
    homeToolbar.hidden = rect.width <= 0 || rect.height <= 0;

  }

  function findHomeHeaderToggle(body) {
    if (!body?.classList.contains("app_body")) return null;
    for (const page of body.children) {
      for (const header of page.children) {
        const toggle = findSidebarToggle(header);
        if (toggle) return toggle;
      }
    }
    return null;
  }

  function navigationRoute(mainBar) {
    const path = normalizedRoute();
    if (!/^\/server(?:\/|$)/.test(path) || mainBar?.querySelector(".channel_bar.server")) return path;
    // Solid Router can render the destination before committing the browser
    // history entry. A Home header is an authoritative indication that its
    // page is already on screen even while pathname still names the server.
    const body = mainBar?.nextElementSibling;
    const toggle = findHomeHeaderToggle(body);
    return toggle?.querySelector(".material-symbols-outlined")?.textContent.trim() === "home"
      ? "/"
      : path;
  }

  function sidebarIsClosed(toggle) {
    // HeaderIcon renders Boxicons' right chevron only when the native primary
    // sidebar is closed. Do not toggle during a merely delayed sidebar mount.
    const path = toggle?.firstElementChild?.querySelector("path")?.getAttribute("d") ?? "";
    return /^M10\.707[\s,]+17\.707[\s,]+16\.414[\s,]+12(?:\s|l|L)/.test(path.trim());
  }

  function finishHomeBootstrap() {
    const bootstrap = homeBootstrap;
    if (!bootstrap) return;
    homeBootstrap = null;
    clearTimeout(bootstrap.timer);
    // Only undo the temporary native toggle on the same home layout.
    if (bootstrap.bar.isConnected && bootstrap.body.isConnected &&
        bootstrap.bar.nextElementSibling === bootstrap.body &&
        bootstrap.bar.querySelector(".channel_bar.home") &&
        !/^\/server(?:\/|$)/.test(navigationRoute(bootstrap.bar))) {
      findHomeHeaderToggle(bootstrap.body)?.click();
    }
    bootstrap.bar.removeAttribute(HOME_RELAY);
    bootstrap.body.removeAttribute(HOME_INITIALIZING);
    if (homeToolbar?.isConnected && homeBody === bootstrap.body) {
      homeBootstrapAttempted.delete(bootstrap.body);
    } else if (homeBody === bootstrap.body) {
      clearHomeToolbar();
      if (anchoredToggle && bootstrap.body.contains(anchoredToggle)) {
        mark(anchoredToggle, SIDEBAR_TOGGLE, false);
        anchorSidebarToggle(null);
      }
    }
  }

  function syncHomeNavigation(mainBar) {
    const panel = mainBar?.querySelector(".channel_bar.home");
    const list = panel?.firstElementChild?.firstElementChild;
    const children = [...(list?.children ?? [])];
    const [heading, home, spacer1, friends, spacer2, notes, dmHeading, dmList] = children;
    // Only decorate the known for-web structure. Keep the original nodes,
    // handlers, scroll target and virtualized conversation list untouched.
    const valid = home?.matches('a[href="/app"]') &&
      friends?.matches('a[href="/friends"]') &&
      spacer1?.tagName === "DIV" && spacer2?.tagName === "DIV" &&
      notes?.matches("a, div") && heading && dmHeading;
    const body = mainBar?.nextElementSibling;
    const path = navigationRoute(mainBar);
    const homeRoute = path === "/" || path === "/friends" || /^\/channel\/[^/]+(?:\/|$)/.test(path);
    if (homeBootstrap && (homeBootstrap.bar !== mainBar || homeBootstrap.body !== body || !homeRoute)) {
      finishHomeBootstrap();
    }
    if (!panel && !homeToolbar && !homeBootstrap && homeRoute &&
        body?.classList.contains("app_body") && mainBar &&
        window.matchMedia("(min-width: 601px)").matches && !homeBootstrapAttempted.has(body)) {
      const toggle = findHomeHeaderToggle(body);
      if (toggle && sidebarIsClosed(toggle)) {
        // If Stoat entered Home with its sidebar already closed, materialize
        // its native controls off-layout once, then restore the closed state.
        homeBootstrapAttempted.add(body);
        mainBar.setAttribute(HOME_RELAY, "");
        homeBootstrap = { bar: mainBar, body, timer: 0 };
        homeBody = body;
        homeMainBar = mainBar;
        body.setAttribute(HOME_BODY, "");
        body.setAttribute(HOME_INITIALIZING, "");
        const glyph = toggle.querySelector(".material-symbols-outlined")?.textContent.trim();
        if (glyph === "note_stack") body.setAttribute(HOME_VIEW, "notes");
        else if (path === "/" || path === "/friends") body.setAttribute(HOME_VIEW, path === "/" ? "home" : "friends");
        mark(toggle, SIDEBAR_TOGGLE, true);
        anchorSidebarToggle(toggle);
        updateSidebarTogglePosition(mainBar, null);
        homeBootstrap.timer = window.setTimeout(finishHomeBootstrap, 1500);
        toggle.click();
        return;
      }
    }
    if (homeBootstrap && !valid && homeBootstrap.bar === mainBar) return;
    const nativeSidebarHidden = !panel && homeToolbar?.isConnected && homeBody === body &&
      homeMainBar === mainBar && !/^\/server(?:\/|$)/.test(path);
    const canShow = (valid || nativeSidebarHidden) && body?.classList.contains("app_body");
    const nav = canShow ? (valid ? [home, friends, notes] : homeSources) : [];
    if (!canShow && homeToolbar?.isConnected && homeBody === body &&
        homeMainBar === mainBar && !/^\/server(?:\/|$)/.test(path)) {
      // Sidebar reconciliation can briefly remove its controls during a route
      // change. Keep the same toolbar (and its animation) until it settles.
      if (!homeRemovalTimer) homeRemovalTimer = window.setTimeout(() => {
        homeRemovalTimer = 0;
        clearHomeToolbar();
      }, 1000);
      return;
    }
    clearTimeout(homeRemovalTimer);
    homeRemovalTimer = 0;
    if (pendingHomeNavigation && path !== pendingHomeNavigation.fromPath) {
      clearTimeout(pendingHomeTimer);
      pendingHomeTimer = 0;
      pendingHomeNavigation = null;
    }
    const active = pendingHomeNavigation
      ? nav[pendingHomeNavigation.index]
      : nav.find((item) => item.tagName === "A" && channelPath(item) === path);
    if (!canShow) {
      clearHomeToolbar();
    } else {
      if (!homeToolbar?.isConnected || homeBody !== body) {
        clearHomeToolbar();
        homeBody = body;
        homeMainBar = mainBar;
        homeBody.setAttribute(HOME_BODY, "");
        homeToolbar = document.createElement("nav");
        homeToolbar.setAttribute(HOME_TOOLBAR, "");
        homeToolbar.setAttribute("aria-label", "Home navigation");
        homeTabs = document.createElement("div");
        homeTabs.setAttribute(HOME_TABS, "");
        homeToolbar.append(homeTabs);
        for (let index = 0; index < 3; index++) {
          const button = document.createElement("button");
          button.type = "button";
          button.addEventListener("click", () => {
            const source = homeSources[index];
            const fromPath = normalizedRoute();
            const destination = source?.tagName === "A" ? channelPath(source) : "";
            clearTimeout(pendingHomeTimer);
            pendingHomeNavigation = destination !== fromPath ? { index, fromPath, toPath: destination } : null;
            if (pendingHomeNavigation) {
              pendingHomeTimer = window.setTimeout(() => {
                pendingHomeNavigation = null;
                deferredHomeClick = null;
                pendingHomeTimer = 0;
                syncNavigation();
              }, 2000);
            }
            homeToolbar?.setAttribute("data-position", String(index));
            homeToolbar?.setAttribute("data-active", "");
            homeBody?.setAttribute(HOME_VIEW, ["home", "friends", "notes"][index]);
            if (source?.isConnected) {
              deferredHomeClick = null;
              source.click();
            } else {
              // Stoat unmounts the sidebar when hidden. Briefly restore it
              // off-layout so its real navigation action can run, then let
              // the native toggle hide it again.
              deferredHomeClick = index;
              homeMainBar?.setAttribute(HOME_RELAY, "");
              const toggle = document.querySelector(`[${SIDEBAR_TOGGLE}]`);
              if (toggle) toggle.click();
              else {
                deferredHomeClick = null;
                homeMainBar?.removeAttribute(HOME_RELAY);
              }
            }
          });
          homeTabs.append(button);
        }
        // Keep this outside Solid's app root: inserting a foreign sibling into
        // its dynamic content range breaks page reconciliation on navigation.
        document.body.append(homeToolbar);
        if (typeof ResizeObserver !== "undefined") {
          homeResizeObserver = new ResizeObserver(positionHomeToolbar);
          homeResizeObserver.observe(homeBody);
        }
      }
      positionHomeToolbar();
      homeSources = nav;
      if (valid && deferredHomeClick !== null) {
        const source = homeSources[deferredHomeClick];
        deferredHomeClick = null;
        source?.click();
        window.setTimeout(() => {
          if (!enabled || !homeMainBar?.hasAttribute(HOME_RELAY)) return;
          const toggle = document.querySelector(`[${SIDEBAR_TOGGLE}]`);
          if (homeMainBar.querySelector(".channel_bar.home") && toggle) toggle.click();
          homeMainBar?.removeAttribute(HOME_RELAY);
        }, 120);
      }
      for (let index = 0; index < nav.length; index++) {
        const source = nav[index];
        const button = homeTabs.children[index];
        // Clone visual content only. The original control owns every action,
        // including saved-notes creation and Solid's client-side navigation.
        const signature = source.innerHTML;
        if (homeSignatures[index] !== signature) {
          const content = [...source.childNodes]
            .filter((child) => child.nodeType !== Node.COMMENT_NODE && child.localName !== "md-ripple")
            .map((child) => child.cloneNode(true));
          for (const item of content) {
            if (item.nodeType !== Node.ELEMENT_NODE) continue;
            item.removeAttribute("id");
            item.querySelectorAll("[id]").forEach((node) => node.removeAttribute("id"));
          }
          button.replaceChildren(...content);
          homeSignatures[index] = signature;
        }
        if (source === active) button.setAttribute("aria-current", "page");
        else button.removeAttribute("aria-current");
      }
      const selected = nav.indexOf(active);
      if (selected < 0) {
        homeToolbar.removeAttribute("data-active");
        homeBody.removeAttribute(HOME_VIEW);
      } else {
        homeToolbar.setAttribute("data-active", "");
        if (homeToolbar.getAttribute("data-position") !== String(selected)) {
          homeToolbar.setAttribute("data-position", String(selected));
        }
        homeBody.setAttribute(HOME_VIEW, ["home", "friends", "notes"][selected]);
      }
    }
    if (valid && dmList) syncActiveChannel(dmList, null, homeChannelSelection);
    const marked = [
      [HOME_LIST, canShow ? [list] : []],
      [HOME_NAV, nav],
      [HOME_ACTIVE, active ? [active] : []],
      [HOME_DM_HEADING, valid ? [dmHeading] : []],
      [HOME_DM_LIST, valid && dmList ? [dmList] : []],
    ];
    for (const [attribute, items] of marked) {
      for (const old of document.querySelectorAll(`[${attribute}]`)) {
        if (!items.includes(old)) mark(old, attribute, false);
      }
      for (const item of items) mark(item, attribute, true);
    }
    if (valid && homeBootstrap?.bar === mainBar && !homeBootstrap.closing) {
      body.removeAttribute(HOME_INITIALIZING);
      const bootstrap = homeBootstrap;
      bootstrap.closing = true;
      requestAnimationFrame(() => {
        if (homeBootstrap === bootstrap) finishHomeBootstrap();
      });
    }
  }

  // Reconcile bursts of sidebar mutations once per frame. Direct clicks still
  // update the selected item synchronously in onClick.
  function queueNavigation() {
    if (!enabled || navigationFrame) return;
    navigationFrame = requestAnimationFrame(() => {
      navigationFrame = 0;
      syncNavigation();
    });
  }

  function syncNavigation() {
    if (!enabled) return;
    const mainBar = document.querySelector(".main_bar");
    if (mainBar !== navigationRoot) {
      titlebarDirty = true;
      navigationObserver?.disconnect();
      navigationResizeObserver?.disconnect();
      navigationObserver = null;
      navigationResizeObserver = null;
      navigationRoot = mainBar;
      navigationPanel = null;

      if (mainBar) {
        navigationObserver = new MutationObserver(() => {
          titlebarDirty = true;
          queueNavigation();
        });
        navigationObserver.observe(mainBar, {
          childList: true,
          subtree: true,
          characterData: true,
          attributes: true,
          attributeFilter: ["class", "href", "src", "srcset", "style", "aria-label", "alt"],
        });
        if (typeof ResizeObserver !== "undefined") {
          navigationResizeObserver = new ResizeObserver(syncNavigation);
          navigationResizeObserver.observe(mainBar);
        }
      }
    }

    const panel = mainBar?.querySelector(".channel_bar.server") ?? null;
    syncHomeNavigation(mainBar);
    // ServerListBase > invisibleScrollable > home/unreads/separator + server rail.
    const serverListRoot = mainBar?.firstElementChild?.firstElementChild;
    const serverList = [...(serverListRoot?.children ?? [])].find((item) =>
      item.querySelector('a[href*="/server/"]'),
    ) ?? null;
    for (const item of document.querySelectorAll(`[${SERVER_LIST}]`)) {
      mark(item, SERVER_LIST, item === serverList);
    }
    mark(serverList, SERVER_LIST, Boolean(serverList));

    if (panel !== navigationPanel) {
      if (navigationPanel) navigationResizeObserver?.unobserve(navigationPanel);
      navigationPanel = panel;
      if (panel) navigationResizeObserver?.observe(panel);
    }

    for (const item of document.querySelectorAll(`[${SERVER_SIDEBAR}]`)) {
      mark(item, SERVER_SIDEBAR, item === panel);
    }
    if (panel) {
      panel.setAttribute(SERVER_SIDEBAR, "");
      const banner = panel.firstElementChild;
      const background = `${banner?.style.background ?? ""} ${banner?.style.backgroundImage ?? ""}`;
      for (const item of panel.querySelectorAll(`[${SERVER_BANNER}]`)) {
        mark(item, SERVER_BANNER, item === banner && /url\(/i.test(background));
      }
      mark(banner, SERVER_BANNER, /url\(/i.test(background));

      const channelList = panel.lastElementChild;
      for (const item of panel.querySelectorAll(`[${CHANNEL_LIST}]`)) {
        mark(item, CHANNEL_LIST, item === channelList);
      }
      mark(channelList, CHANNEL_LIST, Boolean(channelList));

      const channelGroups = findChannelGroups(channelList);
      for (const item of panel.querySelectorAll(`[${CHANNEL_GROUP}]`)) {
        mark(item, CHANNEL_GROUP, channelGroups.has(item));
      }
      for (const group of channelGroups) mark(group, CHANNEL_GROUP, true);

      syncActiveChannel(panel);
    }

    const serverRoute = /^\/server\/[^/]+(?:\/|$)/.test(navigationRoute(mainBar));
    const homePage = homeBody?.isConnected ? homeBody : null;
    const toggle = serverRoute && context?.header?.isConnected
      ? findSidebarToggle(context.header)
      : findHomeHeaderToggle(homePage);
    for (const item of document.querySelectorAll(`[${SIDEBAR_TOGGLE}]`)) {
      mark(item, SIDEBAR_TOGGLE, item === toggle);
    }
    mark(toggle, SIDEBAR_TOGGLE, Boolean(toggle));
    anchorSidebarToggle(toggle);
    const positionedPanel = mainBar?.hasAttribute(HOME_RELAY)
      ? null
      : panel ?? mainBar?.querySelector(".channel_bar.home");
    updateSidebarTogglePosition(mainBar, positionedPanel);
    syncWindowServerTitle(mainBar);
    syncNewMessagesWidth(context?.main);
    syncJumpToBottomWidth(context?.main);
  }

  function sync(ctx) {
    if (!enabled || context?.content !== ctx.content) return;
    ctx.headerInput = headerSearchInput(ctx);
    syncNavigation();
    const root = findSidebar(ctx);
    if (root !== sidebar) {
      stopWatchingSidebar();
      sidebar = root;
      if (sidebar) {
        sidebarObserver = new MutationObserver(() => context && sync(context));
        sidebarObserver.observe(sidebar, {
          childList: true,
          attributes: true,
          attributeFilter: ["style"],
        });
      }
    }

    if (!root) {
      removeField();
      if (ctx.headerInput?.value === "" && !allowEmptySearch && !pendingFocus) {
        openRequested = false;
      }
      return;
    }

    const search = isSearchSidebar(ctx, root);
    markPanel(root, search);
    if (search) {
      makeField(ctx, root);
      return;
    }

    if (field && !root.contains(field)) removeField();
    if (
      ctx.headerInput &&
      !ctx.headerInput.value &&
      root.style.width.trim() !== "360px" &&
      !pendingFocus
    ) {
      removeField();
      openRequested = false;
      allowEmptySearch = false;
      pendingFocus = false;
    } else if (
      root.style.width.trim() === "360px" &&
      !allowEmptySearch &&
      ctx.headerInput &&
      !ctx.headerInput.value
    ) {
      removeField();
      openRequested = false;
      pendingFocus = false;
    }
  }

  function watch(ctx) {
    if (context?.content !== ctx.content) {
      contentObserver?.disconnect();
      stopWatchingSidebar();
      removeField();
      contentObserver = new MutationObserver(() => context && sync(context));
      contentObserver.observe(ctx.content, { childList: true });
    }
    context = ctx;
    sync(ctx);
  }

  function openFromInput(ctx, input) {
    openRequested = true;
    allowEmptySearch = false;
    pendingFocus = true;
    watch(ctx);

    const visible = field?.querySelector(`[${SEARCH_INPUT}]`);
    if (visible?.isConnected) {
      pendingFocus = false;
      visible.focus({ preventScroll: true });
      return;
    }

    setHeaderQuery(input, input.value || OPEN_QUERY);
    input.blur();
    requestAnimationFrame(() => sync(ctx));
  }

  function inspectSearchInputs(root) {
    const inputs = [];
    if (root instanceof Element && root.matches(SEARCH)) inputs.push(root);
    root.querySelectorAll?.(SEARCH).forEach((input) => inputs.push(input));
    for (const input of inputs) {
      if (input.hasAttribute(SEARCH_INPUT)) continue;
      const ctx = channelContext(input.parentElement);
      if (ctx) watch(ctx);
    }
  }

  function onClick(event) {
    if (!enabled) return;
    const target = event.target instanceof Element ? event.target : event.target?.parentElement;
    if (!target) return;

    const clickedAnchor = target.closest("a");
    const serverLink = target.closest('a[href*="/server/"]');
    const serverRail = serverLink?.closest(`[${SERVER_LIST}]`);
    const unmodifiedServerClick =
      serverLink &&
      serverRail &&
      clickedAnchor === serverLink &&
      event.button === 0 &&
      !event.defaultPrevented &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey &&
      (!serverLink.target || serverLink.target === "_self");
    if (unmodifiedServerClick) {
      const serverId = serverIdFromHref(serverLink.getAttribute("href") ?? serverLink.href);
      const name = serverNameFromLink(serverLink);
      if (serverId && name) {
        setPendingWindowServerTitle(serverId, name, serverIconUrl(navigationRoot, serverId));
      }
    }

    const channelLink = target.closest('a[href*="/channel/"]');
    const unmodifiedChannelClick =
      channelLink &&
      clickedAnchor === channelLink &&
      event.button === 0 &&
      !event.defaultPrevented &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey &&
      (!channelLink.target || channelLink.target === "_self");
    if (unmodifiedChannelClick) {
      const panel = channelLink.closest(".channel_bar.server");
      if (panel) syncActiveChannel(panel, channelLink);
      else {
        const conversations = channelLink.closest(`[${HOME_DM_LIST}]`);
        if (conversations?.closest(".channel_bar.home")) {
          syncActiveChannel(conversations, channelLink, homeChannelSelection);
        }
      }
    }

    if (target.closest(`[${SEARCH_INPUT}]`)) return;
    const ctx = contextFromTarget(target);
    if (!ctx) return;

    if (ctx.input) {
      event.preventDefault();
      openFromInput(ctx, ctx.input);
      return;
    }

    const icon = ctx.button?.querySelector(".material-symbols-outlined")?.textContent.trim();
    if (icon === "search") {
      openRequested = true;
      allowEmptySearch = true;
      pendingFocus = true;
      watch(ctx);
      requestAnimationFrame(() => sync(ctx));
    } else if (icon === "keep" || icon === "group") {
      openRequested = false;
      allowEmptySearch = false;
      pendingFocus = false;
    }
  }

  // pushState/replaceState do not emit popstate. Solid can render the next
  // sidebar before committing its URL, so listen to the actual route commit
  // instead of waiting for an unrelated DOM mutation. The wrapper is installed
  // only while the theme is active and leaves return values/errors untouched.
  function watchRouteChanges() {
    const originals = new Map();
    const wrappers = new Map();
    for (const name of ["pushState", "replaceState"]) {
      const original = history[name];
      const wrapped = function (...args) {
        const before = location.href;
        const result = Reflect.apply(original, this, args);
        if (enabled && location.href !== before) syncNavigation();
        return result;
      };
      originals.set(name, original);
      wrappers.set(name, wrapped);
      history[name] = wrapped;
    }
    return () => {
      for (const [name, wrapped] of wrappers) {
        if (history[name] === wrapped) history[name] = originals.get(name);
      }
    };
  }

  function activate() {
    if (enabled) return;
    enabled = true;
    restoreRouteEvents = watchRouteChanges();
    document.addEventListener("click", onClick, true);
    window.addEventListener("resize", syncNavigationAfterWindowChange);
    window.addEventListener("popstate", syncNavigationAfterWindowChange);
    window.addEventListener("scroll", positionHomeToolbar, true);
    documentObserver = new MutationObserver((records) => {
      let navigationChanged = false;
      let pageChanged = false;
      let indicatorsChanged = false;
      for (const record of records) {
        const target = record.target instanceof Element ? record.target : null;
        // main_bar has its own observer. Only changes to the page's outer
        // structure require the expensive full navigation reconciliation.
        if (target?.classList.contains("app_body") || target?.parentElement?.classList.contains("app_body")) {
          // The page may be painted before the URL changes (notably Home).
          // Its shell and native arrow must be ready in this same microtask.
          pageChanged = true;
        } else if (target === document.body || target === document.documentElement) {
          navigationChanged ||= [...record.addedNodes, ...record.removedNodes].some((node) =>
            node instanceof Element &&
            (node.matches(".main_bar, .app_body") || node.querySelector(".main_bar, .app_body")),
          );
        }
        if (context?.main?.contains(target)) {
          for (const node of [...record.addedNodes, ...record.removedNodes]) {
            if (node instanceof Element && (node.matches("md-ripple, .cm-editor") || node.querySelector("md-ripple, .cm-editor"))) {
              indicatorsChanged = true;
              break;
            }
          }
        }
        for (const node of record.addedNodes) {
          if (node.nodeType !== Node.ELEMENT_NODE) continue;
          if (node.matches(SEARCH)) {
            inspectSearchInputs(node);
            continue;
          }
          if (node.classList.contains("app_body")) {
            inspectSearchInputs(node);
            continue;
          }

          // Header and Content may be inserted in separate reconciliations.
          // Rescan the page for those direct children, not every message node.
          const parent = node.parentElement;
          if (parent?.classList.contains("app_body")) inspectSearchInputs(node);
          else if (parent?.parentElement?.classList.contains("app_body")) inspectSearchInputs(parent);
        }
      }
      if (pageChanged) syncNavigation();
      else if (navigationChanged) queueNavigation();
      else if (indicatorsChanged) {
        syncNewMessagesWidth(context?.main);
        syncJumpToBottomWidth(context?.main);
      }
    });
    documentObserver.observe(document.documentElement, { childList: true, subtree: true });
    inspectSearchInputs(document.documentElement);
    syncNavigation();
  }

  function deactivate() {
    if (!enabled) return;
    finishHomeBootstrap();
    homeBootstrapAttempted = new WeakSet();
    enabled = false;
    restoreRouteEvents?.();
    restoreRouteEvents = null;
    cancelAnimationFrame(navigationFrame);
    navigationFrame = 0;
    document.removeEventListener("click", onClick, true);
    window.removeEventListener("resize", syncNavigationAfterWindowChange);
    window.removeEventListener("popstate", syncNavigationAfterWindowChange);
    window.removeEventListener("scroll", positionHomeToolbar, true);
    documentObserver?.disconnect();
    documentObserver = null;
    anchorSidebarToggle(null);
    for (const state of [serverChannelSelection, homeChannelSelection]) {
      clearPendingChannelTransition(state);
      clearPendingChannelLinks(state);
      state.link = null;
      state.className = "";
    }
    navigationObserver?.disconnect();
    navigationObserver = null;
    navigationResizeObserver?.disconnect();
    navigationResizeObserver = null;
    navigationRoot = null;
    navigationPanel = null;
    clearHomeToolbar();
    clearPendingWindowServerTitle();
    clearWindowServerTitle();
    clearNewMessagesWidth();
    clearJumpToBottomWidth();
    for (const [selector, attribute] of [
      [HOME_LIST, HOME_LIST],
      [HOME_NAV, HOME_NAV],
      [HOME_ACTIVE, HOME_ACTIVE],
      [HOME_DM_HEADING, HOME_DM_HEADING],
      [HOME_DM_LIST, HOME_DM_LIST],
      [SERVER_SIDEBAR, SERVER_SIDEBAR],
      [SERVER_BANNER, SERVER_BANNER],
      [SERVER_LIST, SERVER_LIST],
      [CHANNEL_LIST, CHANNEL_LIST],
      [CHANNEL_GROUP, CHANNEL_GROUP],
      [ACTIVE_CHANNEL, ACTIVE_CHANNEL],
      [PENDING_CHANNEL, PENDING_CHANNEL],
      [SIDEBAR_TOGGLE, SIDEBAR_TOGGLE],
    ]) {
      document.querySelectorAll(`[${selector}]`).forEach((element) => element.removeAttribute(attribute));
    }
    document.documentElement.style.removeProperty("--arachnid-sidebar-toggle-x");
    document.documentElement.style.removeProperty("--arachnid-sidebar-toggle-y");
    contentObserver?.disconnect();
    contentObserver = null;
    stopWatchingSidebar();
    removeField();
    context = null;
    openRequested = false;
    allowEmptySearch = false;
    pendingFocus = false;
  }

  function syncTheme() {
    if (document.querySelector(THEME)) activate();
    else deactivate();
  }

  function start() {
    const root = document.documentElement;
    if (!root) {
      document.addEventListener("DOMContentLoaded", start, { once: true });
      return;
    }
    const observer = new MutationObserver(syncTheme);
    observer.observe(root, { childList: true });
    syncTheme();
  }

  start();
})();
