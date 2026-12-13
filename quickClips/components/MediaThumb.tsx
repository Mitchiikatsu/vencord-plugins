/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useEffect, useRef, useState } from "@webpack/common";

import { getCachedBlob, needsRefresh, resolveMedia } from "../media";
import { Clip, ClipMedia } from "../store";
import { cl } from "../utils";

// A link that should load as-is, skipping Discord links that have already expired.
function directSrc(m: ClipMedia) {
    if (m.preview && !needsRefresh(m.preview)) return m.preview;
    if (m.url && !needsRefresh(m.url)) return m.url;
    return undefined;
}

// Thumbnail that lazy-loads, animates videos/GIFs on hover only, refreshes expired Discord links,
// and shows a clear fallback only if nothing works. Pass clip + index so it can refresh links.
export function MediaThumb({ media, broken, clip, index = 0 }: { media: ClipMedia; broken?: boolean; clip?: Clip; index?: number; }) {
    const [src, setSrc] = useState<string | undefined>(media.cacheKey ? undefined : directSrc(media));
    const [failed, setFailed] = useState(false);
    const [visible, setVisible] = useState(false);
    const refreshed = useRef(false);
    const objectUrl = useRef<string | undefined>(undefined);
    const ref = useRef<HTMLDivElement>(null);
    const videoRef = useRef<HTMLVideoElement>(null);

    useEffect(() => () => { if (objectUrl.current) URL.revokeObjectURL(objectUrl.current); }, []);

    const showBlob = (b: Blob) => {
        if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
        objectUrl.current = URL.createObjectURL(b);
        setSrc(objectUrl.current);
    };

    // Ask Discord for a fresh link (or fall back to the local copy). Only once per thumbnail.
    const refresh = () => {
        if (!clip || refreshed.current) { setFailed(true); return; }
        refreshed.current = true;
        resolveMedia(clip, index).then(r => {
            if (!r.ok) setFailed(true);
            else if ("blob" in r) showBlob(r.blob);
            else setSrc(r.url);
        }, () => setFailed(true));
    };

    // Only start loading once the tile scrolls into view, so big libraries stay smooth.
    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        const io = new IntersectionObserver(([e]) => {
            if (e.isIntersecting) { setVisible(true); io.disconnect(); }
        }, { rootMargin: "200px" });
        io.observe(el);
        return () => io.disconnect();
    }, []);

    useEffect(() => {
        if (!visible) return;
        let cancelled = false;
        if (media.cacheKey) {
            // Prefer the saved local copy when there is one (it never expires).
            getCachedBlob(media.cacheKey).then(b => {
                if (cancelled) return;
                if (b) showBlob(b);
                else if (directSrc(media)) setSrc(directSrc(media));
                else refresh();
            });
        } else if (!src || broken) {
            refresh();
        }
        return () => { cancelled = true; };
    }, [visible]);

    const isVideo = media.kind === "video" || media.kind === "gif" && !!src && /\.(mp4|webm)(\?|$)/i.test(src);
    const label = media.kind === "sticker" ? "STICKER" : media.kind.toUpperCase();

    let body;
    if (failed || media.kind === "file") {
        body = <div className={cl("thumb-fallback", failed && "thumb-broken")}>{failed ? "media unavailable" : label}</div>;
    } else if (!visible || !src) {
        body = null;
    } else if (isVideo) {
        body = (
            <video
                ref={videoRef}
                src={src}
                muted
                loop
                playsInline
                preload="metadata"
                onError={refresh}
                onMouseEnter={() => videoRef.current?.play().catch(() => { })}
                onMouseLeave={() => { const v = videoRef.current; if (v) { v.pause(); v.currentTime = 0; } }}
            />
        );
    } else {
        body = <img src={src} loading="lazy" decoding="async" alt="" onError={refresh} />;
    }

    return (
        <div ref={ref} className={cl("thumb")}>
            {body}
            {media.kind === "gif" && !failed && <span className={cl("thumb-badge")}>GIF</span>}
        </div>
    );
}
