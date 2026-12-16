export const inject = ["react", "pages", "agents", "host", "conversation", "settingsCards"];

const pluginId = "lowrezlab.usage-remaining";
const codexType = "buzz.codex/codex";
const commands = new Map([
  ["Codex", "read-codex-limits"],
  ["Gemini", "read-antigravity-limits"],
  ["Claude", "read-claude-limits"],
]);
const hiddenProviders = new Set(["builderlab", "goose"]);
const minute = 60_000;
const settingsKey = `${pluginId}.settings.v1`;
const intervals = new Map([
  [15, "Every 15 minutes"],
  [30, "Every 30 minutes (default)"],
  [60, "Every hour"],
  [0, "Manual only"],
]);

function readSettings() {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(settingsKey));
  } catch {
    // Use defaults if storage is unavailable or the saved value is invalid.
  }
  return {
    minutes: intervals.has(saved?.minutes) ? saved.minutes : 30,
    showUnavailable: saved?.showUnavailable !== false,
    displayWindows: Object.fromEntries([...commands.keys()]
      .map((name) => [name, saved?.displayWindows?.[name]])
      .filter(([, id]) => typeof id === "string" && id.length > 0)),
  };
}
const detailsPage = { version: 1, kind: "plugin", pluginId, pageId: "main" };
const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const dateTime = new Intl.DateTimeFormat(undefined, {
  weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
});

// What runs behind Buzz's generic "ACP agent" type, by preset or command.
const acpNames = {
  agy: "Gemini", amp: "Amp", cursor: "Cursor", devin: "Devin", gemini: "Gemini CLI", grok: "Grok",
  kimi: "Kimi", omp: "Oh My Pi", opencode: "OpenCode",
};

function when(seconds) {
  const date = new Date(seconds * 1000);
  return date.toDateString() === new Date().toDateString()
    ? `today at ${time.format(date)}`
    : dateTime.format(date);
}

function windowLabel({ label, minutes, id }) {
  if (label) return label;
  if (minutes === 10080) return "Weekly limit";
  if (minutes && minutes % 1440 === 0) return `${minutes / 1440}-day limit`;
  if (minutes && minutes % 60 === 0) return `${minutes / 60}-hour limit`;
  if (minutes) return `${minutes}-minute limit`;
  return id === "primary" ? "Primary limit" : "Secondary limit";
}

function resetLabel({ resetsAt }) {
  return resetsAt ? `Resets ${when(resetsAt)}` : "Reset time unavailable";
}

function providerLabel({ type, config }, types) {
  if (type === codexType) return "Codex";
  if (type.startsWith("buzz.claude-code/")) return "Claude";
  if (type.startsWith("block.builderlab/")) return "Builderlab";
  if (type.startsWith("buzz.goose/")) return "Goose";
  const harness = type.startsWith("buzz.acp/") &&
    (config?.preset && config.preset !== "custom" ? config.preset : config?.command?.split("/").at(-1));
  if (harness) return acpNames[harness] ?? harness;
  return types.find((entry) => entry.key === type)?.title ?? type.split("/").at(-1) ?? "Unknown";
}

// Keep Codex first even when no community roster is available.
function providerGroups(agents, types) {
  const groups = new Map([...commands.keys()].map((name) => [name, []]));
  const seen = new Set();
  for (const agent of agents) {
    if (seen.has(agent.pubkey) || agent.deleting) continue;
    seen.add(agent.pubkey);
    const name = providerLabel(agent, types);
    if (hiddenProviders.has(name.toLowerCase())) continue;
    const group = groups.get(name) ?? [];
    group.push(agent.place === "elsewhere" ? `${agent.name} (other device)` : agent.name);
    groups.set(name, group);
  }
  const [codex, ...others] = groups;
  return [codex, ...others.sort(([a], [b]) => a.localeCompare(b))];
}

// The limit that runs out first is the one worth a glance.
const tightest = (windows) =>
  windows?.reduce((low, window) => (window.remaining < low.remaining ? window : low));

// Never round up to a fuller reading, or down to an empty one.
const glance = (remaining) =>
  remaining > 0 && remaining < 1 ? "<1%" : `${Math.floor(remaining)}%`;

// A buzz-chart spec for one ring: a track with the remaining share over it, or
// a broken ring when there is no reading. Keyed columns keep the renderer from
// adding its "View data rows" disclosure; the plugin states each value in text.
function ringCode(title, remaining, size, weight) {
  const ring = {
    type: "pie", silent: true, label: { show: false }, labelLine: { show: false },
    center: ["50%", size / 2], radius: [size / 2 - weight, size / 2],
  };
  const live = remaining !== undefined;
  const columns = live
    ? { track: ["Track"], left: ["Remaining"], share: [1] }
    : { track: Array(18).fill("No reading"), share: Array(18).fill(1) };
  const series = [{
    ...ring, encode: { itemName: "track", value: "share" }, ...(!live && { padAngle: 11 }),
  }];
  if (remaining > 0) series.push({
    ...ring, encode: { itemName: "left", value: "share" },
    ...(remaining < 100 && {
      startAngle: 90, endAngle: 90 - 3.6 * remaining, itemStyle: { borderRadius: weight },
    }),
  });
  return JSON.stringify({
    version: 2, title, height: 160,
    option: { animation: false, tooltip: { show: false }, dataset: { source: columns }, series },
  });
}

function tone(remaining) {
  if (remaining <= 10) return "var(--border-danger)";
  if (remaining <= 20) return "var(--border-warning)";
  return "var(--text-standard)";
}

// Rings share rows evenly: five become 3 + 2, never 4 + 1.
function columnRules(count) {
  const cell = 3.5;
  let rules = `[data-usage-rings]{grid-template-columns:repeat(${count},minmax(0,1fr))}`;
  for (let fit = count - 1; fit > 0; fit--)
    rules += `@container (max-width:${(fit + 1) * cell - 0.01}rem){[data-usage-rings]{grid-template-columns:repeat(${Math.ceil(count / Math.ceil(count / fit))},minmax(0,1fr))}}`;
  return rules;
}

// The renderer's caption and message padding don't belong in a gauge.
const ringStyles = `
[data-usage-ring] figure{padding:0}
[data-usage-ring] figcaption{display:none}`;
const cardStyles = `
[data-usage-open]{position:absolute;inset:0;border:0;border-radius:var(--radius-control);background:transparent}
[data-usage-open]:is(:hover,[aria-current]){background:var(--affordance-subtle)}
[data-usage-open]:active{background:var(--affordance-subtle-hover)}
[data-usage-open]:focus-visible{outline-offset:-2px}
[data-usage-picker]{position:fixed;inset:auto;margin:0;max-width:calc(100vw - 16px);max-height:calc(100vh - 16px);
overflow:auto;padding:var(--space-1);border:1px solid var(--border-standard);border-radius:var(--radius-control);
background:var(--surface-panel);color:var(--text-standard);box-shadow:0 4px 16px #0003}
[data-usage-picker] button{display:block;width:100%;padding:var(--space-2);text-align:left;border-radius:var(--radius-control)}
[data-usage-picker] button:hover,[data-usage-picker] button:focus-visible{background:var(--surface-input)}
[data-usage-picker] button[aria-pressed=true]{font-weight:600}
[data-usage-picker] button::before{content:"";display:inline-block;width:1.25em}
[data-usage-picker] button[aria-pressed=true]::before{content:"✓"}`;

const clipped = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "100%" };

export function apply(ctx) {
  const { react: React, agents, pages, host } = ctx;
  const { codeBlocks } = ctx.conversation;
  const h = React.createElement;
  const ui = ctx.reflect.get("ui");
  const Button = ui?.Button ?? "button";
  const sidebar = ctx.reflect.get("sidebarSections");

  let state = { readings: {}, reading: false, manual: false, settings: readSettings() };
  const attempts = new Map();
  const failures = new Map();
  let timer;
  let lastAttempt = -Infinity;
  const listeners = new Set();

  function publish(next) {
    state = next;
    listeners.forEach((listener) => listener());
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  // Each account backs off independently when its read fails.
  function dueAt(name) {
    const delay = state.settings.minutes * minute * 2 ** Math.min(failures.get(name) ?? 0, 2);
    return (attempts.get(name) ?? -Infinity) + delay;
  }

  function scheduleRefresh() {
    clearTimeout(timer);
    if (!state.settings.minutes || state.reading || document.visibilityState !== "visible") return;
    const next = Math.min(...Array.from(commands.keys(), dueAt));
    timer = setTimeout(refresh, Math.max(0, next - performance.now()));
  }

  async function readProvider(name) {
    let result;
    try {
      const output = await host.runCommand(commands.get(name));
      result = output ? JSON.parse(output) : null;
    } catch {
      result = null;
    }
    const success = result?.status === "ok" && result.windows?.length > 0;
    failures.set(name, success ? 0 : (failures.get(name) ?? 0) + 1);
    const reading = {
      status: success ? "ok" : result?.status === "cli-missing" ? "cli-missing" : "unavailable",
      lastGood: success ? result : state.readings[name]?.lastGood,
    };
    publish({ ...state, readings: { ...state.readings, [name]: reading } });
  }

  async function refresh(force = false) {
    if (state.reading) return;
    if (!force && (!state.settings.minutes || document.visibilityState !== "visible")) return;
    const now = performance.now();
    const pending = [...commands.keys()].filter((name) =>
      force ? now - (attempts.get(name) ?? -Infinity) >= minute : now >= dueAt(name));
    if (!pending.length) {
      if (force) {
        const feedback = "Please wait at least one minute between checks.";
        publish({ ...state, feedback });
        ui?.toast?.({ message: feedback });
      } else {
        scheduleRefresh();
      }
      return;
    }
    clearTimeout(timer);
    for (const name of pending) attempts.set(name, now);
    publish({ ...state, reading: true, pending, manual: force, feedback: undefined });
    await Promise.all(pending.map(readProvider));
    publish({ ...state, reading: false, pending: [], manual: false });
    if (active) scheduleRefresh();
  }

  let active = false;
  ctx.effect(() => {
    active = true;
    function syncSettings(event) {
      if (event.key !== settingsKey && event.key !== null) return;
      publish({ ...state, settings: readSettings() });
      scheduleRefresh();
    }
    addEventListener("storage", syncSettings);
    document.addEventListener("visibilitychange", scheduleRefresh);
    scheduleRefresh();
    return () => {
      active = false;
      clearTimeout(timer);
      removeEventListener("storage", syncSettings);
      document.removeEventListener("visibilitychange", scheduleRefresh);
    };
  });

  function saveSettings(changes) {
    const settings = { ...state.settings, ...changes };
    let settingsError;
    try {
      localStorage.setItem(settingsKey, JSON.stringify(settings));
    } catch {
      settingsError = "Buzz couldn’t save these settings. They apply for this session.";
    }
    publish({ ...state, settings, settingsError });
    scheduleRefresh();
  }

  function useQuota() {
    return React.useSyncExternalStore(subscribe, () => state, () => state);
  }

  function UsageSettings() {
    const { settings, settingsError } = useQuota();
    const group = { display: "grid", gap: "var(--space-2)", justifyItems: "start" };
    const description = { margin: 0, color: "var(--text-subtle)" };
    return h("div", { style: { display: "grid", gap: "var(--space-6)" } },
      h("section", { style: group },
        h("label", { htmlFor: "usage-remaining-interval", className: "text-label" }, "Account refresh interval"),
        h("select", {
          id: "usage-remaining-interval",
          value: settings.minutes,
          "aria-describedby": "usage-remaining-interval-help",
          onChange: (event) => saveSettings({ minutes: Number(event.target.value) }),
          style: {
            padding: "var(--space-2)", border: "1px solid var(--border-standard)",
            borderRadius: "var(--radius-control)", background: "var(--surface-input)",
            color: "var(--text-standard)",
          },
        }, [...intervals].map(([value, label]) => h("option", { key: value, value }, label))),
        h("p", { id: "usage-remaining-interval-help", className: "text-body-sm", style: description },
          "Automatic checks run while Buzz is visible and slow down after failed reads. You can still use Refresh."),
      ),
      h("section", { style: group },
        h("label", { style: { display: "flex", alignItems: "center", gap: "var(--space-2)" } },
          h("input", {
            type: "checkbox",
            checked: settings.showUnavailable,
            onChange: (event) => saveSettings({ showUnavailable: event.target.checked }),
          }),
          "Show providers without readings in the sidebar",
        ),
      ),
      settingsError && h("p", { role: "status", style: description }, settingsError),
    );
  }

  function useProviders() {
    const roster = React.useSyncExternalStore(agents.subscribe, agents.snapshot, agents.snapshot);
    const types = React.useSyncExternalStore(agents.subscribe, agents.types, agents.types);
    return { roster, providers: providerGroups(roster.agents, types) };
  }

  function quotaStatus({ reading, settings, feedback }) {
    if (reading) return "Checking account limits…";
    if (feedback) return feedback;
    return settings.minutes ? undefined : "Automatic checks are off.";
  }

  function providerStatus(name, reading) {
    if (!commands.has(name)) return;
    const cli = name === "Gemini" ? "Antigravity" : name === "Claude" ? "Claude Code" : "Codex";
    if (reading?.status === "ok") return `Checked ${when(reading.lastGood.checkedAt)}`;
    if (reading?.lastGood) return `Couldn’t refresh. Last checked ${when(reading.lastGood.checkedAt)}.`;
    if (reading?.status === "cli-missing") return `${cli} executable not found on this Mac.`;
    if (reading?.status === "unavailable") return `Couldn’t read ${cli} limits. Check the CLI sign-in and the plugin’s permissions, then refresh.`;
    return "Waiting for a check.";
  }

  // Buzz's own Charts renderer, cropped to the ring at the top of its plot.
  function Ring({ title, remaining, size, weight, busy }) {
    const renderers = React.useSyncExternalStore(codeBlocks.subscribe, codeBlocks.snapshot, codeBlocks.snapshot);
    const Chart = renderers.find((entry) => entry.id === "buzz-chart")?.component;
    const live = remaining !== undefined;
    return h("div", {
      "data-usage-ring": "",
      role: "img",
      "aria-label": `${title}: ${live ? `${glance(remaining)} left` : "no reading"}`,
      style: {
        position: "relative", flex: "none", width: size, height: size, overflow: "hidden",
        opacity: busy ? 0.4 : 1, transition: "opacity 150ms ease-out",
        "--chart-series-1": live ? "var(--border-standard)" : "var(--border-prominent)",
        "--chart-series-2": tone(remaining),
      },
    },
      Chart && h("div", { inert: true }, h(Chart, { code: ringCode(title, remaining, size, live ? weight : 2), language: "buzz-chart" })),
      h("span", {
        style: {
          position: "absolute", inset: 0, display: "grid", placeItems: "center",
          // Sized with the ring, not the text setting, so the number always fits.
          fontSize: 7 + Math.round(size / 9), lineHeight: 1, fontWeight: 500, fontVariantNumeric: "tabular-nums",
          color: live ? "var(--text-standard)" : "var(--text-metadata)",
        },
      }, live ? glance(remaining) : "–"),
    );
  }

  function UsageCard({ open, target }) {
    const quota = useQuota();
    const { providers: allProviders } = useProviders();
    const providers = quota.settings.showUnavailable
      ? allProviders
      : allProviders.filter(([name]) => quota.readings[name]?.lastGood);
    if (!providers.length) return h(Button, { type: "button", onClick: () => open(detailsPage) }, "Open usage details");

    return h("div", { style: { position: "relative", containerType: "inline-size" } },
      h("style", null, ringStyles + cardStyles + columnRules(providers.length)),
      h("div", {
        "data-usage-rings": "",
        style: { display: "grid", rowGap: "var(--space-3)", paddingBlock: "var(--space-2)" },
      }, providers.map(([name], index) => h(ProviderRing, {
        key: name,
        name,
        quota,
        open,
        current: index === 0 && target?.pluginId === pluginId,
      }))),
    );
  }

  function ProviderRing({ name, quota, open, current }) {
    const triggerRef = React.useRef(null);
    const pickerRef = React.useRef(null);
    const [pickerOpen, setPickerOpen] = React.useState(false);

    // WebKit can light-dismiss an automatic popover on the opening right-click.
    React.useEffect(() => {
      const picker = pickerRef.current;
      if (!pickerOpen || !picker) return;
      function dismiss(event) {
        if (picker.contains(event.target) || triggerRef.current?.contains(event.target)) return;
        picker.hidePopover();
        setPickerOpen(false);
      }
      function escape(event) {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        picker.hidePopover();
        setPickerOpen(false);
        triggerRef.current?.focus();
      }
      document.addEventListener("pointerdown", dismiss, true);
      document.addEventListener("keydown", escape, true);
      return () => {
        document.removeEventListener("pointerdown", dismiss, true);
        document.removeEventListener("keydown", escape, true);
      };
    }, [pickerOpen]);
    const account = quota.readings[name];
    const windows = account?.lastGood?.windows;
    const selectedId = quota.settings.displayWindows[name];
    const selected = selectedId ? windows?.find(({ id }) => id === selectedId) : tightest(windows);
    const remaining = selected?.remaining;
    const busy = quota.pending?.includes(name);
    const reading = selected ? `${glance(remaining)} left, ${windowLabel(selected)}`
      : selectedId ? "Selected limit unavailable" : "No reading";
    const hint = [
      reading,
      ...(windows ?? []).map((window) => `${windowLabel(window)} · ${resetLabel(window)}`),
      busy ? `Checking ${name}…` : providerStatus(name, account),
      windows?.length && "Right-click to choose a limit.",
    ].filter(Boolean).join("\n");
    const canChoose = Boolean(windows?.length);

    function openPicker(event, keyboard = false) {
      const picker = pickerRef.current;
      if (!picker?.showPopover) return;
      event.preventDefault();
      event.stopPropagation();
      const anchor = triggerRef.current.getBoundingClientRect();
      const fromPointer = !keyboard && Boolean(event.clientX || event.clientY);
      const x = fromPointer ? event.clientX : anchor.left;
      const y = fromPointer ? event.clientY : anchor.bottom;
      if (!picker.matches(":popover-open")) picker.showPopover();
      setPickerOpen(true);
      const edge = 8;
      picker.style.left = `${Math.max(edge, Math.min(x, innerWidth - picker.offsetWidth - edge))}px`;
      picker.style.top = `${Math.max(edge, Math.min(y, innerHeight - picker.offsetHeight - edge))}px`;
      (picker.querySelector('[aria-pressed="true"]') ?? picker.querySelector("button"))?.focus();
    }

    function choose(id) {
      const displayWindows = { ...state.settings.displayWindows };
      if (id) displayWindows[name] = id;
      else delete displayWindows[name];
      saveSettings({ displayWindows });
      pickerRef.current.hidePopover();
      setPickerOpen(false);
      triggerRef.current.focus();
    }

    const trigger = h("button", {
      ref: triggerRef,
      type: "button", "data-usage-open": "",
      "aria-label": `${name}, ${reading}. Open usage details`,
      "aria-current": current ? "page" : undefined,
      "aria-keyshortcuts": canChoose ? "Shift+F10" : undefined,
      title: ui?.Tooltip ? undefined : hint,
      onClick: () => {
        if (pickerOpen) {
          pickerRef.current.hidePopover();
          setPickerOpen(false);
        }
        open(detailsPage);
      },
      onContextMenu: canChoose ? openPicker : undefined,
      onKeyDown: canChoose ? (event) => {
        if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) openPicker(event, true);
      } : undefined,
    });
    return h("div", { style: { position: "relative", minWidth: 0 } },
      ui?.Tooltip ? h(ui.Tooltip, { content: h("span", { style: { whiteSpace: "pre-line" } }, hint) }, trigger) : trigger,
      h("div", {
        "aria-hidden": true,
        style: { position: "relative", pointerEvents: "none", display: "flex", flexDirection: "column", alignItems: "center", gap: "var(--space-1)" },
      },
        h(Ring, { title: name, remaining, size: 48, weight: 5, busy: busy && quota.manual }),
        h("span", {
          className: "text-caption",
          style: { ...clipped, color: remaining === undefined ? "var(--text-metadata)" : "var(--text-standard)" },
        }, name),
      ),
      canChoose && h("div", {
        ref: pickerRef, popover: "manual", role: "group", "aria-label": `${name} sidebar limit`,
        "data-usage-picker": "",
      }, [{ id: "", label: "Automatic (lowest remaining)" },
        ...windows.map((window) => ({ id: window.id, label: windowLabel(window) })),
      ].map(({ id, label }) => h("button", {
        key: id, type: "button", "aria-pressed": id === (selectedId ?? ""),
        onClick: () => choose(id),
      }, label))),
    );
  }

  function UsagePage() {
    const quota = useQuota();
    const { providers: rosterProviders } = useProviders();
    const providers = new Map(rosterProviders);
    for (const name of commands.keys()) {
      if (!providers.has(name)) providers.set(name, []);
    }
    const heading = { margin: 0, fontSize: "var(--text-label)", lineHeight: "var(--text-label--line-height)" };
    const note = { margin: 0, maxWidth: "65ch", color: "var(--text-subtle)", textWrap: "pretty" };

    return h("main", { style: { padding: "var(--space-panel-inset)", maxWidth: 720, margin: "0 auto" } },
      h("style", null, ringStyles),
      h("header", { style: { display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "var(--space-4)", marginBlockEnd: "var(--space-8)" } },
        h("div", { style: { minWidth: 0 } },
          h("h1", { style: { margin: "0 0 var(--space-1)", fontSize: "var(--text-heading)", lineHeight: "var(--text-heading--line-height)" } }, "Limit Gauge"),
          h("p", { role: "status", className: "text-body-sm", style: note }, quotaStatus(quota)),
        ),
        h(Button, { type: "button", size: "sm", onClick: () => refresh(true), disabled: quota.reading }, "Refresh"),
      ),
      [...providers].map(([name, members]) => {
        const account = quota.readings[name];
        const windows = account?.lastGood?.windows;
        const status = quota.pending?.includes(name) ? `Checking ${name}…` : providerStatus(name, account);
        const scope = name === "Codex" ? "For the Codex CLI account on this Mac."
          : name === "Gemini" ? "For Gemini models on the Antigravity CLI account on this Mac."
          : name === "Claude" ? "For the signed-in Claude Code account on this Mac."
          : undefined;
        return h("section", { key: name, "aria-label": name,
          style: { display: "grid", gap: "var(--space-3)", marginBlockEnd: "var(--space-8)" },
        },
          h("h2", { style: heading }, name),
          scope && h("p", { className: "text-body-sm", style: note }, scope),
          status && h("p", { className: "text-body-sm", style: note }, status),
          windows && h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 15rem), 1fr))", gap: "var(--space-4)" } },
            windows.map((window) => h("div", {
              key: window.id, style: { display: "flex", alignItems: "center", gap: "var(--space-4)" },
            },
              h(Ring, { title: windowLabel(window), remaining: window.remaining, size: 72, weight: 7 }),
              h("div", { style: { minWidth: 0 } },
                h("h3", { style: { margin: 0 } }, windowLabel(window)),
                h("p", { className: "text-body-sm", style: note }, resetLabel(window)),
              ),
            )),
          ),
          members.length > 0 && h("p", { className: "text-body-sm", style: note }, `Agents: ${members.join(", ")}`),
        );
      }),
    );
  }

  ctx.settingsCards?.register({ id: "usage-remaining", title: "Limit Gauge", component: UsageSettings });

  // The card opens this page, so it needs a navigation entry only without one.
  pages.register({ id: "main", title: "Limit Gauge", primary: !sidebar?.registerCard, component: UsagePage });
  sidebar?.registerCard?.({
    id: "usage-remaining",
    title: "Limit Gauge",
    component: UsageCard,
    actions: [{
      id: "refresh",
      label: "Refresh usage",
      icon: h("svg", {
        width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
        strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true,
      },
        h("path", { d: "M20 11a8.1 8.1 0 0 0 -15.5 -2m-.5 -4v4h4" }),
        h("path", { d: "M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4" })),
      onSelect: () => refresh(true),
    }],
  });
}
