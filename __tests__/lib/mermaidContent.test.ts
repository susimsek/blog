import fs from 'node:fs';
import path from 'node:path';

const postsDir = path.join(process.cwd(), 'content', 'posts');
const diagrams = (content: string) =>
  [...content.matchAll(/^```mermaid\s*\n([\s\S]*?)^```\s*$/gm)].map(match => match[1]);

describe('Mermaid article standards', () => {
  it('keeps localized diagrams paired and accessible', () => {
    const errors: string[] = [];
    for (const filename of fs.readdirSync(path.join(postsDir, 'en')).filter(name => name.endsWith('.md'))) {
      const en = diagrams(fs.readFileSync(path.join(postsDir, 'en', filename), 'utf8'));
      const trPath = path.join(postsDir, 'tr', filename);
      if (!fs.existsSync(trPath)) {
        if (en.length) errors.push(`${filename}: missing Turkish article`);
        continue;
      }
      const tr = diagrams(fs.readFileSync(trPath, 'utf8'));
      if (en.length !== tr.length) errors.push(`${filename}: diagram count differs between locales`);
      for (const [locale, entries] of [
        ['en', en],
        ['tr', tr],
      ] as const) {
        entries.forEach((diagram, index) => {
          if (!/^\s*(?:flowchart|graph|stateDiagram(?:-v2)?)\b/m.test(diagram)) return;
          if (!/^\s*accTitle:\s*\S/m.test(diagram) || !/^\s*accDescr\s*(?::\s*\S|\{)/m.test(diagram)) {
            errors.push(`${locale}/${filename}: diagram ${index + 1} needs an accessible title and description`);
          }
          if (/^\s*(?:style\s|classDef\s|%%\{init\s*:|---\s*$)/m.test(diagram)) {
            errors.push(`${locale}/${filename}: diagram ${index + 1} must use the shared theme`);
          }
        });
      }
    }
    expect(errors).toEqual([]);
  });
});
