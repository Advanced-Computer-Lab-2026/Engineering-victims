import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useSession } from '../hooks/useSession';
import { useUnreadCount } from '../hooks/useUnreadCount';
import { navLabel, visibleNavItems } from '../lib/navigation';
import PageHeader from '../components/PageHeader';
import Card from '../components/ui/Card';
import { AdvisorOverview, StaffOverview, StudentOverview } from '../components/DashboardOverview';

const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useSession();
  const { unreadCount } = useUnreadCount();

  // "Dr. Karim Fahmy" greets as "Dr. Karim", not "Dr.".
  const [first, second] = user?.fullName?.trim().split(/\s+/) ?? [];
  const firstName = first && second && /^(dr|prof|eng)\.?$/i.test(first) ? `${first} ${second}` : first || 'there';
  const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <>
      <PageHeader title={`Welcome back, ${firstName}`} description={user ? `${today} · ${user.studentType ?? user.role}` : today} />

      {user && (user.role === 'Coordinator' || user.role === 'Administrator') && <StaffOverview user={user} />}
      {user?.role === 'Advisor' && <AdvisorOverview />}
      {user?.role === 'Student' && <StudentOverview user={user} />}

      <Card tone="raised" className="mt-6 p-6">
        <h2 className="text-h3 font-bold text-on-surface">Getting started</h2>
        <p className="mt-1 text-body text-on-surface-variant">
          Every page in the sidebar is listed here too. Your access depends on your role.
        </p>
        {/* Same source as the sidebar, filtered by the same rules, so the two can
            never disagree about which pages a role may open. The dashboard itself
            is dropped — you are already standing on it. */}
        <ul className="mt-4 grid gap-3 md:grid-cols-2">
          {visibleNavItems(user?.role ?? null, user?.studentType ?? null)
            .filter((item) => item.to !== '/dashboard')
            .map((item, index) => {
              const Icon = item.icon;
              const tone = TONES[index % TONES.length];

              if (item.unavailable) {
                return (
                  <li key={item.to}>
                    <div
                      aria-disabled="true"
                      className="w-full cursor-not-allowed rounded-xl border border-outline-variant bg-surface-container-low p-4"
                    >
                      <span className="flex items-center gap-2 text-body font-semibold text-on-surface-variant">
                        <Icon className="h-4 w-4" aria-hidden />
                        {navLabel(item, user?.role ?? null)}
                      </span>
                      <span className="mt-1 block text-caption text-on-surface-variant">
                        Not built yet. It stays listed so the navigation does not lie about what exists.
                      </span>
                    </div>
                  </li>
                );
              }

              return (
                <li key={item.to}>
                  <button
                    type="button"
                    onClick={() => navigate(item.to)}
                    className={`w-full rounded-xl border border-outline-variant bg-surface-container-low p-4 text-left transition-colors hover:bg-surface-container focus:outline-none focus-visible:ring-2 ${tone.ring}`}
                  >
                    <span className="flex items-center gap-2 text-body font-semibold text-on-surface">
                      <Icon className={`h-4 w-4 ${tone.icon}`} aria-hidden />
                      {navLabel(item, user?.role ?? null)}
                      {item.to === '/notifications' && !!unreadCount && (
                        <span className="ml-auto rounded-full bg-primary px-1.5 py-0.5 text-caption font-semibold leading-none text-on-primary">
                          {unreadCount > 99 ? '99+' : unreadCount}
                        </span>
                      )}
                    </span>
                    <span className="mt-1 block text-caption text-on-surface-variant">
                      {item.to === '/notifications' && unreadCount
                        ? `${unreadCount} unread — open it to mark them as read.`
                        : item.description}
                    </span>
                  </button>
                </li>
              );
            })}
        </ul>
      </Card>
    </>
  );
};

/**
 * Hover accents for the dashboard tiles, cycled by position rather than carried
 * per nav item — the destination list is shared with the sidebar, which has no
 * colour of its own.
 */
const TONES = [
  { icon: 'text-primary', ring: 'hover:border-primary focus-visible:ring-primary' },
  { icon: 'text-info', ring: 'hover:border-info focus-visible:ring-info' },
  { icon: 'text-success', ring: 'hover:border-success focus-visible:ring-success' },
  { icon: 'text-warning', ring: 'hover:border-warning focus-visible:ring-warning' },
];

export default DashboardPage;
