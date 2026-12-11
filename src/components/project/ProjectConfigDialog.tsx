import React, { useEffect, useState } from 'react';
import { FolderPlus, Settings } from 'lucide-react';
import CustomInput from '../ui/CustomInput';
import Select from '../ui/Select';
import {
  createProject,
  fetchSetupOfferings,
  updateProject,
  type ProjectSummary,
  type SetupOffering,
} from '../../lib/projectMatchmakingService';
import { ProjectModal, ProjectTextArea, errorText, localInputValue } from './ProjectUi';

interface ProjectConfigDialogProps {
  open: boolean;
  /** When provided, edits an existing project; otherwise creates a new one. */
  project?: ProjectSummary | null;
  onClose: () => void;
  onSaved: (project: ProjectSummary, message: string) => void;
}

const defaultDeadline = () => localInputValue(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));

const ProjectConfigDialog: React.FC<ProjectConfigDialogProps> = ({ open, project, onClose, onSaved }) => {
  const isEdit = Boolean(project);
  const [offerings, setOfferings] = useState<SetupOffering[] | null>(null);
  const [offeringId, setOfferingId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [minTeamSize, setMinTeamSize] = useState('3');
  const [maxTeamSize, setMaxTeamSize] = useState('4');
  const [autofillEnabled, setAutofillEnabled] = useState(true);
  const [formationDeadline, setFormationDeadline] = useState(defaultDeadline);
  const [noticeWindowHours, setNoticeWindowHours] = useState('24');
  const [publishNow, setPublishNow] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (project) {
      setOfferingId(project.offeringId);
      setTitle(project.title);
      setDescription(project.description || '');
      setMinTeamSize(String(project.minTeamSize));
      setMaxTeamSize(String(project.maxTeamSize));
      setAutofillEnabled(project.autofillEnabled);
      setFormationDeadline(localInputValue(new Date(project.formationDeadline)));
      setNoticeWindowHours(String(project.noticeWindowHours ?? 24));
      setPublishNow(false);
    } else {
      setOfferingId('');
      setTitle('');
      setDescription('');
      setMinTeamSize('3');
      setMaxTeamSize('4');
      setAutofillEnabled(true);
      setFormationDeadline(defaultDeadline());
      setNoticeWindowHours('24');
      setPublishNow(true);
      setOfferings(null);
      fetchSetupOfferings()
        .then((res) => setOfferings(res.offerings))
        .catch((caught) => setError(errorText(caught, 'Could not load published course offerings.')));
    }
  }, [open, project]);

  const handleOfferingChange = (nextId: string) => {
    setOfferingId(nextId);
    const chosen = offerings?.find((o) => o.offeringId === nextId);
    if (chosen && !title.trim()) {
      setTitle(`${chosen.course.name} — Group Project`);
    }
  };

  const handleSubmit = async () => {
    setError(null);
    const deadlineDate = new Date(formationDeadline);
    if (Number.isNaN(deadlineDate.getTime())) {
      return setError('Choose a valid team formation deadline.');
    }
    const min = Number(minTeamSize);
    const max = Number(maxTeamSize);
    const noticeHours = Number(noticeWindowHours);
    if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max < min) {
      return setError('Maximum team size must be a whole number at least equal to the minimum size.');
    }
    if (!isEdit && !offeringId) {
      return setError('Choose a published course offering for this project.');
    }

    setSaving(true);
    try {
      if (isEdit && project) {
        const res = await updateProject(project.id, {
          title: title.trim(),
          description: description.trim(),
          minTeamSize: min,
          maxTeamSize: max,
          autofillEnabled,
          formationDeadline: deadlineDate.toISOString(),
          noticeWindowHours: noticeHours,
        });
        onSaved(res.project, 'Project matchmaking settings updated.');
      } else {
        const res = await createProject({
          offeringId,
          title: title.trim(),
          description: description.trim(),
          minTeamSize: min,
          maxTeamSize: max,
          autofillEnabled,
          formationDeadline: deadlineDate.toISOString(),
          noticeWindowHours: noticeHours,
          publishNow,
        });
        onSaved(
          res.project,
          publishNow ? 'Project created and published to enrolled students.' : 'Project draft created.'
        );
      }
    } catch (caught) {
      setError(errorText(caught, 'Could not save the project configuration.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <ProjectModal
      open={open}
      wide
      title={isEdit ? 'Edit project matchmaking' : 'Create group project matchmaking'}
      description={
        isEdit
          ? 'Adjust team size limits, deadline, or autofill settings while formation is still open.'
          : 'Attach a group project to a published course offering, configure team limits and autofill, and publish it to enrolled students.'
      }
      icon={isEdit ? <Settings className="h-5 w-5" aria-hidden /> : <FolderPlus className="h-5 w-5" aria-hidden />}
      submitLabel={isEdit ? 'Save settings' : publishNow ? 'Create & publish' : 'Save draft'}
      isSaving={saving}
      error={error}
      onClose={onClose}
      onSubmit={handleSubmit}
    >
      {!isEdit && (
        <Select
          label="Course offering"
          required
          value={offeringId}
          placeholder={offerings === null ? 'Loading published offerings…' : offerings.length ? 'Choose a course offering' : 'All published offerings already have a project'}
          onChange={(e) => handleOfferingChange(e.target.value)}
          options={(offerings ?? []).map((o) => ({
            value: o.offeringId,
            label: `${o.course.code} · ${o.course.name} (${o.term.academicYear} ${o.term.season} · ${o.enrolledCount} enrolled)`,
          }))}
        />
      )}

      <CustomInput
        label="Project title"
        required
        minLength={3}
        maxLength={140}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="e.g. Advanced Computer Lab — Milestone Project"
      />

      <ProjectTextArea
        label="Instructions (optional)"
        maxLength={2000}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="Share team expectations, milestones, or any project guidance for enrolled students."
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <CustomInput
          label="Minimum team size"
          type="number"
          required
          min={1}
          max={20}
          value={minTeamSize}
          onChange={(e) => setMinTeamSize(e.target.value)}
          hint="Teams below this size are prioritized for merging/autofill."
        />
        <CustomInput
          label="Maximum team size"
          type="number"
          required
          min={1}
          max={20}
          value={maxTeamSize}
          onChange={(e) => setMaxTeamSize(e.target.value)}
          hint="No team may exceed this cap during student formation or autofill."
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <CustomInput
          label="Team formation deadline"
          type="datetime-local"
          required
          value={formationDeadline}
          onChange={(e) => setFormationDeadline(e.target.value)}
          hint="After this time, teams lock into the 1-day notice review window."
        />
        <CustomInput
          label="Notice window (hours)"
          type="number"
          required
          min={1}
          max={168}
          value={noticeWindowHours}
          onChange={(e) => setNoticeWindowHours(e.target.value)}
          hint="Default is 24 hours (1-day notice) for Coordinator review before final lock."
        />
      </div>

      <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-outline-variant bg-surface-container-low px-4 py-3">
        <input
          type="checkbox"
          checked={autofillEnabled}
          onChange={(e) => setAutofillEnabled(e.target.checked)}
          className="mt-1 h-4 w-4 accent-primary"
        />
        <span>
          <span className="block text-body font-semibold text-on-surface">Enable post-deadline autofill & merging</span>
          <span className="block text-caption text-on-surface-variant">
            When on, students see an Autofill option, incomplete teams are automatically merged/filled after the deadline, and any still-incomplete smallest teams are broken up into larger teams during the 1-day notice preview. Turn off to handle teams manually.
          </span>
        </span>
      </label>

      {!isEdit && (
        <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-outline-variant bg-surface-container-low px-4 py-3">
          <input
            type="checkbox"
            checked={publishNow}
            onChange={(e) => setPublishNow(e.target.checked)}
            className="mt-1 h-4 w-4 accent-primary"
          />
          <span>
            <span className="block text-body font-semibold text-on-surface">Publish immediately</span>
            <span className="block text-caption text-on-surface-variant">
              Open matchmaking right away and notify all enrolled students. Uncheck to save as a draft first.
            </span>
          </span>
        </label>
      )}
    </ProjectModal>
  );
};

export default ProjectConfigDialog;
