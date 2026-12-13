/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Heading } from "@components/Heading";
import { Paragraph } from "@components/Paragraph";
import { RenderModalProps } from "@vencord/discord-types";
import { Modal, openModal, showToast, TextInput, useState } from "@webpack/common";

import { deleteCachedBlobs, isDiscordCdn } from "../media";
import { Clip, getClip, removeClip, updateClip } from "../store";
import { cl } from "../utils";

function MediaUnavailableModal({ clip, ...props }: RenderModalProps & { clip: Clip; }) {
    const [url, setUrl] = useState("");
    const [error, setError] = useState<string>();
    const broken = clip.media.filter(m => m.expiring);

    const relink = async () => {
        let parsed: URL;
        try { parsed = new URL(url.trim()); } catch { setError("That doesn't look like a link."); return; }
        const latest = getClip(clip.id) ?? clip;
        // Replace the first expiring item; permanent ones still work.
        const idx = latest.media.findIndex(m => m.expiring);
        const media = latest.media.map((m, i) => i === idx
            ? { ...m, url: parsed.href, preview: parsed.href, expiring: isDiscordCdn(parsed.href), cacheKey: undefined, cacheSize: undefined }
            : m);
        await updateClip(clip.id, { media, mediaBroken: false, source: undefined });
        showToast({ text: `Re-linked: ${clip.name}`, variant: "success" });
        props.onClose();
    };

    const del = async () => {
        await deleteCachedBlobs(clip);
        await removeClip(clip.id);
        showToast({ text: `Deleted: ${clip.name}`, variant: "default" });
        props.onClose();
    };

    return (
        <Modal
            {...props}
            title="Media unavailable"
            subtitle={clip.name}
            notice={error ? { message: error, type: "critical" } : undefined}
            actions={[
                { text: "Delete clip", variant: "critical-primary", onClick: del },
                { text: "Cancel", variant: "secondary", onClick: props.onClose },
                { text: "Re-link", variant: "primary", onClick: relink, disabled: !url.trim() }
            ]}
        >
            <Paragraph>
                {broken.length === 1 ? "This clip's media" : `${broken.length} media items in this clip`} came from a Discord upload.
                The link has expired, the original message couldn't be reached (deleted, or you lost access),
                and there's no saved local copy.
            </Paragraph>
            <div className={cl("field")}>
                <Heading tag="h5">Paste a new link for it</Heading>
                <TextInput placeholder="https://..." value={url} onChange={v => { setUrl(v); setError(undefined); }} autoFocus />
            </div>
            <Paragraph className={cl("hint")}>
                Tip: set "Save a local copy" in the plugin settings so future clips survive deletions.
            </Paragraph>
        </Modal>
    );
}

export function openMediaUnavailableModal(clip: Clip) {
    openModal(props => <MediaUnavailableModal {...props} clip={clip} />);
}
