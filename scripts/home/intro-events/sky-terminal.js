// C42 displays simulated, read-only commands. It never executes shell or source code.
(() => {
  const OPEN_OFFSET_MS = 1100;
  const SCREEN_MAX_HEIGHT = 180;
  // The original 239px window supplies the 1.7× sizing reference.
  const BASE_FRAME_HEIGHT = 59;
  const PROGRAMS = Object.freeze([
    {
      id: "file",
      title: "Source reader",
      command: "cat -n scripts/home/intro-events/sky.js",
      excerptCommand: "window.IntroSkyCometSource",
      path: "scripts/home/intro-events/sky.js",
    },
    {
      id: "inspect",
      title: "Definition inspector",
      command:
        "rg -n 'normalizeDefinitions' scripts/home/system-alerts.js; cat -n scripts/home/system-alerts.js",
      excerptCommand: "window.rohinSystemAlerts.normalizeDefinitions.toString()",
      path: "scripts/home/system-alerts.js",
    },
    {
      id: "stats",
      title: "Source census",
      command:
        "wc -l -c scripts/home/core/static-noise.js && cat -n scripts/home/core/static-noise.js",
      path: "scripts/home/core/static-noise.js",
      excerptCommand: "window.homeStaticNoise.drawStatic.toString()",
    },
  ]);
  const STYLE = `
.intro-terminal { box-sizing: border-box; width: min(540px, calc(100vw - 16px)); --event-window-width: min(540px, calc(100vw - 16px)); background: #252526; color: #d4d4d4; border: 1px solid #555; box-shadow: 2px 3px 10px #0008; padding: 2px; pointer-events: none; user-select: none; }
.intro-terminal .title-bar { background: #333; color: #eee; padding: 5px; }
.intro-terminal .title-bar-text { color: #eee; }
.intro-terminal .window-body { margin: 2px; padding: 0; }
.intro-terminal-screen { box-sizing: border-box; height: min(${SCREEN_MAX_HEIGHT}px, 36vh); margin: 0; padding: 8px; overflow: hidden; background: #1e1e1e; color: #d4d4d4; font: 12px/1.45 "Courier New", monospace; white-space: pre; scroll-behavior: auto; }
.intro-terminal-screen div { min-height: 1.45em; }
.intro-terminal .source-row::before { content: attr(data-source-line) "  "; color: #858585; user-select: none; }
.intro-terminal-screen .is-command { color: #dcdcaa; }
.intro-terminal-screen .is-header { color: #4ec9b0; }
.intro-terminal-screen .is-comment { color: #6a9955; }
.intro-terminal-screen .is-keyword { color: #569cd6; }
.intro-terminal-screen .is-string { color: #ce9178; }
.intro-terminal-screen .is-number { color: #b5cea8; }
`;
  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  function ensureStyle() {
    if (document.getElementById("intro-sky-terminal-style")) return;
    const style = element("style", "", STYLE);
    style.id = "intro-sky-terminal-style";
    document.head.append(style);
  }
  function sample(items, count, random) {
    const pool = [...items];
    const picked = [];
    while (pool.length && picked.length < count)
      picked.push(pool.splice(Math.floor(random() * pool.length), 1)[0]);
    return picked;
  }
  const choosePrograms = (random) => sample(PROGRAMS, 1 + Math.floor(random() * 3), random);

  async function readSource(ctx, program) {
    ctx.signal.throwIfAborted();
    const bundled = window.introTerminalSources?.[program.path];
    if (typeof bundled === "string") return { text: bundled, origin: "repository file" };
    if (!window.introEventsBundled && /^https?:$/.test(window.location.protocol)) {
      const url = new URL(`/${program.path}`, window.location.href);
      if (
        url.origin !== window.location.origin ||
        !PROGRAMS.some((item) => item.path === program.path)
      )
        throw new Error("Source path is not allowlisted");
      try {
        const response = await fetch(url.href, { signal: ctx.signal });
        if (!response.ok) throw new Error(`Source unavailable: ${response.status}`);
        const text = await response.text();
        ctx.signal.throwIfAborted();
        return { text, origin: "repository file" };
      } catch {
        ctx.signal.throwIfAborted();
      }
    }
    const excerpts = {
      file: window.IntroSkyCometSource,
      inspect: window.rohinSystemAlerts?.normalizeDefinitions?.toString(),
      stats: window.homeStaticNoise?.drawStatic?.toString(),
    };
    return { text: excerpts[program.id] ?? "", origin: "loaded function excerpt" };
  }
  function buildWindow(program = PROGRAMS[0], index = 0) {
    const win = element("div", "window random-event-window intro-terminal is-hidden");
    // Managed windows use aria-hidden for their lifecycle. Keep this overlay inert even when shown.
    win.inert = true;
    win.setAttribute("role", "presentation");
    win.style.translate = "0 0";
    win.setAttribute("aria-hidden", "true");
    win.dataset.part = "Source terminal";
    win.dataset.program = program.id;
    win.dataset.sourcePath = program.path;
    win.dataset.order = String(index);
    const bar = element("div", "title-bar");
    const title = element("div", "title-bar-text", program.title);
    bar.append(title);
    const body = element("div", "window-body");
    const screen = element("div", "intro-terminal-screen");
    body.append(screen);
    win.append(bar, body);
    return { win, screen };
  }
  // Token colors are decorative; source is always inserted as text, never HTML.
  function sourceRow(text) {
    const row = element("div", "source-row");
    const tokens =
      /(\/\/.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:const|let|function|return|if|else|async|await|new|throw)\b|\b\d+(?:\.\d+)?\b)/g;
    let last = 0;
    for (const match of text.matchAll(tokens)) {
      row.append(document.createTextNode(text.slice(last, match.index)));
      const token = match[0];
      const kind = token.startsWith("//")
        ? "comment"
        : /^["']/.test(token)
          ? "string"
          : /^\d/.test(token)
            ? "number"
            : "keyword";
      row.append(element("span", `is-${kind}`, token));
      last = match.index + token.length;
    }
    row.append(document.createTextNode(text.slice(last)));
    return row;
  }
  function outputRows(program, source) {
    const lines = source.text.split("\n");
    if (source.text.endsWith("\n")) lines.pop();
    const excerpt = source.origin !== "repository file";
    const rows = [
      { text: `$ ${excerpt ? program.excerptCommand : program.command}`, kind: "command" },
      { text: `${program.path} · ${source.origin}`, kind: "header" },
    ];
    if (!source.text)
      return [...rows, { text: "Source unavailable in this page.", kind: "header" }];
    if (program.id === "stats" && !excerpt)
      rows.push({
        text: `${(source.text.match(/\n/g) ?? []).length} lines · ${new TextEncoder().encode(source.text).length} bytes`,
        kind: "header",
      });
    if (program.id === "inspect" && !excerpt) {
      for (const [index, text] of lines.entries()) {
        if (text.includes("normalizeDefinitions"))
          rows.push({ text: `${index + 1}:${text}`, kind: "header" });
      }
    }
    for (const [index, text] of lines.entries()) rows.push({ text, number: index + 1 });
    return rows;
  }
  async function stream(ctx, view, program, source, isOpen, closeOffset = 2000) {
    const rows = outputRows(program, source);
    // Short loaded excerpts still move through the taller viewport as real source.
    if (source.text) {
      const lineHeight = Math.min(
        34.8,
        Math.max(17.4, (view.screen.clientHeight * 2) / rows.length),
      );
      view.screen.style.lineHeight = `${lineHeight}px`;
    }
    const batch = Math.ceil(rows.length / (ctx.reduced ? 6 : 60));
    const beats = Math.ceil(rows.length / batch) - 1;
    const cadence = ctx.reduced ? 900 : Math.max(55, 3300 / Math.max(1, beats));
    const deadline = Math.max(0, beats * cadence + closeOffset);
    let elapsed = 0;
    const append = (items) => {
      const screen = view.screen;
      for (const item of items) {
        const row = item.number
          ? sourceRow(item.text)
          : element("div", `is-${item.kind}`, item.text);
        if (item.number) row.dataset.sourceLine = String(item.number);
        screen.append(row);
      }
      screen.scrollTop = screen.scrollHeight;
    };
    for (let index = 0; index < rows.length && isOpen(); index += batch) {
      if (closeOffset < 0 && elapsed >= deadline) return;
      append(rows.slice(index, index + batch));
      if (index + batch < rows.length) {
        const delay = closeOffset < 0 ? Math.min(cadence, deadline - elapsed) : cadence;
        await ctx.wait(delay);
        elapsed += delay;
      }
    }
    // The hold starts after this terminal's last output and scroll, independently.
    if (closeOffset > 0 && isOpen()) await ctx.wait(closeOffset);
  }

  function place(win, index, count, preservePosition = false) {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const w = Math.min(540, width - 16);
    const screen = win.querySelector(".intro-terminal-screen");
    // Measure the shell too: scaling just the screen misses the requested box ratio.
    const chrome =
      (win.offsetHeight || win.getBoundingClientRect().height) -
        (screen?.offsetHeight || screen?.getBoundingClientRect().height || 0) || 80;
    const h = Math.min(
      1.7 * (Math.min(SCREEN_MAX_HEIGHT, height * 0.36) + BASE_FRAME_HEIGHT),
      Math.max(chrome, height - 64),
    );
    if (screen) screen.style.height = `${Math.max(0, h - chrome)}px`;
    const available = Math.max(0, height - h - 56);
    if (preservePosition && win.style.left && win.style.top) {
      window.homeWindows.setWindowTitleBarClampedPosition(
        win,
        Math.max(0, Math.min(parseFloat(win.style.left), width - w)),
        Math.max(0, Math.min(parseFloat(win.style.top), available)),
      );
      return;
    }
    const compact = width < 760;
    const x = compact
      ? 8
      : Math.max(
          8,
          (width - w) / 2 +
            (index - (count - 1) / 2) * Math.min(200, (width - w - 16) / Math.max(1, count - 1)),
        );
    const y = compact
      ? 8 + index * Math.min(74, Math.max(0, available - 8) / Math.max(1, count - 1))
      : Math.min(available, 45 + index * 65);
    window.homeWindows.setWindowTitleBarClampedPosition(win, x, y);
  }
  async function runProgram(ctx, program, index, count) {
    ensureStyle();
    const view = buildWindow(program, index);
    const { win } = view;
    const runtime = window.homeEventRuntime;
    let closed = false;
    let removed = false;
    let closeTimer;
    const closeOffset = -1000 + Math.random() * 4000;
    const reading = new AbortController();
    let resolveClosed;
    let resolveRemoved;
    const closing = new Promise((resolve) => {
      resolveClosed = resolve;
    });
    const removal = new Promise((resolve) => {
      resolveRemoved = resolve;
    });
    const markClosed = () => {
      closed = true;
      reading.abort();
      resolveClosed();
    };
    const remove = () => {
      if (removed) return;
      removed = true;
      clearTimeout(closeTimer);
      markClosed();
      ctx.signal.removeEventListener("abort", stop);
      window.removeEventListener?.("resize", resize);
      win.remove();
      resolveRemoved();
    };
    const close = () => {
      if (closed) return;
      markClosed();
      const hidden = win.classList.contains("is-hidden");
      const started = runtime.closeManagedRandomEventWindow(win);
      if (hidden || !started) remove();
      else if (!removed) {
        // Keep Home's animation authoritative; recover if its end event is lost.
        const style = getComputedStyle(win);
        const times = (value) =>
          (value || "0s")
            .split(",")
            .map((part) => Number.parseFloat(part) * (part.trim().endsWith("ms") ? 1 : 1000));
        const durations = times(style.animationDuration);
        const delays = times(style.animationDelay);
        const duration = Math.max(
          0,
          ...durations.map((ms, index) => ms + delays[index % delays.length]),
        );
        closeTimer = setTimeout(remove, Math.max(180, duration) + 100);
      }
    };
    const stop = () => {
      if (!closed) runtime.closeManagedRandomEventWindow(win);
      remove();
    };
    const resize = () => {
      if (!closed) place(win, index, count, true);
    };
    ctx.signal.addEventListener("abort", stop, { once: true });
    ctx.clean(stop);
    win.dataset.reduced = String(ctx.reduced);
    ctx.add(win);
    runtime.bindManagedRandomEventWindowAnimation(win, { onClose: remove });
    window.addEventListener?.("resize", resize);
    runtime.showManagedRandomEventWindow(win, {
      isVisible: () => false,
      animate: !ctx.reduced,
      position: () => place(win, index, count),
    });
    for (
      let attempt = 0;
      attempt < 100 && !closed && win.classList.contains("is-hidden");
      attempt += 1
    )
      await ctx.wait(50);
    const isOpen = () => !closed && win.isConnected && win.getAttribute("aria-hidden") === "false";
    if (isOpen()) {
      try {
        const source = await Promise.race([
          readSource({ signal: reading.signal }, program),
          closing,
        ]);
        ctx.signal.throwIfAborted();
        if (isOpen())
          await Promise.race([stream(ctx, view, program, source, isOpen, closeOffset), closing]);
      } catch (error) {
        ctx.signal.throwIfAborted();
        if (!closed) {
          stop();
          throw error;
        }
      }
    }
    close();
    await removal;
    ctx.signal.throwIfAborted();
  }
  window.IntroSkyTerminal = Object.freeze({
    PROGRAMS,
    OPEN_OFFSET_MS,
    choosePrograms,
    sample,
    readSource,
    ensureStyle,
    buildWindow,
    sourceRow,
    outputRows,
    stream,
    place,
    runProgram,
  });
})();
