import { z } from 'zod';

export const handoffReasons = ['sign_in', 'secret', 'consent', 'requested'] as const;

export const handoffReasonSchema = z.enum(handoffReasons)
  .describe("What makes this step the requester's alone. sign_in: proving who they are, a one-time code, a passkey or a check meant for a person included. secret: typing what only they may know, such as a password or a card number. consent: granting a permission or agreeing to terms in their own name. requested: they said they would do this step themselves. A step that fits none of these is not handed over.");

export function notTheirsBecauseItIsHard(tools: string): string {
  return `A step is not theirs because a command failed, was refused or looks hard: do it another way with ${tools}, or say in your answer what stopped you.`;
}
