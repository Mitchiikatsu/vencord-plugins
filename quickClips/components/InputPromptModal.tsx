/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Heading } from "@components/Heading";
import { RenderModalProps } from "@vencord/discord-types";
import { Modal, openModal, TextInput, useState } from "@webpack/common";

import { cl } from "../utils";

function InputPromptModal({ labels, onDone, ...props }: RenderModalProps & { labels: string[]; onDone(v: Record<string, string> | null): void; }) {
    const [values, setValues] = useState<Record<string, string>>({});
    let finished = false;
    const finish = (v: Record<string, string> | null) => {
        if (finished) return;
        finished = true;
        onDone(v);
        props.onClose();
    };

    return (
        <Modal
            {...props}
            onClose={() => finish(null)}
            title="Fill in the clip"
            actions={[
                { text: "Cancel", variant: "secondary", onClick: () => finish(null) },
                { text: "Insert", variant: "primary", onClick: () => finish(values) }
            ]}
        >
            <form
                className={cl("form")}
                onSubmit={e => { e.preventDefault(); finish(values); }}
            >
                {labels.map((label, i) => (
                    <div key={label} className={cl("field")}>
                        <Heading tag="h5">{label}</Heading>
                        <TextInput
                            autoFocus={i === 0}
                            value={values[label] ?? ""}
                            onChange={v => setValues(s => ({ ...s, [label]: v }))}
                        />
                    </div>
                ))}
                <button type="submit" hidden />
            </form>
        </Modal>
    );
}

/** Ask for each {input:Label}. Resolves null if cancelled. */
export function promptForInputs(labels: string[]) {
    return new Promise<Record<string, string> | null>(resolve => {
        openModal(props => <InputPromptModal {...props} labels={labels} onDone={resolve} />, {
            onCloseCallback: () => resolve(null)
        });
    });
}
