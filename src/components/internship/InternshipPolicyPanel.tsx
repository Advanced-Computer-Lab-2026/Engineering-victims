import React, { useEffect, useState } from 'react';
import { Settings2 } from 'lucide-react';
import AlertBanner from '../ui/AlertBanner';
import Card from '../ui/Card';
import CustomButton from '../ui/CustomButton';
import CustomInput from '../ui/CustomInput';
import { TextArea, labelClass } from './InternshipUi';
import { errorText } from '../../lib/internshipDisplay';
import { fetchPolicy, fieldErrorsOf, updatePolicy, type InternshipPolicy } from '../../lib/internshipsService';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const Toggle: React.FC<{ label: string; hint: string; checked: boolean; disabled: boolean; onChange: (value: boolean) => void }> = ({ label, hint, checked, disabled, onChange }) => (
  <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-outline-variant bg-surface-container-lowest px-4 py-3">
    <input type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    <span>
      <span className="block text-body font-medium text-on-surface">{label}</span>
      <span className="block text-caption text-on-surface-variant">{hint}</span>
    </span>
  </label>
);

/**
 * University internship rules (spec §8, §10 step 1). Administrators edit them;
 * everyone else reads the same values the server enforces.
 */
const InternshipPolicyPanel: React.FC<{ editable: boolean }> = ({ editable }) => {
  const [policy, setPolicy] = useState<InternshipPolicy | null>(null);
  const [holidays, setHolidays] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<{ tone: 'error' | 'success'; message: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetchPolicy()
      .then(({ policy: loaded }) => {
        setPolicy(loaded);
        setHolidays(loaded.holidays.join('\n'));
      })
      .catch((error) => setLoadError(errorText(error, 'The internship policy could not be loaded.')));
  }, []);

  if (loadError) return <AlertBanner tone="error" title="Policy unavailable">{loadError}</AlertBanner>;
  if (!policy) return <div className="h-40 animate-pulse rounded-xl bg-surface-container" aria-label="Loading policy" />;

  const set = <K extends keyof InternshipPolicy>(key: K, value: InternshipPolicy[K]) => setPolicy({ ...policy, [key]: value });
  const number = (key: 'minimumHours' | 'maxHoursPerDay' | 'reportIntervalDays' | 'maxFileSizeMb', label: string, hint: string) => (
    <CustomInput label={label} hint={hint} type="number" inputMode="numeric" value={String(policy[key])} disabled={!editable || saving}
      error={errors[key]} onChange={(e) => set(key, Number(e.target.value))} />
  );

  const save = async () => {
    setSaving(true);
    setErrors({});
    setNotice(null);
    try {
      const { policy: saved } = await updatePolicy({ ...policy, holidays: holidays.split(/[\s,]+/).filter(Boolean) });
      setPolicy(saved);
      setHolidays(saved.holidays.join('\n'));
      setNotice({ tone: 'success', message: 'Policy saved. New hour entries and completion checks use it immediately.' });
    } catch (error) {
      setErrors(fieldErrorsOf(error));
      setNotice({ tone: 'error', message: errorText(error, 'The policy was not saved.') });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="p-5">
      <div className="mb-4 flex flex-wrap items-start gap-3">
        <Settings2 className="mt-0.5 h-5 w-5 text-primary" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 className="text-h3 font-semibold text-on-surface">Internship policy</h2>
          <p className="text-body text-on-surface-variant">
            {editable ? 'The rules the server enforces on every hour entry, upload and completion decision.' : 'Set by an Administrator. The server enforces these on every entry.'}
          </p>
        </div>
      </div>
      {notice && <div className="mb-4"><AlertBanner tone={notice.tone} onDismiss={() => setNotice(null)}>{notice.message}</AlertBanner></div>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {number('minimumHours', 'Minimum verified hours', 'Required to complete')}
        {number('maxHoursPerDay', 'Max hours per day', 'Longer days are refused')}
        {number('reportIntervalDays', 'Report interval (days)', 'One periodic report each')}
        {number('maxFileSizeMb', 'Max upload size (MB)', 'PDF, PNG or JPEG')}
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <Toggle label="Count weekend hours" hint="Off: entries on weekend days are refused." checked={policy.countWeekends} disabled={!editable || saving} onChange={(v) => set('countWeekends', v)} />
        <Toggle label="Count holiday hours" hint="Off: entries on listed holidays are refused." checked={policy.countHolidays} disabled={!editable || saving} onChange={(v) => set('countHolidays', v)} />
        <Toggle label="Count remote work" hint="Off: remote entries are refused." checked={policy.countRemoteWork} disabled={!editable || saving} onChange={(v) => set('countRemoteWork', v)} />
        <Toggle label="Require a signed timesheet per entry" hint="Company-signed evidence, since the company never uses the portal." checked={policy.requireTimesheetEvidence} disabled={!editable || saving} onChange={(v) => set('requireTimesheetEvidence', v)} />
      </div>
      <fieldset className="mt-4">
        <legend className={labelClass}>Weekend days</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {DAYS.map((day, index) => (
            <label key={day} className="flex min-h-11 items-center gap-2 rounded-lg border border-outline-variant px-3">
              <input type="checkbox" className="h-4 w-4 accent-primary" disabled={!editable || saving} checked={policy.weekendDays.includes(index)}
                onChange={(e) => set('weekendDays', e.target.checked ? [...policy.weekendDays, index].sort() : policy.weekendDays.filter((d) => d !== index))} />
              <span className="text-body text-on-surface">{day}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <TextArea className="mt-4" label="University holidays" hint="One date per line, as YYYY-MM-DD." rows={3} value={holidays}
        disabled={!editable || saving} error={errors.holidays} onChange={(e) => setHolidays(e.target.value)} />
      {editable && (
        <div className="mt-4 flex justify-end">
          <CustomButton isLoading={saving} onClick={save}>Save policy</CustomButton>
        </div>
      )}
    </Card>
  );
};

export default InternshipPolicyPanel;
