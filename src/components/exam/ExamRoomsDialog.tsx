import React, { useEffect, useState } from 'react';
import { DoorOpen, Pencil, Plus, X } from 'lucide-react';
import { ApiError } from '../../lib/api';
import { createExamRoom, fetchExamRooms, updateExamRoom } from '../../lib/examService';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import type { ExamRoom, ExamRoomStatus, ExamMeta } from '../../lib/types';
import AlertBanner from '../ui/AlertBanner';
import Badge from '../ui/Badge';
import CustomButton from '../ui/CustomButton';
import CustomInput from '../ui/CustomInput';
import Select from '../ui/Select';

interface ExamRoomsDialogProps {
  open: boolean;
  meta: ExamMeta;
  onClose: () => void;
  onChanged: () => void;
}

const EMPTY = { roomCode: '', building: '', capacity: '', status: 'Available' as ExamRoomStatus, notes: '' };

const roomTone = (status: ExamRoomStatus) =>
  status === 'Available' ? 'emerald' : status === 'Maintenance' ? 'amber' : 'rose';

const ExamRoomsDialog: React.FC<ExamRoomsDialogProps> = ({ open, meta, onClose, onChanged }) => {
  const trapRef = useFocusTrap<HTMLDivElement>(open);
  const [rooms, setRooms] = useState<ExamRoom[]>(meta.rooms);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState({ ...EMPTY });
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setRooms(meta.rooms);
    setEditingId(null);
    setDraft({ ...EMPTY });
    setError(null);
    setNotice(null);
    setIsLoading(true);
    fetchExamRooms()
      .then((response) => setRooms(response.rooms))
      .catch((err: ApiError) => setError(err.message || 'Could not load exam rooms.'))
      .finally(() => setIsLoading(false));
  }, [open, meta.rooms]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSaving) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, isSaving, onClose]);

  if (!open) return null;

  const startEdit = (room: ExamRoom) => {
    setEditingId(room.id);
    setDraft({
      roomCode: room.roomCode,
      building: room.building,
      capacity: String(room.capacity),
      status: room.status,
      notes: room.notes ?? '',
    });
    setError(null);
    setNotice(null);
  };

  const resetForm = () => {
    setEditingId(null);
    setDraft({ ...EMPTY });
    setError(null);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (!draft.roomCode.trim() || !draft.building.trim()) {
      setError('Enter the room code and the building.');
      return;
    }
    const capacity = Number(draft.capacity);
    if (!Number.isInteger(capacity) || capacity < 1) {
      setError('Capacity must be a whole number of at least 1.');
      return;
    }

    setIsSaving(true);
    try {
      if (editingId) {
        const response = await updateExamRoom(editingId, {
          building: draft.building.trim(),
          capacity,
          status: draft.status,
          notes: draft.notes.trim(),
        });
        setRooms((current) => current.map((room) => (room.id === editingId ? response.room : room)));
        setNotice(`Room ${response.room.roomCode} updated.`);
      } else {
        const response = await createExamRoom({
          roomCode: draft.roomCode.trim(),
          building: draft.building.trim(),
          capacity,
          status: draft.status,
          notes: draft.notes.trim(),
        });
        setRooms((current) => [...current, response.room].sort((a, b) => a.roomCode.localeCompare(b.roomCode)));
        setNotice(`Room ${response.room.roomCode} added.`);
      }
      resetForm();
      onChanged();
    } catch (err) {
      setError((err as ApiError).message || 'Could not save the room.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-toast flex items-center justify-center p-4">
      <div className="absolute inset-0 scrim backdrop-blur-sm" onClick={isSaving ? undefined : onClose} aria-hidden />
      <div
        ref={trapRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="exam-rooms-title"
        className="relative flex max-h-[90vh] w-full max-w-4xl flex-col rounded-2xl border border-outline-variant bg-surface-container-lowest shadow-elevation-3"
      >
        <div className="flex items-start gap-3 border-b border-outline-variant p-5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-primary bg-primary-container text-on-primary-container">
            <DoorOpen className="h-5 w-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="exam-rooms-title" className="text-body-lg font-bold text-on-surface">
              Exam rooms
            </h2>
            <p className="mt-0.5 text-caption text-on-surface-variant">
              Capacity and availability here are used by scheduling and conflict validation.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="Close"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-on-surface disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <div className="grid flex-1 gap-5 overflow-y-auto p-5 lg:grid-cols-[1fr_320px]">
          <section aria-label="Room list" className="min-w-0">
            {error && (
              <div className="mb-3">
                <AlertBanner tone="error" title="Room list" onDismiss={() => setError(null)}>
                  {error}
                </AlertBanner>
              </div>
            )}
            {notice && (
              <div className="mb-3">
                <AlertBanner tone="success" onDismiss={() => setNotice(null)}>
                  {notice}
                </AlertBanner>
              </div>
            )}
            {isLoading ? (
              <p className="rounded-xl border border-outline-variant bg-surface-container-low p-6 text-body text-on-surface-variant">
                Loading rooms…
              </p>
            ) : rooms.length === 0 ? (
              <p className="rounded-xl border border-dashed border-outline-variant bg-surface-container-low p-6 text-body text-on-surface-variant">
                No exam rooms yet. Add the halls your school uses for exams.
              </p>
            ) : (
              <ul className="divide-y divide-outline-variant overflow-hidden rounded-xl border border-outline-variant bg-surface-container-low">
                {rooms.map((room) => (
                  <li key={room.id} className="flex flex-wrap items-center gap-3 p-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-mono text-body font-semibold text-on-surface">{room.roomCode}</p>
                      <p className="text-caption text-on-surface-variant">
                        {room.building} · {room.capacity} seats
                        {room.notes ? ` · ${room.notes}` : ''}
                      </p>
                    </div>
                    <Badge tone={roomTone(room.status)} dot>
                      {room.status}
                    </Badge>
                    <CustomButton
                      variant="ghost"
                      size="sm"
                      icon={<Pencil className="h-4 w-4" aria-hidden />}
                      onClick={() => startEdit(room)}
                    >
                      Edit
                    </CustomButton>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <form onSubmit={submit} className="space-y-3 rounded-xl border border-outline-variant bg-surface-container-low p-4">
            <h3 className="flex items-center gap-2 text-body font-bold text-on-surface">
              {editingId ? <Pencil className="h-4 w-4" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
              {editingId ? 'Edit room' : 'Add a room'}
            </h3>
            <CustomInput
              label="Room code"
              value={draft.roomCode}
              onChange={(event) => setDraft((current) => ({ ...current, roomCode: event.target.value }))}
              placeholder="H1"
              maxLength={40}
              disabled={Boolean(editingId)}
              required
            />
            <CustomInput
              label="Building"
              value={draft.building}
              onChange={(event) => setDraft((current) => ({ ...current, building: event.target.value }))}
              placeholder="Main Hall"
              maxLength={80}
              required
            />
            <CustomInput
              label="Capacity"
              type="number"
              min={1}
              max={2000}
              value={draft.capacity}
              onChange={(event) => setDraft((current) => ({ ...current, capacity: event.target.value }))}
              placeholder="120"
              required
            />
            <Select
              label="Status"
              value={draft.status}
              onChange={(event) =>
                setDraft((current) => ({ ...current, status: event.target.value as ExamRoomStatus }))
              }
              options={meta.roomStatuses.map((status) => ({ value: status, label: status }))}
            />
            <CustomInput
              label="Notes (optional)"
              value={draft.notes}
              onChange={(event) => setDraft((current) => ({ ...current, notes: event.target.value }))}
              placeholder="Accessible entrance, projector…"
              maxLength={400}
            />
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              {editingId && (
                <CustomButton variant="secondary" size="sm" onClick={resetForm}>
                  Cancel edit
                </CustomButton>
              )}
              <CustomButton type="submit" size="sm" isLoading={isSaving}>
                {editingId ? 'Save room' : 'Add room'}
              </CustomButton>
            </div>
          </form>
        </div>

        <div className="flex justify-end border-t border-outline-variant p-5">
          <CustomButton variant="secondary" onClick={onClose}>
            Done
          </CustomButton>
        </div>
      </div>
    </div>
  );
};

export default ExamRoomsDialog;
