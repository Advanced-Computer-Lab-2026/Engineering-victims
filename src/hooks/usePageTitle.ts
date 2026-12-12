import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { navItemForPath, navLabel } from '../lib/navigation';
import { useSession } from './useSession';

const PRODUCT = 'GUC Advising Hub';

/** Keeps one descriptive document title per route. */
export const usePageTitle = (title?: string) => {
  const { pathname } = useLocation();
  const { user } = useSession();

  useEffect(() => {
    const item = user ? navItemForPath(pathname) : undefined;
    const label = title ?? (item && user ? navLabel(item, user.role) : '');
    document.title = label ? `${label} · ${PRODUCT}` : PRODUCT;
  }, [title, pathname, user]);
};
