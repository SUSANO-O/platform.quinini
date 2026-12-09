import type { ReactNode } from 'react';
import { cx } from './cx';

export type Column<T> = {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  align?: 'left' | 'right' | 'center';
  width?: string | number;
  /** Se oculta en pantallas estrechas. */
  hideOnMobile?: boolean;
};

/** Tabla de datos compacta con estados de carga y vacío. */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading,
  empty = 'Sin datos.',
  onRowClick,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  empty?: ReactNode;
  onRowClick?: (row: T) => void;
}) {
  return (
    <div className="ui-table-wrap">
      <table className="ui-table">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} style={{ textAlign: c.align ?? 'left', width: c.width }} className={cx(c.hideOnMobile && 'ui-hide-sm')}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr><td colSpan={columns.length} className="ui-table__state">Cargando…</td></tr>
          ) : rows.length === 0 ? (
            <tr><td colSpan={columns.length} className="ui-table__state">{empty}</td></tr>
          ) : (
            rows.map((r) => (
              <tr
                key={rowKey(r)}
                onClick={onRowClick ? () => onRowClick(r) : undefined}
                className={cx(onRowClick && 'is-clickable')}
              >
                {columns.map((c) => (
                  <td key={c.key} style={{ textAlign: c.align ?? 'left' }} className={cx(c.hideOnMobile && 'ui-hide-sm')}>
                    {c.cell(r)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
