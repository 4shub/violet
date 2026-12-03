import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { MessageImages } from './MessageImages';

it('renders clickable thumbnails and an accessible expanded viewer', () => {
  const html = renderToStaticMarkup(
    <MessageImages images={[{ name: 'photo.png', url: 'data:image/png;base64,AQID' }]} />,
  );
  expect(html).toContain('aria-label="Attached images"');
  expect(html).toContain('aria-label="Preview photo.png"');
  expect(html).toContain('aria-haspopup="dialog"');
  expect(html).toContain('aria-label="Image preview: photo.png"');
  expect(html).toContain('aria-label="Close image preview"');
});

it('does not render unsafe or remote image URLs', () => {
  expect(
    renderToStaticMarkup(
      <MessageImages images={[{ name: 'remote', url: 'https://example.com/image.png' }]} />,
    ),
  ).toBe('');
});
