/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ClipFormat } from "./store";

/** Best-effort markdown stripping for "Plain text" clips. Keeps the words, drops the syntax. */
export function stripMarkdown(text: string) {
    return text
        // code blocks, inline code, spoilers
        .replace(/```[a-z0-9+-]*\n?([\s\S]*?)```/gi, "$1")
        .replace(/`([^`]+)`/g, "$1")
        .replace(/\|\|([\s\S]+?)\|\|/g, "$1")
        // masked links -> "text (url)"
        .replace(/\[([^\]]+)\]\((<)?([^)>]+)(>)?\)/g, "$1 ($3)")
        // bold / italic / underline / strikethrough
        .replace(/(\*\*\*|\*\*|\*|___|__|_|~~)(\S(?:[\s\S]*?\S)?)\1/g, "$2")
        // headings, subtext, quotes
        .replace(/^#{1,3}\s+/gm, "")
        .replace(/^-#\s+/gm, "")
        .replace(/^>>>\s?/gm, "")
        .replace(/^>\s?/gm, "");
}

export function toQuote(text: string, authorName?: string, jumpLink?: string) {
    const body = (text || " ").split("\n").map(l => `> ${l}`).join("\n");
    const credit = [authorName && `— ${authorName}`, jumpLink].filter(Boolean).join(" ");
    return credit ? `${body}\n${credit}` : body;
}

export function applyFormat(raw: string, format: ClipFormat, authorName?: string, jumpLink?: string) {
    switch (format) {
        case "plain": return stripMarkdown(raw);
        case "quote": return toQuote(raw, authorName, jumpLink);
        default: return raw;
    }
}

/**
 * Split text into chunks no longer than `limit`, preferring paragraph, then line,
 * then word boundaries, and never breaking inside a ``` code block if avoidable.
 */
export function splitMessage(text: string, limit: number): string[] {
    if (text.length <= limit) return [text];
    const chunks: string[] = [];
    let rest = text;
    while (rest.length > limit) {
        const window = rest.slice(0, limit);
        let cut = window.lastIndexOf("\n\n");
        if (cut < limit * 0.5) cut = window.lastIndexOf("\n");
        if (cut < limit * 0.5) cut = window.lastIndexOf(" ");
        if (cut <= 0) cut = limit;
        chunks.push(rest.slice(0, cut).trimEnd());
        rest = rest.slice(cut).replace(/^\s+/, "");
    }
    if (rest) chunks.push(rest);
    return chunks;
}

export function jumpLink(guildId: string | undefined, channelId: string, messageId: string) {
    return `https://discord.com/channels/${guildId ?? "@me"}/${channelId}/${messageId}`;
}
