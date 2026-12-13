/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import { ChatBarButton, ChatBarButtonFactory } from "@api/ChatButtons";
import { ApplicationCommandInputType, ApplicationCommandOptionType, findOption, sendBotMessage } from "@api/Commands";
import { findGroupChildrenByChildId, NavContextMenuPatchCallback } from "@api/ContextMenu";
import { MessageSendListener } from "@api/MessageEvents";
import { ImageIcon, ReplyIcon, SearchIcon } from "@components/Icons";
import definePlugin from "@utils/types";
import { Message } from "@vencord/discord-types";
import { ChannelStore, Menu, showToast } from "@webpack/common";

import { buildClip, runClip } from "./actions";
import { CameraIcon, ClipIcon, FlagIcon, RangeIcon } from "./components/icons";
import { openPicker } from "./components/PickerModal";
import { openSaveModal } from "./components/SaveModal";
import { extractMedia, mediaFromSrc } from "./media";
import { canScreenshot, lastLoadedMessageId, screenshotRange } from "./screenshot";
import { messageLimit, settings } from "./settings";
import { findByTrigger, getClips, loadClips, sortClips } from "./store";

/* ---------------- helpers ---------------- */

function messageText(message: Message) {
    return message.content
        || message.messageSnapshots?.[0]?.message.content
        || message.embeds?.map(e => [e.rawTitle, e.rawDescription].filter(Boolean).join("\n")).filter(Boolean).join("\n\n")
        || "";
}

/** Highlighted text, but only if the highlight is inside this message. */
function selectionInMessage(message: Message) {
    const sel = document.getSelection();
    const text = sel?.toString().trim();
    if (!sel || !text || !sel.anchorNode) return "";
    const el = sel.anchorNode instanceof Element ? sel.anchorNode : sel.anchorNode.parentElement;
    const li = el?.closest?.("[id^='chat-messages-']");
    return li?.id.endsWith(message.id) ? text : "";
}

let rangeStart: { channelId: string; messageId: string; } | null = null;

async function takeScreenshotClip(message: Message, endId = message.id) {
    const author = message.author?.globalName || message.author?.username;
    const channel = ChannelStore.getChannel(message.channel_id);
    const single = endId === message.id;
    const shot = await screenshotRange(message.channel_id, message.id, endId, single ? author || "message" : channel?.name || "messages");
    if (!shot) return;
    if (!single) rangeStart = null;
    const name = shot.messageCount > 1
        ? `Screenshot: ${shot.messageCount} messages${channel?.name ? ` in #${channel.name}` : ""}`
        : author ? `Screenshot: ${author}` : "Screenshot";
    openSaveModal({
        message,
        text: "",
        name,
        screenshot: shot,
        media: shot.parts.map(p => ({ url: "", kind: "image", filename: p.fileName, contentType: "image/png", expiring: false, preview: URL.createObjectURL(p.blob) }))
    });
}

function screenshotMenu(message: Message) {
    const start = rangeStart?.channelId === message.channel_id ? rangeStart : null;
    const latestId = lastLoadedMessageId(message.channel_id);
    return (
        <Menu.MenuItem key="vc-qclips-screenshot" id="vc-qclips-screenshot" label="Screenshot as Clip" icon={CameraIcon}>
            <Menu.MenuItem id="vc-qclips-shot-one" label="This message" icon={CameraIcon} action={() => takeScreenshotClip(message)} />
            {latestId && latestId !== message.id && (
                <Menu.MenuItem id="vc-qclips-shot-to-end" label="From here to the latest message" icon={RangeIcon} action={() => takeScreenshotClip(message, latestId)} />
            )}
            {start && start.messageId !== message.id
                ? <Menu.MenuItem id="vc-qclips-shot-range" label="From the marked start to here" icon={RangeIcon} action={() => takeScreenshotClip(message, start.messageId)} />
                : (
                    <Menu.MenuItem
                        id="vc-qclips-shot-mark"
                        label={start ? "Marked as start" : "Mark as start…"}
                        icon={FlagIcon}
                        disabled={!!start}
                        action={() => {
                            rangeStart = { channelId: message.channel_id, messageId: message.id };
                            showToast({ text: "Start marked. Right-click the last message → Screenshot as Clip → From the marked start to here.", variant: "default", duration: 6000 });
                        }}
                    />
                )}
            {rangeStart && (
                <Menu.MenuItem id="vc-qclips-shot-clear" label="Clear marked start" action={() => { rangeStart = null; }} />
            )}
        </Menu.MenuItem>
    );
}

/* ---------------- context menus ---------------- */

const messageContextPatch: NavContextMenuPatchCallback = (children, props: { message?: Message; itemSrc?: string; itemHref?: string; }) => {
    const { message } = props;
    if (!message) return;

    const group = findGroupChildrenByChildId("copy-text", children) ?? findGroupChildrenByChildId("copy-link", children) ?? children;
    const selection = selectionInMessage(message);
    const text = messageText(message);
    const media = extractMedia(message);
    const mediaSrc = props.itemSrc ?? props.itemHref;

    const items = [
        <Menu.MenuItem
            key="vc-qclips-save"
            id="vc-qclips-save"
            label={selection ? "Save selection as Clip" : "Save as Clip"}
            icon={ClipIcon}
            disabled={!selection && !text && !media.length}
            action={() => openSaveModal({ message, text: selection || text, media: selection ? [] : media })}
        />
    ];

    if (canScreenshot()) items.push(screenshotMenu(message));

    if (mediaSrc && /^https?:/.test(mediaSrc)) {
        items.push(
            <Menu.MenuItem
                key="vc-qclips-save-media"
                id="vc-qclips-save-media"
                label="Save media as Clip"
                icon={ImageIcon}
                action={() => openSaveModal({ message, text: "", media: [mediaFromSrc(mediaSrc, message)] })}
            />
        );
    }

    if (getClips().length) {
        items.push(
            <Menu.MenuItem key="vc-qclips-reply" id="vc-qclips-reply" label="Reply with Clip" icon={ReplyIcon}>
                <Menu.MenuItem id="vc-qclips-reply-picker" label="Search all clips…" icon={SearchIcon} action={() => openPicker(message)} />
                {sortClips(getClips()).slice(0, 8).map(c => (
                    <Menu.MenuItem
                        key={c.id}
                        id={`vc-qclips-reply-${c.id}`}
                        label={c.name}
                        action={() => runClip(c, "insert", { target: message })}
                    />
                ))}
            </Menu.MenuItem>
        );
    }

    const idx = group.findIndex(c => c?.props?.id === "copy-text");
    group.splice(idx === -1 ? group.length : idx + 1, 0, ...items);
};

const imageContextPatch: NavContextMenuPatchCallback = (children, props: { src?: string; message?: Message; }) => {
    if (!props?.src) return;
    const group = findGroupChildrenByChildId("copy-native-link", children) ?? children;
    group.push(
        <Menu.MenuItem
            id="vc-qclips-save-image"
            label="Save media as Clip"
            icon={ClipIcon}
            action={() => openSaveModal({ message: props.message, text: "", media: [mediaFromSrc(props.src!, props.message)] })}
        />
    );
};

/* ---------------- chat bar ---------------- */

const ClipsButton: ChatBarButtonFactory = ({ isAnyChat }) => {
    if (!isAnyChat) return null;
    return (
        <ChatBarButton tooltip="QuickClips" onClick={() => openPicker()} buttonProps={{ "aria-haspopup": "dialog" }}>
            <ClipIcon />
        </ChatBarButton>
    );
};

/* ---------------- hotkey ---------------- */

function matchesHotkey(e: KeyboardEvent, combo: string) {
    const parts = combo.toLowerCase().split("+").map(p => p.trim()).filter(Boolean);
    if (!parts.length) return false;
    const key = parts.pop()!;
    const want = new Set(parts);
    if (want.has("ctrl") !== e.ctrlKey) return false;
    if (want.has("shift") !== e.shiftKey) return false;
    if (want.has("alt") !== e.altKey) return false;
    if ((want.has("meta") || want.has("cmd")) !== e.metaKey) return false;
    return e.key.toLowerCase() === key || e.code.toLowerCase() === `key${key}` || e.code.toLowerCase() === key;
}

function onKeyDown(e: KeyboardEvent) {
    const combo = settings.store.pickerHotkey?.trim();
    if (!combo || e.repeat || !matchesHotkey(e, combo)) return;
    e.preventDefault();
    e.stopPropagation();
    openPicker();
}

/* ---------------- inline triggers ---------------- */

function escapeRegex(s: string) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const expandTriggers: MessageSendListener = async (channelId, msg) => {
    if (!settings.store.enableInlineTriggers || !getClips().some(c => c.trigger)) return;
    const prefix = settings.store.triggerPrefix || ";";
    const re = new RegExp(`(^|\\s)${escapeRegex(prefix)}([\\w-]{1,32})(?=$|[\\s.,!?])`, "g");

    // Leave code blocks and inline code alone.
    const segments = msg.content.split(/(```[\s\S]*?```|`[^`\n]+`)/);
    let changed = false;

    for (let s = 0; s < segments.length; s += 2) {
        const hits = [...segments[s].matchAll(re)].filter(m => findByTrigger(m[2]));
        if (!hits.length) continue;
        let out = "", last = 0;
        for (const m of hits) {
            const clip = findByTrigger(m[2])!;
            const built = await buildClip(clip, { channelId });
            if (!built) return { cancel: true }; // cancelled an {input:} prompt, or media unavailable
            if (built.blobs.length) {
                showToast({ text: `"${clip.name}" has saved media that can't be added inline. Use the picker to attach it.`, variant: "critical" });
            }
            out += segments[s].slice(last, m.index) + m[1] + built.text;
            last = m.index! + m[0].length;
            changed = true;
        }
        segments[s] = out + segments[s].slice(last);
    }

    if (!changed) return;
    const content = segments.join("");
    if (content.length > messageLimit()) {
        showToast({ text: `Expanded message is ${content.length} characters, over the ${messageLimit()} limit. Not sent.`, variant: "critical" });
        return { cancel: true };
    }
    msg.content = content;
};

/* ---------------- plugin ---------------- */

export default definePlugin({
    name: "QuickClips",
    description: "Save messages, GIFs and media as reusable clips. Re-post them with a click, a hotkey picker, /clip, or inline ;triggers.",
    authors: [{ name: "Mitchikatsu", id: 0n }],
    tags: ["Chat", "Utility"],
    settings,

    contextMenus: {
        "message": messageContextPatch,
        "image-context": imageContextPatch
    },

    chatBarButton: {
        icon: ClipIcon,
        render: ClipsButton
    },

    commands: [
        {
            inputType: ApplicationCommandInputType.BUILT_IN,
            name: "clip",
            description: "Insert a saved clip, or open the clip picker",
            options: [
                {
                    name: "name",
                    description: "Clip name or trigger (leave empty to open the picker)",
                    type: ApplicationCommandOptionType.STRING,
                    required: false
                }
            ],
            execute: async (opts, ctx) => {
                const q = findOption<string>(opts, "name", "").trim().toLowerCase();
                if (!q) { setTimeout(() => openPicker(), 0); return; }
                const clip = findByTrigger(q.replace(/^[;:]/, ""))
                    ?? getClips().find(c => c.name.toLowerCase() === q)
                    ?? sortClips(getClips().filter(c => c.name.toLowerCase().includes(q)))[0];
                if (!clip) {
                    sendBotMessage(ctx.channel.id, { content: `No clip matches "${q}".` });
                    return;
                }
                // Let the slash command UI clear first, then insert into the box.
                setTimeout(() => runClip(clip, "insert", { channelId: ctx.channel.id }), 50);
            }
        }
    ],

    onBeforeMessageSend: expandTriggers,

    async start() {
        await loadClips();
        document.addEventListener("keydown", onKeyDown, true);
    },

    stop() {
        document.removeEventListener("keydown", onKeyDown, true);
    }
});
