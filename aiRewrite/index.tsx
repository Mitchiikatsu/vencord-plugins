/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import { ChatBarButton, ChatBarButtonFactory } from "@api/ChatButtons";
import { definePluginSettings } from "@api/Settings";
import { classNameFactory } from "@utils/css";
import { insertTextIntoChatInputBox } from "@utils/discord";
import definePlugin, { IconComponent, OptionType, PluginNative } from "@utils/types";
import { RenderModalProps } from "@vencord/discord-types";
import { DraftStore, DraftType, Modal, openModal, showToast, TextArea, TextInput, useState } from "@webpack/common";

const Native = VencordNative.pluginHelpers.AIRewrite as PluginNative<typeof import("./native")>;
const cl = classNameFactory("vc-airewrite-");

const settings = definePluginSettings({
    apiKey: {
        type: OptionType.STRING,
        description: "Your Groq API key (get one free at console.groq.com/keys)",
        default: ""
    },
    model: {
        type: OptionType.STRING,
        description: "Groq model to use. Leave empty to pick one automatically (also happens if this one stops existing)",
        default: ""
    }
});

const PRESETS = ["Fix grammar & spelling", "More casual", "More formal", "Shorter", "Funnier", "Nicer", "More confident"];

const SYSTEM_PROMPT = [
    "You rewrite Discord chat messages for the user.",
    "Follow the user's instruction exactly.",
    "Reply with only the rewritten message: no quotes, labels, options or explanations.",
    "Keep the original language unless told otherwise.",
    "Keep mentions, emojis, links and markdown intact."
].join(" ");

let lastPrompt = "";

const SparkleIcon: IconComponent = ({ width = 20, height = 20, className }) => (
    <svg width={width} height={height} className={className} viewBox="0 0 24 24">
        <path
            fill="currentColor"
            d="M10 3.5 11.7 8.3 16.5 10l-4.8 1.7L10 16.5 8.3 11.7 3.5 10l4.8-1.7L10 3.5Zm8 9 .9 2.6 2.6.9-2.6.9L18 19.5l-.9-2.6-2.6-.9 2.6-.9.9-2.6ZM18 2l.6 1.4L20 4l-1.4.6L18 6l-.6-1.4L16 4l1.4-.6L18 2Z"
        />
    </svg>
);

// Select everything in the message box and type over it, like a user would, so Discord's editor handles it natively
function replaceChatInput(textbox: HTMLElement | null, text: string) {
    if (!textbox?.isConnected) return insertTextIntoChatInputBox(text);

    textbox.focus();
    const range = document.createRange();
    range.selectNodeContents(textbox);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);

    // let the editor pick up the new selection before typing over it
    setTimeout(() => {
        if (!document.execCommand("insertText", false, text)) insertTextIntoChatInputBox(text);
    }, 50);
}

function RewriteModal({ initialText, textbox, ...props }: RenderModalProps & { initialText: string; textbox: HTMLElement | null; }) {
    const [message, setMessage] = useState(initialText);
    const [prompt, setPrompt] = useState(lastPrompt);
    const [result, setResult] = useState("");
    const [error, setError] = useState<string>();
    const [loading, setLoading] = useState(false);

    async function generate(instruction = prompt) {
        if (!settings.store.apiKey) return setError("Add your Groq API key in the AIRewrite plugin settings first.");
        if (!message.trim()) return setError("Type a message to rewrite.");
        if (!instruction.trim()) return setError("Say how to change it, or pick a preset.");

        lastPrompt = instruction;
        setError(undefined);
        setLoading(true);
        const res = await Native.rewrite(
            settings.store.apiKey.trim(),
            settings.store.model.trim(),
            SYSTEM_PROMPT,
            `Instruction: ${instruction}\n\nMessage:\n${message}`
        );
        setLoading(false);

        if ("error" in res) return setError(res.error);
        settings.store.model = res.model;
        setResult(res.text);
    }

    function use() {
        props.onClose();
        // wait for the modal to give focus back to the chat
        setTimeout(() => replaceChatInput(textbox, result), 100);
        showToast({ text: "Rewritten message is in your chat box", variant: "success" });
    }

    return (
        <Modal
            {...props}
            size="md"
            title="AI Rewrite"
            subtitle={settings.store.model ? `Groq · ${settings.store.model}` : "Powered by Groq"}
            notice={error ? { message: error, type: "critical" } : undefined}
            actions={[
                { text: "Cancel", variant: "secondary", onClick: props.onClose },
                { text: result ? "Regenerate" : "Generate", variant: result ? "secondary" : "primary", onClick: () => generate(), loading },
                ...(result ? [{ text: "Use it", variant: "primary" as const, onClick: use }] : [])
            ]}
        >
            <div className={cl("form")}>
                <div className={cl("field")}>
                    <span className={cl("label")}>Your message</span>
                    <TextArea value={message} onChange={setMessage} rows={3} placeholder="Type the message you want to change…" />
                </div>

                <div className={cl("field")}>
                    <span className={cl("label")}>What should the AI do?</span>
                    <TextInput value={prompt} onChange={setPrompt} placeholder="e.g. make it sound sarcastic" autoFocus />
                    <div className={cl("presets")}>
                        {PRESETS.map(p => (
                            <button key={p} className={cl("chip", prompt === p && "chip-active")} onClick={() => { setPrompt(p); generate(p); }}>
                                {p}
                            </button>
                        ))}
                    </div>
                </div>

                {(result || loading) && (
                    <div className={cl("field")}>
                        <span className={cl("label")}>Result {loading && "(thinking…)"}</span>
                        <TextArea value={result} onChange={setResult} rows={Math.min(8, Math.max(3, result.split("\n").length))} />
                    </div>
                )}
            </div>
        </Modal>
    );
}

const AIRewriteButton: ChatBarButtonFactory = ({ isAnyChat, channel }) => {
    if (!isAnyChat) return null;

    return (
        <ChatBarButton
            tooltip="AI Rewrite"
            onClick={e => {
                const initialText = DraftStore.getDraft(channel.id, DraftType.ChannelMessage) ?? "";
                const textbox = (e.currentTarget as HTMLElement).closest("form")?.querySelector<HTMLElement>('[role="textbox"]') ?? null;
                openModal(props => <RewriteModal {...props} initialText={initialText} textbox={textbox} />);
            }}
        >
            <SparkleIcon />
        </ChatBarButton>
    );
};

export default definePlugin({
    name: "AIRewrite",
    description: "Rewrite your message with AI (Groq) using your own instruction",
    authors: [{ name: "Mitchikatsu", id: 0n }],
    settings,

    chatBarButton: {
        icon: SparkleIcon,
        render: AIRewriteButton
    }
});
