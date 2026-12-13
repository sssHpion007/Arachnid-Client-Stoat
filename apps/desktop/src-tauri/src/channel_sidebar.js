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
  const SEARCH_SIDEBAR = "data-arachnid-search-sidebar";
  const MEMBER_SIDEBAR = "data-arachnid-member-sidebar";
  const MEMBER_HEADING = "data-arachnid-member-heading";
  const MEMBER_LIST = "data-arachnid-member-list";
  const SERVER_SIDEBAR = "data-arachnid-server-sidebar";
  const SERVER_BANNER = "data-arachnid-server-banner";
  const CHANNEL_LIST = "data-arachnid-channel-list";
  const CHANNEL_GROUP = "data-arachnid-channel-group";
  const ACTIVE_CHANNEL = "data-arachnid-active-channel";
  const PENDING_CHANNEL = "data-arachnid-pending-channel";
  const SIDEBAR_TOGGLE = "data-arachnid-sidebar-toggle";
  const SIDEBAR_TOOLTIP = "data-arachnid-sidebar-tooltip";
  // Непустой невидимый запрос нужен только чтобы перевести sidebarState
  // в штатное состояние `search`; видимое поле при этом остаётся пустым.
  const OPEN_QUERY = "\u200b";

  let enabled = false;
  let context = null;
  let sidebar = null;
  let field = null;
  let contentObserver = null;
  let sidebarObserver = null;
  let documentObserver = null;
  let navigationObserver = null;
  let navigationResizeObserver = null;
  let navigationRoot = null;
  let navigationPanel = null;
  let floatingObserver = null;
  let floatingRoot = null;
  // Keep the clicked row selected until the SPA route catches up; neutralize
  // the old MenuButton variant until Solid updates its attention state.
  let activeChannelLink = null;
  let activeChannelClass = "";
  let pendingChannel = null;
  const pendingChannelLinks = new Map();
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
      return;
    }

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

  function channelPath(link) {
    try {
      return normalizedRoute(new URL(link.href, window.location.href).pathname);
    } catch {
      return "";
    }
  }

  function clearPendingChannelLinks() {
    for (const link of pendingChannelLinks.keys()) {
      link.removeAttribute(PENDING_CHANNEL);
    }
    pendingChannelLinks.clear();
  }

  function clearPendingChannelTransition() {
    pendingChannel = null;
  }

  function syncActiveChannel(panel, selectedLink = null) {
    const links = [...panel.querySelectorAll('a[href*="/channel/"]')];
    const currentPath = normalizedRoute();

    for (const [link, previousClass] of pendingChannelLinks) {
      if (!link.isConnected || link.className !== previousClass) {
        pendingChannelLinks.delete(link);
        link.removeAttribute(PENDING_CHANNEL);
      }
    }

    const previousActiveLink = links.find((link) => link.hasAttribute(ACTIVE_CHANNEL));
    const previousClassIsCurrent =
      previousActiveLink === activeChannelLink &&
      previousActiveLink?.className === activeChannelClass;
    if (selectedLink && links.includes(selectedLink)) {
      const previousLink =
        previousActiveLink ?? links.find((link) => channelPath(link) === currentPath);
      const selectedPath = channelPath(selectedLink);

      if (previousLink && previousLink !== selectedLink && selectedPath !== currentPath) {
        pendingChannelLinks.set(previousLink, previousLink.className);
        mark(previousLink, PENDING_CHANNEL, true);
      }
      if (pendingChannelLinks.delete(selectedLink)) {
        mark(selectedLink, PENDING_CHANNEL, false);
      }
      for (const link of links) mark(link, ACTIVE_CHANNEL, link === selectedLink);
      activeChannelLink = selectedLink;
      activeChannelClass = selectedLink.className;

      clearPendingChannelTransition();
      if (selectedPath && selectedPath !== currentPath) {
        pendingChannel = { fromPath: currentPath, toPath: selectedPath };
      }
      return;
    }

    const optimisticPath =
      pendingChannel && currentPath === pendingChannel.fromPath
        ? pendingChannel.toPath
        : null;
    if (!optimisticPath) {
      clearPendingChannelTransition();
      if (
        previousActiveLink &&
        previousClassIsCurrent &&
        channelPath(previousActiveLink) !== currentPath
      ) {
        pendingChannelLinks.set(previousActiveLink, previousActiveLink.className);
        mark(previousActiveLink, PENDING_CHANNEL, true);
      }
    }

    const activePath = optimisticPath ?? currentPath;
    for (const link of links) {
      const active = channelPath(link) === activePath;
      if (active && pendingChannelLinks.delete(link)) {
        mark(link, PENDING_CHANNEL, false);
      }
      mark(link, ACTIVE_CHANNEL, active);
    }
    activeChannelLink = links.find((link) => link.hasAttribute(ACTIVE_CHANNEL)) ?? null;
    activeChannelClass = activeChannelLink?.className ?? "";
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

  function clearSidebarTooltip() {
    for (const tooltip of document.querySelectorAll(`[${SIDEBAR_TOOLTIP}]`)) {
      tooltip.removeAttribute(SIDEBAR_TOOLTIP);
      tooltip.style.removeProperty("translate");
    }
  }

  function syncSidebarTooltip() {
    const root = floatingRoot?.isConnected ? floatingRoot : document.getElementById("floating");
    const toggle = document.querySelector(`[${SIDEBAR_TOGGLE}]`);
    const label = toggle?.getAttribute("aria-label")?.trim();
    if (!root || !label) {
      clearSidebarTooltip();
      return;
    }

    const tooltip = [...root.children].find((item) => item.textContent.trim() === label) ?? null;
    for (const item of root.querySelectorAll(`[${SIDEBAR_TOOLTIP}]`)) {
      if (item === tooltip) continue;
      item.removeAttribute(SIDEBAR_TOOLTIP);
      item.style.removeProperty("translate");
    }
    if (tooltip) {
      tooltip.style.removeProperty("translate");
      tooltip.setAttribute(SIDEBAR_TOOLTIP, "");
    }
  }

  function watchFloatingRoot() {
    const root = document.getElementById("floating");
    if (root === floatingRoot) return;

    floatingObserver?.disconnect();
    floatingObserver = null;
    clearSidebarTooltip();
    floatingRoot = root;
    if (root) {
      floatingObserver = new MutationObserver(syncSidebarTooltip);
      floatingObserver.observe(root, { childList: true, subtree: true });
    }
    syncSidebarTooltip();
  }

  function syncNavigation() {
    if (!enabled) return;
    const mainBar = document.querySelector(".main_bar");
    if (mainBar !== navigationRoot) {
      navigationObserver?.disconnect();
      navigationResizeObserver?.disconnect();
      navigationObserver = null;
      navigationResizeObserver = null;
      navigationRoot = mainBar;
      navigationPanel = null;

      if (mainBar) {
        navigationObserver = new MutationObserver(syncNavigation);
        navigationObserver.observe(mainBar, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["class", "href", "style"],
        });
        if (typeof ResizeObserver !== "undefined") {
          navigationResizeObserver = new ResizeObserver(syncNavigation);
          navigationResizeObserver.observe(mainBar);
        }
      }
    }

    const panel = mainBar?.querySelector(".channel_bar.server") ?? null;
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

    const serverRoute = /^\/server\/[^/]+(?:\/|$)/.test(normalizedRoute());
    const toggle = serverRoute && context?.header?.isConnected
      ? findSidebarToggle(context.header)
      : null;
    for (const item of document.querySelectorAll(`[${SIDEBAR_TOGGLE}]`)) {
      mark(item, SIDEBAR_TOGGLE, item === toggle);
    }
    mark(toggle, SIDEBAR_TOGGLE, Boolean(toggle));
    updateSidebarTogglePosition(mainBar, panel);
    syncSidebarTooltip();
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

    const channelLink = target.closest('a[href*="/channel/"]');
    const clickedAnchor = target.closest("a");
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

  function activate() {
    if (enabled) return;
    enabled = true;
    document.addEventListener("click", onClick, true);
    window.addEventListener("resize", syncNavigation);
    window.addEventListener("popstate", syncNavigation);
    watchFloatingRoot();
    documentObserver = new MutationObserver((records) => {
      if (!floatingRoot?.isConnected) watchFloatingRoot();
      syncNavigation();
      for (const record of records) {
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
    });
    documentObserver.observe(document.documentElement, { childList: true, subtree: true });
    inspectSearchInputs(document.documentElement);
    syncNavigation();
  }

  function deactivate() {
    if (!enabled) return;
    enabled = false;
    document.removeEventListener("click", onClick, true);
    window.removeEventListener("resize", syncNavigation);
    window.removeEventListener("popstate", syncNavigation);
    documentObserver?.disconnect();
    documentObserver = null;
    floatingObserver?.disconnect();
    floatingObserver = null;
    floatingRoot = null;
    clearSidebarTooltip();
    clearPendingChannelTransition();
    clearPendingChannelLinks();
    activeChannelLink = null;
    activeChannelClass = "";
    navigationObserver?.disconnect();
    navigationObserver = null;
    navigationResizeObserver?.disconnect();
    navigationResizeObserver = null;
    navigationRoot = null;
    navigationPanel = null;
    for (const [selector, attribute] of [
      [SERVER_SIDEBAR, SERVER_SIDEBAR],
      [SERVER_BANNER, SERVER_BANNER],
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
