'use client';

import React, { useState } from 'react';
import { DashboardDrawer } from '@/src/components/DashboardDrawer';
import { WorkspaceHeader } from '@/src/components/WorkspaceHeader';

interface WorkspaceShellProps {
  children: React.ReactNode;
  showHeader?: boolean;
}

export function WorkspaceShell({
  children,
  showHeader = true,
}: WorkspaceShellProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  return (
    <div className="sandy-blue-white-canvas relative min-h-screen text-[#141A12] overflow-x-clip">
      <div
        aria-hidden="true"
        className="grain-texture pointer-events-none fixed inset-x-0 top-0 h-[560px] opacity-28 z-0"
      />

      <DashboardDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />

      {/* Refero-style sliding push canvas (no full-screen dark backdrop overlay) */}
      <div
        className={`relative z-10 min-h-screen flex flex-col transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          drawerOpen ? 'translate-x-[272px] will-change-transform' : ''
        }`}
      >
        {showHeader && (
          <WorkspaceHeader
            menuOpen={drawerOpen}
            onToggleMenu={() => setDrawerOpen((prev) => !prev)}
          />
        )}
        <div
          onClick={() => {
            if (drawerOpen) setDrawerOpen(false);
          }}
          className="flex-1 flex flex-col"
        >
          {children}
        </div>
      </div>
    </div>
  );
}
