# Vencord Plugins

**Built for one user. Shared with a few.**

These started as fixes for my own Discord. Somewhere along the way they got good enough to share.

## Plugins

| Plugin | What it does |
| --- | --- |
| **QuickClips** | Save any message, link or media as a reusable clip. Paste clips with a trigger word or the picker, jump back to the original message, and screenshot single messages or whole ranges of a chat. |
| **SmoothCord** | Makes the desktop app feel smooth and light: spring animations with blur-in popups, cascading menus and stickers that fly into the chat, native-style easing, smoother scrolling, the dedicated GPU on dual-GPU laptops, and less CPU and RAM while Discord is in the background. |
| **FakeTyping** | A chat bar button that keeps showing "is typing…" in a channel until you turn it off, and shows your own indicator so you see what others see. |
| **AIRewrite** | A chat bar button that rewrites your message with AI (Groq) from your own instruction or a preset like "More formal" or "Funnier". Needs your own free Groq API key. |

## Installing

These are Vencord *userplugins*, so you need to build Vencord from source.

1. Set up Vencord from source: https://docs.vencord.dev/installing/
2. Copy the plugin folders you want (`quickClips`, `smoothCord`, `fakeTyping`, `aiRewrite`) into `src/userplugins/` in your Vencord folder.
3. Build and inject:
   ```sh
   pnpm build
   pnpm inject
   ```
4. Fully restart Discord, then enable the plugins in **Settings → Vencord → Plugins**.

QuickClips, SmoothCord and AIRewrite include native (desktop) code, so they work in the Discord desktop app, not the browser extension.

## Disclaimer

Client mods like Vencord break Discord's Terms of Service. Use at your own risk.

## License

GPL-3.0, like Vencord.
