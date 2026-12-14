import React from 'react';
import { LuArrowDown, LuArrowUp, LuArrowUpDown } from 'react-icons/lu';

export interface Column<T> {
  header: string;
  accessor: keyof T | ((item: T) => React.ReactNode);
  className?: string;
  /** Custom header content; when set, used instead of header. header still used for sortColumn matching. */
  headerContent?: React.ReactNode;
}

interface TableProps<T> {
  columns: Column<T>[];
  data: T[];
  /** Applied to the bordered container around the table. */
  className?: string;
  onRowClick?: (item: T) => void;
  getRowClassName?: (item: T) => string;
  options?: {
    hideHeaders?: boolean;
  };
  sortableColumns?: string[];
  sortColumn?: string;
  sortDirection?: 'asc' | 'desc';
  onSort?: (header: string) => void;
  emptyMessage?: React.ReactNode;
}

const EmptyValue = () => <span className="text-gray-400">—</span>;

const renderValue = (value: unknown) => {
  if (value === null || value === undefined || value === '') {
    return <EmptyValue />;
  }
  return String(value);
};

export function Table<T>({
  columns,
  data,
  className = '',
  onRowClick,
  getRowClassName,
  options = {},
  sortableColumns = [],
  sortColumn,
  sortDirection,
  onSort,
  emptyMessage = 'Geen resultaten',
}: TableProps<T>) {
  return (
    <div className={`overflow-x-auto rounded-lg border border-gray-200 bg-white ${className}`}>
      <table className="min-w-full text-sm text-gray-800">
        {!options.hideHeaders && <thead className="bg-gray-50">
          <tr className="border-b border-gray-200">
            {columns.map((column, index) => {
              const isSortable = sortableColumns.includes(column.header) && !!onSort;
              const isSorted = sortColumn === column.header;
              const SortIcon = !isSorted ? LuArrowUpDown : sortDirection === 'desc' ? LuArrowDown : LuArrowUp;
              return (
                <th
                  key={index}
                  scope="col"
                  aria-sort={isSorted ? (sortDirection === 'desc' ? 'descending' : 'ascending') : undefined}
                  className={`px-4 py-3 text-left font-semibold text-gray-600 ${column.className || ''} ${isSortable ? 'cursor-pointer select-none hover:text-gray-900' : ''}`}
                  onClick={isSortable ? () => onSort(column.header) : undefined}
                >
                  {column.headerContent ?? (
                    <span className="inline-flex items-center gap-1">
                      {column.header}
                      {isSortable && (
                        <SortIcon className={`h-3.5 w-3.5 ${isSorted ? 'text-gray-900' : 'text-gray-300'}`} aria-hidden />
                      )}
                    </span>
                  )}
                </th>
              );
            })}
          </tr>
        </thead>}
        <tbody className="divide-y divide-gray-100">
          {data.length === 0 && (
            <tr>
              <td colSpan={columns.length} className="px-4 py-8 text-center text-gray-500">
                {emptyMessage}
              </td>
            </tr>
          )}
          {data.map((item, rowIndex) => (
            <tr
              key={rowIndex}
              onClick={() => onRowClick?.(item)}
              className={`hover:bg-gray-50 ${onRowClick ? 'cursor-pointer' : ''} ${getRowClassName ? getRowClassName(item) : ''}`}
            >
              {columns.map((column, colIndex) => (
                <td
                  key={colIndex}
                  className={`px-4 py-2.5 align-middle ${column.className || ''}`}
                >
                  {typeof column.accessor === 'function'
                    ? column.accessor(item)
                    : renderValue(item[column.accessor])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
