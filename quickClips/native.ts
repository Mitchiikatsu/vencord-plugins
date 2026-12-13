/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { app, IpcMainInvokeEvent } from "electron";
import { mkdir, writeFile } from "fs/promises";
import { basename, isAbsolute, join } from "path";

// Capture the whole window; the renderer crops it, since it knows the exact pixel scale.
export async function capture(e: IpcMainInvokeEvent) {
    const image = await e.sender.capturePage();
    if (image.isEmpty()) throw new Error("Discord returned an empty image (is the window minimized or hidden?)");
    return new Uint8Array(image.toPNG());
}

function defaultScreenshotFolder() {
    return join(app.getPath("pictures"), "QuickClips");
}

export async function saveScreenshot(_: IpcMainInvokeEvent, fileName: string, data: Uint8Array, folder: string) {
    const dir = folder.trim() && isAbsolute(folder.trim()) ? folder.trim() : defaultScreenshotFolder();
    const safeName = basename(fileName).replace(/[<>:"/\\|?*\x00-\x1f]/g, "_");
    if (!safeName.toLowerCase().endsWith(".png")) throw new Error("Only .png files can be saved");
    await mkdir(dir, { recursive: true });
    const path = join(dir, safeName);
    await writeFile(path, data);
    return path;
}
