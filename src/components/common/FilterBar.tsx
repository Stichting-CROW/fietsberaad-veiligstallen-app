import React, { useState } from 'react';
import { FiChevronDown, FiChevronUp, FiX } from 'react-icons/fi';
import { Button } from '~/components/common/Button';

export const filterControlClassName =
  'h-10 w-full rounded-md border border-gray-300 bg-white px-3 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500';

interface FilterFieldProps {
  label: string;
  htmlFor: string;
  children: React.ReactNode;
  className?: string;
}

export const FilterField: React.FC<FilterFieldProps> = ({ label, htmlFor, children, className = 'w-56' }) => (
  <div className={`flex flex-col ${className}`}>
    <label htmlFor={htmlFor} className="text-sm font-medium text-gray-700">{label}</label>
    <div className="mt-1">{children}</div>
  </div>
);

interface FilterBarProps {
  children: React.ReactNode;
  /** Less used filters, shown in a collapsible panel. */
  advanced?: React.ReactNode;
  /** Number of advanced filters that differ from their default; opens the panel initially. */
  activeAdvancedCount?: number;
  onReset?: () => void;
  /** Disables the reset button when nothing is filtered. */
  canReset?: boolean;
}

export const FilterBar: React.FC<FilterBarProps> = ({
  children,
  advanced,
  activeAdvancedCount = 0,
  onReset,
  canReset = true,
}) => {
  const [showAdvanced, setShowAdvanced] = useState(activeAdvancedCount > 0);

  return (
    <div className="mb-4 rounded-lg border border-gray-200 bg-gray-50 p-4">
      <div className="flex flex-wrap items-end gap-4">
        {children}
        <div className="ml-auto flex items-center gap-2">
          {advanced && (
            <Button
              variant="secondary"
              icon={showAdvanced ? FiChevronUp : FiChevronDown}
              onClick={() => setShowAdvanced(!showAdvanced)}
              aria-expanded={showAdvanced}
            >
              Meer filters{activeAdvancedCount > 0 ? ` (${activeAdvancedCount})` : ''}
            </Button>
          )}
          {onReset && (
            <Button variant="secondary" icon={FiX} onClick={onReset} disabled={!canReset}>
              Filters wissen
            </Button>
          )}
        </div>
      </div>
      {advanced && showAdvanced && (
        <div className="mt-4 flex flex-wrap items-end gap-4 border-t border-gray-200 pt-4">
          {advanced}
        </div>
      )}
    </div>
  );
};
