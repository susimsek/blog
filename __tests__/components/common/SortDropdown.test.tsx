import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { SortDropdown } from '@/components/common/SortDropdown';

jest.mock('@fortawesome/react-fontawesome', () => ({
  FontAwesomeIcon: () => <span data-testid="fa-icon" />,
}));

jest.mock('react-bootstrap', () => {
  const React = require('react');

  const DropdownContext = React.createContext({} as { onSelect?: (eventKey: string) => void });

  const DropdownButton = ({
    children,
    onSelect,
  }: {
    children: React.ReactNode;
    onSelect?: (eventKey: string | null) => void;
  }) => (
    <div data-testid="dropdown-button">
      <DropdownContext.Provider value={{ onSelect: onSelect as (eventKey: string) => void }}>
        {children}
      </DropdownContext.Provider>
    </div>
  );

  const DropdownItem = ({ children, eventKey }: { children: React.ReactNode; eventKey: string }) => {
    const ctx = React.useContext(DropdownContext);
    return (
      <button type="button" onClick={() => ctx.onSelect?.(eventKey)}>
        {children}
      </button>
    );
  };

  const DropdownDivider = () => <hr />;

  return {
    DropdownButton,
    Dropdown: {
      Item: DropdownItem,
      Divider: DropdownDivider,
    },
  };
});

jest.mock('react-i18next', () => ({
  useTranslation: jest.fn().mockReturnValue({
    t: (key: string) => key,
  }),
}));

const click = async (element: HTMLElement) => {
  await act(async () => {
    fireEvent.click(element);
  });
};

describe('SortDropdown', () => {
  const onChangeMock = jest.fn();

  const renderComponent = (sortOrder: 'asc' | 'desc') => {
    render(<SortDropdown sortOrder={sortOrder} onChange={onChangeMock} />);
  };

  test('renders correctly with "asc" order', () => {
    renderComponent('asc');

    expect(screen.getByText('common.sort.oldest')).toBeInTheDocument();
  });

  test('renders correctly with "desc" order', () => {
    renderComponent('desc');

    expect(screen.getByText('common.sort.newest')).toBeInTheDocument();
  });

  test('keeps the full sort label accessible while reserving room for the indicator', () => {
    renderComponent('desc');
    const button = screen.getByRole('button', { name: 'common.sort.newest' });
    const label = button.querySelector('span span:last-child');
    expect(label).toHaveTextContent('common.sort.newest');
    expect(label).toHaveStyle({ whiteSpace: 'normal', overflowWrap: 'anywhere', minWidth: '0' });
    expect(label?.parentElement).toHaveStyle({ width: 'auto', maxWidth: 'calc(100% - 1em)' });
  });

  test('calls onChange with "desc" when selected', async () => {
    renderComponent('asc');

    await click(screen.getByText('common.sort.oldest'));
    await click(screen.getByText('common.sort.newest'));

    expect(onChangeMock).toHaveBeenCalledWith('desc');
  });

  test('calls onChange with "asc" when selected', async () => {
    renderComponent('desc');

    await click(screen.getByText('common.sort.newest'));
    await click(screen.getByText('common.sort.oldest'));

    expect(onChangeMock).toHaveBeenCalledWith('asc');
  });
});
