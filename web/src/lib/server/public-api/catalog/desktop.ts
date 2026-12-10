import { z } from 'zod';

import {
  CapabilityAnsweredBy,
  CapabilityEstimatedLatency,
  CapabilitySideEffect,
} from './protocol';
import { commandLinesResultSchema, commandLinesSchema } from './command-lines';

import type { CapabilityToolDefinition } from './definition';

export const desktopWorkTimeoutSecond = 120;

const desktopReadInputSchema = z.strictObject({
  commands: commandLinesSchema('agent-desktop command lines without the program name, one word per entry, run in order in this one call: [["list-windows"], ["snapshot", "--app", "Finder"]]. The first word of each line is the command.'),
});

const desktopActInputSchema = z.strictObject({
  commands: commandLinesSchema('agent-desktop command lines without the program name, one word per entry, run in order in this one call: [["type", "@s8f3k2p9:e4", "분기 보고서"], ["press", "cmd+s"]]. The first word of each line is the command; a ref is copied exactly from the latest snapshot, and the text a line writes follows its ref.'),
});

const desktopActInputIntentSchema = desktopActInputSchema.partial();

export const desktopToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'desktop_read',
    namespace: 'desktop',
    answeredBy: CapabilityAnsweredBy.Local,
    privacyClass: 'requester_desktop',
    policyResource: 'tool:desktop_read',
    description: "Read the requester's own computer through agent-desktop, which runs inside the internkim desktop app they have open, with commands that change nothing, several in one call: running apps and windows, an app's accessibility tree with refs, one element's state, a screenshot. A snapshot that names no size is taken interactive and compact. It reaches only the computer of the person who asked, never a colleague's and never the company computer. A command whose arguments the program refuses comes back with that command's usage. [\"skills\", \"get\", \"desktop\"] prints the program's guide to refs, retries and headless input. A web page is browser_read and browser_act's work.",
    version: '3',
    estimatedLatency: CapabilityEstimatedLatency.Interactive,
    timeoutSecond: desktopWorkTimeoutSecond,
    requiresUserPresence: true,
    inputSchema: desktopReadInputSchema,
    result: { schema: commandLinesResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'desktop_act',
    namespace: 'desktop',
    answeredBy: CapabilityAnsweredBy.Local,
    privacyClass: 'requester_desktop',
    policyResource: 'tool:desktop_act',
    description: "Operate the requester's own computer through agent-desktop, several commands in one call, in order: click, type into or set a ref, press keys, launch or close an app, move a window, write the clipboard. It also runs every desktop_read command, snapshot included. The work stays out of the requester's way: agent-desktop acts through the accessibility tree without moving the pointer or bringing a window forward. Add --headed to a command line only when the requester needs to watch or take part. The call stops at the first command that fails and runs none after it. When the last command that ran acted, the answer carries a new snapshot of the window it left, and the next ref comes from that snapshot, because refs belong to the snapshot that printed them. A command whose arguments the program refuses comes back with that command's usage. Never type a password or a one-time code; ask the requester to enter it themselves.",
    version: '3',
    estimatedLatency: CapabilityEstimatedLatency.Interactive,
    timeoutSecond: desktopWorkTimeoutSecond,
    requiresUserPresence: true,
    inputSchema: desktopActInputSchema,
    inputIntentSchema: desktopActInputIntentSchema,
    result: { schema: commandLinesResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.ExternalWrite,
  },
];
