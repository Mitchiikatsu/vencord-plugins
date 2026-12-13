/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { disableStyle, enableStyle, managedStyleRootNode } from "@api/Styles";
import { createAndAppendStyle } from "@utils/css";
import { Logger } from "@utils/Logger";
import definePlugin, { OptionType, PluginNative } from "@utils/types";
import { showToast } from "@webpack/common";

import animations from "./animations.css?managed";
import { disableStickerFly, enableStickerFly } from "./stickerFly";

const Native = VencordNative.pluginHelpers.SmoothCord as PluginNative<typeof import("./native")> | undefined;
const logger = new Logger("SmoothCord");

let style: HTMLStyleElement | null = null;
let observer: MutationObserver | null = null;
// Original values of every rule we shortened, so turning the setting off restores Discord's CSS exactly.
const originals = new Map<CSSStyleRule, { duration: string; delay: string; timing: string; }>();

// Native-app style curve: starts fast and settles gently, instead of Discord's mostly linear/ease fades
const PHOENIX_EASING = "cubic-bezier(0.2, 0, 0, 1)";

function seconds(time: string) {
    const t = time.trim();
    return t.endsWith("ms") ? parseFloat(t) / 1000 : parseFloat(t);
}

function clamp(list: string, max: number) {
    return list.split(",").map(t => seconds(t) > max ? `${max}s` : t.trim()).join(", ");
}

// Only touch transitions Discord already defines. Elements that don't animate stay instant, which matters:
// forcing a duration on everything makes virtualized lists (sticker/emoji pickers) measure mid-animation and loop.
function shortenRules(parent: CSSStyleSheet | CSSGroupingRule, max: number, easing: boolean) {
    let rules: CSSRuleList;
    try {
        rules = parent.cssRules;
    } catch {
        return; // cross-origin stylesheet
    }
    for (const rule of rules) {
        if (rule instanceof CSSGroupingRule) { shortenRules(rule, max, easing); continue; }
        if (!(rule instanceof CSSStyleRule)) continue;
        const { transitionDuration: duration, transitionDelay: delay, transitionTimingFunction: timing } = rule.style;
        if (!duration && !delay) continue;
        const newDuration = duration && clamp(duration, max);
        const newDelay = delay && clamp(delay, max);
        const newTiming = easing && duration ? PHOENIX_EASING : timing;
        if (newDuration === duration && newDelay === delay && newTiming === timing) continue;
        if (!originals.has(rule)) originals.set(rule, { duration, delay, timing });
        if (duration) rule.style.transitionDuration = newDuration;
        if (delay) rule.style.transitionDelay = newDelay;
        if (newTiming !== timing) rule.style.transitionTimingFunction = newTiming;
    }
}

function restoreRules() {
    for (const [rule, { duration, delay, timing }] of originals) {
        rule.style.transitionDuration = duration;
        rule.style.transitionDelay = delay;
        rule.style.transitionTimingFunction = timing;
    }
    originals.clear();
}

function handleSheet(node: Node) {
    if (!settings.store.snappyTransitions) return;
    const max = settings.store.transitionMs / 1000;
    const { phoenixEasing } = settings.store;
    if (node instanceof HTMLStyleElement && node.sheet) shortenRules(node.sheet, max, phoenixEasing);
    else if (node instanceof HTMLLinkElement && node.rel === "stylesheet") {
        if (node.sheet) shortenRules(node.sheet, max, phoenixEasing);
        else node.addEventListener("load", () => node.sheet && shortenRules(node.sheet, max, phoenixEasing), { once: true });
    }
}

function applyTransitions() {
    restoreRules();
    observer?.disconnect();
    observer = null;
    if (!settings.store.snappyTransitions) return;

    const max = settings.store.transitionMs / 1000;
    for (const sheet of document.styleSheets) {
        // leave Vencord's own styles alone, including our springy animations
        if (sheet.ownerNode && managedStyleRootNode.contains(sheet.ownerNode)) continue;
        shortenRules(sheet, max, settings.store.phoenixEasing);
    }
    logger.info(`Shortened ${originals.size} transition rules to at most ${settings.store.transitionMs} ms`);

    // Discord loads more CSS as you open new parts of the app.
    observer = new MutationObserver(muts => muts.forEach(m => m.addedNodes.forEach(handleSheet)));
    observer.observe(document.head, { childList: true });
}

const PERF_RULES = {
    // Background blur behind popups and overlays is one of the most expensive things Chromium draws.
    removeBlur: "* { backdrop-filter: none !important; }",
    // Looping animations (avatar decorations, profile effects, spinners) keep the GPU drawing frames nobody is looking at.
    pauseWhenIdle: "html.vc-sc-idle *, html.vc-sc-idle *::before, html.vc-sc-idle *::after { animation-play-state: paused !important; }",
    // While scrolling, every row passing under the cursor would restyle and repaint its hover state.
    quietScrolling: "html.vc-sc-scrolling [class*=\"scroller\" i] * { pointer-events: none !important; }"
} as const;

function applyPerfStyle() {
    style ??= createAndAppendStyle("vc-smoothcord", managedStyleRootNode);
    style.textContent = (Object.keys(PERF_RULES) as (keyof typeof PERF_RULES)[])
        .filter(key => settings.store[key])
        .map(key => PERF_RULES[key])
        .join("\n");
}

const SCROLL_SETTLE_MS = 150;
let scrollTimer: ReturnType<typeof setTimeout> | undefined;

function endScrolling() {
    scrollTimer = undefined;
    document.documentElement.classList.remove("vc-sc-scrolling");
}

function onScrollActivity() {
    if (scrollTimer) clearTimeout(scrollTimer);
    else document.documentElement.classList.add("vc-sc-scrolling");
    scrollTimer = setTimeout(endScrolling, SCROLL_SETTLE_MS);
}

async function applyGpu() {
    if (!settings.store.preferDedicatedGpu || !await Native?.ensureDedicatedGpu()) return;
    showToast({ text: "SmoothCord: Discord will use your dedicated GPU after you fully restart it", variant: "success" });
}

const TRIM_AFTER_MS = 60_000;
let trimTimer: ReturnType<typeof setTimeout> | undefined;

async function trimNow() {
    const before = await Native?.getMemoryMB();
    (window as any).DiscordNative?.processUtils?.purgeMemory?.();
    await Native?.trimMemory();
    logger.info(`Trimmed memory in the background: ${before} MB -> ${await Native?.getMemoryMB()} MB`);
}

function onBackground() {
    document.documentElement.classList.add("vc-sc-idle");
    clearTimeout(trimTimer);
    if (settings.store.trimInBackground) trimTimer = setTimeout(trimNow, TRIM_AFTER_MS);
}

function onForeground() {
    document.documentElement.classList.remove("vc-sc-idle");
    clearTimeout(trimTimer);
    trimTimer = undefined;
}

function onVisibility() {
    if (document.hidden) onBackground();
    else if (document.hasFocus()) onForeground();
}

function applyAnimations() {
    if (settings.store.phoenixAnimations) {
        enableStyle(animations);
        enableStickerFly();
    } else {
        disableStyle(animations);
        disableStickerFly();
    }
}

function applyThrottling() {
    Native?.setBackgroundThrottling(!settings.store.stayAwakeInBackground);
}

const settings = definePluginSettings({
    snappyTransitions: {
        type: OptionType.BOOLEAN,
        description: "Speed up Discord's hover effects, fades and tooltip delays (nothing is hidden, they just don't wait)",
        default: true,
        onChange: applyTransitions
    },
    transitionMs: {
        type: OptionType.SLIDER,
        description: "Longest a transition or tooltip delay may take, in milliseconds",
        markers: [0, 40, 80, 120, 160],
        default: 120,
        stickToMarkers: true,
        onChange: applyTransitions
    },
    phoenixEasing: {
        type: OptionType.BOOLEAN,
        description: "Use a native-app style easing curve (fast start, smooth settle) for every transition, like Discord's Phoenix app",
        default: true,
        onChange: applyTransitions
    },
    phoenixAnimations: {
        type: OptionType.BOOLEAN,
        description: "Add spring animations: stickers fly into the chat, menus cascade in, popouts float into focus, new messages, channel and member lists glide in, buttons and server icons give when pressed (follows Discord's Reduce Motion setting)",
        default: true,
        onChange: applyAnimations
    },
    removeBlur: {
        type: OptionType.BOOLEAN,
        description: "Turn off background blur behind popups and overlays (saves a lot of GPU work)",
        default: true,
        onChange: applyPerfStyle
    },
    pauseWhenIdle: {
        type: OptionType.BOOLEAN,
        description: "Pause looping animations (avatar decorations, profile effects, spinners) while Discord isn't the focused window",
        default: true,
        onChange: applyPerfStyle
    },
    quietScrolling: {
        type: OptionType.BOOLEAN,
        description: "Skip hover effects while you're scrolling, so scrolling through chats and lists stays smooth",
        default: true,
        onChange: applyPerfStyle
    },
    preferDedicatedGpu: {
        type: OptionType.BOOLEAN,
        description: "Make Windows run Discord on your dedicated graphics card on laptops with two GPUs, and keep it that way after Discord updates (uses more battery, needs a full restart)",
        default: true,
        onChange: applyGpu
    },
    trimInBackground: {
        type: OptionType.BOOLEAN,
        description: "Free up RAM after Discord has been in the background for a minute (it may take a moment to feel fully snappy again when you come back)",
        default: true,
        onChange: () => onForeground()
    },
    stayAwakeInBackground: {
        type: OptionType.BOOLEAN,
        description: "Keep Discord fully running while it's in the background, so it's instant when you switch back (uses a bit more battery)",
        default: false,
        onChange: applyThrottling
    }
});

export default definePlugin({
    name: "SmoothCord",
    description: "Makes the Discord app feel smooth and light: spring animations, native-style transitions, smoother scrolling, the dedicated GPU, and less CPU and RAM while it's in the background.",
    authors: [{ name: "Mitchikatsu", id: 0n }],
    tags: ["Appearance", "Utility"],
    settings,

    start() {
        applyTransitions();
        applyPerfStyle();
        applyAnimations();
        applyThrottling();
        applyGpu();
        document.addEventListener("wheel", onScrollActivity, { capture: true, passive: true });
        document.addEventListener("scroll", onScrollActivity, { capture: true, passive: true });
        window.addEventListener("blur", onBackground);
        window.addEventListener("focus", onForeground);
        document.addEventListener("visibilitychange", onVisibility);
        // Discord often starts behind other windows, which never fires a blur
        if (document.hidden || !document.hasFocus()) onBackground();
    },

    stop() {
        observer?.disconnect();
        observer = null;
        restoreRules();
        style?.remove();
        style = null;
        disableStyle(animations);
        Native?.setBackgroundThrottling(true);
        window.removeEventListener("blur", onBackground);
        window.removeEventListener("focus", onForeground);
        document.removeEventListener("visibilitychange", onVisibility);
        document.removeEventListener("wheel", onScrollActivity, { capture: true });
        document.removeEventListener("scroll", onScrollActivity, { capture: true });
        clearTimeout(scrollTimer);
        endScrolling();
        disableStickerFly();
        onForeground();
    }
});
