import React from 'react';
import type { IconType } from 'react-icons';

export type ButtonVariant = 'primary' | 'secondary' | 'danger';
export type ButtonSize = 'sm' | 'md';

const baseClasses =
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md font-medium transition-colors ' +
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 ' +
  'disabled:cursor-not-allowed disabled:opacity-50';

const variantClasses: Record<ButtonVariant, string> = {
  primary: 'bg-blue-600 text-white hover:bg-blue-700 disabled:hover:bg-blue-600',
  secondary: 'border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:hover:bg-white',
  danger: 'bg-red-600 text-white hover:bg-red-700 disabled:hover:bg-red-600',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-sm',
  md: 'h-10 px-4 text-sm',
};

/** For links and other elements that should look like a button. */
export const buttonClassName = (variant: ButtonVariant = 'primary', size: ButtonSize = 'md', className = '') =>
  `${baseClasses} ${variantClasses[variant]} ${sizeClasses[size]} ${className}`.trim();

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: IconType;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  icon: Icon,
  className = '',
  type = 'button',
  children,
  ...rest
}) => (
  <button type={type} className={buttonClassName(variant, size, className)} {...rest}>
    {Icon && <Icon className="h-4 w-4" aria-hidden />}
    {children}
  </button>
);
