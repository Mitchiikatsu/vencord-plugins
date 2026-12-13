/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Button } from "@components/Button";
import { DeleteIcon, FolderIcon, PencilIcon, TopRightArrow } from "@components/Icons";
import { Paragraph } from "@components/Paragraph";
import { confirmAction } from "@utils/discord";
import { Message, RenderModalProps } from "@vencord/discord-types";
import { Modal, openModal, showToast, TextInput, useEffect, useMemo, useRef, useState } from "@webpack/common";
import type { KeyboardEvent } from "react";

import { jumpToSource, modeFromEvent, runClip, UseMode } from "../actions";
import { cacheUsedBytes, deleteCachedBlobs, exportCachedMedia, importCachedMedia } from "../media";
import { settings } from "../settings";
import { buildExport, Clip, getClips, getFolders, importClips, removeClip, sortClips, subscribe, updateClip } from "../store";
import { cl } from "../utils";
import { ClipIcon, DiceIcon, PinIcon, TextIcon } from "./icons";
import { MediaThumb } from "./MediaThumb";
import { openSaveModal } from "./SaveModal";

let isOpen = false;

function useClips() {
    const [, force] = useState(0);
    useEffect(() => subscribe(() => force(n => n + 1)), []);
    return getClips();
}

/** Subsequence fuzzy match. Higher is better, -1 = no match. */
function fuzzyScore(query: string, text: string) {
    if (!query) return 0;
    const q = query.toLowerCase(), t = text.toLowerCase();
    const direct = t.indexOf(q);
    if (direct !== -1) return 1000 - direct;
    let ti = 0, score = 0, streak = 0;
    for (const ch of q) {
        const found = t.indexOf(ch, ti);
        if (found === -1) return -1;
        streak = found === ti ? streak + 1 : 0;
        score += 1 + streak * 2;
        ti = found + 1;
    }
    return score;
}

function scoreClip(c: Clip, q: string) {
    if (!q) return 0;
    const fields: [string, number][] = [
        [c.name, 3], [c.trigger ?? "", 3], [c.tags.join(" "), 2], [c.folder ?? "", 2], [c.content.slice(0, 500), 1]
    ];
    let best = -1;
    for (const [f, w] of fields) {
        const s = fuzzyScore(q, f);
        if (s >= 0) best = Math.max(best, s * w);
    }
    return best;
}

function formatBytes(n: number) {
    return n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function download(name: string, data: string) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([data], { type: "application/json" }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

async function doExport(withMedia: boolean) {
    const media = withMedia ? await exportCachedMedia() : undefined;
    download(`quickclips-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(buildExport(media), null, 2));
    showToast({ text: "Exported clips", variant: "success" });
}

function doImport() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return;
        try {
            const json = JSON.parse(await file.text());
            const { added, skipped } = await importClips(json);
            const media = await importCachedMedia(json?.media);
            showToast({ text: `Imported ${added} clip(s)${skipped ? `, skipped ${skipped} already present or unreadable` : ""}${media ? `, ${media} media file(s)` : ""}`, variant: "success" });
        } catch (e) {
            showToast({ text: `Import failed: ${e instanceof Error ? e.message : e}`, variant: "critical" });
        }
    };
    input.click();
}

async function confirmDelete(c: Clip) {
    await confirmAction({
        title: `Delete "${c.name}"?`,
        subtitle: "This can't be undone. Export a backup first if you might want it back.",
        confirmText: "Delete",
        onConfirm: async () => {
            await deleteCachedBlobs(c);
            await removeClip(c.id);
            showToast({ text: `Deleted: ${c.name}`, variant: "default" });
        }
    });
}

function ClipRow({ clip, selected, onUse, onHover, onJump }: { clip: Clip; selected: boolean; onUse(mode: UseMode): void; onHover(): void; onJump(): void; }) {
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => { if (selected) ref.current?.scrollIntoView({ block: "nearest" }); }, [selected]);
    const first = clip.media[0];

    return (
        <div
            ref={ref}
            role="option"
            aria-selected={selected}
            className={cl("row", selected && "row-selected", clip.type === "media" && "row-media")}
            onMouseEnter={onHover}
            onClick={e => onUse(modeFromEvent(e))}
        >
            {first
                ? <MediaThumb media={first} broken={clip.mediaBroken} clip={clip} index={0} />
                : <div className={cl("type-tile")} title="Text clip"><TextIcon width={20} height={20} /></div>}
            <div className={cl("row-main")}>
                <div className={cl("row-title")}>
                    {clip.pinned && <PinIcon className={cl("pin")} width={14} height={14} aria-label="Pinned" />}
                    <span className={cl("row-name")}>{clip.name}</span>
                    {clip.trigger && <code className={cl("row-trigger")}>{settings.store.triggerPrefix}{clip.trigger}</code>}
                    {clip.media.length > 1 && <span className={cl("row-meta")}>+{clip.media.length - 1} media</span>}
                </div>
                {clip.content && <div className={cl("row-preview")}>{clip.content.slice(0, 140)}</div>}
                <div className={cl("row-meta", "row-meta-line")}>
                    {clip.folder && <span className={cl("meta-item")}><FolderIcon width={12} height={12} />{clip.folder}</span>}
                    {clip.tags.map(t => <span key={t} className={cl("meta-item")}>#{t}</span>)}
                    {clip.useCount > 0 && <span className={cl("meta-item")}>used {clip.useCount}×</span>}
                </div>
            </div>
            <div className={cl("row-actions")} onClick={e => e.stopPropagation()}>
                {clip.source && (
                    <button title="Go to the original message (Ctrl+J)" aria-label="Go to source" onClick={onJump}><TopRightArrow width={16} height={16} /></button>
                )}
                <button title={clip.pinned ? "Unpin" : "Pin"} aria-label={clip.pinned ? "Unpin" : "Pin"} className={cl(clip.pinned && "active")} onClick={() => updateClip(clip.id, { pinned: !clip.pinned })}>
                    <PinIcon width={16} height={16} />
                </button>
                <button title="Edit" aria-label="Edit" onClick={() => openSaveModal({ edit: clip })}><PencilIcon width={16} height={16} /></button>
                <button title="Delete" aria-label="Delete" className={cl("danger")} onClick={() => confirmDelete(clip)}><DeleteIcon width={16} height={16} /></button>
            </div>
        </div>
    );
}

function PickerModal({ target, ...props }: RenderModalProps & { target?: Message; }) {
    const all = useClips();
    const [query, setQuery] = useState("");
    const [folder, setFolder] = useState<string | null>(null);
    const [index, setIndex] = useState(0);
    const folders = useMemo(getFolders, [all]);

    const results = useMemo(() => {
        const pool = folder ? all.filter(c => c.folder === folder) : all;
        if (!query.trim()) return sortClips(pool);
        return pool
            .map(c => [c, scoreClip(c, query.trim())] as const)
            .filter(([, s]) => s >= 0)
            .sort((a, b) => b[1] - a[1] || Number(b[0].pinned) - Number(a[0].pinned))
            .map(([c]) => c);
    }, [all, query, folder]);

    useEffect(() => setIndex(0), [query, folder]);

    const use = (c: Clip, mode: UseMode) => {
        props.onClose();
        // In reply mode a plain click/Enter inserts as a reply instead of copying.
        const m = target && mode === "copy" ? "insert" : mode;
        runClip(c, m, { target }).catch(e => showToast({ text: `Clip failed: ${e}`, variant: "critical" }));
    };

    const jump = (c: Clip) => {
        if (!c.source) { jumpToSource(c); return; }
        props.onClose();
        jumpToSource(c);
    };

    const onKeyDown = (e: KeyboardEvent) => {
        if (e.key.toLowerCase() === "j" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            const c = results[index];
            if (c) jump(c);
        }
        else if (e.key === "ArrowDown") { e.preventDefault(); setIndex(i => Math.min(results.length - 1, i + 1)); }
        else if (e.key === "ArrowUp") { e.preventDefault(); setIndex(i => Math.max(0, i - 1)); }
        else if (e.key === "Enter") {
            e.preventDefault();
            const c = results[index];
            // In the picker, Enter inserts (keyboard flow); Ctrl+Enter sends if enabled; Alt+Enter copies.
            if (c) use(c, e.altKey ? "copy" : modeFromEvent(e, "insert"));
        }
    };

    const random = () => {
        const pool = results.length ? results : all;
        if (!pool.length) return;
        use(pool[Math.floor(Math.random() * pool.length)], "insert");
    };

    return (
        <Modal
            {...props}
            size="lg"
            title={target ? `Reply to ${target.author?.globalName || target.author?.username} with a clip` : "QuickClips"}
            subtitle={`${all.length} clip${all.length === 1 ? "" : "s"} · local media ${formatBytes(cacheUsedBytes())} / ${settings.store.cacheMaxMB} MB`}
            actions={[
                { text: "Export", variant: "secondary", onClick: () => doExport(false) },
                { text: "Export + media", variant: "secondary", onClick: () => doExport(true) },
                { text: "Import", variant: "secondary", onClick: doImport },
                { text: "Close", variant: "primary", onClick: props.onClose }
            ]}
        >
            <div className={cl("picker")} onKeyDown={onKeyDown}>
                <div className={cl("search-row")}>
                    <TextInput
                        autoFocus
                        value={query}
                        onChange={setQuery}
                        placeholder="Search clips: name, trigger, tag, folder, text…"
                        clearable
                    />
                    <Button size="small" variant="secondary" onClick={random} title="Insert a random clip from the current view"><span className={cl("btn-inner")}><DiceIcon width={16} height={16} />Surprise me</span></Button>
                </div>
                {folders.length > 0 && (
                    <div className={cl("chips")}>
                        <button className={cl("chip", folder === null && "chip-on")} onClick={() => setFolder(null)}><ClipIcon width={14} height={14} />All</button>
                        {folders.map(f => (
                            <button key={f} className={cl("chip", folder === f && "chip-on")} onClick={() => setFolder(folder === f ? null : f)}><FolderIcon width={14} height={14} />{f}</button>
                        ))}
                    </div>
                )}
                <div className={cl("list")} role="listbox">
                    {results.length === 0 && (
                        <Paragraph className={cl("empty")}>
                            <ClipIcon className={cl("empty-icon")} width={40} height={40} />
                            {all.length === 0
                                ? "No clips yet. Right-click any message and choose \"Save as Clip\"."
                                : "No clips match."}
                        </Paragraph>
                    )}
                    {results.map((c, i) => (
                        <ClipRow key={c.id} clip={c} selected={i === index} onHover={() => setIndex(i)} onUse={m => use(c, m)} onJump={() => jump(c)} />
                    ))}
                </div>
                <div className={cl("footer-hint")}>
                    ↑↓ select · Enter insert · Alt+Enter copy{settings.store.allowCtrlClickSend ? " · Ctrl+Enter send" : ""} · Ctrl+J go to source ·
                    Click copy · Shift+click insert{settings.store.allowCtrlClickSend ? " · Ctrl+click send" : ""}
                </div>
            </div>
        </Modal>
    );
}

export function openPicker(target?: Message) {
    if (isOpen) return;
    isOpen = true;
    openModal(props => <PickerModal {...props} target={target} />, { onCloseCallback: () => { isOpen = false; } });
}
