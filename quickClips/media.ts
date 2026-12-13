/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as DataStore from "@api/DataStore";
import { Message } from "@vencord/discord-types";
import { ChannelStore, Constants, DraftType, RestAPI, UploadHandler } from "@webpack/common";

import { settings } from "./settings";
import { Clip, ClipMedia, ClipSource, getClips, logger, updateClip } from "./store";

const blobStore = DataStore.createStore("QuickClipsMedia", "blobs");

const DISCORD_CDN_HOSTS = new Set(["cdn.discordapp.com", "media.discordapp.net"]);
const STICKER_EXT: Record<number, string> = { 1: "png", 2: "png", 3: "json", 4: "gif" };

export function isDiscordCdn(url: string) {
    try {
        const u = new URL(url);
        return DISCORD_CDN_HOSTS.has(u.hostname) && /^\/(ephemeral-)?attachments\//.test(u.pathname);
    } catch {
        return false;
    }
}

/** Signed Discord CDN URLs carry an `ex` param: hex unix seconds when the link stops working. */
export function cdnExpiry(url: string): number | null {
    try {
        const ex = new URL(url).searchParams.get("ex");
        return ex ? parseInt(ex, 16) * 1000 : null;
    } catch {
        return null;
    }
}

// Discord links that have expired (or are about to) and need re-signing before they load.
export function needsRefresh(url: string | undefined) {
    return !!url && isDiscordCdn(url) && !isStillValid(url);
}

function isStillValid(url: string) {
    const ex = cdnExpiry(url);
    // Old-style unsigned links (no ex) no longer work for attachments, so treat them as expired.
    return ex != null && ex - Date.now() > 60_000;
}

function guessKind(contentType = "", url = ""): string {
    if (contentType.includes("gif") || /\.gif(\?|$)/i.test(url)) return "gif";
    if (contentType.startsWith("image/") || /\.(png|jpe?g|webp|avif)(\?|$)/i.test(url)) return "image";
    if (contentType.startsWith("video/") || /\.(mp4|webm|mov)(\?|$)/i.test(url)) return "video";
    return "file";
}

/** Everything in a message that can be re-posted as media. */
export function extractMedia(message: Message): ClipMedia[] {
    const out: ClipMedia[] = [];
    const seen = new Set<string>();
    const push = (m: ClipMedia) => {
        if (seen.has(m.url)) return;
        seen.add(m.url);
        out.push(m);
    };

    for (const a of message.attachments ?? []) {
        push({
            url: a.url,
            kind: guessKind(a.content_type, a.filename),
            filename: a.filename,
            contentType: a.content_type,
            expiring: isDiscordCdn(a.url),
            preview: a.proxy_url,
            width: a.width,
            height: a.height
        });
    }

    for (const e of message.embeds ?? []) {
        // Tenor / Giphy / other GIF sites: the page link is permanent and Discord re-embeds it when pasted.
        if (e.type === "gifv" && e.url) {
            push({
                url: e.url,
                kind: "gif",
                expiring: false,
                preview: e.video?.proxyURL ?? e.video?.url ?? e.thumbnail?.proxyURL ?? e.thumbnail?.url,
                width: e.video?.width ?? e.thumbnail?.width,
                height: e.video?.height ?? e.thumbnail?.height
            });
            continue;
        }
        if ((e.type === "image" || e.type === "video") && e.url) {
            push({
                url: e.url,
                kind: e.type === "video" ? "video" : guessKind(e.image?.contentType ?? e.thumbnail?.contentType, e.url),
                expiring: isDiscordCdn(e.url),
                preview: e.image?.proxyURL ?? e.thumbnail?.proxyURL ?? e.video?.proxyURL,
                width: e.image?.width ?? e.thumbnail?.width,
                height: e.image?.height ?? e.thumbnail?.height
            });
        }
    }

    for (const s of message.stickerItems ?? []) {
        const ext = STICKER_EXT[s.format_type as unknown as number] ?? "png";
        push({ url: `https://media.discordapp.net/stickers/${s.id}.${ext}`, kind: "sticker", filename: s.name, expiring: false });
    }

    return out;
}

/** Media for a right-clicked image/video: prefer the matching item from the message so we keep its metadata. */
export function mediaFromSrc(src: string, message?: Message): ClipMedia {
    const strip = (u: string) => { try { const x = new URL(u); return x.hostname + x.pathname; } catch { return u; } };
    if (message) {
        const target = strip(src).replace("media.discordapp.net", "cdn.discordapp.com");
        const match = extractMedia(message).find(m => strip(m.url).replace("media.discordapp.net", "cdn.discordapp.com") === target);
        if (match) return match;
    }
    return { url: src, kind: guessKind("", src), expiring: isDiscordCdn(src), preview: src };
}

/* ---------------- link refresh ---------------- */

function attachmentId(url: string) {
    // /attachments/<channel>/<attachmentId>/<filename>
    try { return new URL(url).pathname.split("/")[3]; } catch { return undefined; }
}

async function refreshFromMessage(src: ClipSource, oldUrl: string): Promise<string | null> {
    try {
        const res = await RestAPI.get({
            url: Constants.Endpoints.MESSAGES(src.channelId),
            query: { limit: 1, around: src.messageId },
            retries: 1
        });
        const msg = res?.body?.find?.((m: any) => m.id === src.messageId);
        if (!msg) return null;
        const id = attachmentId(oldUrl);
        const att = (msg.attachments ?? []).find((a: any) => a.id === id)
            ?? (msg.attachments ?? []).find((a: any) => oldUrl.includes(`/${a.filename}`));
        if (att?.url) return att.url;
        const emb = (msg.embeds ?? []).find((e: any) => e.url && attachmentId(e.url) === id);
        return emb?.url ?? null;
    } catch (e) {
        logger.warn("Refreshing from source message failed", e);
        return null;
    }
}

async function refreshViaEndpoint(oldUrl: string): Promise<string | null> {
    // Discord's own endpoint for re-signing attachment links.
    try {
        const res = await RestAPI.post({ url: "/attachments/refresh-urls", body: { attachment_urls: [oldUrl] } });
        return res?.body?.refreshed_urls?.[0]?.refreshed ?? null;
    } catch (e) {
        logger.warn("refresh-urls failed", e);
        return null;
    }
}

export type ResolvedMedia =
    | { ok: true; url: string; }
    | { ok: true; url: null; blob: Blob; }
    | { ok: false; };

const inFlight = new Map<string, Promise<ResolvedMedia>>();

// Get something usable for one media item: a working link, or the local copy.
// Concurrent calls for the same item share one request.
export function resolveMedia(clip: Clip, index: number): Promise<ResolvedMedia> {
    const key = `${clip.id}:${index}`;
    let p = inFlight.get(key);
    if (!p) {
        p = resolveMediaNow(clip, index).finally(() => inFlight.delete(key));
        inFlight.set(key, p);
    }
    return p;
}

async function resolveMediaNow(clip: Clip, index: number): Promise<ResolvedMedia> {
    const m = clip.media[index];
    if (!m) return { ok: false };
    // Local-only media (screenshots) has no link at all.
    if (!m.url) {
        const blob = m.cacheKey ? await getCachedBlob(m.cacheKey) : undefined;
        return blob ? { ok: true, url: null, blob } : { ok: false };
    }
    if (!m.expiring || isStillValid(m.url)) return { ok: true, url: m.url };

    let fresh: string | null = null;
    if (clip.source) fresh = await refreshFromMessage(clip.source, m.url);
    if (!fresh) fresh = await refreshViaEndpoint(m.url);

    if (fresh) {
        // The old preview link expired with the old URL, so drop it and let thumbnails use the fresh one.
        const media = clip.media.map((x, i) => i === index ? { ...x, url: fresh!, preview: needsRefresh(x.preview) ? undefined : x.preview } : x);
        await updateClip(clip.id, { media, mediaBroken: false });
        return { ok: true, url: fresh };
    }

    if (m.cacheKey) {
        const blob = await getCachedBlob(m.cacheKey);
        if (blob) return { ok: true, url: null, blob };
    }
    return { ok: false };
}

/* ---------------- local cache ---------------- */

export function cacheUsedBytes() {
    let total = 0;
    for (const c of getClips()) for (const m of c.media) total += m.cacheSize ?? 0;
    return total;
}

export async function getCachedBlob(key: string): Promise<Blob | undefined> {
    try {
        return await DataStore.get<Blob>(key, blobStore);
    } catch (e) {
        logger.error("Reading cached media failed", e);
        return undefined;
    }
}

export async function storeBlob(key: string, blob: Blob) {
    await DataStore.set(key, blob, blobStore);
}

export async function deleteCachedBlobs(clip: Clip) {
    for (const m of clip.media) {
        if (m.cacheKey) await DataStore.del(m.cacheKey, blobStore).catch(() => { });
    }
}

export type CacheResult = { media: ClipMedia[]; warnings: string[]; };

/** Save local copies of expiring Discord media, within the size limits. Never throws. */
export async function cacheExpiringMedia(clipId: string, media: ClipMedia[]): Promise<CacheResult> {
    const warnings: string[] = [];
    if (settings.store.discordMediaMode !== "cache") return { media, warnings };

    const maxTotal = Math.max(0, settings.store.cacheMaxMB) * 1024 * 1024;
    const maxFile = Math.max(0, settings.store.cacheMaxFileMB) * 1024 * 1024;
    let used = cacheUsedBytes();
    const out: ClipMedia[] = [];

    for (let i = 0; i < media.length; i++) {
        const m = media[i];
        if (!m.expiring) { out.push(m); continue; }
        try {
            const res = await fetch(m.url);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const blob = await res.blob();
            if (blob.size > maxFile) {
                warnings.push(`${m.filename ?? "File"} is over the ${settings.store.cacheMaxFileMB} MB per-file limit, so only its link was saved.`);
                out.push(m); continue;
            }
            if (used + blob.size > maxTotal) {
                warnings.push(`Local media storage is full (${settings.store.cacheMaxMB} MB). ${m.filename ?? "This file"} was saved as a link only. Delete some media clips or raise the limit.`);
                out.push(m); continue;
            }
            const key = `${clipId}_${i}`;
            await DataStore.set(key, blob, blobStore);
            used += blob.size;
            out.push({ ...m, cacheKey: key, cacheSize: blob.size });
        } catch (e) {
            logger.warn("Could not save a local copy", e);
            warnings.push(`Couldn't save a local copy of ${m.filename ?? "a file"}; it will refresh its link from the message instead.`);
            out.push(m);
        }
    }
    return { media: out, warnings };
}

export async function exportCachedMedia(): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    for (const c of getClips()) for (const m of c.media) {
        if (!m.cacheKey) continue;
        const blob = await getCachedBlob(m.cacheKey);
        if (blob) out[m.cacheKey] = await blobToDataUrl(blob);
    }
    return out;
}

export async function importCachedMedia(media: Record<string, string> | undefined) {
    if (!media) return 0;
    let n = 0;
    for (const [key, dataUrl] of Object.entries(media)) {
        try {
            const blob = await fetch(dataUrl).then(r => r.blob());
            await DataStore.set(key, blob, blobStore);
            n++;
        } catch (e) { logger.warn("Skipping unreadable media in import", e); }
    }
    return n;
}

function blobToDataUrl(blob: Blob) {
    return new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result as string);
        r.onerror = () => reject(r.error);
        r.readAsDataURL(blob);
    });
}

/* ---------------- using media ---------------- */

/** Attach a file to the current channel's message box (the user still presses Send). */
export function attachBlob(blob: Blob, filename: string, channelId: string) {
    const channel = ChannelStore.getChannel(channelId);
    if (!channel) return false;
    const file = new File([blob], filename, { type: blob.type });
    UploadHandler.promptToUpload([file], channel, DraftType.ChannelMessage);
    return true;
}

/** Copy a still image to the clipboard as an image. Returns false if not possible. */
export async function copyImageBlob(blob: Blob): Promise<boolean> {
    if (!blob.type.startsWith("image/") || blob.type === "image/gif") return false;
    try {
        let png = blob;
        if (blob.type !== "image/png") {
            const bitmap = await createImageBitmap(blob);
            const canvas = document.createElement("canvas");
            canvas.width = bitmap.width;
            canvas.height = bitmap.height;
            canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
            png = await new Promise<Blob>((res, rej) => canvas.toBlob(b => b ? res(b) : rej(new Error("toBlob failed")), "image/png"));
        }
        await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
        return true;
    } catch (e) {
        logger.warn("Copying image to clipboard failed", e);
        return false;
    }
}

export async function fetchBlob(url: string): Promise<Blob | null> {
    try {
        const r = await fetch(url);
        return r.ok ? await r.blob() : null;
    } catch {
        return null;
    }
}
