/**
 * Átomos de interfaz compartidos (admin + dashboard). Estilos en globals.css bajo `.ui-*`,
 * con valores de :root / [data-theme="dark"] para que funcionen en claro y oscuro.
 */
export { cx } from './cx';
export { Button, type ButtonProps, type ButtonVariant, type ButtonSize } from './button';
export { Chip, ChipGroup, type ChipProps } from './chip';
export { Field, Input, Select } from './field';
export { Card, CardHeader, StatCard, StatGrid, type StatTone } from './card';
export { Badge, StatusPill } from './badge';
export { statusInfo, type StatusTone } from './status';
export { DataTable, type Column } from './data-table';
export { PageHeader, Toolbar } from './page-header';
export { FloatingPanel, PanelSection } from './floating-panel';
export { Modal, Callout } from './modal';
export { Menu, type MenuItem } from './menu';
export { ProgressBar, Disclosure } from './progress';
