import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import MarkdownTabsRenderer from '@/components/common/MarkdownTabsRenderer';
import type { MdxTabGroup } from '@/lib/mdxTabs';

jest.mock('react-markdown', () => {
  return ({ children }: { children: React.ReactNode }) => <div>{children}</div>;
});

jest.mock('@/config/customIcons', () => ({
  customIcons: {
    java: (props: React.SVGProps<SVGSVGElement>) => <svg data-testid="java-icon" {...props} />,
    kotlin: (props: React.SVGProps<SVGSVGElement>) => <svg data-testid="kotlin-icon" {...props} />,
    go: (props: React.SVGProps<SVGSVGElement>) => <svg data-testid="go-icon" {...props} />,
    maven: (props: React.SVGProps<SVGSVGElement>) => <svg data-testid="maven-icon" {...props} />,
    gradle: (props: React.SVGProps<SVGSVGElement>) => <svg data-testid="gradle-icon" {...props} />,
    javascript: (props: React.SVGProps<SVGSVGElement>) => <svg data-testid="javascript-icon" {...props} />,
    typescript: (props: React.SVGProps<SVGSVGElement>) => <svg data-testid="typescript-icon" {...props} />,
  },
}));

const group = (names: string[], groupName?: string): MdxTabGroup => ({
  group: groupName,
  items: names.map(name => ({ value: name, label: name, content: `${name} example` })),
});

describe('MarkdownTabsRenderer', () => {
  it.each(['java', 'kotlin', 'go', 'maven', 'gradle', 'javascript', 'typescript'])(
    'uses consistent dimensions and spacing for the %s tab icon',
    name => {
      render(<MarkdownTabsRenderer group={group([name])} components={{}} />);
      const icon = screen.getByTestId(`${name}-icon`);
      expect(icon).toHaveStyle({ width: '20px', height: '20px', flexShrink: 0 });
      expect(icon).toHaveAttribute('aria-hidden', 'true');
      expect(icon.parentElement).toHaveStyle({ display: 'inline-flex', gap: '8px' });
    },
  );
  it('applies custom classes and lazily mounts only the selected panel', () => {
    render(
      <MarkdownTabsRenderer
        group={{ ...group(['Maven', 'Gradle']), lazy: true, className: 'custom-tabs' }}
        components={{}}
      />,
    );
    expect(screen.getByRole('tablist')).toHaveClass('custom-tabs');
    expect(screen.getByText('Maven example')).toBeInTheDocument();
    expect(screen.getByRole('tabpanel')).toHaveClass('p-3');
    expect(screen.queryByText('Gradle example')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Gradle' }));
    expect(screen.getByText('Gradle example')).toBeInTheDocument();
  });
  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState({}, '', '/');
  });

  it('allows no tab to be selected when the default value is null', () => {
    render(<MarkdownTabsRenderer group={{ ...group(['First', 'Second']), defaultValue: null }} components={{}} />);
    expect(screen.getByRole('tab', { name: 'First' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tab', { name: 'Second' })).toHaveAttribute('aria-selected', 'false');
  });

  it('synchronizes tab values instead of translated labels and uses query selection', () => {
    localStorage.setItem('markdown-tabs:os', 'mac');
    window.history.replaceState({}, '', '/?os=win');
    const first: MdxTabGroup = {
      group: 'os',
      defaultValue: 'mac',
      queryString: true,
      items: [
        { value: 'win', label: 'Windows', content: 'First' },
        { value: 'mac', label: 'macOS', content: 'Second' },
      ],
    };
    const second: MdxTabGroup = {
      group: 'os',
      items: [
        { value: 'win', label: 'Windows TR', content: 'Bir' },
        { value: 'mac', label: 'Mac TR', content: 'Iki' },
      ],
    };
    render(
      <>
        <MarkdownTabsRenderer group={first} components={{}} />
        <MarkdownTabsRenderer group={second} components={{}} />
      </>,
    );
    expect(screen.getByRole('tab', { name: 'Windows' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Windows TR' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: 'macOS' }));
    expect(screen.getByRole('tab', { name: 'Mac TR' })).toHaveAttribute('aria-selected', 'true');
    expect(new URL(window.location.href).searchParams.get('os')).toBe('mac');
  });

  it('allows selecting tabs with repeated labels and distinct values', () => {
    const definition: MdxTabGroup = {
      items: [
        { value: 'first', label: 'Same', content: 'First' },
        { value: 'second', label: 'Same', content: 'Second' },
      ],
    };
    render(<MarkdownTabsRenderer group={definition} components={{}} />);
    fireEvent.click(screen.getAllByRole('tab', { name: 'Same' })[1]);
    expect(screen.getByText('Second')).toBeVisible();
  });

  it('synchronizes matching grouped tabs', () => {
    const definition = group(['Maven', 'Gradle'], 'build');
    const { container } = render(
      <>
        <MarkdownTabsRenderer group={definition} components={{}} />
        <MarkdownTabsRenderer group={definition} components={{}} />
      </>,
    );
    const lists = within(container).getAllByRole('tablist');
    fireEvent.click(within(lists[0]).getByRole('tab', { name: 'Gradle' }));
    expect(within(lists[1]).getByRole('tab', { name: 'Gradle' })).toHaveAttribute('aria-selected', 'true');
    expect(localStorage.getItem('markdown-tabs:build')).toBe('Gradle');
  });

  it('updates the query when selection comes from another grouped tab', () => {
    const definition = group(['Maven', 'Gradle'], 'build');
    window.history.replaceState({ page: 1 }, '', '/?build=Maven&other=keep#section');
    render(
      <>
        <MarkdownTabsRenderer group={{ ...definition, queryString: true }} components={{}} />
        <MarkdownTabsRenderer group={definition} components={{}} />
      </>,
    );
    const lists = screen.getAllByRole('tablist');
    fireEvent.click(within(lists[1]).getByRole('tab', { name: 'Gradle' }));
    expect(within(lists[0]).getByRole('tab', { name: 'Gradle' })).toHaveAttribute('aria-selected', 'true');
    expect(window.location.search).toBe('?build=Gradle&other=keep');
    expect(window.location.hash).toBe('#section');
    expect(window.history.state).toEqual({ page: 1 });
  });

  it('restores the default and synchronizes the group when popstate removes the query', () => {
    const definition = group(['Maven', 'Gradle'], 'build');
    window.history.replaceState({}, '', '/?build=Gradle');
    render(
      <>
        <MarkdownTabsRenderer group={{ ...definition, queryString: true }} components={{}} />
        <MarkdownTabsRenderer group={definition} components={{}} />
      </>,
    );
    window.history.replaceState({}, '', '/?other=keep');
    fireEvent.popState(window);
    for (const list of screen.getAllByRole('tablist')) {
      expect(within(list).getByRole('tab', { name: 'Maven' })).toHaveAttribute('aria-selected', 'true');
    }
    expect(localStorage.getItem('markdown-tabs:build')).toBe('Maven');
    expect(window.location.search).toBe('?other=keep');

    fireEvent.click(within(screen.getAllByRole('tablist')[0]).getByRole('tab', { name: 'Gradle' }));
    window.history.replaceState({}, '', '/?build=invalid');
    fireEvent.popState(window);
    for (const list of screen.getAllByRole('tablist')) {
      expect(within(list).getByRole('tab', { name: 'Maven' })).toHaveAttribute('aria-selected', 'true');
    }
    expect(window.location.search).toBe('?build=invalid');
  });

  it('clears selection on popstate when the default is null', () => {
    window.history.replaceState({}, '', '/?build=Gradle');
    render(
      <MarkdownTabsRenderer
        group={{ ...group(['Maven', 'Gradle'], 'build'), queryString: true, defaultValue: null }}
        components={{}}
      />,
    );
    window.history.replaceState({}, '', '/');
    fireEvent.popState(window);
    expect(screen.getByRole('tab', { name: 'Gradle' })).toHaveAttribute('aria-selected', 'false');
    expect(localStorage.getItem('markdown-tabs:build')).toBeNull();
    expect(window.location.search).toBe('');
  });

  it('isolates groups and keeps the current selection when a matching tab is unavailable', () => {
    render(
      <>
        <MarkdownTabsRenderer group={group(['Maven', 'Gradle'], 'build')} components={{}} />
        <MarkdownTabsRenderer group={group(['Maven', 'Ant'], 'build')} components={{}} />
        <MarkdownTabsRenderer group={group(['Maven', 'Gradle'], 'other')} components={{}} />
        <MarkdownTabsRenderer group={group(['Maven', 'Gradle'])} components={{}} />
      </>,
    );
    const lists = screen.getAllByRole('tablist');
    fireEvent.click(within(lists[1]).getByRole('tab', { name: 'Ant' }));
    fireEvent.click(within(lists[0]).getByRole('tab', { name: 'Gradle' }));
    expect(within(lists[1]).getByRole('tab', { name: 'Ant' })).toHaveAttribute('aria-selected', 'true');
    expect(within(lists[2]).getByRole('tab', { name: 'Maven' })).toHaveAttribute('aria-selected', 'true');
    expect(within(lists[3]).getByRole('tab', { name: 'Maven' })).toHaveAttribute('aria-selected', 'true');
  });

  it('restores valid stored selections, handles storage events, and resets when the group changes', () => {
    localStorage.setItem('markdown-tabs:build', 'Gradle');
    localStorage.setItem('markdown-tabs:other', 'missing');
    const { rerender } = render(<MarkdownTabsRenderer group={group(['Maven', 'Gradle'], 'build')} components={{}} />);
    expect(screen.getByRole('tab', { name: 'Gradle' })).toHaveAttribute('aria-selected', 'true');
    fireEvent(window, new StorageEvent('storage', { key: 'markdown-tabs:build', newValue: 'Maven' }));
    expect(screen.getByRole('tab', { name: 'Maven' })).toHaveAttribute('aria-selected', 'true');
    rerender(<MarkdownTabsRenderer group={group(['Gradle', 'Maven'], 'other')} components={{}} />);
    expect(screen.getByRole('tab', { name: 'Gradle' })).toHaveAttribute('aria-selected', 'true');
  });

  it('continues synchronizing when storage is unavailable', () => {
    const get = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('unavailable');
    });
    const set = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('unavailable');
    });
    const definition = group(['Maven', 'Gradle'], 'build');
    render(
      <>
        <MarkdownTabsRenderer group={definition} components={{}} />
        <MarkdownTabsRenderer group={definition} components={{}} />
      </>,
    );
    const lists = screen.getAllByRole('tablist');
    fireEvent.click(within(lists[0]).getByRole('tab', { name: 'Gradle' }));
    expect(within(lists[1]).getByRole('tab', { name: 'Gradle' })).toHaveAttribute('aria-selected', 'true');
    get.mockRestore();
    set.mockRestore();
  });

  it('renders tab content, icons, and tab-like text inside fenced code', () => {
    const definition: MdxTabGroup = {
      items: [
        { value: 'java', label: 'Java', content: '```java\n@tab NotATab\n```' },
        { value: 'kotlin', label: 'Kotlin', content: 'fun main()' },
      ],
    };
    render(<MarkdownTabsRenderer group={definition} components={{}} />);
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(screen.getByTestId('java-icon')).toBeInTheDocument();
    expect(screen.getByTestId('kotlin-icon')).toBeInTheDocument();
    expect(screen.getByText(/@tab NotATab/)).toBeVisible();
    fireEvent.click(screen.getByRole('tab', { name: 'Kotlin' }));
    expect(screen.getByText('fun main()')).toBeVisible();
  });

  it('renders no tabs for an empty group', () => {
    render(<MarkdownTabsRenderer group={{ items: [] }} components={{}} />);
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  });

  it('defaults to the first tab and supports empty labels', () => {
    const definition: MdxTabGroup = {
      items: [
        { value: 'first', label: '', content: 'First content' },
        { value: 'second', label: 'Second', content: 'Second content' },
      ],
    };
    render(<MarkdownTabsRenderer group={definition} components={{}} />);
    expect(screen.getByRole('tab', { name: '' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('First content')).toBeVisible();
  });
});
