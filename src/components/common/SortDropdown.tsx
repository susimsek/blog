import React from 'react';
import Dropdown from 'react-bootstrap/Dropdown';
import DropdownButton from 'react-bootstrap/DropdownButton';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { useTranslation } from 'react-i18next';

interface SortDropdownProps {
  sortOrder: 'asc' | 'desc';
  onChange: (order: 'asc' | 'desc') => void;
}

export function SortDropdown({ sortOrder, onChange }: Readonly<SortDropdownProps>) {
  const { t } = useTranslation('common');

  return (
    <DropdownButton
      id="sort-dropdown"
      variant="green"
      align="start"
      flip={false}
      title={
        <span
          className="d-inline-flex align-items-center align-middle"
          style={{ width: 'auto', maxWidth: 'calc(100% - 1em)' }}
        >
          <FontAwesomeIcon icon="sort" className="me-2 flex-shrink-0" />
          <span style={{ minWidth: 0, whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
            {sortOrder === 'asc' ? t('common.sort.oldest') : t('common.sort.newest')}
          </span>
        </span>
      }
      onSelect={e => e && onChange(e as 'asc' | 'desc')}
    >
      <Dropdown.Item eventKey="desc">
        {t('common.sort.newest')}
        {sortOrder === 'desc' && <FontAwesomeIcon icon="circle-check" className="ms-2 circle-check" />}
      </Dropdown.Item>
      <Dropdown.Item eventKey="asc">
        {t('common.sort.oldest')}
        {sortOrder === 'asc' && <FontAwesomeIcon icon="circle-check" className="ms-2 circle-check" />}
      </Dropdown.Item>
    </DropdownButton>
  );
}
