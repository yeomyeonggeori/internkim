const personReferenceForms = 'name or job title without honorific or particle, email, @handle, or the personID a tool result showed';

export function describePersonHint(subject: string): string {
  return `${subject}: ${personReferenceForms}.`;
}

export function describePersonHints(subject: string): string {
  return `${subject}, each by ${personReferenceForms}.`;
}

export const writtenMentionDescription = `To notify somebody in a channel, write <@…> where their name goes, holding their ${personReferenceForms}; it is posted as @ and their name. <@everyone> notifies the whole channel, and <@agent>, with sender requester, calls the assistant into it. A plain @name notifies nobody.`;
