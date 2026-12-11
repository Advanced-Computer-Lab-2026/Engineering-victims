import React, { useCallback, useEffect, useState } from 'react';
import { Eye, Loader2, Share2, ShieldOff, Trash2, Users, X } from 'lucide-react';
import { ApiError } from '../../lib/api';
import {
  createExamShare,
  fetchExamShares,
  fetchPeerSharedConflicts,
  revokeExamShare,
} from '../../lib/examService';
import { conflictStatusTone, conflictTypeLabel, formatExamDate, severityTone } from '../../lib/examDisplay';
import type {
  ExamPeerConflictResponse,
  ExamPeriod,
  ExamPolicy,
  ExamShare,
  ExamSharesResponse,
} from '../../lib/types';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import AlertBanner from '../ui/AlertBanner';
import Badge from '../ui/Badge';
import ConfirmDialog from '../ui/ConfirmDialog';
import CustomButton from '../ui/CustomButton';
import CustomInput from '../ui/CustomInput';
import Select from '../ui/Select';

interface ExamSharePanelProps {
  period: Pick<ExamPeriod, 'id' | 'name'> & {
    allowPeerConflictSharing?: boolean;
    policy?: ExamPolicy;
  };
  onNotice: (tone: 'success' | 'error' | 'info', message: string) => void;
}

interface PeerDialogProps {
  peer: ExamPeerConflictResponse | null;
  isLoading: boolean;
  error: string | null;
  onClose: () => void;
}

const PeerConflictDialog: React.FC<PeerDialogProps> = ({ peer, isLoading, error, onClose }) => {
  const trapRef = useFocusTrap<HTMLDivElement>(Boolean(peer) || isLoading || Boolean(error));

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-toast flex items-center justify-center p-4">
      <div className="absolute inset-0 scrim backdrop-blur-sm" onClick={onClose} aria-hidden />
      <div
        ref={trapRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="peer-conflict-title"
        className="relative flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl border border-outline-variant bg-surface-container-lowest shadow-elevation-3"
      >
        <div className="flex items-start justify-between gap-4 border-b border-outline-variant p-5">
          <div className="min-w-0">
            <p className="text-caption font-semibold uppercase tracking-eyebrow text-primary">Shared with you</p>
            <h2 id="peer-conflict-title" className="mt-1 truncate text-h3 font-bold text-on-surface">
              {peer?.student.fullName ?? 'Peer conflict status'}
            </h2>
            {peer?.student.studentId && (
              <p className="mt-0.5 font-mono text-caption text-on-surface-variant">{peer.student.studentId}</p>
            )}
            <p className="mt-1 text-caption text-on-surface-variant">
              Conflict status only. Grades, GPA and academic history are never shared.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close peer conflict status"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {isLoading && (
            <p className="flex items-center gap-2 text-body text-on-surface-variant">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              Checking the share and loading conflict status…
            </p>
          )}
          {error && <AlertBanner tone="error" title="Could not open this share">{error}</AlertBanner>}
          {peer && (
            <>
              <div className="flex flex-wrap gap-2">
                <Badge tone={peer.summary.openConflicts > 0 ? 'rose' : 'emerald'} dot>
                  {peer.summary.openConflicts} open
                </Badge>
                <Badge tone="amber">{peer.summary.underReviewConflicts} under review</Badge>
                <Badge tone="emerald">{peer.summary.resolvedConflicts} resolved</Badge>
                <Badge tone="sky">{peer.summary.overriddenConflicts} overridden</Badge>
              </div>
              {peer.share.note && (
                <p className="rounded-lg border border-outline-variant bg-surface-container-low p-3 text-body text-on-surface">
                  <span className="font-semibold">Note: </span>
                  {peer.share.note}
                </p>
              )}
              {peer.conflicts.length === 0 ? (
                <p className="rounded-lg border border-outline-variant bg-surface-container-low p-4 text-body text-on-surface-variant">
                  No conflicts recorded for this period.
                </p>
              ) : (
                <ul className="divide-y divide-outline-variant overflow-hidden rounded-xl border border-outline-variant bg-surface-container-low">
                  {peer.conflicts.map((conflict) => (
                    <li key={conflict.id} className="p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={severityTone(conflict.severity)} dot>{conflict.severity}</Badge>
                        <Badge tone="neutral">{conflictTypeLabel(conflict.conflictType)}</Badge>
                        <Badge tone={conflictStatusTone(conflict.status)}>{conflict.status}</Badge>
                      </div>
                      <p className="mt-1.5 text-body text-on-surface">{conflict.description}</p>
                      <p className="mt-1 text-caption text-on-surface-variant">
                        {conflict.exams.map((exam) => `${exam.courseCode} · ${formatExamDate(exam.examDate)}`).join(' / ')}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>

        <div className="flex justify-end border-t border-outline-variant p-4">
          <CustomButton variant="secondary" size="sm" onClick={onClose}>
            Close
          </CustomButton>
        </div>
      </div>
    </div>
  );
};

const ShareRow: React.FC<{ share: ExamShare; outgoing: boolean; onRevoke?: () => void }> = ({
  share,
  outgoing,
  onRevoke,
}) => {
  const person = outgoing ? share.sharedWith : share.owner;
  return (
    <li className="flex flex-wrap items-start gap-3 p-3">
      <div className="min-w-0 flex-1">
        <p className="text-body text-on-surface">
          {person?.fullName ?? 'Student'}
          {person?.studentId ? (
            <span className="ml-2 font-mono text-caption text-on-surface-variant">{person.studentId}</span>
          ) : null}
        </p>
        <p className="mt-0.5 text-caption text-on-surface-variant">
          Shared {new Date(share.createdAt).toLocaleDateString('en-GB')}
          {share.expiresAt ? ` · expires ${new Date(share.expiresAt).toLocaleDateString('en-GB')}` : ' · no expiry'}
        </p>
        {share.note && <p className="mt-1 text-caption text-on-surface">{share.note}</p>}
      </div>
      {outgoing && onRevoke && (
        <CustomButton
          variant="danger-ghost"
          size="sm"
          icon={<ShieldOff className="h-4 w-4" aria-hidden />}
          onClick={onRevoke}
        >
          Revoke
        </CustomButton>
      )}
    </li>
  );
};

const ExamSharePanel: React.FC<ExamSharePanelProps> = ({ period, onNotice }) => {
  const sharingEnabled = period.allowPeerConflictSharing ?? period.policy?.allowPeerConflictSharing ?? true;
  const [data, setData] = useState<ExamSharesResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [peerId, setPeerId] = useState('');
  const [note, setNote] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<ExamShare | null>(null);
  const [isRevoking, setIsRevoking] = useState(false);
  const [peerState, setPeerState] = useState<{ id: string | null; open: boolean }>({ id: null, open: false });
  const [peer, setPeer] = useState<ExamPeerConflictResponse | null>(null);
  const [isPeerLoading, setIsPeerLoading] = useState(false);
  const [peerError, setPeerError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await fetchExamShares();
      setData(response);
    } catch (err) {
      setError((err as ApiError).message || 'Could not load peer sharing settings.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!peerId) {
      setError('Choose an Advising Student peer to share with.');
      return;
    }
    setIsCreating(true);
    try {
      const expiry = expiresAt ? new Date(`${expiresAt}T23:59:59`).toISOString() : null;
      await createExamShare({ sharedWithStudentId: peerId, note: note.trim(), expiresAt: expiry });
      onNotice('success', 'Conflict status shared. Your peer can now see conflict status only, not your grades or history.');
      setPeerId('');
      setNote('');
      setExpiresAt('');
      await load();
    } catch (err) {
      setError((err as ApiError).message || 'Could not share your conflict status.');
    } finally {
      setIsCreating(false);
    }
  };

  const revoke = async () => {
    if (!revokeTarget) return;
    setIsRevoking(true);
    try {
      await revokeExamShare(revokeTarget.id);
      setRevokeTarget(null);
      onNotice('success', 'Peer access revoked immediately.');
      await load();
    } catch (err) {
      onNotice('error', (err as ApiError).message || 'Could not revoke the share.');
    } finally {
      setIsRevoking(false);
    }
  };

  const openPeer = async (id: string) => {
    setPeerState({ id, open: true });
    setPeer(null);
    setPeerError(null);
    setIsPeerLoading(true);
    try {
      const response = await fetchPeerSharedConflicts(id, period.id);
      setPeer(response);
    } catch (err) {
      setPeerError((err as ApiError).message || 'Could not open this shared conflict status.');
    } finally {
      setIsPeerLoading(false);
    }
  };

  const closePeer = () => {
    setPeerState({ id: null, open: false });
    setPeer(null);
    setPeerError(null);
  };

  if (isLoading) {
    return (
      <section className="rounded-xl border border-outline-variant bg-surface-container-low p-4">
        <p className="flex items-center gap-2 text-body text-on-surface-variant">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          Loading peer sharing…
        </p>
      </section>
    );
  }

  return (
    <section aria-labelledby="exam-share-heading" className="space-y-4">
      <div>
        <h2 id="exam-share-heading" className="text-h3 font-bold text-on-surface">
          Peer conflict sharing
        </h2>
        <p className="mt-0.5 text-caption text-on-surface-variant">
          Optional and opt-in. A peer you share with sees conflict status only — never grades, GPA, or academic history.
        </p>
      </div>

      {error && (
        <AlertBanner tone="error" title="Peer sharing" onDismiss={() => setError(null)}>
          {error}
        </AlertBanner>
      )}

      {!sharingEnabled ? (
        <AlertBanner tone="info" title="Peer sharing is disabled for this period">
          The university policy for {period.name} does not allow peer conflict sharing. Existing shares cannot be opened
          until the policy changes.
        </AlertBanner>
      ) : (
        <form onSubmit={create} className="grid gap-3 rounded-xl border border-outline-variant bg-surface-container-low p-4 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_160px_auto] xl:items-end">
          <Select
            label="Share with"
            value={peerId}
            onChange={(event) => setPeerId(event.target.value)}
            options={(data?.peerCandidates ?? []).map((peer) => ({
              value: peer.id,
              label: `${peer.fullName} · ${peer.studentId}`,
            }))}
            placeholder="Choose an Advising Student"
          />
          <CustomInput
            label="Note (optional)"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Why are you sharing?"
            maxLength={300}
          />
          <CustomInput
            label="Expires (optional)"
            type="date"
            value={expiresAt}
            min={new Date().toISOString().slice(0, 10)}
            onChange={(event) => setExpiresAt(event.target.value)}
          />
          <CustomButton type="submit" size="sm" isLoading={isCreating} icon={<Share2 className="h-4 w-4" aria-hidden />}>
            Share
          </CustomButton>
        </form>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        <section aria-labelledby="exam-share-outgoing-heading">
          <h3 id="exam-share-outgoing-heading" className="text-caption font-semibold uppercase tracking-eyebrow text-on-surface-variant">
            People who can see your conflict status ({data?.outgoingShares.length ?? 0})
          </h3>
          {data?.outgoingShares.length ? (
            <ul className="mt-2 divide-y divide-outline-variant overflow-hidden rounded-xl border border-outline-variant bg-surface-container-low">
              {data.outgoingShares.map((share) => (
                <ShareRow key={share.id} share={share} outgoing onRevoke={() => setRevokeTarget(share)} />
              ))}
            </ul>
          ) : (
            <p className="mt-2 rounded-xl border border-dashed border-outline-variant bg-surface-container-low p-4 text-caption text-on-surface-variant">
              You have not shared your conflict status with anyone.
            </p>
          )}
        </section>

        <section aria-labelledby="exam-share-incoming-heading">
          <h3 id="exam-share-incoming-heading" className="text-caption font-semibold uppercase tracking-eyebrow text-on-surface-variant">
            Peer statuses shared with you ({data?.incomingShares.length ?? 0})
          </h3>
          {data?.incomingShares.length ? (
            <ul className="mt-2 divide-y divide-outline-variant overflow-hidden rounded-xl border border-outline-variant bg-surface-container-low">
              {data.incomingShares.map((share) => (
                <li key={share.id} className="flex flex-wrap items-start gap-3 p-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-body text-on-surface">
                      {share.owner?.fullName ?? 'Student'}
                      {share.owner?.studentId ? (
                        <span className="ml-2 font-mono text-caption text-on-surface-variant">{share.owner.studentId}</span>
                      ) : null}
                    </p>
                    <p className="mt-0.5 text-caption text-on-surface-variant">
                      {share.note || 'No note'}
                      {share.expiresAt ? ` · expires ${new Date(share.expiresAt).toLocaleDateString('en-GB')}` : ' · no expiry'}
                    </p>
                  </div>
                  <CustomButton
                    variant="secondary"
                    size="sm"
                    icon={<Eye className="h-4 w-4" aria-hidden />}
                    disabled={!share.owner}
                    onClick={() => share.owner && void openPeer(share.owner.id)}
                  >
                    View
                  </CustomButton>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 flex items-start gap-2 rounded-xl border border-dashed border-outline-variant bg-surface-container-low p-4 text-caption text-on-surface-variant">
              <Users className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              No peer has shared their conflict status with you.
            </p>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        tone="danger"
        title="Revoke peer access?"
        message={
          revokeTarget
            ? `${revokeTarget.sharedWith?.fullName ?? 'This peer'} will immediately lose access to your conflict status. You can share again later.`
            : ''
        }
        confirmLabel="Revoke access"
        isLoading={isRevoking}
        onConfirm={() => void revoke()}
        onCancel={() => setRevokeTarget(null)}
      />

      {peerState.open && (
        <PeerConflictDialog peer={peer} isLoading={isPeerLoading} error={peerError} onClose={closePeer} />
      )}

      <p className="text-caption text-on-surface-variant">
        <Trash2 className="mr-1 inline h-3.5 w-3.5" aria-hidden />
        Revoking is immediate. Expired shares disappear from this list automatically.
      </p>
    </section>
  );
};

export default ExamSharePanel;
