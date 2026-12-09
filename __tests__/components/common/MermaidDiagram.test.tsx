import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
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
});
