import React from 'react';
import type { VSFAQ } from "~/types/faq";
import { Table } from '~/components/common/Table';
import { IconButton, IconButtonGroup } from '~/components/common/IconButton';
import { FiArrowDown, FiArrowUp, FiEdit2, FiTrash2 } from 'react-icons/fi';

const FaqSection = ({
  section, items, handleEditFaq, handleDeleteFaq, handleMoveUp, handleMoveDown
}: {
  section: VSFAQ, items: VSFAQ[], handleEditFaq: (id: string) => void, handleDeleteFaq: (id: string) => void,
  handleMoveUp: (id: string, currentIndex: number) => void, handleMoveDown: (id: string, currentIndex: number) => void
}) => {
  // Don't show empty sections
  if(items.length === 0) {
    return null;
  }

  // Sort items by SortOrder
  const sortedItems = [...items].sort((a, b) => {
    const orderA = a.SortOrder ?? 0;
    const orderB = b.SortOrder ?? 0;
    return orderA - orderB;
  });

  return (
    <div>
      <h2 className="text-xl font-bold my-4">{section.Title}</h2>

      <Table 
        options={{
          hideHeaders: true
        }}
        columns={[
          {
            header: 'Vraag',
            accessor: 'Question',
            className: 'w-full',
          },
          {
            header: '',
            accessor: (faq) => {
              const currentIndex = sortedItems.findIndex(item => item.ID === faq.ID);
              const isFirst = currentIndex === 0;
              const isLast = currentIndex === sortedItems.length - 1;
              return (
                <IconButtonGroup>
                  {isFirst ? (
                    <span className="inline-block h-8 w-8" aria-hidden="true" />
                  ) : (
                    <IconButton icon={FiArrowUp} label="Omhoog" onClick={() => handleMoveUp(faq.ID, currentIndex)} />
                  )}
                  {isLast ? (
                    <span className="inline-block h-8 w-8" aria-hidden="true" />
                  ) : (
                    <IconButton icon={FiArrowDown} label="Omlaag" onClick={() => handleMoveDown(faq.ID, currentIndex)} />
                  )}
                  <IconButton icon={FiEdit2} label="Bewerken" onClick={() => handleEditFaq(faq.ID)} />
                  <IconButton icon={FiTrash2} label="Verwijderen" variant="danger" onClick={() => handleDeleteFaq(faq.ID)} />
                </IconButtonGroup>
              );
            },
            className: 'whitespace-nowrap'
          }
        ]}
        data={sortedItems}
        className="min-w-full bg-white"
      />
    </div>
  );
};

export default FaqSection;