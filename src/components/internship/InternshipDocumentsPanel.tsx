import React, { useRef, useState } from 'react';
import { Download, FileCheck2, FileText, FileX2, Trash2, Upload } from 'lucide-react';
import AlertBanner from '../ui/AlertBanner';
import Badge from '../ui/Badge';
import Card from '../ui/Card';
import ConfirmDialog from '../ui/ConfirmDialog';
import CustomButton from '../ui/CustomButton';
import CustomInput from '../ui/CustomInput';
import EmptyState from '../ui/EmptyState';
import Select from '../ui/Select';
import { FormDialog, TextArea, labelClass } from './InternshipUi';
import { REVIEW_TONE, errorText, formatBytes, formatDateTime } from '../../lib/internshipDisplay';
import {
  ACCEPTED_FILE_TYPES,
  DOCUMENT_TYPES,
  deleteDocument,
  downloadDocument,
  reviewDocument,
  uploadDocument,
  type DocumentType,
  type InternshipDetail,
  type InternshipDocument,
} from '../../lib/internshipsService';

const HINTS: Partial<Record<DocumentType, string>> = {
  'Offer letter': 'Required before submitting (or an agreement).',
  'Internship agreement': 'Required before submitting (or an offer letter).',
  'Signed timesheet': 'Company-signed; attach it to the hour entries it covers.',
  'Completion letter': 'Required for the final package (or an evaluation form).',
  'Evaluation form': 'Required for the final package (or a completion letter).',
};

/**
 * FR-02: company-issued evidence the student uploads and university staff
 * check. Files are private; downloads go through the authorized endpoint.
 */
const InternshipDocumentsPanel: React.FC<{ detail: InternshipDetail; onChanged: (notice: string) => void }> = ({ detail, onChanged }) => {
  const { internship, permissions: can, policy, documents } = detail;
  const fileRef = useRef<HTMLInputElement>(null);
  const [documentType, setDocumentType] = useState<DocumentType>(documents.some((d) => ['Offer letter', 'Internship agreement'].includes(d.documentType)) ? 'Signed timesheet' : 'Offer letter');
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState<{ doc: InternshipDocument; decision: 'Accepted' | 'Rejected' } | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [deleting, setDeleting] = useState<InternshipDocument | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const upload = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!file) return setError('Choose a PDF, PNG or JPEG file to upload.');
    if (file.size > policy.maxFileSizeMb * 1048576) return setError(`That file is ${formatBytes(file.size)}; the limit is ${policy.maxFileSizeMb} MB.`);
    setUploading(true);
    try {
      await uploadDocument(internship.id, file, documentType, note.trim());
      setFile(null);
      setNote('');
      if (fileRef.current) fileRef.current.value = '';
      onChanged(`${documentType} uploaded.`);
    } catch (caught) {
      setError(errorText(caught, 'The file was not uploaded.'));
    } finally {
      setUploading(false);
    }
  };

  const download = async (doc: InternshipDocument) => {
    setError(null);
    try {
      await downloadDocument(internship.id, doc);
    } catch (caught) {
      setError(errorText(caught, 'The file could not be downloaded.'));
    }
  };

  const act = async (task: () => Promise<unknown>, notice: string, done: () => void) => {
    setBusy(true);
    setDialogError(null);
    try {
      await task();
      done();
      onChanged(notice);
    } catch (caught) {
      setDialogError(errorText(caught, 'That did not go through.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {can.canUpload && (
        <Card className="p-5">
          <form onSubmit={upload} className="space-y-4">
            <div>
              <h2 className="text-h3 font-semibold text-on-surface">Upload evidence</h2>
              <p className="text-body text-on-surface-variant">PDF, PNG or JPEG up to {policy.maxFileSizeMb} MB. Only you, your advisor and university staff can open these files.</p>
            </div>
            {error && <AlertBanner tone="error" title="Not uploaded">{error}</AlertBanner>}
            <div className="grid gap-4 md:grid-cols-2">
              <Select label="Document type" value={documentType} options={DOCUMENT_TYPES.map((t) => ({ value: t, label: t }))} onChange={(e) => setDocumentType(e.target.value as DocumentType)} />
              <div className="flex flex-col gap-1.5">
                <label htmlFor="internship-file" className={labelClass}>File</label>
                <input id="internship-file" ref={fileRef} type="file" accept={ACCEPTED_FILE_TYPES} onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  className="min-h-11 w-full rounded-lg border border-outline bg-surface-container-lowest px-3 py-2 text-body text-on-surface file:mr-3 file:rounded-md file:border-0 file:bg-surface-container file:px-3 file:py-1.5 file:text-on-surface focus:outline-none focus:ring-2 focus:ring-primary" />
              </div>
            </div>
            {HINTS[documentType] && <p className="text-caption text-on-surface-variant">{HINTS[documentType]}</p>}
            <CustomInput label="Note (optional)" value={note} maxLength={500} placeholder="e.g. Signed timesheet for weeks 3–4" onChange={(e) => setNote(e.target.value)} />
            <div className="flex justify-end">
              <CustomButton type="submit" variant="secondary" icon={<Upload className="h-4 w-4" />} isLoading={uploading}>Upload file</CustomButton>
            </div>
          </form>
        </Card>
      )}
      {!can.canUpload && error && <AlertBanner tone="error" onDismiss={() => setError(null)}>{error}</AlertBanner>}

      {documents.length === 0 ? (
        <EmptyState icon={<FileText className="h-6 w-6" />} title="No documents yet"
          description={can.canUpload ? 'Start with your offer letter or internship agreement; you need one to submit.' : 'The student has not uploaded any evidence.'} />
      ) : (
        <Card className="overflow-hidden">
          <ul>
            {documents.map((doc) => (
              <li key={doc.id} className="flex flex-wrap items-center gap-4 border-b border-outline-variant px-5 py-4 last:border-b-0">
                <FileText className="h-5 w-5 shrink-0 text-on-surface-variant" aria-hidden />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-on-surface">{doc.documentType}</p>
                    <Badge tone={REVIEW_TONE[doc.reviewStatus]} dot>{doc.reviewStatus === 'Pending' ? 'Awaiting review' : doc.reviewStatus}</Badge>
                  </div>
                  <p className="break-all text-body text-on-surface">{doc.originalName} <span className="text-on-surface-variant">· {formatBytes(doc.sizeBytes)}</span></p>
                  <p className="text-caption text-on-surface-variant">
                    Uploaded {formatDateTime(doc.uploadedAt)}{doc.note && ` · ${doc.note}`}
                    {doc.reviewedBy && ` · ${doc.reviewStatus} by ${doc.reviewedBy.fullName}`}
                  </p>
                  {doc.reviewNote && doc.reviewStatus === 'Rejected' && <p className="text-caption text-error">{doc.reviewNote}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <CustomButton variant="ghost" size="sm" icon={<Download className="h-4 w-4" />} onClick={() => download(doc)}>
                    Download<span className="sr-only"> {doc.originalName}</span>
                  </CustomButton>
                  {can.canReviewDocuments && doc.reviewStatus !== 'Accepted' && (
                    <CustomButton variant="ghost" size="sm" icon={<FileCheck2 className="h-4 w-4" />} onClick={() => { setReviewing({ doc, decision: 'Accepted' }); setReviewNote(''); setDialogError(null); }}>Accept</CustomButton>
                  )}
                  {can.canReviewDocuments && doc.reviewStatus !== 'Rejected' && (
                    <CustomButton variant="danger-ghost" size="sm" icon={<FileX2 className="h-4 w-4" />} onClick={() => { setReviewing({ doc, decision: 'Rejected' }); setReviewNote(''); setDialogError(null); }}>Reject</CustomButton>
                  )}
                  {can.canUpload && doc.reviewStatus !== 'Accepted' && (
                    <CustomButton variant="danger-ghost" size="sm" icon={<Trash2 className="h-4 w-4" />} onClick={() => { setDeleting(doc); setDialogError(null); }}>
                      Delete<span className="sr-only"> {doc.originalName}</span>
                    </CustomButton>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <FormDialog open={Boolean(reviewing)} title={reviewing?.decision === 'Accepted' ? 'Accept document' : 'Reject document'}
        description={reviewing ? `${reviewing.doc.documentType}: ${reviewing.doc.originalName}` : undefined}
        icon={reviewing?.decision === 'Accepted' ? <FileCheck2 className="h-5 w-5" /> : <FileX2 className="h-5 w-5" />}
        submitLabel={reviewing?.decision === 'Accepted' ? 'Accept document' : 'Reject document'} submitVariant={reviewing?.decision === 'Rejected' ? 'danger' : 'primary'}
        isSaving={busy} error={dialogError} onClose={() => !busy && setReviewing(null)}
        onSubmit={() => reviewing && act(() => reviewDocument(internship.id, reviewing.doc.id, reviewing.decision, reviewNote), `Document ${reviewing.decision.toLowerCase()}.`, () => setReviewing(null))}>
        <TextArea label={reviewing?.decision === 'Rejected' ? 'What is wrong with it' : 'Note (optional)'} value={reviewNote} maxLength={1000}
          onChange={(e) => setReviewNote(e.target.value)} placeholder={reviewing?.decision === 'Rejected' ? 'e.g. The timesheet is not signed by the company supervisor.' : 'e.g. Matches the dates on the agreement.'} />
      </FormDialog>

      <ConfirmDialog open={Boolean(deleting)} title="Delete this document?" isLoading={busy} confirmLabel="Delete document"
        message={<>{deleting?.originalName} will be removed from the record. You can upload a replacement afterwards.{dialogError && <span className="mt-2 block text-error">{dialogError}</span>}</>}
        onCancel={() => !busy && setDeleting(null)}
        onConfirm={() => deleting && act(() => deleteDocument(internship.id, deleting.id), 'Document deleted.', () => setDeleting(null))} />
    </div>
  );
};

export default InternshipDocumentsPanel;
