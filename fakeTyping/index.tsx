/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ChatBarButton, ChatBarButtonFactory } from "@api/ChatButtons";
import { findGroupChildrenByChildId, NavContextMenuPatchCallback } from "@api/ContextMenu";
import definePlugin, { IconComponent } from "@utils/types";
import { Channel } from "@vencord/discord-types";
import { ChannelStore, FluxDispatcher, Menu, React, RestAPI, SelectedChannelStore, UserStore, useStateFromStores } from "@webpack/common";

// Discord shows a typing indicator for ~10s after each signal
const RESEND_MS = 8000;

const active = new Set<string>();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

// Discord hides your own entry in the typing bar; the patch shows it for channels you fake type in
function setOwnTyping(channelId: string, typing: boolean) {
    const userId = UserStore.getCurrentUser()?.id;
    if (!userId) return;

    FluxDispatcher.dispatch({
        type: typing ? "TYPING_START" : "TYPING_STOP",
        channelId,
        userId,
        guildId: ChannelStore.getChannel(channelId)?.guild_id ?? undefined
    });
}

function sendTyping(channelId: string) {
    setOwnTyping(channelId, true);
    RestAPI.post({ url: `/channels/${channelId}/typing` }).catch(() => stopFaking(channelId));
}

function stopFaking(channelId: string) {
    active.delete(channelId);
    setOwnTyping(channelId, false);
}

function toggle(channelId: string) {
    if (active.has(channelId)) stopFaking(channelId);
    else {
        active.add(channelId);
        sendTyping(channelId);
    }

    if (active.size && !timer) timer = setInterval(() => active.forEach(sendTyping), RESEND_MS);
    else if (!active.size && timer) {
        clearInterval(timer);
        timer = undefined;
    }

    listeners.forEach(l => l());
}

function useIsActive(channelId: string) {
    const [, rerender] = React.useReducer(x => x + 1, 0);
    React.useEffect(() => {
        listeners.add(rerender);
        return () => void listeners.delete(rerender);
    }, []);
    return active.has(channelId);
}

const KeyboardIcon: IconComponent = ({ on, width = 20, height = 20, className }) => {
    return (
        <svg width={width} height={height} className={className} viewBox="0 0 24 24">
            <path
                fill={on ? "var(--status-positive)" : "currentColor"}
                d="M20 5H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2Zm-9 3h2v2h-2V8Zm0 3h2v2h-2v-2ZM8 8h2v2H8V8Zm0 3h2v2H8v-2Zm-1 2H5v-2h2v2Zm0-3H5V8h2v2Zm9 7H8v-2h8v2Zm0-4h-2v-2h2v2Zm0-3h-2V8h2v2Zm3 3h-2v-2h2v2Zm0-3h-2V8h2v2Z"
            />
        </svg>
    );
};

const FakeTypingButton: ChatBarButtonFactory = ({ isAnyChat, channel }) => {
    const on = useIsActive(channel.id);
    if (!isAnyChat) return null;

    return (
        <ChatBarButton tooltip={on ? "Stop fake typing" : "Fake typing"} onClick={() => toggle(channel.id)}>
            <KeyboardIcon on={on} />
        </ChatBarButton>
    );
};

const TextareaContext: NavContextMenuPatchCallback = children => {
    const channelId = useStateFromStores([SelectedChannelStore], () => SelectedChannelStore.getChannelId());
    const on = useIsActive(channelId);
    const group = findGroupChildrenByChildId("submit-button", children);
    if (!group || !channelId) return;

    const idx = group.findIndex(c => c?.props?.id === "submit-button");
    group.splice(idx + 1, 0,
        <Menu.MenuCheckboxItem id="vc-fake-typing" label="Fake Typing" checked={on} action={() => toggle(channelId)} />
    );
};

const ChannelContext: NavContextMenuPatchCallback = (children, { channel }: { channel?: Channel; }) => {
    const on = useIsActive(channel?.id ?? "");
    if (!channel) return;

    children.push(
        <Menu.MenuCheckboxItem id="vc-fake-typing" label="Fake Typing" checked={on} action={() => toggle(channel.id)} />
    );
};

export default definePlugin({
    name: "FakeTyping",
    description: "Show that you're typing in a channel even when you aren't",
    authors: [{ name: "Mitchikatsu", id: 0n }],
    patches: [
        {
            find: "isPreviewingOwnTypingIndicator",
            replacement: {
                // arguments[0] is the channel passed to the typing users hook
                match: /\.keys\(\)\.filter\((\i)=>\1!==(\i)\?\.id\)/,
                replace: ".keys().filter($1=>$1!==$2?.id||$self.isFaking(arguments[0]?.id))"
            }
        }
    ],

    isFaking: (channelId: string) => active.has(channelId),

    chatBarButton: {
        icon: KeyboardIcon,
        render: FakeTypingButton
    },

    contextMenus: {
        "textarea-context": TextareaContext,
        "channel-context": ChannelContext,
        "gdm-context": ChannelContext
    },

    stop() {
        active.forEach(stopFaking);
        clearInterval(timer);
        timer = undefined;
        listeners.forEach(l => l());
    }
});
