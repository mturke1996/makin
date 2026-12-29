/**
 * The identity of one new record, kept for as long as its form is open. Saving again after a slow answer repeats the
 * same operation (Firestore rewrites the same document) instead of adding a second payment or expense.
 */
export interface RecordOperation {
  id: string;
  createdAt: string;
}

export const newOperation = (): RecordOperation => ({ id: crypto.randomUUID(), createdAt: new Date().toISOString() });
