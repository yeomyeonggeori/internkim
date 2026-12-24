export const boxCodeFailures = ['unreachable', 'noCodeNow', 'tooOldToAnswer', 'anotherBox', 'networkRefused'] as const;

export type BoxCodeFailure = (typeof boxCodeFailures)[number];
