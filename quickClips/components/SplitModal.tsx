/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Button } from "@components/Button";
import { Paragraph } from "@components/Paragraph";
import { copyToClipboard } from "@utils/clipboard";
import { insertTextIntoChatInputBox } from "@utils/discord";
import { RenderModalProps } from "@vencord/discord-types";
import { Modal, openModal, showToast, useState } from "@webpack/common";

import { messageLimit } from "../settings";
import { cl } from "../utils";

function SplitModal({ name, parts, mode, ...props }: RenderModalProps & { name: string; parts: string[]; mode: "copy" | "insert"; }) {
    const [used, setUsed] = useState<Set<number>>(new Set());
    const use = async (i: number) => {
        if (mode === "copy") {
            await copyToClipboard(parts[i]);
            showToast({ text: `Copied part ${i + 1}/${parts.length}`, variant: "success" });
        } else {
            insertTextIntoChatInputBox(parts[i]);
            props.onClose();
        }
        setUsed(s => new Set(s).add(i));
    };

    return (
        <Modal
            {...props}
            title="Clip is too long for one message"
            subtitle={`${name}: split into ${parts.length} parts of up to ${messageLimit()} characters`}
            actions={[{ text: "Done", variant: "primary", onClick: props.onClose }]}
        >
            <Paragraph>
                {mode === "copy" ? "Copy and send each part in order." : "Insert a part, send it, then come back for the next one."}
            </Paragraph>
            <div className={cl("split-list")}>
                {parts.map((p, i) => (
                    <div key={i} className={cl("split-item")}>
                        <div className={cl("split-preview")}>{p.slice(0, 160)}{p.length > 160 ? "…" : ""}</div>
                        <Button size="small" variant={used.has(i) ? "secondary" : "primary"} onClick={() => use(i)}>
                            {mode === "copy" ? "Copy" : "Insert"} {i + 1} ({p.length})
                        </Button>
                    </div>
                ))}
            </div>
        </Modal>
    );
}

export function openSplitModal(name: string, parts: string[], mode: "copy" | "insert") {
    openModal(props => <SplitModal {...props} name={name} parts={parts} mode={mode} />);
}
