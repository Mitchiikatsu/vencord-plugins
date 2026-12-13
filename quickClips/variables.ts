/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Message } from "@vencord/discord-types";
import { ChannelStore, GuildStore, SelectedChannelStore, UserStore } from "@webpack/common";

import { promptForInputs } from "./components/InputPromptModal";

export const VARIABLE_HELP: [string, string][] = [
    ["{user}", "Name of the person you're replying to (or yourself)"],
    ["{mention}", "@mention of the person you're replying to"],
    ["{me}", "Your name"],
    ["{channel}", "#current-channel"],
    ["{server}", "Current server name"],
    ["{date}", "Today's date"],
    ["{time}", "Current time"],
    ["{clipboard}", "Whatever is on your clipboard"],
    ["{input:Label}", "Asks you for a value before inserting"]
];

const VAR_RE = /\{(user|mention|me|channel|server|date|time|clipboard|input:[^}]{1,60})\}/gi;

export function hasVariables(text: string) {
    VAR_RE.lastIndex = 0;
    return VAR_RE.test(text);
}

export interface VariableContext {
    channelId?: string;
    /** Message being replied to (reply-aware clips) */
    target?: Message;
}

/**
 * Fill in variables. Resolves to null if the user cancelled an {input:...} prompt.
 * Unknown {things} are left untouched so ordinary braces in copypastas survive.
 */
export async function expandVariables(text: string, ctx: VariableContext = {}): Promise<string | null> {
    if (!hasVariables(text)) return text;

    const labels = [...new Set([...text.matchAll(/\{input:([^}]{1,60})\}/gi)].map(m => m[1].trim()))];
    let inputs: Record<string, string> = {};
    if (labels.length) {
        const res = await promptForInputs(labels);
        if (!res) return null;
        inputs = res;
    }

    const needsClipboard = /\{clipboard\}/i.test(text);
    let clipboard = "";
    if (needsClipboard) {
        try { clipboard = await navigator.clipboard.readText(); } catch { clipboard = ""; }
    }

    const me = UserStore.getCurrentUser();
    const channelId = ctx.channelId ?? SelectedChannelStore.getChannelId();
    const channel = channelId ? ChannelStore.getChannel(channelId) : undefined;
    const guild = channel?.guild_id ? GuildStore.getGuild(channel.guild_id) : undefined;
    const target = ctx.target?.author;
    const now = new Date();

    return text.replace(VAR_RE, (whole, key: string) => {
        const k = key.toLowerCase();
        if (k.startsWith("input:")) return inputs[key.slice(6).trim()] ?? "";
        switch (k) {
            case "user": return target ? (target.globalName || target.username) : (me?.globalName || me?.username || "");
            case "mention": return target ? `<@${target.id}>` : "";
            case "me": return me?.globalName || me?.username || "";
            case "channel": return channel ? `<#${channel.id}>` : "";
            case "server": return guild?.name ?? "";
            case "date": return now.toLocaleDateString();
            case "time": return now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
            case "clipboard": return clipboard;
            default: return whole;
        }
    });
}
