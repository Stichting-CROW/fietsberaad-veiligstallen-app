import React from 'react';
import type { IconType } from 'react-icons';

type IconButtonVariant = 'default' | 'danger';

interface IconButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon: IconType;
  /** Used as tooltip and accessible name. */
  label: string;
  variant?: IconButtonVariant;
}

const variantClasses: Record<IconButtonVariant, string> = {
  default: 'hover:bg-gray-100 hover:text-gray-900',
  danger: 'hover:bg-red-50 hover:text-red-600',
};

export const IconButton: React.FC<IconButtonProps> = ({
  icon: Icon,
  label,
  variant = 'default',
  className = '',
  type = 'button',
  ...rest
}) => (
  <button
    type={type}
    title={label}
    aria-label={label}
    className={`inline-flex h-8 w-8 items-center justify-center rounded-md text-gray-500 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-gray-500 ${variantClasses[variant]} ${className}`}
    {...rest}
  >
    <Icon className="h-4 w-4" aria-hidden />
  </button>
);

export const IconButtonGroup: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex items-center gap-1 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
    {children}
  </div>
);
