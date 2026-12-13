/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { OptionType } from "@utils/types";

export const settings = definePluginSettings({
    pickerHotkey: {
        type: OptionType.STRING,
        description: "Hotkey that opens the clip picker (e.g. ctrl+shift+k, alt+c). Leave empty to disable.",
        default: "ctrl+shift+k"
    },
    triggerPrefix: {
        type: OptionType.STRING,
        description: "Prefix for inline triggers. ;bruh in a message you send is replaced with the clip whose trigger is 'bruh'.",
        default: ";"
    },
    enableInlineTriggers: {
        type: OptionType.BOOLEAN,
        description: "Expand inline triggers (e.g. ;bruh) when you send a message",
        default: true
    },
    allowCtrlClickSend: {
        type: OptionType.BOOLEAN,
        description: "Ctrl+click (or Ctrl+Enter in the picker) inserts AND sends the clip immediately. Off = Ctrl acts like Shift (insert only).",
        default: false
    },
    discordMediaMode: {
        type: OptionType.SELECT,
        description: "How to keep Discord-uploaded media (their links expire) working",
        options: [
            { label: "Refresh the link from the original message when used", value: "refresh", default: true },
            { label: "Save a local copy when saving the clip (survives message deletion)", value: "cache" }
        ]
    },
    cacheMaxMB: {
        type: OptionType.NUMBER,
        description: "Max total size of locally saved media, in MB",
        default: 200
    },
    cacheMaxFileMB: {
        type: OptionType.NUMBER,
        description: "Max size of a single locally saved file, in MB (bigger files fall back to link refresh)",
        default: 25
    },
    copyImageToClipboard: {
        type: OptionType.BOOLEAN,
        description: "When copying a single-image clip, copy the image itself instead of its link (PNG/JPEG/static only; GIFs and videos still copy the link)",
        default: false
    },
    saveScreenshotsToDisk: {
        type: OptionType.BOOLEAN,
        description: "Also save message screenshots as PNG files on your PC",
        default: true
    },
    screenshotFolder: {
        type: OptionType.STRING,
        description: "Folder for screenshot PNGs (full path). Leave empty for Pictures\\QuickClips.",
        default: ""
    },
    defaultFormat: {
        type: OptionType.SELECT,
        description: "Default format in the save dialog",
        options: [
            { label: "Raw markdown", value: "raw", default: true },
            { label: "Plain text", value: "plain" },
            { label: "Quote block", value: "quote" }
        ]
    },
    warnLongMessages: {
        type: OptionType.BOOLEAN,
        description: "Warn when a clip is longer than Discord's message limit",
        default: true
    },
    nitroLimit: {
        type: OptionType.BOOLEAN,
        description: "Use the Nitro limit (4000 characters) instead of 2000",
        default: false
    }
});

export function messageLimit() {
    return settings.store.nitroLimit ? 4000 : 2000;
}
