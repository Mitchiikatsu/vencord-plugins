/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { execFile } from "child_process";
import { app, IpcMainInvokeEvent } from "electron";

// Chromium slows timers and rendering while the window is in the background,
// which makes Discord feel sluggish for a moment when you switch back to it.
export function setBackgroundThrottling(e: IpcMainInvokeEvent, enabled: boolean) {
    e.sender.setBackgroundThrottling(enabled);
}

const TRIM_SCRIPT = `
Add-Type -Namespace W -Name P -MemberDefinition '[DllImport("psapi.dll")] public static extern bool EmptyWorkingSet(System.IntPtr h);'
foreach ($id in $env:VC_PIDS.Split(",")) { try { [void][W.P]::EmptyWorkingSet((Get-Process -Id $id).Handle) } catch {} }
`;

// Hands memory Discord isn't actively using back to Windows. It's paged back in on demand when you return.
export function trimMemory(_: IpcMainInvokeEvent) {
    if (process.platform !== "win32") return;

    const pids = app.getAppMetrics().map(m => m.pid).join(",");
    return new Promise<void>(resolve => {
        execFile(
            "powershell.exe",
            ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", Buffer.from(TRIM_SCRIPT, "utf16le").toString("base64")],
            { env: { ...process.env, VC_PIDS: pids }, windowsHide: true, timeout: 20000 },
            () => resolve()
        );
    });
}

export function getMemoryMB(_: IpcMainInvokeEvent) {
    return Math.round(app.getAppMetrics().reduce((sum, m) => sum + m.memory.workingSetSize, 0) / 1024);
}
