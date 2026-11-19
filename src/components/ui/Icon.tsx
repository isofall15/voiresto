import { createElement } from 'react';
import { cn } from '@/lib/utils/cn';
import { iconData, type IconName } from './icon-data';

const sizeClasses = {
  sm: 'size-4',
  md: 'size-5',
  lg: 'size-6',
  xl: 'size-8',
} as const;

export type IconSize = keyof typeof sizeClasses;

export type IconProps = {
  name: IconName;
  size?: IconSize;
  /** Texte alternatif, déjà traduit. Sans lui, l'icône est décorative et masquée aux lecteurs d'écran. */
  label?: string;
  className?: string;
};

/**
 * Pictogramme SVG interne. Il prend la couleur du texte (currentColor). Les icônes qui indiquent une
 * direction sont inversées dans les langues écrites de droite à gauche.
 */
export function Icon({ name, size = 'md', label, className }: IconProps) {
  const icon = iconData[name];
  const isStroke = icon.style === 'stroke';

  return (
    <svg
      viewBox="0 0 24 24"
      focusable="false"
      fill={isStroke ? 'none' : 'currentColor'}
      stroke={isStroke ? 'currentColor' : undefined}
      strokeWidth={isStroke ? 2 : undefined}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn(
        sizeClasses[size],
        'shrink-0',
        icon.directional && 'rtl:-scale-x-100',
        className,
      )}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      {icon.shapes.map(([tag, attributes], index) =>
        createElement(tag, { key: index, ...attributes }),
      )}
    </svg>
  );
}
