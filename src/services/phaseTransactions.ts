import { deleteField, doc, runTransaction, writeBatch, type Firestore } from 'firebase/firestore';
import type { ProjectPhase } from '../types';
import { isPhaseClosed } from '../core/finance/projectPhases';

/** What closing or reopening a phase changed, for the message and the audit trail. */
export interface PhaseStatusReceipt {
  name: string;
  clientId: string;
}

const phaseRef = (db: Firestore, id: string) => {
  if (!id || id.includes('/')) throw new Error('معرّف المرحلة غير صالح');
  return doc(db, 'project_phases', id);
};

const GONE_MESSAGE = 'المرحلة لم تعد موجودة. حدّث الصفحة ثم حاول مجدداً.';

export interface PhaseClosing {
  /** The day the phase was closed (YYYY-MM-DD). */
  closedAt: string;
  closedBy: string;
  note?: string;
}

/**
 * Closes a phase in one transaction: the server copy decides, so two people closing it at once never overwrite
 * each other's date and note. The planned end date is left as it was agreed.
 */
export async function closePhaseAtomic(
  db: Firestore,
  id: string,
  closing: PhaseClosing,
  now: string = new Date().toISOString(),
): Promise<PhaseStatusReceipt> {
  const ref = phaseRef(db, id);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(closing.closedAt)) throw new Error('اختر تاريخ إغلاق صحيحاً');
  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error(GONE_MESSAGE);
    const phase = snapshot.data() as ProjectPhase;
    if (isPhaseClosed(phase)) throw new Error('المرحلة مغلقة بالفعل.');
    const note = closing.note?.trim();
    transaction.update(ref, {
      status: 'completed',
      closedAt: closing.closedAt,
      closedBy: closing.closedBy,
      closeNote: note ? note : deleteField(),
      updatedAt: now,
    });
    return { name: phase.name, clientId: phase.clientId };
  });
}

/** Opens a closed phase again. The closing date and note go away: a phase that is open has none. */
export async function reopenPhaseAtomic(
  db: Firestore,
  id: string,
  now: string = new Date().toISOString(),
): Promise<PhaseStatusReceipt> {
  const ref = phaseRef(db, id);
  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error(GONE_MESSAGE);
    const phase = snapshot.data() as ProjectPhase;
    if (!isPhaseClosed(phase)) throw new Error('المرحلة ليست مغلقة.');
    transaction.update(ref, {
      status: 'in_progress',
      closedAt: deleteField(),
      closedBy: deleteField(),
      closeNote: deleteField(),
      updatedAt: now,
    });
    return { name: phase.name, clientId: phase.clientId };
  });
}

/** A Firestore batch holds at most 500 writes; one is the phase itself. */
const MAX_LINKED_ITEMS = 499;

/** Deletes a phase and unlinks its BOQ items in one batch, so no item is left pointing at a phase that is gone. */
export async function deletePhaseAtomic(
  db: Firestore,
  id: string,
  boqItemIds: readonly string[],
  now: string = new Date().toISOString(),
): Promise<void> {
  const ref = phaseRef(db, id);
  if (boqItemIds.length > MAX_LINKED_ITEMS) throw new Error('بنود الكميات المرتبطة بالمرحلة كثيرة جداً. انقل بعضها إلى مرحلة أخرى أولاً.');
  const batch = writeBatch(db);
  for (const itemId of boqItemIds) batch.update(doc(db, 'boq_items', itemId), { phaseId: deleteField(), updatedAt: now });
  batch.delete(ref);
  await batch.commit();
}
