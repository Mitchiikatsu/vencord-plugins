/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { copyToClipboard } from "@utils/clipboard";
import { insertTextIntoChatInputBox, sendMessage } from "@utils/discord";
import { Message } from "@vencord/discord-types";
import { ChannelStore, FluxDispatcher, NavigationRouter, SelectedChannelStore, showToast } from "@webpack/common";

import { openMediaUnavailableModal } from "./components/MediaUnavailableModal";
import { openSplitModal } from "./components/SplitModal";
import { attachBlob, copyImageBlob, fetchBlob, resolveMedia } from "./media";
import { messageLimit, settings } from "./settings";
import { Clip, getClip, markUsed, updateClip } from "./store";
import { splitMessage } from "./transforms";
import { expandVariables } from "./variables";

export type UseMode = "copy" | "insert" | "send";

export interface UseContext {
    /** Message to reply to (reply-aware clips) */
    target?: Message;
    channelId?: string;
}

/** Click = copy, Shift = insert, Ctrl/Cmd = send (only if enabled; otherwise insert). */
export function modeFromEvent(e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; }, fallback: UseMode = "copy"): UseMode {
    if (e.ctrlKey || e.metaKey) return settings.store.allowCtrlClickSend ? "send" : "insert";
    if (e.shiftKey) return "insert";
    return fallback;
}

interface Built {
    text: string;
    blobs: { blob: Blob; filename: string; }[];
}

/** Resolve variables + media into final text. Returns null if cancelled or media is unavailable. */
export async function buildClip(clip: Clip, ctx: UseContext): Promise<Built | null> {
    const text = await expandVariables(clip.content, { channelId: ctx.channelId, target: ctx.target });
    if (text == null) return null;

    const links: string[] = [];
    const blobs: Built["blobs"] = [];
    let broken = false;

    for (let i = 0; i < clip.media.length; i++) {
        // Re-read: resolveMedia may have updated the stored URL of a previous item.
        const current = getClip(clip.id) ?? clip;
        const res = await resolveMedia(current, i);
        if (!res.ok) { broken = true; continue; }
        if ("blob" in res) blobs.push({ blob: res.blob, filename: current.media[i].filename ?? `clip-media-${i + 1}` });
        else links.push(res.url);
    }

    if (broken) {
        await updateClip(clip.id, { mediaBroken: true });
        openMediaUnavailableModal(getClip(clip.id) ?? clip);
        return null;
    }

    return {
        text: [text, ...links].filter(s => s.trim()).join("\n"),
        blobs
    };
}

export function jumpToSource(clip: Clip) {
    const src = clip.source;
    if (!src) {
        showToast({ text: "This clip wasn't saved from a message, so it has no source.", variant: "critical" });
        return false;
    }
    // Older clips may lack the server id; look it up if the channel is known. DMs use "@me".
    const guildId = src.guildId ?? ChannelStore.getChannel(src.channelId)?.guild_id ?? "@me";
    NavigationRouter.transitionToGuild(guildId, src.channelId, src.messageId);
    return true;
}

function replyTo(target: Message) {
    const channel = ChannelStore.getChannel(target.channel_id);
    if (!channel) return;
    FluxDispatcher.dispatch({
        type: "CREATE_PENDING_REPLY",
        channel,
        message: target,
        shouldMention: true,
        showMentionToggle: channel.guild_id != null
    });
}

export async function runClip(clip: Clip, mode: UseMode, ctx: UseContext = {}) {
    const channelId = ctx.target?.channel_id ?? ctx.channelId ?? SelectedChannelStore.getChannelId();
    if (mode === "send" && !settings.store.allowCtrlClickSend) mode = "insert";

    const built = await buildClip(clip, { ...ctx, channelId });
    if (!built) return;
    const { text, blobs } = built;

    const limit = messageLimit();
    const tooLong = text.length > limit;

    if (mode === "copy") {
        // Single image clip and the "copy actual image" setting: put the picture itself on the clipboard.
        if (settings.store.copyImageToClipboard && clip.type === "media" && clip.media.length === 1 && !clip.content.trim()) {
            const blob = blobs[0]?.blob ?? (text ? await fetchBlob(text) : null);
            if (blob && await copyImageBlob(blob)) {
                await markUsed(clip.id);
                showToast({ text: `Copied image: ${clip.name}`, variant: "success" });
                return;
            }
        }
        if (blobs.length && !text) {
            if (await copyImageBlob(blobs[0].blob)) {
                await markUsed(clip.id);
                showToast({ text: `Copied image (saved copy): ${clip.name}`, variant: "success" });
            } else {
                showToast({ text: "This media only exists as a saved copy. Shift+click to attach it instead.", variant: "critical" });
            }
            return;
        }
        if (tooLong && settings.store.warnLongMessages) {
            openSplitModal(clip.name, splitMessage(text, limit), "copy");
            await markUsed(clip.id);
            return;
        }
        await copyToClipboard(text);
        await markUsed(clip.id);
        showToast({
            text: blobs.length ? `Copied text: ${clip.name} (Shift+click to also attach the saved media)` : `Copied: ${clip.name}`,
            variant: "success"
        });
        return;
    }

    if (!channelId) {
        showToast({ text: "Open a channel first", variant: "critical" });
        return;
    }

    if (ctx.target) replyTo(ctx.target);

    if (mode === "insert") {
        if (tooLong && settings.store.warnLongMessages) {
            openSplitModal(clip.name, splitMessage(text, limit), "insert");
        } else if (text) {
            insertTextIntoChatInputBox(text + " ");
        }
        for (const b of blobs) attachBlob(b.blob, b.filename, channelId);
        await markUsed(clip.id);
        showToast({ text: `Inserted: ${clip.name}`, variant: "success" });
        return;
    }

    // mode === "send" (explicit Ctrl+click / Ctrl+Enter, enabled in settings)
    const parts = tooLong ? splitMessage(text, limit) : [text];
    const options = ctx.target ? {
        messageReference: { guild_id: ChannelStore.getChannel(channelId)?.guild_id ?? undefined, channel_id: channelId, message_id: ctx.target.id },
        allowedMentions: { parse: ["users", "roles", "everyone"], replied_user: true }
    } : {};
    if (blobs.length) {
        // Files can't be sent directly; attach them and let the user press Enter.
        for (const b of blobs) attachBlob(b.blob, b.filename, channelId);
        if (text) insertTextIntoChatInputBox(text + " ");
        showToast({ text: "Saved media attached. Press Enter to send.", variant: "default" });
        await markUsed(clip.id);
        return;
    }
    for (let i = 0; i < parts.length; i++) {
        if (!parts[i].trim()) continue;
        // Only the first part carries the reply.
        await sendMessage(channelId, { content: parts[i] }, true, i === 0 ? options as any : {});
    }
    await markUsed(clip.id);
    showToast({ text: parts.length > 1 ? `Sent in ${parts.length} parts: ${clip.name}` : `Sent: ${clip.name}`, variant: "success" });
}
