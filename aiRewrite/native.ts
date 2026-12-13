/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { IpcMainInvokeEvent } from "electron";

export type RewriteResult = { text: string; model: string; } | { error: string; };

const API = "https://api.groq.com/openai/v1";

// Groq retires models often, so fall back to whatever chat model the key can use
const PREFERRED = [/gpt-oss-120b/, /llama-4-maverick/, /kimi-k2/, /llama-3\.3-70b/, /qwen3?-32b/, /llama-4-scout/, /gpt-oss-20b/, /llama-3\.1-8b/];
const NOT_CHAT = /whisper|tts|guard|playai|orpheus|distil|compound|safeguard|prompt-guard/i;

class GroqError extends Error {
    constructor(message: string, readonly modelMissing: boolean) {
        super(message);
    }
}

async function groq(apiKey: string, path: string, body?: object) {
    const res = await fetch(API + path, {
        method: body ? "POST" : "GET",
        headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: body && JSON.stringify(body)
    });

    const json = await res.json().catch(() => null);
    if (!res.ok) {
        const err = json?.error;
        throw new GroqError(err?.message ?? `Groq returned ${res.status}`, err?.code === "model_not_found" || err?.code === "model_decommissioned" || res.status === 404 || /does not exist|decommissioned/i.test(err?.message ?? ""));
    }
    return json;
}

async function pickModel(apiKey: string) {
    const { data } = await groq(apiKey, "/models");
    const ids: string[] = data.filter((m: any) => m.active !== false).map((m: any) => m.id).filter((id: string) => !NOT_CHAT.test(id));

    for (const re of PREFERRED) {
        const id = ids.find(i => re.test(i));
        if (id) return id;
    }
    if (!ids.length) throw new GroqError("Your Groq key has no chat models available", false);
    return ids[0];
}

async function complete(apiKey: string, model: string, system: string, user: string) {
    const json = await groq(apiKey, "/chat/completions", {
        model,
        temperature: 0.7,
        messages: [{ role: "system", content: system }, { role: "user", content: user }]
    });

    // reasoning models may wrap their thinking in <think> tags
    const text = json?.choices?.[0]?.message?.content?.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
    if (!text) throw new GroqError("Groq returned an empty reply", false);
    return text as string;
}

// Runs in the main process because Discord's CSP blocks requests to other sites from the page
export async function rewrite(_: IpcMainInvokeEvent, apiKey: string, model: string, system: string, user: string): Promise<RewriteResult> {
    try {
        if (!model) model = await pickModel(apiKey);
        try {
            return { text: await complete(apiKey, model, system, user), model };
        } catch (e) {
            if (!(e instanceof GroqError && e.modelMissing)) throw e;
            model = await pickModel(apiKey);
            return { text: await complete(apiKey, model, system, user), model };
        }
    } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
    }
}
