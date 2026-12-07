import React from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useSession } from '../hooks/useSession';
import { usePageTitle } from '../hooks/usePageTitle';
import Sidebar from './Sidebar';
import TopBar from './TopBar';

const AppLayout: React.FC = () => {
  const { user } = useSession();
  const [navOpen, setNavOpen] = React.useState(false);
  const mainRef = React.useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  const isFirstRender = React.useRef(true);
  usePageTitle();

  // A client-side route change keeps focus on the link that was clicked, so a
  // screen reader would stay in the navigation. Move it to the new page
  // instead. The first render is skipped so the initial load keeps its focus.
  React.useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    mainRef.current?.focus({ preventScroll: true });
  }, [pathname]);

  return (
    <div className="flex h-dvh overflow-hidden bg-surface font-sans text-on-surface">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <Sidebar
        role={user?.role ?? null}
        studentType={user?.studentType ?? null}
        open={navOpen}
        onClose={() => setNavOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar onOpenNav={() => setNavOpen(true)} />
        <main
          ref={mainRef}
          id="main-content"
          tabIndex={-1}
          className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto p-4 focus-visible:outline-none md:p-6 lg:p-8"
        >
          <React.Suspense
            fallback={
              <div className="flex items-center justify-center gap-2 p-16 text-body text-on-surface-variant" role="status">
                Loading page...
              </div>
            }
          >
            <Outlet />
          </React.Suspense>
        </main>
      </div>
    </div>
  );
};

export default AppLayout;
