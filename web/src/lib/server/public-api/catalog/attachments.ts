import { z } from 'zod';

export const attachedFileNaming =
  'by the exact workspace path the attachment catalog or a file tool result gave, or by the attachment a file upload answered';

export const attachmentsSchema = z.array(z.string().min(1));
