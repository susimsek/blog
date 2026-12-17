import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import MermaidDiagram from '@/components/common/MermaidDiagram';

const mockRender = jest.fn();
const mockInitialize = jest.fn();
jest.mock('mermaid', () => ({
  __esModule: true,
  default: {
    initialize: (...args: unknown[]) => mockInitialize(...args),
    render: (...args: unknown[]) => mockRender(...args),
  },
}));
jest.mock('@/config/store', () => ({
  useAppSelector: (selector: (state: unknown) => unknown) => selector({ theme: { theme: 'dark' } }),
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe('MermaidDiagram', () => {
  beforeEach(() => jest.clearAllMocks());

  it('renders with strict security and the active theme', async () => {
    mockRender.mockResolvedValue({ svg: '<svg><text>Diagram</text></svg>' });
    const { container } = render(<MermaidDiagram source="graph LR; A-->B" />);
    await waitFor(() => expect(container.querySelector('svg')).toBeInTheDocument());
    expect(mockInitialize).toHaveBeenCalledWith(expect.objectContaining({ securityLevel: 'strict', theme: 'dark' }));
  });

  it('shows source when rendering fails', async () => {
    mockRender.mockRejectedValue(new Error('invalid'));
    render(<MermaidDiagram source="invalid" />);
    expect(await screen.findByText('invalid')).toBeInTheDocument();
  });

  it('opens the viewer, zooms, and copies the Mermaid source', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    mockRender.mockResolvedValue({ svg: '<svg><text>Diagram</text></svg>' });
    render(<MermaidDiagram source="graph LR; A-->B" />);
    fireEvent.click(await screen.findByRole('button', { name: 'common.mermaid.copy' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('graph LR; A-->B'));
    expect(await screen.findByRole('button', { name: 'common.codeBlock.copied' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'common.mermaid.expand' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    const diagram = screen.getByRole('region', { name: 'common.mermaid.title' });
    expect(diagram.firstElementChild).toHaveStyle({ width: 'max(100%, 720px)' });
    fireEvent.click(screen.getByRole('button', { name: 'common.mermaid.zoomIn' }));
    expect(diagram.firstElementChild).toHaveStyle({ width: 'max(125%, 900px)' });
    const scrollBy = jest.fn();
    const scrollTo = jest.fn();
    Object.assign(diagram, { scrollBy, scrollTo });
    fireEvent.click(screen.getByRole('button', { name: 'common.mermaid.panLeft' }));
    fireEvent.click(screen.getByRole('button', { name: 'common.mermaid.panRight' }));
    fireEvent.click(screen.getByRole('button', { name: 'common.mermaid.panUp' }));
    fireEvent.click(screen.getByRole('button', { name: 'common.mermaid.panDown' }));
    expect(scrollBy).toHaveBeenCalledTimes(4);
    fireEvent.click(screen.getByRole('button', { name: 'common.mermaid.zoomOut' }));
    expect(diagram.firstElementChild).toHaveStyle({ width: 'max(100%, 720px)' });
    fireEvent.click(screen.getByRole('button', { name: 'common.mermaid.reset' }));
    expect(scrollTo).toHaveBeenCalledWith({ left: 0, top: 0 });
    fireEvent.click(screen.getByRole('button', { name: 'common.mermaid.close' }));
  });

  it('reports clipboard failures', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: jest.fn().mockRejectedValue(new Error('denied')) },
    });
    mockRender.mockResolvedValue({ svg: '<svg><text>Diagram</text></svg>' });
    render(<MermaidDiagram source="graph LR; A-->B" />);
    fireEvent.click(await screen.findByRole('button', { name: 'common.mermaid.copy' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('common.mermaid.copyFailed'));
  });
});
