import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import CodeBlock, { extractHighlightComments } from '@/components/common/CodeBlock';

Object.assign(navigator, {
  clipboard: {
    writeText: jest.fn(),
  },
});

// Mock i18n translation function
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key, // Just return the key as translation
  }),
}));

const mockTranslation = (key: string) => {
  return key;
};

const parseColor = (color: string): [number, number, number] => {
  const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/i.exec(color);
  if (rgb) {
    return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])].map(channel => channel / 255) as [number, number, number];
  }

  const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(color)?.[1];
  if (!hex) throw new Error(`Unsupported test color: ${color}`);
  const fullHex = hex.length === 3 ? [...hex].map(channel => `${channel}${channel}`).join('') : hex;
  return [0, 2, 4].map(index => parseInt(fullHex.slice(index, index + 2), 16) / 255) as [number, number, number];
};

const relativeLuminance = (color: string) =>
  parseColor(color)
    .map(channel => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
    .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);

const contrastRatio = (foreground: string, background: string) => {
  const values = [relativeLuminance(foreground), relativeLuminance(background)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
};

jest.mock('react-bootstrap/Tooltip', () => {
  return ({ children }: { children: React.ReactNode }) => <div>{children}</div>;
});

jest.mock('@/config/store', () => ({
  useAppDispatch: jest.fn(),
  useAppSelector: jest.fn(),
}));

// Mock `FontAwesomeIcon` component
jest.mock('@fortawesome/react-fontawesome', () => ({
  FontAwesomeIcon: ({ icon }: { icon: string }) => <i data-testid={`font-awesome-icon-${icon}`} />,
}));

describe('CodeBlock Component', () => {
  it('handles Docusaurus highlight comments without copying marker lines', () => {
    const result = extractHighlightComments(
      'one\n// highlight-next-line\ntwo\n// highlight-start\nthree\nfour\n// highlight-end\nfive',
    );
    expect(result.code).toBe('one\ntwo\nthree\nfour\nfive');
    expect([...result.lines]).toEqual([2, 3, 4]);
  });
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('highlights selected lines without changing copied code', async () => {
    const { container } = render(
      <CodeBlock theme="light" t={mockTranslation} className="language-java" data-highlight="2">
        {'first\nsecond\nthird'}
      </CodeBlock>,
    );
    expect(container.querySelector('.code-highlighted-line')).toHaveTextContent('second');
    fireEvent.click(screen.getByRole('button', { name: 'common.codeBlock.copy' }));
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith('first\nsecond\nthird'));
  });

  it('ignores unsafe line numbers', () => {
    const { container } = render(
      <CodeBlock theme="light" t={mockTranslation} className="language-java" data-highlight="9007199254740992">
        {'first\nsecond'}
      </CodeBlock>,
    );
    expect(container.querySelector('.code-highlighted-line')).toBeNull();
  });

  it('renders syntax highlighted code when language is provided', () => {
    render(
      <CodeBlock
        theme="dark"
        t={mockTranslation}
        className="language-javascript"
      >{`console.log('Hello, World!');`}</CodeBlock>,
    );

    const codeElement = screen.getByRole('code');
    expect(codeElement).toBeInTheDocument();

    expect(codeElement.textContent).toContain("console.log('Hello, World!');");
  });

  it('renders plain code when language is not provided', () => {
    render(<CodeBlock theme="light" t={mockTranslation}>{`console.log('Hello, World!');`}</CodeBlock>);

    const plainCode = screen.getByText(/console\.log\('Hello, World!'\)/);
    expect(plainCode).toBeInTheDocument();
  });

  it('renders JavaScript code block correctly with dark theme', () => {
    render(
      <CodeBlock
        theme="dark"
        t={mockTranslation}
        className="language-javascript"
      >{`console.log('Hello, World!');`}</CodeBlock>,
    );

    const codeBlock = document.querySelector('.language-javascript');
    expect(codeBlock).toBeInTheDocument();
    expect(codeBlock).toHaveTextContent(`console.log('Hello, World!');`);
  });

  it('renders highlighted block markup for light mode', () => {
    render(
      <CodeBlock
        theme="light"
        t={mockTranslation}
        className="language-javascript"
      >{`console.log('Hello, World!');`}</CodeBlock>,
    );

    const codeBlock = document.querySelector('.language-javascript');
    expect(codeBlock).toBeInTheDocument();
    expect(codeBlock).toHaveTextContent(`console.log('Hello, World!');`);
  });

  it('renders code as plain text when className is not defined', () => {
    render(<CodeBlock theme="dark" t={mockTranslation}>{`console.log('No Language Provided');`}</CodeBlock>);

    const plainCode = screen.getByText(/console\.log\('No Language Provided'\)/);
    expect(plainCode).toBeInTheDocument();
    expect(plainCode.tagName).toBe('CODE');
  });

  it('copies text to clipboard when copy button is clicked', async () => {
    render(
      <CodeBlock
        theme="light"
        t={mockTranslation}
        className="language-javascript"
      >{`console.log('Copy Test');`}</CodeBlock>,
    );

    const copyIcon = screen.getByTestId('font-awesome-icon-copy');
    expect(copyIcon).toBeInTheDocument();

    const copyButton = screen.getByRole('button', { name: 'common.codeBlock.copy' });
    fireEvent.click(copyButton);

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith("console.log('Copy Test');");

    await waitFor(() => {
      expect(screen.getByTestId('font-awesome-icon-check')).toBeInTheDocument();
    });
  });

  it('keeps the copy state unchanged when the clipboard promise rejects', async () => {
    const writeTextMock = navigator.clipboard.writeText as jest.Mock;
    const clipboardError = new Error('Clipboard access denied');
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    writeTextMock.mockRejectedValueOnce(clipboardError);

    render(
      <CodeBlock theme="light" t={mockTranslation} className="language-text">
        {'copy me'}
      </CodeBlock>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'common.codeBlock.copy' }));

    await waitFor(() => {
      expect(consoleError).toHaveBeenCalledWith('Unable to copy code snippet', clipboardError);
    });
    expect(screen.queryByTestId('font-awesome-icon-check')).not.toBeInTheDocument();
    consoleError.mockRestore();
  });

  it('shows language badge and toggles line numbers for multiline code', () => {
    render(
      <CodeBlock
        theme="light"
        t={mockTranslation}
        className="language-javascript"
      >{`const a = 1;\nconst b = 2;`}</CodeBlock>,
    );

    expect(screen.getByText('JAVASCRIPT')).toBeInTheDocument();

    const toggleButton = screen.getByRole('button', { name: 'common.codeBlock.showLineNumbers' });
    expect(screen.getByTestId('font-awesome-icon-eye')).toBeInTheDocument();

    fireEvent.click(toggleButton);

    expect(screen.getByRole('button', { name: 'common.codeBlock.hideLineNumbers' })).toBeInTheDocument();
    expect(screen.getByTestId('font-awesome-icon-eye-slash')).toBeInTheDocument();
  });

  it('shows code file badge when fenced code meta contains filename', () => {
    render(
      <CodeBlock
        theme="light"
        t={mockTranslation}
        className="language-yaml"
        node={{ data: { meta: 'filename=\"application.yml\"' } }}
      >
        {'app:\n  name: demo'}
      </CodeBlock>,
    );

    expect(screen.getByText('YAML')).toBeInTheDocument();
    expect(screen.getByText('application.yml')).toBeInTheDocument();
  });

  it('does not show code file badge for terminal command blocks', () => {
    render(
      <CodeBlock
        theme="light"
        t={mockTranslation}
        className="language-bash"
        node={{ data: { meta: 'filename=\"deploy.sh\"' } }}
      >
        {'pnpm build && pnpm test'}
      </CodeBlock>,
    );

    expect(screen.getByText('BASH')).toBeInTheDocument();
    expect(screen.queryByText('deploy.sh')).not.toBeInTheDocument();
  });

  it('renders inline code correctly when inline prop is true', () => {
    render(
      <CodeBlock inline theme="light" t={mockTranslation} className="language-javascript">
        {`inline code example`}
      </CodeBlock>,
    );

    const inlineCode = screen.getByText('inline code example');
    expect(inlineCode).toBeInTheDocument();
    expect(inlineCode.tagName).toBe('CODE');
    expect(inlineCode).toHaveClass('language-javascript');
  });

  it('supports oceanic and forest themes for highlighted blocks', () => {
    const { rerender } = render(
      <CodeBlock theme="oceanic" t={mockTranslation} className="language-javascript">
        {`const theme = 'oceanic';`}
      </CodeBlock>,
    );

    expect(screen.getByRole('code')).toHaveTextContent("const theme = 'oceanic';");

    rerender(
      <CodeBlock theme="forest" t={mockTranslation} className="language-javascript">
        {`const theme = 'forest';`}
      </CodeBlock>,
    );
    expect(screen.getByRole('code')).toHaveTextContent("const theme = 'forest';");
  });

  it('waits until a code block approaches the viewport before loading syntax assets', async () => {
    const previousDescriptor = Object.getOwnPropertyDescriptor(process.env, 'NODE_ENV');
    const previousObserverDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'IntersectionObserver');
    let intersectionCallback: IntersectionObserverCallback | undefined;
    const disconnect = jest.fn();
    const observe = jest.fn();

    Object.defineProperty(process.env, 'NODE_ENV', { value: 'production', configurable: true });
    Object.defineProperty(globalThis, 'IntersectionObserver', {
      configurable: true,
      value: jest.fn((callback: IntersectionObserverCallback) => {
        intersectionCallback = callback;
        return { disconnect, observe };
      }),
    });

    try {
      const { container } = render(
        <CodeBlock theme="light" t={mockTranslation} className="language-go">
          {'package main\nfunc main() {}'}
        </CodeBlock>,
      );

      expect(observe).toHaveBeenCalledWith(container.querySelector('.code-block-container'));
      expect(container.querySelector('pre.language-go')).toBeInTheDocument();

      act(() => {
        intersectionCallback?.([{ isIntersecting: false } as IntersectionObserverEntry], {} as IntersectionObserver);
      });
      expect(container.querySelector('pre.language-go')).toBeInTheDocument();

      act(() => {
        intersectionCallback?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
      });

      await waitFor(() => expect(container.querySelector('pre.language-go')).not.toBeInTheDocument());
      expect(disconnect).toHaveBeenCalled();
    } finally {
      if (previousDescriptor) {
        Object.defineProperty(process.env, 'NODE_ENV', previousDescriptor);
      } else {
        Object.defineProperty(process.env, 'NODE_ENV', { value: 'test', configurable: true });
      }

      if (previousObserverDescriptor) {
        Object.defineProperty(globalThis, 'IntersectionObserver', previousObserverDescriptor);
      } else {
        Reflect.deleteProperty(globalThis, 'IntersectionObserver');
      }
    }
  });

  it('normalizes complex children before copy and skips empty copy payloads', async () => {
    render(
      <CodeBlock theme="light" t={mockTranslation} className="language-javascript">
        {['line ', 1, '\n', <span key="x">ignored</span>]}
      </CodeBlock>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'common.codeBlock.copy' }));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('line 1');
    await waitFor(() => {
      expect(screen.getByTestId('font-awesome-icon-check')).toBeInTheDocument();
    });

    render(
      <CodeBlock theme="light" t={mockTranslation} className="language-javascript">
        {<span>ignored</span>}
      </CodeBlock>,
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'common.codeBlock.copy' }).at(-1) as HTMLElement);
    expect((navigator.clipboard.writeText as jest.Mock).mock.calls.filter(call => call[0] === '')).toHaveLength(0);
  });

  it('loads syntax assets outside test environment and applies all theme branches', async () => {
    const previousDescriptor = Object.getOwnPropertyDescriptor(process.env, 'NODE_ENV');
    Object.defineProperty(process.env, 'NODE_ENV', {
      value: 'production',
      configurable: true,
    });

    try {
      const { rerender } = render(
        <CodeBlock theme="dark" t={mockTranslation} className="language-sh">
          {'echo "hello"'}
        </CodeBlock>,
      );

      await waitFor(() => {
        expect(document.querySelector('pre.language-sh')).not.toBeInTheDocument();
      });

      rerender(
        <CodeBlock theme="oceanic" t={mockTranslation} className="language-sh">
          {'echo "hello"'}
        </CodeBlock>,
      );
      rerender(
        <CodeBlock theme="forest" t={mockTranslation} className="language-sh">
          {'echo "hello"'}
        </CodeBlock>,
      );
      rerender(
        <CodeBlock theme="light" t={mockTranslation} className="language-sh">
          {'echo "hello"'}
        </CodeBlock>,
      );

      expect(screen.getByText('SH')).toBeInTheDocument();

      const languageSamples = [
        {
          language: 'solidity',
          code: 'pragma solidity ^0.8.24;\ncontract Escrow {}',
          token: 'contract',
          filename: 'CreditVault.sol',
        },
        { language: 'hcl', code: 'resource "aws_instance" "web" {}', token: 'resource' },
        { language: 'proto', code: 'syntax = "proto3";\nmessage User {}', token: 'message' },
        { language: 'sol', code: 'pragma solidity ^0.8.24;\ncontract Escrow {}', token: 'contract' },
        { language: 'sql', code: 'SELECT id FROM users;', token: 'SELECT' },
        { language: 'toml', code: 'enabled = true', token: 'true' },
        { language: 'typescript', code: 'const count: number = 3;', token: 'number', filename: 'posts.ts' },
        {
          language: 'tsx',
          code: 'function Page() { return <h1>Hello</h1>; }',
          token: 'function',
          filename: 'page.tsx',
        },
      ];

      for (const sample of languageSamples) {
        const rendererLanguage =
          sample.language === 'proto' ? 'protobuf' : sample.language === 'sol' ? 'solidity' : sample.language;
        rerender(
          <CodeBlock
            theme="light"
            t={mockTranslation}
            className={`language-${sample.language}`}
            node={sample.filename ? { data: { meta: `filename="${sample.filename}"` } } : undefined}
          >
            {sample.code}
          </CodeBlock>,
        );

        await waitFor(() => {
          const highlightedTokens = Array.from(document.querySelectorAll(`.language-${rendererLanguage} span.token`));
          expect(highlightedTokens.map(token => token.textContent?.trim())).toContain(sample.token);
          expect(new Set(highlightedTokens.map(token => (token as HTMLElement).style.color)).size).toBeGreaterThan(1);
        });

        if (sample.filename) {
          expect(screen.getByText(sample.language.toUpperCase())).toBeInTheDocument();
          expect(screen.getByText(sample.filename)).toBeInTheDocument();
        }
      }

      for (const theme of ['light', 'dark', 'oceanic', 'forest'] as const) {
        rerender(
          <CodeBlock theme={theme} t={mockTranslation} className="language-solidity">
            {'// SPDX-License-Identifier: MIT\npragma solidity ^0.8.24;\ncontract Escrow { uint256 value; }'}
          </CodeBlock>,
        );

        await waitFor(() => {
          const code = document.querySelector('code.language-solidity') as HTMLElement;
          const highlighter = code.parentElement as HTMLElement;
          const background = highlighter.style.backgroundColor || highlighter.style.background;
          const colors = Array.from(code.querySelectorAll('span.token'))
            .map(token => (token as HTMLElement).style.color)
            .filter(Boolean);

          expect(code.textContent).toContain('contract Escrow');
          expect(new Set(colors).size).toBeGreaterThan(1);
          expect(contrastRatio(code.style.color, background)).toBeGreaterThanOrEqual(4.5);
          colors.forEach(color => expect(contrastRatio(color, background)).toBeGreaterThanOrEqual(4.5));
        });
      }

      rerender(
        <CodeBlock theme="light" t={mockTranslation} className="language-gotemplate">
          {'{{- range .Values.items }}{{ . }}{{- end }}'}
        </CodeBlock>,
      );
      expect(screen.getByText('GOTEMPLATE')).toBeInTheDocument();
      await waitFor(() => {
        const templateCode = document.querySelector('code.language-gotemplate') as HTMLElement;
        expect(templateCode).toHaveTextContent('{{- range .Values.items }}{{ . }}{{- end }}');
        expect(templateCode.querySelectorAll('span.token')).toHaveLength(0);
        expect(templateCode.style.color).toBe('rgb(55, 65, 81)');
      });
    } finally {
      if (previousDescriptor) {
        Object.defineProperty(process.env, 'NODE_ENV', previousDescriptor);
      } else {
        Object.defineProperty(process.env, 'NODE_ENV', {
          value: 'test',
          configurable: true,
        });
      }
    }
  });

  it('resolves language aliases that should map to plain text', () => {
    render(
      <CodeBlock theme="light" t={mockTranslation} className="language-text">
        {'just text'}
      </CodeBlock>,
    );

    expect(screen.getByText('TEXT')).toBeInTheDocument();
    expect(screen.getByRole('code')).toHaveTextContent('just text');
  });
});
