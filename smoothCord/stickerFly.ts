/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Stickers sent from the picker fly into the chat, like in Discord's Phoenix app

const CHAT_STICKER_SIZE = 160;
const AVATAR_GUTTER = 72;

function motionReduced() {
    return document.documentElement.classList.contains("reduce-motion") || document.body.classList.contains("reduce-motion");
}

function copyVisual(source: HTMLElement) {
    const canvas = source.querySelector("canvas");
    if (canvas) {
        // animated (Lottie) stickers draw into a canvas, which cloneNode leaves blank
        const copy = document.createElement("canvas");
        copy.width = canvas.width;
        copy.height = canvas.height;
        copy.getContext("2d")?.drawImage(canvas, 0, 0);
        return copy;
    }

    const img = source.querySelector("img");
    if (img) {
        const copy = document.createElement("img");
        copy.src = img.currentSrc || img.src;
        return copy;
    }

    return source.cloneNode(true) as HTMLElement;
}

// The message box nearest to the picker, so it works in voice channel chats too
function targetForm(from: DOMRect) {
    let best: DOMRect | undefined;
    let bestDistance = Infinity;
    for (const box of document.querySelectorAll<HTMLElement>("form [role=\"textbox\"]")) {
        const rect = box.closest("form")!.getBoundingClientRect();
        if (!rect.width) continue;
        const distance = Math.hypot(rect.left - from.left, rect.top - from.top);
        if (distance < bestDistance) {
            best = rect;
            bestDistance = distance;
        }
    }
    return best;
}

function onClick(e: MouseEvent) {
    if (motionReduced()) return;

    const node = (e.target as HTMLElement | null)?.closest<HTMLElement>("[class*=\"stickerNode_\"]");
    if (!node || node.matches("[class*=\"stickerLocked_\"]") || node.querySelector("[class*=\"stickerLocked_\"]")) return;

    const from = node.getBoundingClientRect();
    const form = targetForm(from);
    if (!form || !from.width) return;

    const flyer = copyVisual(node);
    Object.assign(flyer.style, {
        position: "fixed",
        left: `${from.left}px`,
        top: `${from.top}px`,
        width: `${from.width}px`,
        height: `${from.height}px`,
        objectFit: "contain",
        pointerEvents: "none",
        zIndex: "10000",
        transformOrigin: "top left",
        willChange: "transform, opacity"
    });
    document.body.appendChild(flyer);

    const scale = CHAT_STICKER_SIZE / from.width;
    const dx = form.left + AVATAR_GUTTER - from.left;
    const dy = form.top - CHAT_STICKER_SIZE - 12 - from.top;

    const at = (x: number, y: number, s: number, rotate = 0) => `translate(${x}px, ${y}px) scale(${s}) rotate(${rotate}deg)`;

    // lift off, arc over with a little tilt, squash on landing, settle, then hand over to the real message
    flyer.animate([
        { transform: at(0, 0, 1), opacity: 1, filter: "drop-shadow(0 0 0 transparent)" },
        { transform: at(0, -6, 1.08), offset: 0.12, filter: "drop-shadow(0 8px 12px rgb(0 0 0 / 0.35))" },
        { transform: at(dx * 0.45, dy * 0.45 - 80, 1 + (scale - 1) * 0.55, -6), offset: 0.45, filter: "drop-shadow(0 16px 20px rgb(0 0 0 / 0.3))" },
        { transform: at(dx, dy, scale * 1.06, 2), offset: 0.72, easing: "ease-out" },
        { transform: at(dx, dy + 3, scale * 0.97), offset: 0.8, easing: "ease-in-out" },
        { transform: at(dx, dy, scale), opacity: 1, offset: 0.9, filter: "drop-shadow(0 0 0 transparent)" },
        { transform: at(dx, dy, scale), opacity: 0 }
    ], { duration: 680, easing: "cubic-bezier(0.2, 0, 0, 1)" }).onfinish = () => flyer.remove();
}

export function enableStickerFly() {
    document.addEventListener("click", onClick, true);
}

export function disableStickerFly() {
    document.removeEventListener("click", onClick, true);
}
