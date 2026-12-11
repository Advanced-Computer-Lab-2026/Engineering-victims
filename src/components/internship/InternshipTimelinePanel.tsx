import React, { useEffect, useState } from 'react';
import { History } from 'lucide-react';
import AlertBanner from '../ui/AlertBanner';
import Badge from '../ui/Badge';
import CustomButton from '../ui/CustomButton';
import EmptyState from '../ui/EmptyState';
import { ACTION_LABELS, errorText, formatDateTime } from '../../lib/internshipDisplay';
import { fetchTimeline, type TimelineEvent } from '../../lib/internshipsService';

/** FR-10: who changed or approved each item, and when. Read from the append-only audit log. */
const InternshipTimelinePanel: React.FC<{ internshipId: string; version: string }> = ({ internshipId, version }) => {
  const [events, setEvents] = useState<TimelineEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusOnly, setStatusOnly] = useState(false);

  const load = () => {
    setError(null);
    fetchTimeline(internshipId).then((data) => setEvents(data.events)).catch((e) => setError(errorText(e, 'The timeline could not be loaded.')));
  };
  // Reload whenever the record changes, so a decision just taken appears at once.
  useEffect(load, [internshipId, version]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <AlertBanner tone="error" title="Timeline unavailable">{error} <CustomButton variant="ghost" size="sm" onClick={load}>Try again</CustomButton></AlertBanner>;
  if (!events) return <div className="h-48 animate-pulse rounded-xl bg-surface-container" aria-label="Loading timeline" />;
  if (!events.length) return <EmptyState icon={<History className="h-6 w-6" />} title="No history yet" />;

  const shown = [...(statusOnly ? events.filter((e) => e.toStatus) : events)].reverse();
  return (
    <div className="space-y-4">
      <label className="flex min-h-11 w-fit items-center gap-2 text-body text-on-surface">
        <input type="checkbox" className="h-4 w-4 accent-primary" checked={statusOnly} onChange={(e) => setStatusOnly(e.target.checked)} />
        Show status changes only
      </label>
      <ol className="relative space-y-0 border-l border-outline-variant pl-6">
        {shown.map((event) => (
          <li key={event.id} className="relative pb-5 last:pb-0">
            <span className={`absolute -left-[31px] top-1 h-3 w-3 rounded-full border-2 border-surface ${event.toStatus ? 'bg-primary' : 'bg-outline'}`} aria-hidden />
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-semibold text-on-surface">{ACTION_LABELS[event.action] ?? event.action}</p>
              {event.toStatus && <Badge tone="indigo">{event.fromStatus ? `${event.fromStatus} → ` : ''}{event.toStatus}</Badge>}
            </div>
            <p className="text-caption text-on-surface-variant">
              {event.actor.fullName} · {event.actor.role} · <time dateTime={event.timestamp}>{formatDateTime(event.timestamp)}</time>
            </p>
            {event.summary && <p className="mt-1 text-body text-on-surface">{event.summary}</p>}
          </li>
        ))}
      </ol>
    </div>
  );
};

export default InternshipTimelinePanel;
