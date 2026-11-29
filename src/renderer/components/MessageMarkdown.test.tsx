import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { MessageMarkdown } from './MessageMarkdown';

it('renders GitHub Flavored Markdown while keeping message contents inert', () => {
  const text = [
    '## Review',
    '**Ready**\n\n- [x] Test the build',
    '| System | Result |\n| --- | --- |\n| macOS | Passed |',
    '```js\nconst ready = true;\n```',
    '[Read the docs](https://example.com/docs) [Run script](javascript:alert%281%29)',
    '![Remote preview](https://example.com/preview.png)',
    '<iframe src="https://example.com"></iframe>',
  ].join('\n\n');

  const html = renderToStaticMarkup(<MessageMarkdown text={text} />);
  expect(html).toContain('<h2>Review</h2>');
  expect(html).toContain('<strong>Ready</strong>');
  expect(html).toContain('type="checkbox"');
  expect(html).toContain('<td>Passed</td>');
  expect(html).toContain('<pre><code class="language-js">');
  expect(html).toMatch(/href="https:\/\/example\.com\/docs"[^>]+target="_blank"/);
  expect(html).toContain('<span>Run script</span>');
  expect(html).toContain('href="https://example.com/preview.png"');
  expect(html).not.toMatch(/javascript:|<iframe|<img/);
});
