/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as DataStore from "@api/DataStore";
import { Logger } from "@utils/Logger";

export const logger = new Logger("QuickClips");

export const SCHEMA_VERSION = 1;
const DATA_KEY = "QuickClips_data";

export type ClipType = "text" | "media" | "mixed";
export type ClipFormat = "raw" | "plain" | "quote";

export interface ClipMedia {
    /** URL as it was when saved (may be a signed, expiring Discord CDN URL) */
    url: string;
    /** "image" | "video" | "gif" | "sticker" | "file" */
    kind: string;
    filename?: string;
    contentType?: string;
    /** Discord attachment/embed: true if the URL is a signed CDN URL that expires */
    expiring: boolean;
    /** Key in the media blob store, if a local copy was saved */
    cacheKey?: string;
    cacheSize?: number;
    /** Direct image/video URL for thumbnails (e.g. the mp4 behind a Tenor link) */
    preview?: string;
    width?: number;
    height?: number;
}

export interface ClipSource {
    guildId?: string;
    channelId: string;
    messageId: string;
}

export interface Clip {
    id: string;
    type: ClipType;
    name: string;
    /** Optional trigger for inline expansion, e.g. "bruh" for ;bruh */
    trigger?: string;
    /** Text exactly as it will be inserted (already formatted) */
    content: string;
    media: ClipMedia[];
    format: ClipFormat;
    tags: string[];
    folder?: string;
    pinned: boolean;
    source?: ClipSource;
    author?: { id: string; name: string; };
    createdAt: number;
    lastUsedAt?: number;
    useCount: number;
    /** Set when media could not be resolved last time it was used */
    mediaBroken?: boolean;
}

interface StoredData {
    version: number;
    clips: Clip[];
}

let clips: Clip[] = [];
let loaded = false;
const listeners = new Set<() => void>();

export function subscribe(fn: () => void) {
    listeners.add(fn);
    return () => void listeners.delete(fn);
}

function emit() {
    for (const fn of listeners) {
        try { fn(); } catch (e) { logger.error("listener failed", e); }
    }
}

export function getClips(): readonly Clip[] {
    return clips;
}

export function getClip(id: string) {
    return clips.find(c => c.id === id);
}

/** Bring any older / partial / damaged record up to the current shape. Returns null if unusable. */
function normalizeClip(raw: any): Clip | null {
    if (!raw || typeof raw !== "object") return null;
    if (typeof raw.content !== "string" && !Array.isArray(raw.media)) return null;

    const media: ClipMedia[] = Array.isArray(raw.media)
        ? raw.media
            .filter((m: any) => m && typeof m.url === "string")
            .map((m: any) => ({
                url: m.url,
                kind: typeof m.kind === "string" ? m.kind : "file",
                filename: m.filename,
                contentType: m.contentType,
                expiring: !!m.expiring,
                cacheKey: m.cacheKey,
                cacheSize: m.cacheSize,
                preview: typeof m.preview === "string" ? m.preview : undefined,
                width: m.width,
                height: m.height
            }))
        : [];

    const content = typeof raw.content === "string" ? raw.content : "";
    const type: ClipType = raw.type === "text" || raw.type === "media" || raw.type === "mixed"
        ? raw.type
        : inferType(content, media);

    return {
        id: typeof raw.id === "string" ? raw.id : makeId(),
        type,
        name: typeof raw.name === "string" && raw.name.trim() ? raw.name : "Untitled clip",
        trigger: typeof raw.trigger === "string" && raw.trigger ? raw.trigger : undefined,
        content,
        media,
        format: raw.format === "plain" || raw.format === "quote" ? raw.format : "raw",
        tags: Array.isArray(raw.tags) ? raw.tags.filter((t: any) => typeof t === "string") : [],
        folder: typeof raw.folder === "string" && raw.folder ? raw.folder : undefined,
        pinned: !!raw.pinned,
        source: raw.source && typeof raw.source.channelId === "string" && typeof raw.source.messageId === "string"
            ? { guildId: raw.source.guildId, channelId: raw.source.channelId, messageId: raw.source.messageId }
            : undefined,
        author: raw.author && typeof raw.author.id === "string"
            ? { id: raw.author.id, name: String(raw.author.name ?? "") }
            : undefined,
        createdAt: typeof raw.createdAt === "number" ? raw.createdAt : Date.now(),
        lastUsedAt: typeof raw.lastUsedAt === "number" ? raw.lastUsedAt : undefined,
        useCount: typeof raw.useCount === "number" ? raw.useCount : 0,
        mediaBroken: !!raw.mediaBroken
    };
}

export function inferType(content: string, media: ClipMedia[]): ClipType {
    if (media.length && content.trim()) return "mixed";
    if (media.length) return "media";
    return "text";
}

/** Migrations: add a case per version bump. v0 = a bare array from early builds. */
function migrate(raw: any): StoredData {
    if (Array.isArray(raw)) raw = { version: 0, clips: raw };
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.clips)) {
        throw new Error("Unrecognised QuickClips data");
    }
    if (typeof raw.version !== "number" || raw.version > SCHEMA_VERSION) {
        logger.warn(`Data has version ${raw.version}, expected <= ${SCHEMA_VERSION}. Loading what can be read.`);
    }
    // v0 -> v1: no structural changes beyond normalisation.
    return { version: SCHEMA_VERSION, clips: raw.clips };
}

export async function loadClips() {
    try {
        const raw = await DataStore.get(DATA_KEY);
        if (raw == null) {
            clips = [];
        } else {
            const data = migrate(raw);
            const out: Clip[] = [];
            let dropped = 0;
            for (const c of data.clips) {
                const n = normalizeClip(c);
                if (n) out.push(n); else dropped++;
            }
            clips = out;
            if (dropped) logger.warn(`Dropped ${dropped} unreadable clip(s) while loading.`);
            if (raw.version !== SCHEMA_VERSION || dropped) await persist();
        }
    } catch (e) {
        logger.error("Could not read saved clips; backing up the raw data and starting empty.", e);
        try {
            const raw = await DataStore.get(DATA_KEY);
            await DataStore.set(`${DATA_KEY}_corrupt_${Date.now()}`, raw);
        } catch { /* nothing more we can do */ }
        clips = [];
    }
    loaded = true;
    emit();
}

export function isLoaded() {
    return loaded;
}

async function persist() {
    const data: StoredData = { version: SCHEMA_VERSION, clips };
    await DataStore.set(DATA_KEY, data);
}

export function makeId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** Returns a name that doesn't collide with an existing clip (case-insensitive). */
export function uniqueName(name: string, ignoreId?: string) {
    const base = name.trim() || "Untitled clip";
    const taken = new Set(clips.filter(c => c.id !== ignoreId).map(c => c.name.toLowerCase()));
    if (!taken.has(base.toLowerCase())) return base;
    for (let i = 2; ; i++) {
        const candidate = `${base} (${i})`;
        if (!taken.has(candidate.toLowerCase())) return candidate;
    }
}

export function findByTrigger(trigger: string) {
    const t = trigger.toLowerCase();
    return clips.find(c => c.trigger?.toLowerCase() === t);
}

export async function addClip(clip: Clip) {
    clips = [clip, ...clips];
    emit();
    await persist();
}

export async function updateClip(id: string, patch: Partial<Clip>) {
    clips = clips.map(c => c.id === id ? { ...c, ...patch } : c);
    emit();
    await persist();
}

export async function removeClip(id: string) {
    clips = clips.filter(c => c.id !== id);
    emit();
    await persist();
}

export async function restoreClip(clip: Clip) {
    if (getClip(clip.id)) return;
    clips = [clip, ...clips];
    emit();
    await persist();
}

export async function markUsed(id: string) {
    const c = getClip(id);
    if (!c) return;
    await updateClip(id, { useCount: c.useCount + 1, lastUsedAt: Date.now() });
}

/** Frecency: recent uses count more. Half-life of one week. */
export function frecency(c: Clip, now = Date.now()) {
    if (!c.useCount || !c.lastUsedAt) return 0;
    const ageDays = (now - c.lastUsedAt) / 86_400_000;
    return c.useCount * Math.pow(0.5, ageDays / 7);
}

export function sortClips(list: readonly Clip[]) {
    const now = Date.now();
    return [...list].sort((a, b) =>
        Number(b.pinned) - Number(a.pinned)
        || frecency(b, now) - frecency(a, now)
        || b.createdAt - a.createdAt
    );
}

export function getFolders() {
    return [...new Set(clips.map(c => c.folder).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b));
}

/* ---------------- import / export ---------------- */

export interface ExportFile {
    app: "QuickClips";
    version: number;
    exportedAt: string;
    clips: Clip[];
    /** cacheKey -> data URL, only when exported with media */
    media?: Record<string, string>;
}

export function buildExport(withMedia: Record<string, string> | undefined): ExportFile {
    return { app: "QuickClips", version: SCHEMA_VERSION, exportedAt: new Date().toISOString(), clips, media: withMedia };
}

/** Merges imported clips. Clips whose id already exists are skipped. Returns counts. */
export async function importClips(raw: any): Promise<{ added: number; skipped: number; file: ExportFile; }> {
    const list = Array.isArray(raw) ? raw : raw?.clips;
    if (!Array.isArray(list)) throw new Error("This file doesn't contain any clips.");
    let added = 0, skipped = 0;
    const existing = new Set(clips.map(c => c.id));
    const incoming: Clip[] = [];
    for (const r of list) {
        const n = normalizeClip(r);
        if (!n || existing.has(n.id)) { skipped++; continue; }
        n.name = uniqueName(n.name);
        if (n.trigger && findByTrigger(n.trigger)) n.trigger = undefined;
        incoming.push(n);
        existing.add(n.id);
        added++;
    }
    clips = [...incoming, ...clips];
    emit();
    await persist();
    return { added, skipped, file: raw };
}
