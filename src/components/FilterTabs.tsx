import React from 'react';

export interface FilterTab {
  value: string;
  label: string;
  /** Hidden while unknown, so a tab never shows a made-up number. */
  count?: number;
}

interface FilterTabsProps {
  /** Names the group for screen readers, e.g. "Filter by student type". */
  label: string;
  tabs: FilterTab[];
  value: string;
  onChange: (value: string) => void;
}

/** One-choice filter row: each tab is a toggle button, the chosen one is pressed. */
const FilterTabs: React.FC<FilterTabsProps> = ({ label, tabs, value, onChange }) => (
  <div
    role="group"
    aria-label={label}
    className="inline-flex w-fit max-w-full flex-wrap rounded-lg border border-outline-variant bg-surface-container-lowest p-1"
  >
    {tabs.map((tab) => {
      const isSelected = tab.value === value;
      return (
        <button
          key={tab.value}
          type="button"
          aria-pressed={isSelected}
          onClick={() => onChange(tab.value)}
          className={`min-h-11 rounded-md px-3 py-2 text-caption font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
            isSelected ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
          }`}
        >
          {tab.label}
          {tab.count !== undefined && <span className="ml-1.5 tabular-nums">{tab.count}</span>}
        </button>
      );
    })}
  </div>
);

export default FilterTabs;
