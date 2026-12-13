/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Heading } from "@components/Heading";
import { FolderIcon, ImageIcon, NotesIcon, PencilIcon } from "@components/Icons";
import { Paragraph } from "@components/Paragraph";
import { Message, RenderModalProps } from "@vencord/discord-types";
import { ChannelStore, Checkbox, Modal, openModal, Select, showToast, TextArea, TextInput, useMemo, useState } from "@webpack/common";

import { cacheExpiringMedia, storeBlob } from "../media";
import { saveScreenshotFiles, Screenshot, ScreenshotPart } from "../screenshot";
import { messageLimit, settings } from "../settings";
import { addClip, Clip, ClipFormat, ClipMedia, findByTrigger, getFolders, inferType, makeId, uniqueName, updateClip } from "../store";
import { applyFormat, jumpLink } from "../transforms";
import { cl } from "../utils";
import { VARIABLE_HELP } from "../variables";
import { BoltIcon, ClipIcon, TagIcon, TextIcon } from "./icons";
import { MediaThumb } from "./MediaThumb";

export interface SaveModalOptions {
    /** Source message, when saving from a message */
    message?: Message;
    /** Text to start with (message content or highlighted selection) */
    text?: string;
    media?: ClipMedia[];
    /** Existing clip to edit */
    edit?: Clip;
    screenshot?: Screenshot;
    name?: string;
}

const FORMAT_OPTIONS = [
    { label: "Raw markdown (kept exactly)", value: "raw" },
    { label: "Plain text (markdown stripped)", value: "plain" },
    { label: "Quote block (with author + jump link)", value: "quote" }
];

function Label({ icon: Icon, children }: { icon: typeof ClipIcon; children: string; }) {
    return (
        <Heading tag="h5">
            <span className={cl("label")}><Icon width={14} height={14} />{children}</span>
        </Heading>
    );
}

function defaultName(text: string, media: ClipMedia[]) {
    const firstLine = text.split("\n").find(l => l.trim())?.trim();
    if (firstLine) return firstLine.length > 40 ? firstLine.slice(0, 40) + "…" : firstLine;
    const m = media[0];
    if (m?.filename) return m.filename;
    if (m?.kind === "gif") return "GIF";
    if (m?.kind === "sticker") return "Sticker";
    return "New clip";
}

function SaveModal({ message, text = "", media = [], edit, screenshot, name: initialName, ...props }: RenderModalProps & SaveModalOptions) {
    const author = message?.author;
    const authorName = author ? (author.globalName || author.username) : edit?.author?.name;
    const source = message
        ? { guildId: ChannelStore.getChannel(message.channel_id)?.guild_id || undefined, channelId: message.channel_id, messageId: message.id }
        : edit?.source;
    const link = source ? jumpLink(source.guildId, source.channelId, source.messageId) : undefined;

    const [format, setFormat] = useState<ClipFormat>(edit?.format ?? settings.store.defaultFormat as ClipFormat);
    const [content, setContent] = useState(() => edit ? edit.content : applyFormat(text, format, authorName, link));
    const [edited, setEdited] = useState(!!edit);
    const [name, setName] = useState(edit?.name ?? initialName ?? defaultName(text, media));
    const [trigger, setTrigger] = useState(edit?.trigger ?? "");
    const [folder, setFolder] = useState(edit?.folder ?? "");
    const [tags, setTags] = useState((edit?.tags ?? []).join(", "));
    const allMedia = edit?.media ?? media;
    const [included, setIncluded] = useState<boolean[]>(() => allMedia.map(() => true));
    const [error, setError] = useState<string>();
    const [saving, setSaving] = useState(false);

    const folders = useMemo(getFolders, []);
    const limit = messageLimit();

    const changeFormat = (f: ClipFormat) => {
        setFormat(f);
        // Re-derive the text from the original unless the user already edited it by hand.
        if (!edited && !edit) setContent(applyFormat(text, f, authorName, link));
    };

    const save = async () => {
        if (saving) return;
        const chosen = allMedia.filter((_, i) => included[i]);
        if (!content.trim() && !chosen.length) {
            setError("Nothing to save: add some text or keep at least one media item.");
            return;
        }
        const cleanTrigger = trigger.trim().replace(/^[;:!/]+/, "").replace(/\s+/g, "-");
        if (cleanTrigger) {
            if (!/^[\w-]{1,32}$/.test(cleanTrigger)) {
                setError("Triggers can only use letters, numbers, - and _ (max 32).");
                return;
            }
            const clash = findByTrigger(cleanTrigger);
            if (clash && clash.id !== edit?.id) {
                setError(`The trigger "${cleanTrigger}" is already used by "${clash.name}".`);
                return;
            }
        }

        setSaving(true);
        try {
            const finalName = uniqueName(name, edit?.id);
            const tagList = [...new Set(tags.split(",").map(t => t.trim()).filter(Boolean))];

            if (edit) {
                await updateClip(edit.id, {
                    name: finalName, content, format, trigger: cleanTrigger || undefined,
                    folder: folder.trim() || undefined, tags: tagList, media: chosen,
                    type: inferType(content, chosen)
                });
                showToast({ text: `Updated: ${finalName}`, variant: "success" });
            } else {
                const id = makeId();
                const { media: cached, warnings } = await cacheExpiringMedia(id, chosen);
                const stored: ClipMedia[] = [];
                const savedParts: ScreenshotPart[] = [];
                for (const m of cached) {
                    const part = !m.url && screenshot?.parts.find(p => p.fileName === m.filename);
                    if (!part) { stored.push(m); continue; }
                    const key = `${id}_shot${savedParts.length}`;
                    await storeBlob(key, part.blob);
                    stored.push({ ...m, cacheKey: key, cacheSize: part.blob.size, preview: undefined });
                    savedParts.push(part);
                }
                const paths = await saveScreenshotFiles(savedParts);
                if (paths.length) {
                    showToast({ text: paths.length > 1 ? `${paths.length} screenshots saved to ${paths[0].replace(/[\\/][^\\/]+$/, "")}` : `Screenshot saved to ${paths[0]}`, variant: "default", duration: 5000 });
                }
                const clip: Clip = {
                    id,
                    type: inferType(content, stored),
                    name: finalName,
                    trigger: cleanTrigger || undefined,
                    content,
                    media: stored,
                    format,
                    tags: tagList,
                    folder: folder.trim() || undefined,
                    pinned: false,
                    source,
                    author: author ? { id: author.id, name: authorName ?? author.username } : undefined,
                    createdAt: Date.now(),
                    useCount: 0
                };
                await addClip(clip);
                for (const w of warnings) showToast({ text: w, variant: "critical", duration: 6000 });
                showToast({ text: finalName !== name.trim() ? `Saved as "${finalName}" (name was taken)` : `Saved: ${finalName}`, variant: "success" });
            }
            props.onClose();
        } catch (e) {
            setError(`Couldn't save: ${e}`);
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal
            {...props}
            size="md"
            title={edit ? "Edit clip" : "Save as clip"}
            subtitle={authorName ? `From ${authorName}` : undefined}
            notice={error ? { message: error, type: "critical" } : undefined}
            actions={[
                { text: "Cancel", variant: "secondary", onClick: props.onClose },
                { text: edit ? "Save changes" : "Save clip", variant: "primary", onClick: save, loading: saving }
            ]}
        >
            <div className={cl("form")}>
                {allMedia.length > 0 && (
                    <div className={cl("field")}>
                        <Label icon={ImageIcon}>Media</Label>
                        <div className={cl("media-row")}>
                            {allMedia.map((m, i) => (
                                <label key={m.url + i} className={cl("media-pick", included[i] ? "media-on" : "media-off")}>
                                    <MediaThumb media={m} clip={edit} index={i} />
                                    {allMedia.length > 1 && (
                                        <Checkbox
                                            value={included[i]}
                                            onChange={(_, v) => setIncluded(s => s.map((x, j) => j === i ? v : x))}
                                            size={18}
                                        />
                                    )}
                                </label>
                            ))}
                        </div>
                        {screenshot && screenshot.parts.length > 1 && (
                            <Paragraph className={cl("hint")}>
                                This capture was very tall, so it was split into {screenshot.parts.length} images (top to bottom).
                            </Paragraph>
                        )}
                        {allMedia.some(m => m.expiring) && (
                            <Paragraph className={cl("hint")}>
                                Discord upload: {settings.store.discordMediaMode === "cache"
                                    ? "a local copy will be saved so it survives the message being deleted."
                                    : "the link will be refreshed from the original message when you use it."}
                            </Paragraph>
                        )}
                    </div>
                )}

                {!edit && (
                    <div className={cl("field")}>
                        <Label icon={NotesIcon}>Format</Label>
                        <Select
                            options={FORMAT_OPTIONS}
                            isSelected={v => v === format}
                            select={changeFormat}
                            serialize={String}
                        />
                    </div>
                )}

                <div className={cl("field")}>
                    <Label icon={TextIcon}>Text</Label>
                    <TextArea
                        value={content}
                        onChange={v => { setContent(v); setEdited(true); }}
                        rows={Math.min(10, Math.max(3, content.split("\n").length))}
                        placeholder="Text, links, copypasta… (optional for media clips)"
                    />
                    <div className={cl("counter", content.length > limit && "counter-over")}>
                        {content.length} / {limit}
                        {content.length > limit && " (over the message limit; it can be split when used)"}
                    </div>
                    <details className={cl("vars")}>
                        <summary>Variables you can use</summary>
                        <ul>{VARIABLE_HELP.map(([k, d]) => <li key={k}><code>{k}</code> {d}</li>)}</ul>
                    </details>
                </div>

                <div className={cl("grid2")}>
                    <div className={cl("field")}>
                        <Label icon={PencilIcon}>Name</Label>
                        <TextInput value={name} onChange={setName} maxLength={80} autoFocus />
                    </div>
                    <div className={cl("field")}>
                        <Label icon={BoltIcon}>Trigger (optional)</Label>
                        <TextInput
                            value={trigger}
                            onChange={setTrigger}
                            placeholder={`bruh (used as ${settings.store.triggerPrefix}bruh)`}
                            maxLength={32}
                        />
                    </div>
                    <div className={cl("field")}>
                        <Label icon={FolderIcon}>Folder (optional)</Label>
                        <TextInput value={folder} onChange={setFolder} placeholder="reactions" list="vc-qclips-folders" maxLength={40} />
                        <datalist id="vc-qclips-folders">{folders.map(f => <option key={f} value={f} />)}</datalist>
                    </div>
                    <div className={cl("field")}>
                        <Label icon={TagIcon}>Tags (comma separated)</Label>
                        <TextInput value={tags} onChange={setTags} placeholder="funny, mod" maxLength={200} />
                    </div>
                </div>
            </div>
        </Modal>
    );
}

export function openSaveModal(opts: SaveModalOptions) {
    openModal(props => <SaveModal {...props} {...opts} />);
}
