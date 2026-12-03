import type { LettaConversationMessage, TranscriptRow } from '@letta-ai/letta-agent-sdk';
import {
  parseAskUserQuestionNotif,
  parseAskUserQuestionReceipt,
  type AskUserQuestionResponse,
} from '@letta-ai/letta-code/ask-user-question';
import type {
  ConversationDebugDump,
  Environment,
  HiddenTranscriptRow,
  Message,
  MessageImage,
  MessageTiming,
} from '../shared/chat';

const taskNotificationBlock =
  /^<task-notification>\s*(?=<(?:task-id|summary)>)(?:(?!<task-notification>)[\s\S])*?<\/task-notification>(?:[ \t]*\r?\nFull transcript available at:[^\r\n]*)?(?=[ \t]*\r?$)/gm;
const harnessContextBlock = /^(?:\s*<system-reminder>[\s\S]*?<\/system-reminder>)+\s*/;
const fencedCode =
  /(^ {0,3}(`{3,}|~{3,})[^\r\n]*\r?\n[\s\S]*?(?:^ {0,3}\2[\t `~]*(?=\r?$)|(?![\s\S])))/gm;

export interface SanitizedUserText {
  text: string;
  notifications: Omit<Extract<Message, { role: 'notification' }>, 'id'>[];
  strippedTaskNotification: boolean;
  strippedSystemContext: boolean;
}

function notificationField(xml: string, field: 'summary' | 'task-id' | 'result') {
  const value = new RegExp(`<${field}>([\\s\\S]*?)</${field}>`).exec(xml)?.[1]?.trim();
  return value?.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
}

export function sanitizeUserText(
  raw: string,
  responses?: Map<string, AskUserQuestionResponse>,
): SanitizedUserText {
  let strippedTaskNotification = false;
  let strippedSystemContext = false;
  const notifications: SanitizedUserText['notifications'] = [];

  const withoutContext = raw.replace(harnessContextBlock, () => {
    strippedSystemContext = true;
    return '';
  });
  // Keep pasted notification examples inside Markdown code fences intact.
  const parts: string[] = [];
  let offset = 0;
  const stripNotifications = (text: string) =>
    text.replace(taskNotificationBlock, (notification) => {
      strippedTaskNotification = true;
      const answers = parseAskUserQuestionNotif(notification);
      for (const response of answers) responses?.set(response.toolCallId, response);
      if (!answers.length) {
        const summary = notificationField(notification, 'summary');
        const id = notificationField(notification, 'task-id');
        const monitor = id?.startsWith('monitor-');
        const detail = notificationField(notification, 'result');
        notifications.push({
          role: 'notification',
          summary: summary || 'Background task update',
          ...(monitor ? { source: 'Monitor' } : {}),
          ...(detail ? { detail: detail.replace(/^<event>([\s\S]*)<\/event>$/, '$1') } : {}),
        });
      }
      return '';
    });

  for (const match of withoutContext.matchAll(fencedCode)) {
    parts.push(stripNotifications(withoutContext.slice(offset, match.index)), match[0]);
    offset = match.index + match[0].length;
  }
  parts.push(stripNotifications(withoutContext.slice(offset)));

  const text =
    strippedTaskNotification || strippedSystemContext
      ? parts.join('').replace(/^(?:[ \t]*\r?\n)+|(?:\r?\n[ \t]*)+$/g, '')
      : raw;

  return { text, notifications, strippedTaskNotification, strippedSystemContext };
}

export interface TranscriptResult {
  messages: Message[];
  hiddenRows: HiddenTranscriptRow[];
}

function previewText(value: string, maxLength = 240) {
  const compact = value.replace(/\s+/g, ' ').trim();
  return compact.length > maxLength ? `${compact.slice(0, maxLength - 1)}…` : compact;
}

export function buildTranscript(
  rows: readonly TranscriptRow[],
  timing: (row: TranscriptRow) => MessageTiming | undefined,
  imagesById?: ReadonlyMap<string, MessageImage[] | undefined>,
): TranscriptResult {
  const responses = new Map<string, AskUserQuestionResponse>();
  const hiddenRows: HiddenTranscriptRow[] = [];
  const messages = rows.flatMap((row): Message[] => {
    if (row.kind === 'tool_call') {
      if (row.toolName === 'AskUserQuestion' && row.result && !row.result.isError) {
        const request = parseAskUserQuestionReceipt(row.result.content);
        if (request?.toolCallId === row.toolCallId) {
          return [{ id: row.key, role: 'question', request }];
        }
      }
      return [
        {
          id: row.key,
          ...timing(row),
          role: 'tool',
          name: row.toolName === '?' ? 'Tool call' : row.toolName,
          argumentsText: row.argumentsComplete
            ? JSON.stringify(row.toolInput, null, 2)
            : row.rawArguments,
          argumentsComplete: row.argumentsComplete,
          result: row.result,
        },
      ];
    }

    let text = row.text;
    const notifications: Message[] = [];
    let reason: HiddenTranscriptRow['reason'] = 'empty';
    if (row.kind === 'user') {
      const sanitized = sanitizeUserText(row.text, responses);
      text = sanitized.text;
      notifications.push(
        ...sanitized.notifications.map((notification, index) => ({
          ...timing(row),
          ...notification,
          id: `${row.key}:notification:${index}`,
        })),
      );
      if (sanitized.strippedTaskNotification) reason = 'task-notification';
      else if (sanitized.strippedSystemContext) reason = 'system-context';
    }

    const images = row.kind === 'user' && row.uuid ? imagesById?.get(row.uuid) : undefined;
    if (!text.trim() && !images?.length) {
      if (notifications.length) return notifications;
      hiddenRows.push({
        key: row.key,
        kind: row.kind,
        uuid: row.uuid,
        reason,
        rawPreview: previewText(row.text),
      });
      return [];
    }

    return [
      ...notifications,
      { id: row.key, ...timing(row), role: row.kind, text, ...(images ? { images } : {}) },
    ];
  });

  return {
    messages: messages.map((message) =>
      message.role === 'question'
        ? { ...message, response: responses.get(message.request.toolCallId) }
        : message,
    ),
    hiddenRows,
  };
}

export function transcript(
  rows: readonly TranscriptRow[],
  timing: (row: TranscriptRow) => MessageTiming | undefined,
  imagesById?: ReadonlyMap<string, MessageImage[] | undefined>,
): Message[] {
  return buildTranscript(rows, timing, imagesById).messages;
}

const dataUrlPattern = /^data:([^;,]+);base64,([\s\S]+)$/i;

export function compactDumpValue(value: unknown, depth = 0): unknown {
  if (depth > 20) return '[truncated]';
  if (typeof value === 'string') {
    const match = dataUrlPattern.exec(value);
    if (match) return `[base64 ${match[1]}, ${match[2]?.length ?? 0} chars]`;
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => compactDumpValue(item, depth + 1));
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (
      record.type === 'base64' &&
      typeof record.data === 'string' &&
      typeof record.media_type === 'string'
    ) {
      return {
        ...record,
        data: `[base64 ${record.media_type}, ${record.data.length} chars]`,
      };
    }
    return Object.fromEntries(
      Object.entries(record).map(([key, entry]) => [key, compactDumpValue(entry, depth + 1)]),
    );
  }
  return value;
}

export function buildConversationDebugDump({
  appVersion,
  platform,
  electronVersion,
  environment,
  conversationId,
  lastMessageAt,
  rawMessages,
  transcriptRows,
  renderedMessages,
  hiddenRows,
}: {
  appVersion: string;
  platform: string;
  electronVersion?: string;
  environment: Environment;
  conversationId: string;
  lastMessageAt: string | null;
  rawMessages: readonly LettaConversationMessage[];
  transcriptRows: readonly TranscriptRow[];
  renderedMessages: readonly Message[];
  hiddenRows: readonly HiddenTranscriptRow[];
}): ConversationDebugDump {
  return {
    capturedAt: new Date().toISOString(),
    app: {
      version: appVersion,
      platform,
      ...(electronVersion ? { electron: electronVersion } : {}),
    },
    environment,
    conversationId,
    lastMessageAt,
    counts: {
      rawMessages: rawMessages.length,
      transcriptRows: transcriptRows.length,
      renderedMessages: renderedMessages.length,
      hiddenRows: hiddenRows.length,
    },
    hiddenRows: [...hiddenRows],
    rawMessages: compactDumpValue(rawMessages) as unknown[],
    transcriptRows: compactDumpValue(transcriptRows) as unknown[],
    renderedMessages: compactDumpValue(renderedMessages) as unknown[],
  };
}
