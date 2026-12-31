import { z } from 'zod';

enum QuestionKind {
  Choice = 'choice',
  Approval = 'approval',
}

const messageTimeSchema = z.number().int().nonnegative();

export const messengerPersonSchema = z.strictObject({
  personID: z.string().min(1).describe('Absent for the agent, and for an account no current member holds.').optional(),
  name: z.string(),
});

export const messageAttachmentSchema = z.strictObject({
  fileName: z.string().min(1),
  contentType: z.string().min(1),
  sizeBytes: z.number().int().nonnegative(),
  digest: z.string().min(1).describe('The SHA-256 of the file.').optional(),
});

const messageReactionSchema = z.strictObject({
  emoji: z.string().min(1),
  people: z.array(messengerPersonSchema),
});

const messageMentionsSchema = z.strictObject({
  isEveryone: z.boolean().describe('true when it calls everyone in the conversation.').optional(),
  people: z.array(messengerPersonSchema).optional(),
});

const messageQuestionSchema = z.strictObject({
  interactionID: z.string().min(1),
  kind: z.enum(QuestionKind).describe('approval holds a piece of work until it is answered; choice asks for a decision.'),
  askedPerson: messengerPersonSchema.describe('Who may answer it.').optional(),
  options: z.array(z.strictObject({
    key: z.string().min(1),
    label: z.string(),
    isRecommended: z.boolean().optional(),
    fields: z.array(z.strictObject({
      name: z.string().min(1),
      choices: z.array(z.string()).describe('The only values the field takes. Absent for one that takes any text.').optional(),
    })).describe('What the asked person may fill in with this option.').optional(),
  })),
  isAnswered: z.boolean().describe('true once it was answered or closed. Absent while it waits.').optional(),
  answeredKey: z.string().min(1).describe('The option that was chosen. Absent when it closed without one.').optional(),
  card: z.array(z.unknown()).describe('The A2UI messages the question is drawn from. Present only in a message read by messageIDs.').optional(),
});

export const messageDetailFields = {
  author: messengerPersonSchema.describe('Who wrote it.').optional(),
  editedAt: messageTimeSchema.describe('When its text was last changed, in milliseconds like createdAt. The agent writes an answer by editing it.').optional(),
  attachments: z.array(messageAttachmentSchema).describe('The files in the message. message_attachment_download opens them by its messageID and their fileName.').optional(),
  reactions: z.array(messageReactionSchema).optional(),
  mentions: messageMentionsSchema.optional(),
  question: messageQuestionSchema.describe('The question the agent asked with this message. The asked person answers it with message_question_answer.').optional(),
  answeredMessageIDs: z.array(z.string().min(1)).describe('On an answer the agent wrote, the messages it answers.').optional(),
  isCheckpoint: z.boolean().describe('true for a note the agent left while it was still working.').optional(),
  isFailure: z.boolean().describe('true when the agent says here that the work failed.').optional(),
  replyCount: z.number().int().positive().describe('Replies in the thread it starts, answered with threadRootsOnly. Absent when nobody replied.').optional(),
  lastReplyAt: messageTimeSchema.describe('When the newest reply came. Answered with threadRootsOnly.').optional(),
};
