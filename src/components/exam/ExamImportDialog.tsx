import React, { useEffect, useRef, useState } from 'react';
import { Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import { ApiError } from '../../lib/api';
import { importExamEvents } from '../../lib/examService';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import AlertBanner from '../ui/AlertBanner';
import CustomButton from '../ui/CustomButton';

interface ExamImportDialogProps {
  open: boolean;
  periodId: string;
  periodName: string;
  onClose: () => void;
  onImported: (count: number) => void;
}

interface ImportRowError {
  row: number | null;
  code: string | null;
  messages: string[];
}

const TEMPLATE_HEADER = [
  'courseCode',
  'examDate',
  'startTime',
  'endTime',
  'roomCode',
  'examType',
  'studyGroup',
  'groupNumber',
  'semester',
  'invigilatorEmails',
  'lockedDate',
  'lockedTime',
  'lockedRoom',
];

const TEMPLATE_ROWS = [
  ['CSEN 301', '2027-01-12', '09:00', '11:00', 'H1', 'Final', '', '', '', 'advisor@guc.edu.eg', 'false', 'false', 'false'],
  ['CSEN 302', '2027-01-14', '12:30', '14:30', 'H2', 'Final', 'G1', '1', '', '', 'false', 'false', 'false'],
];

const TEMPLATE_CSV = [TEMPLATE_HEADER, ...TEMPLATE_ROWS].map((row) => row.join(',')).join('\n');

/**
 * Imports a whole exam period from a CSV file. The server validates every row
 * before writing any of them, so a partially applied import is impossible.
 */
const ExamImportDialog: React.FC<ExamImportDialogProps> = ({
  open,
  periodId,
  periodName,
  onClose,
  onImported,
}) => {
  const trapRef = useFocusTrap<HTMLDivElement>(open);
  const inputRef = useRef<HTMLInputElement>(null);
  const [csvText, setCsvText] = useState('');
  const [fileName, setFileName] = useState('');
  const [rowErrors, setRowErrors] = useState<ImportRowError[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCsvText('');
    setFileName('');
    setRowErrors([]);
    setError(null);
    setIsImporting(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isImporting) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, isImporting, onClose]);

  if (!open) return null;

  const chooseFile = () => inputRef.current?.click();

  const readFile = async (file: File | undefined) => {
    setError(null);
    setRowErrors([]);
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) {
      setError('Choose a .csv file. Spreadsheet files must be exported as CSV first.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError('The CSV file is larger than 2 MB. Split it into smaller imports.');
      return;
    }
    try {
      const text = await file.text();
      setCsvText(text);
      setFileName(file.name);
    } catch {
      setError('The file could not be read. Save it again as CSV and retry.');
    }
  };

  const downloadTemplate = () => {
    const blob = new Blob([TEMPLATE_CSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'exam-events-template.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const submit = async () => {
    setError(null);
    setRowErrors([]);
    if (!csvText.trim()) {
      setError('Choose a CSV file before importing.');
      return;
    }
    setIsImporting(true);
    try {
      const result = await importExamEvents(periodId, csvText);
      onImported(result.importedCount);
    } catch (err) {
      const apiError = err as ApiError;
      setError(apiError.message || 'Could not import the exam events.');
      const data = apiError.data as { errors?: ImportRowError[] } | undefined;
      if (data?.errors?.length) setRowErrors(data.errors);
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-toast flex items-center justify-center p-4">
      <div className="absolute inset-0 scrim backdrop-blur-sm" onClick={isImporting ? undefined : onClose} aria-hidden />
      <div
        ref={trapRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="exam-import-title"
        className="relative flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl border border-outline-variant bg-surface-container-lowest shadow-elevation-3"
      >
        <div className="flex items-start gap-3 border-b border-outline-variant p-5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-primary bg-primary-container text-on-primary-container">
            <FileSpreadsheet className="h-5 w-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="exam-import-title" className="text-body-lg font-bold text-on-surface">
              Import exams from CSV
            </h2>
            <p className="mt-0.5 text-caption text-on-surface-variant">{periodName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isImporting}
            aria-label="Close"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-on-surface disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto p-5">
          {error && (
            <AlertBanner tone="error" title="The import was not applied">
              {error}
            </AlertBanner>
          )}

          <div className="rounded-xl border border-outline-variant bg-surface-container-low p-4">
            <p className="text-body font-semibold text-on-surface">Before you import</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-caption text-on-surface-variant">
              <li>Dates are written as YYYY-MM-DD and times as HH:mm.</li>
              <li>Every row must fall inside this exam period.</li>
              <li>Leave the cohort columns empty to include everyone enrolled in the course.</li>
              <li>The whole file is rejected if any row is invalid.</li>
            </ul>
            <div className="mt-3">
              <CustomButton
                variant="secondary"
                size="sm"
                icon={<Download className="h-4 w-4" aria-hidden />}
                onClick={downloadTemplate}
              >
                Download CSV template
              </CustomButton>
            </div>
          </div>

          <input
            ref={inputRef}
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            onChange={(event) => void readFile(event.target.files?.[0])}
          />

          <button
            type="button"
            onClick={chooseFile}
            disabled={isImporting}
            className="flex min-h-11 w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-outline bg-surface-container-low px-4 py-8 text-body text-on-surface transition-colors hover:border-primary hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
          >
            <Upload className="h-6 w-6 text-on-surface-variant" aria-hidden />
            <span className="font-semibold">{fileName || 'Choose a CSV file'}</span>
            <span className="text-caption text-on-surface-variant">
              {csvText ? `${csvText.split(/\r?\n/).filter(Boolean).length - 1} data row(s) ready` : 'or drop it in your file picker'}
            </span>
          </button>

          {rowErrors.length > 0 && (
            <div className="rounded-xl border border-error bg-error-container p-4 text-body text-on-error-container">
              <p className="font-semibold">Rows the server rejected</p>
              <ul className="mt-2 space-y-2">
                {rowErrors.map((row, index) => (
                  <li key={`${row.row ?? 'file'}-${index}`} className="text-caption">
                    <span className="font-semibold">
                      {row.row != null ? `Row ${row.row}` : 'File'}
                      {row.code ? ` · ${row.code}` : ''}:
                    </span>{' '}
                    {row.messages.join(' ')}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="flex flex-wrap justify-end gap-2 border-t border-outline-variant p-5">
          <CustomButton variant="secondary" disabled={isImporting} onClick={onClose}>
            Cancel
          </CustomButton>
          <CustomButton
            isLoading={isImporting}
            disabled={!csvText.trim()}
            icon={<Upload className="h-4 w-4" aria-hidden />}
            onClick={() => void submit()}
          >
            Import exams
          </CustomButton>
        </div>
      </div>
    </div>
  );
};

export default ExamImportDialog;
