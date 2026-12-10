import { z } from 'zod';

import {
  CapabilityAnsweredBy,
  CapabilityEstimatedLatency,
  CapabilitySideEffect,
} from './protocol';
import { commandLinesResultSchema, commandLinesSchema } from './command-lines';

import type { CapabilityToolDefinition } from './definition';

export const desktopWorkTimeoutSecond = 120;

export const desktopPrograms = ['agent-desktop', 'agent-browser'] as const;

const desktopProgramSchema = z.enum(desktopPrograms)
  .describe('agent-desktop (the default) operates apps and windows. agent-browser operates web pages in a browser window of its own on that computer, which starts signed in to nothing.')
  .optional();

const desktopReadInputSchema = z.strictObject({
  program: desktopProgramSchema,
  commands: commandLinesSchema('Command lines of the program without its name, one word per entry, run in order in this one call: [["list-windows"], ["snapshot", "--app", "Finder"]]. The first word of each line is the command.'),
});

const desktopActInputSchema = z.strictObject({
  program: desktopProgramSchema,
  commands: commandLinesSchema('Command lines of the program without its name, one word per entry, run in order in this one call: [["click", "@s8f3k2p9:e4"], ["press", "cmd+s"]]. The first word of each line is the command; a ref is copied exactly from the latest snapshot.'),
  text: z.string()
    .describe('The text the last command line writes with type, set-value, clipboard-set or fill. Give it here and leave it out of that line.')
    .optional(),
});

const desktopActInputIntentSchema = desktopActInputSchema.partial();

export const desktopToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'desktop_read',
    namespace: 'desktop',
    answeredBy: CapabilityAnsweredBy.Local,
    privacyClass: 'requester_desktop',
    policyResource: 'tool:desktop_read',
    description: "Read the requester's own computer through agent-desktop, which runs inside the internkim desktop app they have open, with commands that change nothing, several in one call: running apps and windows, an app's accessibility tree with refs, one element's state, a screenshot. A snapshot that names no size is taken interactive and compact. It reaches only the computer of the person who asked, never a colleague's and never the company computer. A command whose arguments the program refuses comes back with that command's usage. [\"skills\", \"get\", \"desktop\"] prints the program's guide to refs, retries and headless input. For a web page use program agent-browser, whose guide is [\"skills\", \"get\", \"core\"]: desktop_act [[\"open\", url]] opens the page in a browser window of its own, and [[\"snapshot\"]] reads it.",
    version: '2',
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
    description: "Operate the requester's own computer through agent-desktop, several commands in one call, in order: click, type into or set a ref, press keys, launch or close an app, move a window, write the clipboard. It also runs every desktop_read command, snapshot included. The work stays out of the requester's way: agent-desktop acts through the accessibility tree without moving the pointer or bringing a window forward, and agent-browser's window stays hidden. Add --headed to a command line only when the requester needs to watch or take part, such as signing in or looking at a page before it is sent. agent-browser decides when it starts, so a visible window takes --headed on the command that opens the first page, and changing it later starts the browser again without the page. The call stops at the first command that fails and runs none after it. When the last command that ran acted, the answer carries a new snapshot of the window or page it left, and the next ref comes from that snapshot, because refs belong to the snapshot that printed them. A command whose arguments the program refuses comes back with that command's usage. Never type a password or a one-time code; ask the requester to enter it themselves.",
    version: '2',
    estimatedLatency: CapabilityEstimatedLatency.Interactive,
    timeoutSecond: desktopWorkTimeoutSecond,
    requiresUserPresence: true,
    inputSchema: desktopActInputSchema,
    inputIntentSchema: desktopActInputIntentSchema,
    result: { schema: commandLinesResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.ExternalWrite,
  },
];
