import { z } from 'zod';

import {
  CapabilityAnsweredBy,
  CapabilityEstimatedLatency,
  CapabilitySideEffect,
} from './protocol';
import { attachedFileNaming, attachmentsSchema } from './attachments';
import { commandLinesResultSchema, commandLinesSchema } from './command-lines';
import { handoffReasonSchema, notTheirsBecauseItIsHard } from './handoff';

import type { CapabilityToolDefinition } from './definition';

const longestTakeoverSecond = 15 * 60;
const longestWorkSecond = 120;
export const browserCallTimeoutSecond = longestTakeoverSecond + longestWorkSecond;

const browserReadInputSchema = z.strictObject({
  commands: commandLinesSchema('agent-browser command lines without the program name, one word per entry, run in order in this one call: [["snapshot"], ["get", "text", "@e12"]]. The first word of each line is the command.'),
});

const browserActInputSchema = z.strictObject({
  commands: commandLinesSchema('agent-browser command lines without the program name, one word per entry, run in order in this one call: [["open", "https://example.com/form"], ["fill", "@e3", "이샘플"], ["select", "@e5", "sales"], ["click", "@e7"]]. The first word of each line is the command; a ref is copied exactly from the latest snapshot.'),
  attachments: attachmentsSchema
    .describe(`Files an upload line puts in the page, each named ${attachedFileNaming}. They are carried to the computer the browser runs on, and the line names one by its file name: ["upload", "@e4", "photo.png"]. A file already on the requester\'s computer is not listed here: while the browser runs there, the line names its full path on that computer.`)
    .optional(),
});

const browserActInputIntentSchema = browserActInputSchema.partial();

const browserHandoffInputSchema = z.strictObject({
  because: handoffReasonSchema,
  step: z.string()
    .min(1)
    .describe('What the requester does in the browser themselves, in a few plain words of their language, because they read it: "sign in to the vendor portal", "enter the code sent to their phone".'),
  handoff: z.string()
    .describe('Leave unset. The runtime sets it when the requester takes the browser.')
    .optional(),
});

const browserHandoffResultSchema = z.strictObject({
  ended: z.enum(['done', 'abandoned', 'expired'])
    .describe('done: the requester handed the browser back as finished. abandoned: they handed it back without finishing. expired: nobody handed it back in time.'),
  origin: z.string().describe('The origin of the page the browser shows now.'),
  signInOrigin: z.string().describe('The origin of the page that was handed over.'),
  signInCookiesChanged: z.boolean()
    .describe("Whether this browser's cookies for signInOrigin changed while the requester had it. Absent when that could not be compared.")
    .optional(),
});

export const browserToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'browser_read',
    namespace: 'browser',
    answeredBy: CapabilityAnsweredBy.Local,
    privacyClass: 'device_browser',
    policyResource: 'tool:browser_read',
    description: "Read the page in the requester's own browser profile, which runs on their computer while the internkim app is open there and on the company computer otherwise, with agent-browser commands that change nothing, several in one call: snapshot, the page as a tree whose refs such as @e3 name elements for later commands; get text, value, attribute, title or url; is visible, enabled or checked; wait a number of milliseconds or for a load state such as --load networkidle; screenshot, whose picture comes back attached and which takes only its options here; console; errors; frame, which looks into one frame until frame main. A snapshot says which frames it leaves out, and a sign-in form is often in one. A snapshot that names no size is taken interactive, and one too long for an answer comes back shallower with how to read one region in full. eval and a wait on a JavaScript condition run JavaScript in the page, so they are in browser_act, because a script can change the page.",
    version: '2',
    estimatedLatency: CapabilityEstimatedLatency.Interactive,
    timeoutSecond: browserCallTimeoutSecond,
    inputSchema: browserReadInputSchema,
    result: { schema: commandLinesResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'browser_act',
    namespace: 'browser',
    answeredBy: CapabilityAnsweredBy.Local,
    privacyClass: 'device_browser',
    policyResource: 'tool:browser_act',
    description: "Operate the page in that same browser with agent-browser commands, several in one call, in order: open a URL, click, fill, type, select, check, press, scroll, hover, drag, tab, back, upload, which puts files in the page through a file input or the button that opens a file chooser, dialog, which accepts or dismisses what the page asks, eval, which runs JavaScript in the page and answers its last value, such as every row of a table at once, and wait --fn, which waits until a JavaScript condition in the page holds. It also runs every browser_read command. The call stops at the first command that fails, says which and why, and runs none after it. When the last command that ran acted, the answer carries a snapshot of the page it left, and the next refs come from there. A sign-in, a one-time code or a check meant for a person goes to browser_handoff; an address the requester opens themselves is a different browser without what was done here. They can watch this browser and take it at any moment: the call then waits until they hand it back, and answers with the page as they left it.",
    version: '2',
    estimatedLatency: CapabilityEstimatedLatency.Interactive,
    timeoutSecond: browserCallTimeoutSecond,
    inputSchema: browserActInputSchema,
    inputIntentSchema: browserActInputIntentSchema,
    result: { schema: commandLinesResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.ExternalWrite,
  },
  {
    name: "browser_handoff",
    namespace: "browser",
    answeredBy: CapabilityAnsweredBy.Local,
    privacyClass: "device_browser",
    policyResource: "tool:browser_handoff",
    description: `Hand the browser to the requester for one step only they may do: signing in, typing a secret or giving their consent. ${notTheirsBecauseItIsHard('browser_act')} Open the page that needs them first; they take that very page, on whichever computer it is open. Never type a password or code yourself and never ask for one in the conversation. The call waits while they work and answers how it ended and where the browser is; nothing they see or type there reaches you. An end of abandoned or expired leaves that one step undone and nothing else: another site or step can still be handed over.`,
    version: "2",
    estimatedLatency: CapabilityEstimatedLatency.Interactive,
    inputSchema: browserHandoffInputSchema,
    result: { schema: browserHandoffResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
];
