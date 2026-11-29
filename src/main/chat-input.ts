import type { MessageContentItem, SendMessage } from '@letta-ai/letta-agent-sdk';
import {
  attachmentLimits,
  attachmentMediaType,
  type Attachment,
  type ChatInput,
} from '../shared/chat';

export function readChatInput(raw: unknown): ChatInput {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid message.');
  const { text, model, attachments } = raw as Record<string, unknown>;
  if (typeof text !== 'string' || text.length > 32_000) {
    throw new Error('Enter a message up to 32,000 characters.');
  }
  if (model !== undefined && (typeof model !== 'string' || !model.trim() || model.length > 256)) {
    throw new Error('Invalid model.');
  }
  if (!Array.isArray(attachments) || attachments.length > attachmentLimits.count) {
    throw new Error(`Attach at most ${attachmentLimits.count} files.`);
  }
  const files = (attachments as unknown[]).map((file): Attachment => {
    if (!file || typeof file !== 'object') throw new Error('Invalid attachment.');
    const { name, bytes } = file as Record<string, unknown>;
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 255 ||
      // eslint-disable-next-line no-control-regex -- filenames are inserted in text sent to Letta.
      /[\x00-\x1f/\\]/.test(name) ||
      !(bytes instanceof ArrayBuffer)
    ) {
      throw new Error('Invalid attachment.');
    }
    return { name, bytes };
  });
  if (files.reduce((size, file) => size + file.bytes.byteLength, 0) > attachmentLimits.totalBytes) {
    throw new Error('Attachments must total 6 MB or less.');
  }
  if (!text.trim() && !files.length) throw new Error('Enter a message or add an attachment.');
  return { text: text.trim(), model, attachments: files };
}

export function toLettaMessage(input: ChatInput): SendMessage {
  if (!input.attachments.length) return input.text;
  const parts: MessageContentItem[] = input.text ? [{ type: 'text', text: input.text }] : [];
  for (const { name, bytes } of input.attachments) {
    const mediaType = attachmentMediaType(name);
    if (mediaType) {
      parts.push(
        { type: 'text', text: `\nAttachment: ${name}\n` },
        {
          type: 'image',
          source: {
            type: 'base64',
            media_type: mediaType,
            data: Buffer.from(bytes).toString('base64'),
          },
        },
      );
      continue;
    }
    if (bytes.byteLength > attachmentLimits.textBytes) {
      throw new Error(`${name} exceeds the 128 KB limit for text files.`);
    }
    let contents: string;
    try {
      contents = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      throw new Error(`${name} is not a supported image or UTF-8 text file.`);
    }
    // eslint-disable-next-line no-control-regex -- identify binary content that happens to decode as UTF-8.
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(contents) || /\.(?:pdf|rtf)$/i.test(name)) {
      throw new Error(`${name} is not a supported image or plain text file.`);
    }
    parts.push({ type: 'text', text: `\nAttachment: ${name}\n${contents}\n` });
  }
  return parts;
}
