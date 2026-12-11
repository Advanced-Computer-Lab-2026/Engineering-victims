import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCheck, MessageSquare, Pencil, Send, Share2, Trash2, Undo2, UserMinus } from 'lucide-react';
import AlertBanner from '../components/ui/AlertBanner';
import Badge, { type BadgeTone } from '../components/ui/Badge';
import Card from '../components/ui/Card';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import CustomButton from '../components/ui/CustomButton';
import CustomInput from '../components/ui/CustomInput';
import Select from '../components/ui/Select';
import ReportEditorDialog from '../components/internship/ReportEditorDialog';
import { FormDialog, TextArea } from '../components/internship/InternshipUi';
import { usePageTitle } from '../hooks/usePageTitle';
import { ApiError } from '../lib/api';
import { REPORT_TONE, errorText, formatDate, formatDateTime } from '../lib/internshipDisplay';
import {
  addComment,
  deleteReport,
  fetchReport,
  fetchSharePeers,
  reviewReport,
  revokeShare,
  shareReport,
  submitReport,
  type ReportView,
} from '../lib/internshipsService';

const LABEL_TONE: Record<string, BadgeTone> = { Advisor: 'indigo', 'Peer feedback': 'neutral', Student: 'neutral' };
const inDays = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

/**
 * One progress report (FR-06/07/08). The student edits, submits and shares it;
 * the assigned advisor reviews it; an Advising Student with an active share
 * reads it and leaves non-binding feedback, and sees nothing else.
 */
const InternshipReportPage: React.FC = () => {
  const { reportId = '' } = useParams<{ reportId: string }>();
  const navigate = useNavigate();
  const [view, setView] = useState<ReportView | null>(null);
  const [loadError, setLoadError] = useState<{ status: number; message: string } | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  const [comment, setComment] = useState('');
  const [posting, setPosting] = useState(false);
  const [dialog, setDialog] = useState<'edit' | 'submit' | 'delete' | 'share' | 'approve' | 'changes' | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [peers, setPeers] = useState<{ id: string; fullName: string; studentId: string; major: string }[] | null>(null);
  const [peerId, setPeerId] = useState('');
  const [expiry, setExpiry] = useState(inDays(14));
  usePageTitle(view ? `${view.report.kind} report · ${view.internship.companyName}` : 'Internship report');

  const load = useCallback(async () => {
    try {
      setView(await fetchReport(reportId));
      setLoadError(null);
    } catch (caught) {
      setLoadError({ status: caught instanceof ApiError ? caught.status : 0, message: errorText(caught, 'The report could not be loaded.') });
    }
  }, [reportId]);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (dialog !== 'share' || peers) return;
    fetchSharePeers().then((data) => setPeers(data.peers)).catch((e) => setDialogError(errorText(e, 'Advising Students could not be loaded.')));
  }, [dialog, peers]);

  const open = (name: typeof dialog) => {
    setDialog(name);
    setDialogError(null);
    setReviewNote('');
  };
  const act = async (task: () => Promise<ReportView | void>, message: string, inline = false) => {
    setBusy(true);
    setDialogError(null);
    try {
      const next = await task();
      if (next) setView(next);
      setDialog(null);
      setNotice({ tone: 'success', message });
    } catch (caught) {
      const text = errorText(caught, 'That did not go through.');
      if (inline) setNotice({ tone: 'error', message: text });
      else setDialogError(text);
    } finally {
      setBusy(false);
    }
  };

  const post = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!comment.trim()) return;
    setPosting(true);
    try {
      setView(await addComment(reportId, comment.trim()));
      setComment('');
    } catch (caught) {
      setNotice({ tone: 'error', message: errorText(caught, 'The comment was not posted.') });
      if (caught instanceof ApiError && caught.status === 404) void load();
    } finally {
      setPosting(false);
    }
  };

  if (loadError) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <AlertBanner tone="error" title={loadError.status === 404 ? 'Report not available' : 'Report unavailable'}>
          {loadError.status === 404 ? 'This report is not shared with you, the share expired or was revoked, or it does not exist.' : loadError.message}
        </AlertBanner>
        <Link to="/internships" className="inline-flex min-h-11 items-center gap-2 text-body font-medium text-primary hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden /> Back to internships</Link>
      </div>
    );
  }
  if (!view) return <div className="h-96 animate-pulse rounded-xl bg-surface-container" aria-label="Loading report" />;

  const { report, internship, permissions: can, access } = view;
  const backTo = access === 'peer' ? '/internships' : `/internships/${internship.id}?tab=reports`;
  const primary = can.canReview ? 'approve' : can.canSubmit ? 'submit' : null;

  return (
    <div className="mx-auto max-w-4xl">
      <Link to={backTo} className="mb-4 inline-flex min-h-11 items-center gap-2 text-body font-medium text-primary hover:underline">
        <ArrowLeft className="h-4 w-4" aria-hidden /> {access === 'peer' ? 'Back to internships' : 'Back to the internship'}
      </Link>

      <header className="mb-6 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-h2 font-bold tracking-tight text-on-surface md:text-h1">{report.kind === 'Final' ? 'Final report' : 'Progress report'}</h1>
          <Badge tone={REPORT_TONE[report.status]} dot>{report.status === 'Submitted' ? 'Awaiting advisor' : report.status}</Badge>
        </div>
        <p className="text-body-lg text-on-surface-variant">
          {internship.studentName} · {internship.role} at {internship.companyName} · {formatDate(report.periodStart)} – {formatDate(report.periodEnd)}
        </p>
        {access === 'peer' && (
          <AlertBanner tone="info" title="Shared with you for peer feedback">
            Your comments are advice to a fellow student; they never approve the report or count toward hours. Access ends {formatDate(view.shareExpiresAt)}.
          </AlertBanner>
        )}
        {report.advisorReview && (
          <AlertBanner tone={report.advisorReview.decision === 'Approved' ? 'success' : 'info'} title={`Advisor: ${report.advisorReview.decision}`}>
            {report.advisorReview.comment || 'No comment.'} <span className="text-caption">— {report.advisorReview.reviewer?.fullName}, {formatDateTime(report.advisorReview.reviewedAt)}</span>
          </AlertBanner>
        )}
        <div className="flex flex-wrap gap-2">
          {primary === 'approve' && <CustomButton icon={<CheckCheck className="h-4 w-4" />} onClick={() => open('approve')}>Approve report</CustomButton>}
          {can.canReview && <CustomButton variant="secondary" icon={<Undo2 className="h-4 w-4" />} onClick={() => open('changes')}>Request changes</CustomButton>}
          {primary === 'submit' && <CustomButton icon={<Send className="h-4 w-4" />} onClick={() => open('submit')}>{report.status === 'Changes Requested' ? 'Resubmit to advisor' : 'Submit to advisor'}</CustomButton>}
          {can.canEdit && <CustomButton variant="secondary" icon={<Pencil className="h-4 w-4" />} onClick={() => open('edit')}>Edit</CustomButton>}
          {can.canShare && <CustomButton variant="secondary" icon={<Share2 className="h-4 w-4" />} onClick={() => { open('share'); setPeerId(''); setExpiry(inDays(14)); }}>Share for peer feedback</CustomButton>}
          {can.canDelete && <CustomButton variant="danger-ghost" icon={<Trash2 className="h-4 w-4" />} onClick={() => open('delete')}>Delete draft</CustomButton>}
        </div>
        {notice && <AlertBanner tone={notice.tone} onDismiss={() => setNotice(null)}>{notice.message}</AlertBanner>}
      </header>

      <div className="grid gap-6 lg:grid-cols-3">
        <article className="space-y-6 lg:col-span-2">
          <Card className="p-5">
            <h2 className="mb-2 text-h3 font-semibold text-on-surface">Summary of work</h2>
            <p className="whitespace-pre-line text-body leading-relaxed text-on-surface">{report.summary}</p>
            <h2 className="mb-2 mt-6 text-h3 font-semibold text-on-surface">Learning outcomes</h2>
            <p className="whitespace-pre-line text-body leading-relaxed text-on-surface">{report.learningOutcomes}</p>
          </Card>

          <section aria-labelledby="comments-heading">
            <h2 id="comments-heading" className="mb-3 flex items-center gap-2 text-h3 font-semibold text-on-surface"><MessageSquare className="h-5 w-5 text-primary" aria-hidden /> Comments</h2>
            {view.comments.length === 0 && <p className="mb-4 text-body text-on-surface-variant">No comments yet.</p>}
            <ol className="mb-4 space-y-3">
              {view.comments.map((c) => (
                <li key={c.id} className="rounded-lg border border-outline-variant bg-surface-container-low px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-on-surface">{c.author.fullName}</p>
                    <Badge tone={LABEL_TONE[c.authorLabel]}>{c.authorLabel === 'Peer feedback' ? 'Peer feedback · non-binding' : c.authorLabel}</Badge>
                    <time className="text-caption text-on-surface-variant" dateTime={c.createdAt}>{formatDateTime(c.createdAt)}</time>
                  </div>
                  <p className="mt-1 whitespace-pre-line text-body text-on-surface">{c.body}</p>
                </li>
              ))}
            </ol>
            {can.canComment && (
              <form onSubmit={post} className="space-y-2">
                <TextArea label={access === 'peer' ? 'Your peer feedback' : 'Add a comment'} rows={3} value={comment} maxLength={2000} onChange={(e) => setComment(e.target.value)}
                  placeholder={access === 'peer' ? 'e.g. Say how you measured test coverage; it would make the outcome concrete.' : 'Write a comment'} />
                <div className="flex justify-end"><CustomButton type="submit" variant="secondary" isLoading={posting} disabled={!comment.trim()}>Post comment</CustomButton></div>
              </form>
            )}
          </section>
        </article>

        {access === 'owner' && (
          <aside>
            <Card className="p-5">
              <h2 className="mb-1 text-h3 font-semibold text-on-surface">Peer access</h2>
              <p className="mb-4 text-caption text-on-surface-variant">Advising Students you share with see this report and its comments only, never your documents or hours.</p>
              {view.shares.length === 0 ? <p className="text-body text-on-surface-variant">Not shared.</p> : (
                <ul className="space-y-3">
                  {view.shares.map((share) => (
                    <li key={share.id} className="flex flex-wrap items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-body font-medium text-on-surface">{share.sharedWith?.fullName ?? 'Student'}</p>
                        <p className="text-caption text-on-surface-variant">{share.state === 'Active' ? `Until ${formatDate(share.expiresAt)}` : share.state}</p>
                      </div>
                      {share.state === 'Active' && (
                        <CustomButton variant="danger-ghost" size="sm" icon={<UserMinus className="h-4 w-4" />} disabled={busy}
                          onClick={() => act(() => revokeShare(report.id, share.id), `Access revoked for ${share.sharedWith?.fullName ?? 'the student'}.`, true)}>
                          Revoke<span className="sr-only"> access for {share.sharedWith?.fullName}</span>
                        </CustomButton>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </aside>
        )}
      </div>

      <ReportEditorDialog open={dialog === 'edit'} internship={internship} report={report} allowFinal={false} onClose={() => setDialog(null)}
        onSaved={(next, message) => { setView(next); setDialog(null); setNotice({ tone: 'success', message }); }} />

      <ConfirmDialog open={dialog === 'submit'} tone="warning" title="Submit this report to your advisor?" isLoading={busy} confirmLabel="Submit report"
        message={<>You cannot edit it while your advisor reviews it. Peer comments stay visible to you.{dialogError && <span className="mt-2 block text-error">{dialogError}</span>}</>}
        onCancel={() => !busy && setDialog(null)} onConfirm={() => act(() => submitReport(report.id), 'Report submitted. Your advisor was notified.')} />

      <ConfirmDialog open={dialog === 'delete'} title="Delete this draft?" isLoading={busy} confirmLabel="Delete draft"
        message={<>The draft, its comments and any peer shares are removed.{dialogError && <span className="mt-2 block text-error">{dialogError}</span>}</>}
        onCancel={() => !busy && setDialog(null)} onConfirm={() => act(async () => { await deleteReport(report.id); navigate(backTo); }, 'Draft deleted.')} />

      <FormDialog open={dialog === 'approve' || dialog === 'changes'} title={dialog === 'approve' ? 'Approve report' : 'Request changes'}
        description={dialog === 'approve' ? 'Approved reports count toward the completion requirements.' : 'The student revises the report and resubmits it.'}
        icon={dialog === 'approve' ? <CheckCheck className="h-5 w-5" /> : <Undo2 className="h-5 w-5" />}
        submitLabel={dialog === 'approve' ? 'Approve report' : 'Request changes'} isSaving={busy} error={dialogError} onClose={() => !busy && setDialog(null)}
        onSubmit={() => act(() => reviewReport(report.id, dialog === 'approve' ? 'Approved' : 'Changes Requested', reviewNote), dialog === 'approve' ? 'Report approved.' : 'Changes requested. The student was notified.')}>
        <TextArea label={dialog === 'approve' ? 'Comment (optional)' : 'What to change'} value={reviewNote} maxLength={2000} onChange={(e) => setReviewNote(e.target.value)}
          placeholder={dialog === 'approve' ? 'e.g. Clear and consistent with the logged hours.' : 'e.g. Describe the testing approach and link it to the hours logged in week 3.'} />
      </FormDialog>

      <FormDialog open={dialog === 'share'} title="Share for peer feedback" description="Choose an Advising Student. They can read and comment until the expiry date, or until you revoke access."
        icon={<Share2 className="h-5 w-5" />} submitLabel="Share report" isSaving={busy} error={dialogError} onClose={() => !busy && setDialog(null)}
        onSubmit={() => {
          if (!expiry) return setDialogError('Choose when access ends.');
          const endOfDay = new Date(`${expiry}T23:59:59`);
          if (Number.isNaN(endOfDay.getTime())) return setDialogError('Choose a valid expiry date.');
          const clamped = new Date(Math.min(endOfDay.getTime(), Date.now() + 60 * 86400000 - 60000));
          return act(() => shareReport(report.id, peerId, clamped.toISOString()), 'Report shared. They were notified.');
        }}>
        <Select label="Advising Student" value={peerId} placeholder={peers ? 'Choose a student' : 'Loading…'} onChange={(e) => setPeerId(e.target.value)}
          options={(peers ?? []).map((p) => ({ value: p.id, label: `${p.fullName} · ${p.studentId} · ${p.major}` }))} />
        <CustomInput label="Access ends" type="date" value={expiry} min={inDays(1)} max={inDays(60)} hint="At most 60 days." onChange={(e) => setExpiry(e.target.value)} />
      </FormDialog>
    </div>
  );
};

export default InternshipReportPage;
