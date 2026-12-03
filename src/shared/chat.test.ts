import { expect, it } from 'vitest';
import { contentImages, inputImages, isPreviewImageUrl } from './chat';

const url = 'data:image/png;base64,AQID';

it('creates embedded previews for image attachments, not text files', () => {
  expect(
    inputImages({
      text: '',
      attachments: [
        { name: 'photo.PNG', bytes: new Uint8Array([1, 2, 3]).buffer },
        { name: 'notes.txt', bytes: new ArrayBuffer(0) },
      ],
    }),
  ).toEqual([{ name: 'photo.PNG', url }]);
  expect(inputImages({ text: 'hello', attachments: [] })).toBeUndefined();
});

it('restores named images from history including Letta-backed embedded sources', () => {
  expect(
    contentImages([
      { type: 'text', text: 'Question\nAttachment: photo.png\n' },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AQID' } },
      {
        type: 'image',
        source: { type: 'letta', media_type: 'image/jpeg', data: 'AQID', file_id: 'file-1' },
      },
      { type: 'image', source: { type: 'url', url } },
    ]),
  ).toEqual([
    { name: 'photo.png', url },
    { name: 'Image 2', url: 'data:image/jpeg;base64,AQID' },
    { name: 'Image 3', url },
  ]);
});

it('does not load remote, filesystem, SVG, or malformed sources', () => {
  for (const url of [
    'https://example.com/image.png',
    'file:///secret.png',
    'data:image/svg+xml;base64,AQID',
    'javascript:alert(1)',
    'data:image/png;base64,%%%',
  ]) {
    expect(isPreviewImageUrl(url)).toBe(false);
    expect(contentImages([{ type: 'image', source: { type: 'url', url } }])).toBeUndefined();
  }
  expect(contentImages('text')).toBeUndefined();
  expect(contentImages([null, {}, { type: 'image', source: {} }])).toBeUndefined();
});
