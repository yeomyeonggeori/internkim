import { z } from 'zod';

import {
  CapabilityAnsweredBy,
  CapabilityEstimatedLatency,
  CapabilitySideEffect,
} from './protocol';
import { commandLinesResultSchema, commandLinesSchema } from './command-lines';
import { handoffReasonSchema, notTheirsBecauseItIsHard } from './handoff';

import type { CapabilityToolDefinition } from './definition';

export const desktopWorkTimeoutSecond = 120;

const desktopReadInputSchema = z.strictObject({
  commands: commandLinesSchema('agent-desktop command lines without the program name, one word per entry, run in order in this one call: [["list-windows"], ["snapshot", "--app", "Finder"]]. The first word of each line is the command.'),
});

const desktopActInputSchema = z.strictObject({
  commands: commandLinesSchema('agent-desktop command lines without the program name, one word per entry, run in order in this one call: [["type", "@s8f3k2p9:e4", "분기 보고서"], ["press", "cmd+s"]]. The first word of each line is the command; a ref is copied exactly from the latest snapshot, and the text a line writes follows its ref.'),
});

const desktopActInputIntentSchema = desktopActInputSchema.partial();

const desktopRunInputSchema = z.strictObject({
  command: z.string()
    .min(1)
    .describe('One shell command line, run by the requester\'s own login shell in their home directory: "sqlite3 -readonly ~/Library/Messages/chat.db \'select count(*) from message\'".'),
});

const desktopRunResultSchema = z.strictObject({
  exitCode: z.number().int().nullable().describe('What the command exited with; null when a signal ended it.'),
  stdout: z.string().describe('What it printed, cut with a note past 30,000 characters.'),
  stderr: z.string().describe('What it printed as errors, cut the same way.'),
});

const desktopHandoffInputSchema = z.strictObject({
  because: handoffReasonSchema,
  step: z.string()
    .min(1)
    .describe('What the requester does on their computer themselves, in a few plain words of their language, because they read it: "type the password of the disk image", "allow the screen recording permission".'),
  app: z.string()
    .describe('The app they do it in, by the name list-apps gives it. It is opened and brought to the front on that computer.')
    .optional(),
  handoff: z.string()
    .describe('Leave unset. The runtime sets it when the requester takes the step.')
    .optional(),
});

const desktopHandoffResultSchema = z.strictObject({
  ended: z.enum(['done', 'abandoned', 'expired'])
    .describe('done: the requester says they finished the step. abandoned: they stopped without finishing. expired: nobody answered in time.'),
});

export const desktopToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'desktop_read',
    namespace: 'desktop',
    answeredBy: CapabilityAnsweredBy.Local,
    privacyClass: 'requester_desktop',
    policyResource: 'tool:desktop_read',
    description: "Read the requester's own computer through agent-desktop, which runs inside the internkim desktop app they have open, with commands that change nothing, several in one call: list-windows, snapshot of an app or a window, find one element, wait, list-apps, screenshot. A snapshot is an outline of the window: each line is a role, its \"name\", = its value, its [states], and on what can be acted on a ref. It carries the text on screen, so it answers what a window says without a screenshot; -i leaves that text out. An app with several windows is read by --window-id, from list-windows. [\"snapshot\", \"--window-id\", id, \"--wait-for-gone\", \"statictext:Loading\"] reads a window once that role:text has left it, and --wait-for once one is there. It reaches only the computer of the person who asked, never a colleague's and never the company computer. A command whose arguments the program refuses comes back with that command's usage. A web page is browser_read and browser_act's work.",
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
    description: "Operate the requester's own computer through agent-desktop, several commands in one call, in order: click, type to add text to a ref or set-value to replace all it holds, press a key with the --app it goes to, launch or close an app, move a window, write the clipboard. It also runs every desktop_read command, snapshot included. The work stays out of the requester's way: agent-desktop acts through the accessibility tree without moving the pointer or bringing a window forward. Add --headed to a command line only when the requester needs to watch or take part. The call stops at the first command that fails and runs none after it. When the last command that ran acted, the answer carries a new snapshot of the window it left, a launched app's included, so read that instead of asking for another; the next ref comes from it, because refs belong to the snapshot that printed them. [\"launch\", \"KakaoTalk\"] answers with that app's window whether or not it was already open, so it is the first command when the request names an app. A command whose arguments the program refuses comes back with that command's usage. A password, a one-time code or a permission only a person may grant goes to desktop_handoff.",
    version: '3',
    estimatedLatency: CapabilityEstimatedLatency.Interactive,
    timeoutSecond: desktopWorkTimeoutSecond,
    requiresUserPresence: true,
    inputSchema: desktopActInputSchema,
    inputIntentSchema: desktopActInputIntentSchema,
    result: { schema: commandLinesResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.ExternalWrite,
  },
  {
    name: 'desktop_run',
    namespace: 'desktop',
    answeredBy: CapabilityAnsweredBy.Local,
    privacyClass: 'requester_desktop',
    policyResource: 'tool:desktop_run',
    description: "Run one shell command on the requester's own computer, as them, through the internkim desktop app they have open, and answer its exit code and output. It reaches what they can reach there and nothing on the company computer, whose terminal is bash. It suits the computer's own files and data, such as an app's database, where reading or changing them directly is surer than working the app's window, which is desktop_read and desktop_act's work. A file macOS keeps private, such as Messages or Mail data, cannot be opened until the requester gives the Intern Kim app Full Disk Access in System Settings, a step only they can take: hand it to them with desktop_handoff, app System Settings. A command runs for at most 110 seconds.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Interactive,
    timeoutSecond: desktopWorkTimeoutSecond,
    requiresUserPresence: true,
    inputSchema: desktopRunInputSchema,
    inputIntentSchema: desktopRunInputSchema.partial(),
    result: { schema: desktopRunResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.ExternalWrite,
  },
  {
    name: 'desktop_handoff',
    namespace: 'desktop',
    answeredBy: CapabilityAnsweredBy.Local,
    privacyClass: 'requester_desktop',
    policyResource: 'tool:desktop_handoff',
    description: `Hand the requester one step on their desktop, their own computer, that only they may do: typing a secret or granting a permission, which you never do or ask for in the conversation. ${notTheirsBecauseItIsHard('desktop_act or desktop_run')} The app they need comes to the front there, and they say when it is done. The call waits while they work and answers how it ended; desktop_read and desktop_act are refused meanwhile, so take a snapshot afterwards to see what changed. An end of abandoned or expired leaves that one step undone and nothing else. A step in a web page is browser_handoff's.`,
    version: '2',
    estimatedLatency: CapabilityEstimatedLatency.Interactive,
    requiresUserPresence: true,
    inputSchema: desktopHandoffInputSchema,
    result: { schema: desktopHandoffResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
];
