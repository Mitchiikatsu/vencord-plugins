/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { JSX } from "react";

type IconProps = JSX.IntrinsicElements["svg"];

function make(d: string) {
    return ({ height = 24, width = 24, className, ...rest }: IconProps) => (
        <svg aria-hidden="true" role="img" width={width} height={height} className={className} viewBox="0 0 24 24" {...rest}>
            <path fill="currentColor" d={d} />
        </svg>
    );
}

export const ClipIcon = make("M16 2H8a2 2 0 0 0-2 2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-1a2 2 0 0 0-2-2Zm-8 2h8v2H8V4Zm-1 7h10v2H7v-2Zm0 4h7v2H7v-2Z");

export const CameraIcon = make("M9 3 7.2 5H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3.2L15 3H9Zm3 5a5 5 0 1 1 0 10 5 5 0 0 1 0-10Zm0 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z");

export const PinIcon = make("M16 3a1 1 0 0 1 .7 1.7L16 5.4V10l2.7 2.7A1 1 0 0 1 18 14.4h-5V21a1 1 0 0 1-2 0v-6.6H6a1 1 0 0 1-.7-1.7L8 10V5.4l-.7-.7A1 1 0 0 1 8 3h8Z");

export const FlagIcon = make("M5 2a1 1 0 0 1 1 1v1h12.4a1 1 0 0 1 .8 1.6L16.6 9l2.6 3.4a1 1 0 0 1-.8 1.6H6v7a1 1 0 0 1-2 0V3a1 1 0 0 1 1-1Z");

export const RangeIcon = make("M5 3h14a1 1 0 0 1 0 2H5a1 1 0 0 1 0-2Zm0 16h14a1 1 0 0 1 0 2H5a1 1 0 0 1 0-2Zm7-12 4 4h-3v2h3l-4 4-4-4h3v-2H8l4-4Z");

export const TextIcon = make("M4 5a1 1 0 0 1 1-1h14a1 1 0 0 1 0 2h-6v13a1 1 0 0 1-2 0V6H5a1 1 0 0 1-1-1Z");

export const DiceIcon = make("M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm2.5 3a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm9 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3ZM12 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3ZM7.5 15a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm9 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z");

export const BoltIcon = make("M13 2 4 14h7l-1 8 9-12h-7l1-8Z");

export const TagIcon = make("M10 3a1 1 0 0 1 1 1.2L10.4 8h4l.6-4.2a1 1 0 0 1 2 .4L16.4 8H19a1 1 0 0 1 0 2h-2.9l-.6 4H18a1 1 0 0 1 0 2h-2.8l-.6 4.2a1 1 0 0 1-2-.4l.6-3.8h-4l-.6 4.2a1 1 0 0 1-2-.4L7.2 16H5a1 1 0 0 1 0-2h2.5l.6-4H6a1 1 0 0 1 0-2h2.4L9 3.8A1 1 0 0 1 10 3Zm.1 7-.6 4h4l.6-4h-4Z");
