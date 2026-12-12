import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { NAV_GROUPS, navLabel, type NavItem } from '../lib/navigation';
import type { Role } from '../lib/types';

/**
 * Page search in the top bar: a combobox (WAI-ARIA APG "editable combobox with
 * list autocomplete"). Focusing it lists every page the user can open, grouped
 * like the sidebar; typing filters by name, section or description. Arrow keys
 * move, Enter opens, Escape closes. Ctrl+K / Cmd+K focuses it from anywhere.
 */
const PageJump: React.FC<{ pages: NavItem[]; role: Role | null }> = ({ pages, role }) => {
  const navigate = useNavigate();
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const matches = useMemo(() => {
    const wanted = query.trim().toLowerCase();
    const hit = (item: NavItem) =>
      !wanted ||
      [navLabel(item, role), item.group, item.description ?? ''].some((text) => text.toLowerCase().includes(wanted));
    // Sidebar order: by group, then as listed.
    return NAV_GROUPS.flatMap((group) => pages.filter((item) => item.group === group && !item.unavailable && hit(item)));
  }, [pages, query, role]);

  useEffect(() => setActive(0), [query]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!boxRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  // Keep the highlighted option in view while arrowing through a long list.
  useEffect(() => {
    if (open) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open, listId]);

  const go = (item: NavItem | undefined) => {
    if (!item) return;
    navigate(item.to);
    setQuery('');
    setOpen(false);
    inputRef.current?.blur();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) return setOpen(true);
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((index) => (index + step + matches.length) % Math.max(matches.length, 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      go(matches[active]);
    } else if (event.key === 'Escape') {
      if (open) setOpen(false);
      else setQuery('');
    }
  };

  const showList = open && matches.length > 0;

  return (
    <div ref={boxRef} className="relative ml-auto hidden md:block">
      <label htmlFor={`${listId}-input`} className="sr-only">
        Jump to page
      </label>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-on-surface-variant" aria-hidden />
      <input
        id={`${listId}-input`}
        ref={inputRef}
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList ? `${listId}-${active}` : undefined}
        aria-keyshortcuts="Control+K Meta+K"
        autoComplete="off"
        value={query}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
        placeholder="Jump to page"
        className="h-11 w-64 rounded-lg border border-outline-variant bg-surface-container-low pl-9 pr-16 text-body text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
      />
      <kbd className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded border border-outline-variant px-1.5 font-sans text-caption text-on-surface-variant">
        Ctrl K
      </kbd>

      {open && query.trim() && matches.length === 0 && (
        <p
          role="status"
          className="motion-pop absolute right-0 top-full z-dropdown mt-2 w-80 rounded-xl border border-outline-variant bg-surface-container-lowest p-4 text-body text-on-surface-variant shadow-elevation-2"
        >
          No page matches "{query.trim()}".
        </p>
      )}

      {showList && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Pages"
          className="motion-pop absolute right-0 top-full z-dropdown mt-2 max-h-[min(28rem,70vh)] w-80 overflow-y-auto rounded-xl border border-outline-variant bg-surface-container-lowest p-2 shadow-elevation-2"
        >
          {matches.map((item, index) => {
            const Icon = item.icon;
            const firstOfGroup = index === 0 || matches[index - 1].group !== item.group;
            return (
              <React.Fragment key={item.to}>
                {firstOfGroup && (
                  <li
                    role="presentation"
                    className="px-3 pb-1 pt-3 text-caption font-semibold uppercase tracking-eyebrow text-on-surface-variant first:pt-1"
                  >
                    {item.group}
                  </li>
                )}
                <li
                  id={`${listId}-${index}`}
                  role="option"
                  aria-selected={index === active}
                  // mousedown, not click: the input would lose focus first and close the list.
                  onMouseDown={(event) => {
                    event.preventDefault();
                    go(item);
                  }}
                  onMouseMove={() => setActive(index)}
                  className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 text-body transition-colors ${
                    index === active ? 'bg-primary-container text-on-primary-container' : 'text-on-surface'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0 opacity-80" aria-hidden />
                  <span className="truncate">{navLabel(item, role)}</span>
                </li>
              </React.Fragment>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export default PageJump;
