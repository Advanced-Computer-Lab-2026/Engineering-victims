import React, { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { CalendarClock, X } from 'lucide-react';
import { useUnreadCount } from '../hooks/useUnreadCount';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { groupedNavItems, navLabel, visibleNavItems } from '../lib/navigation';
import { fetchAcademicTerms } from '../lib/termsService';
import { formatDate } from '../lib/studentsService';
import type { AcademicTerm, Role, StudentType } from '../lib/types';

interface SidebarProps {
  role: Role | null;
  /** Set for students only, so Advising-Student pages can be told apart. */
  studentType?: StudentType | null;
  open: boolean;
  onClose: () => void;
}

const Sidebar: React.FC<SidebarProps> = ({ role, studentType = null, open, onClose }) => {
  const { unreadCount } = useUnreadCount();
  const trapRef = useFocusTrap<HTMLElement>(open);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  return (
    <>
      {/* Scrim only exists on small screens, where the sidebar slides over content. */}
      {open && (
        <div
          className="fixed inset-0 z-overlay scrim backdrop-blur-sm lg:hidden"
          onClick={onClose}
          aria-hidden
        />
      )}

      <aside
        ref={trapRef}
        aria-label="Main navigation"
        className={`fixed inset-y-0 left-0 z-modal flex h-dvh w-72 shrink-0 flex-col border-r border-outline-variant bg-surface-container-lowest transition-transform duration-200 motion-reduce:transition-none lg:sticky lg:top-0 lg:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 shrink-0 items-center gap-3 px-4">
          {/* The emblem has a white arm, so it sits on a fixed dark tile in both themes. */}
          <img src="/guc-emblem.png" alt="GUC" width={40} height={40} className="h-10 w-10 rounded-lg bg-scrim" />
          <div className="min-w-0 flex-1">
            <span className="block truncate text-body-lg font-bold tracking-tight text-on-surface">GUC Advising Hub</span>
            <p className="truncate text-caption text-on-surface-variant">Schedules, advising and student services</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation"
            className="flex h-11 w-11 items-center justify-center rounded-md text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface lg:hidden"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        <nav className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 pb-4 pt-2">
          {groupedNavItems(visibleNavItems(role, studentType)).map(({ group, items }) => (
            <section key={group} aria-labelledby={`nav-${group}`}>
              <h2
                id={`nav-${group}`}
                className="px-3 pb-1 text-caption font-semibold uppercase tracking-eyebrow text-on-surface-variant"
              >
                {group}
              </h2>
              <ul className="space-y-0.5">
                {items.map((item) => {
                  const Icon = item.icon;
                  if (item.unavailable) {
                    return (
                      <li
                        key={item.to}
                        aria-disabled="true"
                        title="Not built yet"
                        className="flex min-h-11 items-center gap-3 px-3 py-2 text-body font-medium text-on-surface-variant opacity-60"
                      >
                        <Icon className="h-4 w-4 shrink-0" aria-hidden />
                        <span className="flex-1">{navLabel(item, role)}</span>
                        <span className="text-caption uppercase tracking-eyebrow">Soon</span>
                      </li>
                    );
                  }
                  return (
                    <li key={item.to}>
                      <NavLink
                        to={item.to}
                        onClick={onClose}
                        className={({ isActive }) =>
                          `flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-body font-medium leading-snug transition-colors ${
                            isActive
                              ? 'bg-primary-container text-on-primary-container'
                              : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
                          }`
                        }
                      >
                        {({ isActive }) => (
                          <>
                            <Icon className="h-4 w-4 shrink-0" aria-hidden />
                            <span className="flex-1 text-left">{navLabel(item, role)}</span>
                            {/* Unread badge on the notifications item, for every role. */}
                            {item.to === '/notifications' && !!unreadCount && (
                              <span className="min-w-5 rounded-full bg-primary px-1.5 text-center text-caption font-semibold leading-5 text-on-primary">
                                {unreadCount > 99 ? '99+' : unreadCount}
                              </span>
                            )}
                            {isActive && <span className="sr-only">(current page)</span>}
                          </>
                        )}
                      </NavLink>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </nav>

        {/* Terms are readable by Coordinators and Administrators only (academicTermRoutes). */}
        {(role === 'Coordinator' || role === 'Administrator') && <TermCard />}
      </aside>
    </>
  );
};

/** The current (or next) term and its advising deadline. A hint only: it hides itself if terms cannot load. */
const TermCard: React.FC = () => {
  const [term, setTerm] = useState<AcademicTerm | null>(null);

  useEffect(() => {
    let live = true;
    fetchAcademicTerms()
      .then(({ terms }) => {
        const now = Date.now();
        const time = (date: string) => new Date(date).getTime();
        const current = terms.find((t) => time(t.termStartDate) <= now && now <= time(t.termEndDate));
        const next = terms
          .filter((t) => time(t.termStartDate) > now)
          .sort((a, b) => time(a.termStartDate) - time(b.termStartDate))[0];
        if (live) setTerm(current ?? next ?? null);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  if (!term) return null;
  const closed = new Date(term.advisingDeadline).getTime() < Date.now();

  return (
    <div className="m-3 mt-0 rounded-lg border border-outline-variant bg-surface-container-low p-3">
      <p className="text-caption font-semibold uppercase tracking-eyebrow text-on-surface-variant">
        {term.season} {term.academicYear}
      </p>
      <p className="mt-1 flex items-center gap-2 text-body text-on-surface">
        <CalendarClock className="h-4 w-4 shrink-0 text-primary" aria-hidden />
        Advising {closed ? 'closed' : 'closes'} {formatDate(term.advisingDeadline)}
      </p>
    </div>
  );
};

export default Sidebar;
