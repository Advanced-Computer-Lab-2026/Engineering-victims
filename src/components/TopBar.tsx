import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Bell, ChevronRight, LogOut, Menu, Monitor, Moon, Search, Sun, UserRound } from 'lucide-react';
import Avatar from './Avatar';
import { useSession } from '../hooks/useSession';
import { useTheme, type ThemeChoice } from '../hooks/useTheme';
import { useUnreadCount } from '../hooks/useUnreadCount';
import { navItemForPath, navLabel, visibleNavItems } from '../lib/navigation';

const THEMES: { value: ThemeChoice; label: string; Icon: typeof Sun }[] = [
  { value: 'system', label: 'System', Icon: Monitor },
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
];

const iconButton =
  'relative flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

const TopBar: React.FC<{ onOpenNav: () => void }> = ({ onOpenNav }) => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { user, logout } = useSession();
  const { unreadCount } = useUnreadCount();
  const { theme, setTheme } = useTheme();
  const [query, setQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  const role = user?.role ?? null;
  const pages = visibleNavItems(role, user?.studentType ?? null);
  const current = navItemForPath(pathname);

  // Ctrl+K / Cmd+K jumps to the page search from anywhere.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  // The account menu closes on Escape (focus returns to its button) or a click outside.
  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setMenuOpen(false);
      menuButtonRef.current?.focus();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [menuOpen]);

  useEffect(() => setMenuOpen(false), [pathname]);

  const jumpTo = (text: string, partial: boolean) => {
    const wanted = text.trim().toLowerCase();
    if (!wanted) return;
    const page = pages.find((item) => {
      const label = navLabel(item, role).toLowerCase();
      return partial ? label.includes(wanted) : label === wanted;
    });
    if (!page) return;
    navigate(page.to);
    setQuery('');
    searchRef.current?.blur();
  };

  const signOut = () => {
    // Clearing the shared session also collapses the role-gated nav items.
    logout();
    navigate('/', { replace: true });
  };

  const unreadLabel = unreadCount ? `Notifications, ${unreadCount} unread` : 'Notifications';

  return (
    <header className="no-print flex h-16 shrink-0 items-center gap-2 border-b border-outline-variant bg-surface px-4 md:px-6 lg:px-8">
      <button type="button" onClick={onOpenNav} aria-label="Open navigation" className={`${iconButton} -ml-2 lg:hidden`}>
        <Menu className="h-5 w-5" aria-hidden />
      </button>

      {current && (
        <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
          <ol className="flex items-center gap-1.5 text-body">
            <li className="hidden text-on-surface-variant sm:block">{current.group}</li>
            <li aria-hidden className="hidden text-on-surface-variant sm:block">
              <ChevronRight className="h-4 w-4" />
            </li>
            <li className="truncate font-semibold text-on-surface" aria-current="page">
              {navLabel(current, role)}
            </li>
          </ol>
        </nav>
      )}

      <div className="relative ml-auto hidden md:block">
        <label htmlFor="page-jump" className="sr-only">
          Jump to page
        </label>
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-on-surface-variant" aria-hidden />
        <input
          id="page-jump"
          ref={searchRef}
          list="page-jump-options"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            jumpTo(event.target.value, false);
          }}
          onKeyDown={(event) => event.key === 'Enter' && jumpTo(query, true)}
          placeholder="Jump to page"
          aria-keyshortcuts="Control+K Meta+K"
          className="h-11 w-64 rounded-lg border border-outline-variant bg-surface-container-low pl-9 pr-16 text-body text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
        />
        <kbd className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded border border-outline-variant px-1.5 font-sans text-caption text-on-surface-variant">
          Ctrl K
        </kbd>
        <datalist id="page-jump-options">
          {pages.map((item) => (
            <option key={item.to} value={navLabel(item, role)} />
          ))}
        </datalist>
      </div>

      <Link to="/notifications" aria-label={unreadLabel} title="Notifications" className={`${iconButton} md:ml-0 ml-auto`}>
        <Bell className="h-5 w-5" aria-hidden />
        {!!unreadCount && (
          <span className="absolute right-1.5 top-1.5 min-w-5 rounded-full bg-primary px-1 text-center text-caption font-semibold leading-5 text-on-primary">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </Link>

      {user && (
        <div ref={menuRef} className="relative">
          <button
            ref={menuButtonRef}
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-expanded={menuOpen}
            aria-controls="account-menu"
            aria-label={`Account: ${user.fullName}`}
            className={iconButton}
          >
            <Avatar name={user.fullName} size={32} />
          </button>

          {menuOpen && (
            <div
              id="account-menu"
              className="absolute right-0 top-full z-dropdown mt-2 w-72 rounded-xl border border-outline-variant bg-surface-container-lowest p-2 shadow-elevation-2"
            >
              <div className="flex items-center gap-3 p-2">
                <Avatar name={user.fullName} size={40} />
                <div className="min-w-0">
                  <p className="truncate font-semibold text-on-surface">{user.fullName}</p>
                  <p className="truncate text-caption text-on-surface-variant">
                    {user.studentType ?? user.role} · {user.email}
                  </p>
                </div>
              </div>

              <Link
                to="/profile"
                className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-body text-on-surface hover:bg-surface-container"
              >
                <UserRound className="h-4 w-4 text-on-surface-variant" aria-hidden />
                My profile
              </Link>

              <fieldset className="px-3 py-2">
                <legend className="mb-2 text-caption font-semibold uppercase tracking-eyebrow text-on-surface-variant">
                  Theme
                </legend>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-surface-container p-1">
                  {THEMES.map(({ value, label, Icon }) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setTheme(value)}
                      aria-pressed={theme === value}
                      className={`flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-md text-caption font-medium transition-colors ${
                        theme === value
                          ? 'bg-surface-container-lowest text-on-surface shadow-elevation-1'
                          : 'text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      <Icon className="h-4 w-4" aria-hidden />
                      {label}
                    </button>
                  ))}
                </div>
              </fieldset>

              <button
                type="button"
                onClick={signOut}
                className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-body text-on-surface hover:bg-error-container hover:text-on-error-container"
              >
                <LogOut className="h-4 w-4" aria-hidden />
                Sign out
              </button>
            </div>
          )}
        </div>
      )}
    </header>
  );
};

export default TopBar;
