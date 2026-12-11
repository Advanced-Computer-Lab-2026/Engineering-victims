import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import AlertBanner from '../components/ui/AlertBanner';
import Card from '../components/ui/Card';
import CustomButton from '../components/ui/CustomButton';
import CustomInput from '../components/ui/CustomInput';
import Select from '../components/ui/Select';
import { TextArea } from '../components/internship/InternshipUi';
import { usePageTitle } from '../hooks/usePageTitle';
import { errorText } from '../lib/internshipDisplay';
import {
  createInternship,
  fetchInternship,
  fetchPolicy,
  fieldErrorsOf,
  updateInternship,
  type InternshipInput,
  type WorkMode,
} from '../lib/internshipsService';

const EMPTY: InternshipInput = {
  companyName: '',
  role: '',
  description: '',
  location: '',
  workMode: 'On-site',
  startDate: '',
  endDate: '',
  expectedHours: 0,
  companyContact: { name: '', email: '', phone: '', jobTitle: '' },
};

/**
 * FR-01: register or edit an internship. Fields are grouped the way a student
 * finds them on their offer letter: the placement, the dates, then the
 * company contact (stored for reference only; the company never signs in).
 */
const InternshipFormPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const editing = Boolean(id);
  usePageTitle(editing ? 'Edit internship' : 'Register internship');
  const navigate = useNavigate();
  const [form, setForm] = useState<InternshipInput>(EMPTY);
  const [minimumHours, setMinimumHours] = useState<number | null>(null);
  const [loading, setLoading] = useState(editing);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetchPolicy().then(({ policy }) => setMinimumHours(policy.minimumHours)).catch(() => setMinimumHours(null));
    if (!id) return;
    fetchInternship(id)
      .then(({ internship, permissions }) => {
        if (!permissions.canEdit) {
          setLoadError(`This internship is ${internship.status}, so its details are locked.`);
          return;
        }
        const { companyName, role, description, location, workMode, startDate, endDate, expectedHours, companyContact } = internship;
        setForm({ companyName, role, description, location, workMode, startDate, endDate, expectedHours, companyContact: { phone: '', jobTitle: '', ...companyContact } });
      })
      .catch((caught) => setLoadError(errorText(caught, 'The internship could not be loaded.')))
      .finally(() => setLoading(false));
  }, [id]);

  const set = <K extends keyof InternshipInput>(key: K, value: InternshipInput[K]) => setForm((f) => ({ ...f, [key]: value }));
  const setContact = (key: keyof InternshipInput['companyContact'], value: string) =>
    setForm((f) => ({ ...f, companyContact: { ...f.companyContact, [key]: value } }));

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setErrors({});
    setError(null);
    try {
      const payload = { ...form, expectedHours: Number(form.expectedHours) };
      const detail = editing ? await updateInternship(id!, payload) : await createInternship(payload);
      navigate(`/internships/${detail.internship.id}`, { state: { notice: editing ? 'Changes saved.' : 'Internship registered. Upload your offer letter or agreement, then submit it.' } });
    } catch (caught) {
      setErrors(fieldErrorsOf(caught));
      setError(errorText(caught, 'The internship was not saved.'));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(false);
    }
  };

  const back = editing ? `/internships/${id}` : '/internships';

  return (
    <div className="mx-auto max-w-3xl">
      <Link to={back} className="mb-4 inline-flex min-h-11 items-center gap-2 text-body font-medium text-primary hover:underline">
        <ArrowLeft className="h-4 w-4" aria-hidden /> {editing ? 'Back to internship' : 'Back to my internships'}
      </Link>
      <PageHeader
        title={editing ? 'Edit internship' : 'Register an internship'}
        description="Enter the details exactly as they appear on your offer letter or agreement. A Coordinator checks them against the documents you upload."
      />

      {loadError && <AlertBanner tone="error" title="Cannot edit this internship">{loadError}</AlertBanner>}
      {loading && <div className="h-96 animate-pulse rounded-xl bg-surface-container" aria-label="Loading internship" />}

      {!loading && !loadError && (
        <form onSubmit={save} noValidate className="space-y-6">
          {error && <AlertBanner tone="error" title="Not saved yet">{error}</AlertBanner>}

          <Card className="space-y-4 p-5">
            <h2 className="text-h3 font-semibold text-on-surface">Placement</h2>
            <div className="grid gap-4 md:grid-cols-2">
              <CustomInput label="Company" placeholder="e.g. Nile Embedded Systems" value={form.companyName} error={errors.companyName} maxLength={160} required
                onChange={(e) => set('companyName', e.target.value)} />
              <CustomInput label="Your role" placeholder="e.g. Embedded Software Intern" value={form.role} error={errors.role} maxLength={120} required
                onChange={(e) => set('role', e.target.value)} />
              <CustomInput label="Location" placeholder="e.g. Smart Village, Giza" value={form.location} maxLength={160}
                onChange={(e) => set('location', e.target.value)} />
              <Select label="Work mode" value={form.workMode} options={['On-site', 'Hybrid', 'Remote'].map((v) => ({ value: v, label: v }))}
                onChange={(e) => set('workMode', e.target.value as WorkMode)} />
            </div>
            <TextArea label="Responsibilities" rows={5} value={form.description} error={errors.description} maxLength={4000}
              hint="What you will work on, the team, and the tools. At least 30 characters."
              placeholder="e.g. Writing and testing CAN bus diagnostics for automotive ECUs with the validation team."
              onChange={(e) => set('description', e.target.value)} />
          </Card>

          <Card className="space-y-4 p-5">
            <h2 className="text-h3 font-semibold text-on-surface">Dates and hours</h2>
            <div className="grid gap-4 md:grid-cols-3">
              <CustomInput label="Start date" type="date" value={form.startDate} error={errors.startDate} required onChange={(e) => set('startDate', e.target.value)} />
              <CustomInput label="End date" type="date" value={form.endDate} min={form.startDate || undefined} error={errors.endDate} required onChange={(e) => set('endDate', e.target.value)} />
              <CustomInput label="Expected hours" type="number" inputMode="numeric" min={1} max={2000} value={form.expectedHours ? String(form.expectedHours) : ''}
                error={errors.expectedHours} hint={minimumHours ? `The university requires at least ${minimumHours} verified hours.` : undefined}
                onChange={(e) => set('expectedHours', Number(e.target.value))} />
            </div>
          </Card>

          <Card className="space-y-4 p-5">
            <div>
              <h2 className="text-h3 font-semibold text-on-surface">Company contact</h2>
              <p className="text-body text-on-surface-variant">Stored for reference only. The contact never gets a portal account; a Coordinator may email or call them to verify the placement.</p>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <CustomInput label="Contact name" placeholder="e.g. Sara Hamdy" value={form.companyContact.name} error={errors['companyContact.name']} required
                onChange={(e) => setContact('name', e.target.value)} />
              <CustomInput label="Contact email" type="email" placeholder="name@company.com" value={form.companyContact.email} error={errors['companyContact.email']} required
                onChange={(e) => setContact('email', e.target.value)} />
              <CustomInput label="Contact phone (optional)" type="tel" placeholder="+20 2 1234 5678" value={form.companyContact.phone ?? ''}
                onChange={(e) => setContact('phone', e.target.value)} />
              <CustomInput label="Contact job title (optional)" placeholder="e.g. Engineering Manager" value={form.companyContact.jobTitle ?? ''}
                onChange={(e) => setContact('jobTitle', e.target.value)} />
            </div>
          </Card>

          <div className="flex flex-wrap justify-end gap-2">
            <Link to={back} className="inline-flex min-h-11 items-center rounded-lg px-4 py-2 text-body font-medium text-on-surface-variant hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
              Cancel
            </Link>
            <CustomButton type="submit" isLoading={saving}>{editing ? 'Save changes' : 'Save draft'}</CustomButton>
          </div>
        </form>
      )}
    </div>
  );
};

export default InternshipFormPage;
