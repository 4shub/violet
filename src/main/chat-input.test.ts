import { describe, expect, it } from 'vitest';
import { readChatInput, toLettaMessage } from './chat-input';

function textBytes(value: string) {
  return new TextEncoder().encode(value).buffer;
}

describe('chat attachments', () => {
  it('keeps text and images in the same Letta turn', () => {
    const input = readChatInput({
      text: 'Describe these.',
      model: 'ollama/fixture',
      attachments: [
        { name: 'notes.txt', bytes: textBytes('Attachment content') },
        { name: 'example.png', bytes: textBytes('image bytes') },
      ],
    });

    expect(toLettaMessage(input)).toEqual([
      { type: 'text', text: 'Describe these.' },
      { type: 'text', text: '\nAttachment: notes.txt\nAttachment content\n' },
      { type: 'text', text: '\nAttachment: example.png\n' },
      {
        type: 'image',
        source: { type: 'base64', media_type: 'image/png', data: 'aW1hZ2UgYnl0ZXM=' },
      },
    ]);
  });

  it('allows attachment-only turns and rejects unsupported binary files', () => {
    const input = readChatInput({
      text: '',
      attachments: [{ name: 'empty.txt', bytes: textBytes('') }],
    });
    expect(toLettaMessage(input)).toEqual([{ type: 'text', text: '\nAttachment: empty.txt\n\n' }]);
    expect(() =>
      toLettaMessage({
        text: '',
        attachments: [{ name: 'report.pdf', bytes: textBytes('%PDF-1.7') }],
      }),
    ).toThrow('not a supported');
  });
});
