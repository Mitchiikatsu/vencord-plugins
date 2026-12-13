/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { PluginNative } from "@utils/types";
import { showToast } from "@webpack/common";

import { settings } from "./settings";
import { logger } from "./store";

const Native = VencordNative.pluginHelpers.QuickClips as PluginNative<typeof import("./native")>;

export const canScreenshot = () => IS_DISCORD_DESKTOP && !!Native;

// Very tall captures are split into several images so the canvas stays within Chromium's limits.
const MAX_PAGE_PX = 12000;
const MAX_STEPS = 400;

const nextFrame = () => new Promise(r => requestAnimationFrame(() => r(null)));
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export interface ScreenshotPart {
    fileName: string;
    blob: Blob;
}

export interface Screenshot {
    parts: ScreenshotPart[];
    messageCount: number;
}

const messageSelector = (channelId: string) => `[id^="chat-messages-${channelId}-"]`;

function messageEl(channelId: string, messageId: string) {
    return document.getElementById(`chat-messages-${channelId}-${messageId}`);
}

// The newest message of the channel that's currently loaded.
export function lastLoadedMessageId(channelId: string) {
    const all = document.querySelectorAll(messageSelector(channelId));
    return all[all.length - 1]?.id.split("-").pop();
}

function scrollParent(el: HTMLElement) {
    for (let p = el.parentElement; p; p = p.parentElement) {
        const { overflowY } = getComputedStyle(p);
        if (overflowY === "auto" || overflowY === "scroll") return p;
    }
    return null;
}

async function captureWindow() {
    const png = await Native.capture();
    return createImageBitmap(new Blob([png as BlobPart], { type: "image/png" }));
}

function pageWriter(width: number) {
    const pages: HTMLCanvasElement[] = [];
    let height = 0;

    return {
        draw(bmp: ImageBitmap, sx: number, sy: number, sh: number) {
            for (let done = 0; done < sh;) {
                const index = Math.floor(height / MAX_PAGE_PX);
                const offset = height % MAX_PAGE_PX;
                pages[index] ??= Object.assign(document.createElement("canvas"), { width, height: MAX_PAGE_PX });
                const n = Math.min(sh - done, MAX_PAGE_PX - offset);
                pages[index].getContext("2d")!.drawImage(bmp, sx, sy + done, width, n, 0, offset, width, n);
                done += n;
                height += n;
            }
        },
        async finish() {
            const lastHeight = height - (pages.length - 1) * MAX_PAGE_PX;
            const last = pages[pages.length - 1];
            if (last && lastHeight < MAX_PAGE_PX) {
                const trimmed = Object.assign(document.createElement("canvas"), { width, height: lastHeight });
                trimmed.getContext("2d")!.drawImage(last, 0, 0);
                pages[pages.length - 1] = trimmed;
            }
            return Promise.all(pages.map(c => new Promise<Blob>((resolve, reject) =>
                c.toBlob(b => b ? resolve(b) : reject(new Error("couldn't encode the image")), "image/png"))));
        }
    };
}

// Captures every message from one to another (inclusive, either order) as drawn on screen,
// scrolling through the chat and stitching the views so ranges taller than the window work.
export async function screenshotRange(channelId: string, fromId: string, toId: string, label: string): Promise<Screenshot | null> {
    if (!canScreenshot()) {
        showToast({ text: "Screenshots only work in the Discord desktop app.", variant: "critical" });
        return null;
    }
    const a = messageEl(channelId, fromId);
    const b = messageEl(channelId, toId);
    if (!a || !b) {
        showToast({ text: "Both messages need to be loaded in the open chat. Scroll to them and try again.", variant: "critical" });
        return null;
    }
    const [firstId, lastId] = a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_PRECEDING ? [toId, fromId] : [fromId, toId];
    const scroller = scrollParent(a);
    if (!scroller) {
        showToast({ text: "Couldn't find the chat scroller.", variant: "critical" });
        return null;
    }

    const all = [...document.querySelectorAll(messageSelector(channelId))];
    const messageCount = all.indexOf(messageEl(channelId, lastId)!) - all.indexOf(messageEl(channelId, firstId)!) + 1;
    if (messageCount > 1) showToast({ text: `Capturing ${messageCount} messages… don't scroll until it's done.`, variant: "default" });

    const restoreScroll = scroller.scrollTop;
    document.body.classList.add("vc-qclips-capturing");
    try {
        let writer: ReturnType<typeof pageWriter> | undefined;
        let progress = 0; // CSS px of the range captured so far

        for (let step = 0; ; step++) {
            if (step >= MAX_STEPS) throw new Error("the range is too long");

            const first = messageEl(channelId, firstId);
            const last = messageEl(channelId, lastId);
            if (!first || !last) throw new Error("Discord unloaded some of the messages while scrolling. Try a shorter range.");
            if (first.getBoundingClientRect().top + progress >= last.getBoundingClientRect().bottom - 0.5) break;

            // Bring the next uncaptured row to the top of the chat (scrolling by a delta works for any scroller direction).
            scroller.scrollTop += first.getBoundingClientRect().top + progress - scroller.getBoundingClientRect().top;
            await sleep(step === 0 ? 150 : 120);
            await nextFrame();
            await nextFrame();

            const firstRect = messageEl(channelId, firstId)?.getBoundingClientRect();
            const lastRect = messageEl(channelId, lastId)?.getBoundingClientRect();
            if (!firstRect || !lastRect) throw new Error("Discord unloaded some of the messages while scrolling. Try a shorter range.");

            const box = scroller.getBoundingClientRect();
            const viewTop = Math.max(box.top, 0);
            const viewBottom = Math.min(box.top + scroller.clientHeight, window.innerHeight);
            const from = firstRect.top + progress;
            const to = Math.min(lastRect.bottom, viewBottom);
            if (from < viewTop - 1 || to - from < 1) throw new Error("couldn't scroll to the messages");

            const bmp = await captureWindow();
            const scale = bmp.width / window.innerWidth;
            writer ??= pageWriter(Math.round(firstRect.width * scale));
            const sy = Math.round(from * scale);
            writer.draw(bmp, Math.round(firstRect.left * scale), sy, Math.round(to * scale) - sy);
            bmp.close();
            progress += to - from;
        }

        if (!writer) throw new Error("nothing was captured");
        const blobs = await writer.finish();
        const base = label.replace(/[^\w-]+/g, "_").slice(0, 32) || "messages";
        const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
        return {
            messageCount,
            parts: blobs.map((blob, i) => ({
                blob,
                fileName: blobs.length > 1 ? `${base}_${stamp}_${i + 1}.png` : `${base}_${stamp}.png`
            }))
        };
    } catch (e) {
        logger.error("Screenshot failed", e);
        showToast({ text: `Screenshot failed: ${e instanceof Error ? e.message : e}`, variant: "critical" });
        return null;
    } finally {
        document.body.classList.remove("vc-qclips-capturing");
        scroller.scrollTop = restoreScroll;
    }
}

// Writes the PNGs to the screenshot folder, if enabled, and returns the saved paths.
export async function saveScreenshotFiles(parts: ScreenshotPart[]) {
    if (!settings.store.saveScreenshotsToDisk) return [];
    const paths: string[] = [];
    for (const part of parts) {
        try {
            const data = new Uint8Array(await part.blob.arrayBuffer());
            paths.push(await Native.saveScreenshot(part.fileName, data, settings.store.screenshotFolder ?? ""));
        } catch (e) {
            logger.error("Saving screenshot file failed", e);
            showToast({ text: `Couldn't save ${part.fileName}: ${e instanceof Error ? e.message : e}`, variant: "critical" });
        }
    }
    return paths;
}
