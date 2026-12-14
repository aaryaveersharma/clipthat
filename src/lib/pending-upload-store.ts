import type { ValidatedClientVideo } from '@/src/lib/client-video-validation';

let pendingVideoUpload: ValidatedClientVideo | null = null;

export function setPendingVideoUpload(item: ValidatedClientVideo | null): void {
  pendingVideoUpload = item;
}

export function consumePendingVideoUpload(): ValidatedClientVideo | null {
  const current = pendingVideoUpload;
  pendingVideoUpload = null;
  return current;
}

export function peekPendingVideoUpload(): ValidatedClientVideo | null {
  return pendingVideoUpload;
}
