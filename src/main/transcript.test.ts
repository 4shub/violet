import type { TranscriptRow } from '@letta-ai/letta-agent-sdk';
import {
  prepareAskUserQuestionNotif,
  type AskUserQuestionReceipt,
} from '@letta-ai/letta-code/ask-user-question';
import { describe, expect, it } from 'vitest';
import { buildConversationDebugDump, buildTranscript, transcript } from './transcript';

describe('transcript', () => {
  it('maps monitor updates to notifications instead of user rows', () => {
    const rows: TranscriptRow[] = [
      {
        kind: 'assistant',
        key: 'assistant:1',
        uuid: 'a1',
        text: 'Windows passed. Monitoring macOS rerun.',
      },
      {
        kind: 'user',
        key: 'user:1',
        uuid: 'u1',
        text: [
          '<task-notification>',
          '<task-id>monitor-1</task-id>',
          '<summary>Monitor event: {"status":"in_progress"}</summary>',
          '<result>',
          '<event>{"status":"in_progress"}</event>',
          '</result>',
          '</task-notification>',
        ].join('\n'),
      },
      {
        kind: 'user',
        key: 'user:2',
        uuid: 'u2',
        text: [
          '<task-notification>',
          '<task-id>monitor-1</task-id>',
          '<status>completed</status>',
          '<summary>Monitor stream ended</summary>',
          '<result>Exit code: 0</result>',
          '</task-notification>',
          'Full transcript available at: /tmp/monitor-1.log',
        ].join('\n'),
      },
      {
        kind: 'assistant',
        key: 'assistant:2',
        uuid: 'a2',
        text: 'Post-merge CI passed on all three platforms.',
      },
    ];

    const result = buildTranscript(rows, () => undefined);

    expect(result.messages).toEqual([
      { id: 'assistant:1', role: 'assistant', text: 'Windows passed. Monitoring macOS rerun.' },
      {
        id: 'user:1:notification:0',
        role: 'notification',
        source: 'Monitor',
        summary: 'Monitor event: {"status":"in_progress"}',
        detail: '{"status":"in_progress"}',
      },
      {
        id: 'user:2:notification:0',
        role: 'notification',
        source: 'Monitor',
        summary: 'Monitor stream ended',
        detail: 'Exit code: 0',
      },
      {
        id: 'assistant:2',
        role: 'assistant',
        text: 'Post-merge CI passed on all three platforms.',
      },
    ]);
    expect(result.hiddenRows).toEqual([]);
  });

  it('still pairs AskUserQuestion responses while hiding the task-notification user row', () => {
    const receipt: AskUserQuestionReceipt = {
      type: 'ask_user_question',
      version: 2,
      toolCallId: 'call-q1',
      questions: [
        {
          header: 'Deploy',
          question: 'Ship now?',
          multiSelect: false,
          options: [
            { label: 'Yes', description: 'Deploy immediately' },
            { label: 'No', description: 'Wait' },
          ],
        },
      ],
    };
    const rows: TranscriptRow[] = [
      {
        kind: 'tool_call',
        key: 'tool:1',
        toolCallId: 'call-q1',
        toolName: 'AskUserQuestion',
        toolInput: {},
        argumentsComplete: true,
        status: 'complete',
        result: { content: JSON.stringify(receipt), isError: false },
      },
      {
        kind: 'user',
        key: 'user:q1',
        text: prepareAskUserQuestionNotif({
          ...receipt,
          type: 'ask_user_question_response',
          status: 'answered',
          answers: { 'Ship now?': 'Yes' },
        }),
      },
    ];

    const messages = transcript(rows, () => undefined);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      role: 'question',
      response: { toolCallId: 'call-q1', answers: { 'Ship now?': 'Yes' } },
    });
  });

  it('strips leading harness context and preserves actual user text and fenced examples', () => {
    const rows: TranscriptRow[] = [
      {
        kind: 'user',
        key: 'user:1',
        text: '<system-reminder>Device info</system-reminder>\n\nHello there',
      },
      {
        kind: 'user',
        key: 'user:2',
        text: '<system-reminder>The user interrupted the active stream.</system-reminder>',
      },
      {
        kind: 'user',
        key: 'user:3',
        text: '<task-notification><summary>Done</summary></task-notification>\nCan you check the logs?',
      },
      {
        kind: 'user',
        key: 'user:4',
        text: '```xml\n<task-notification><summary>Example</summary></task-notification>\n```',
      },
    ];

    const result = buildTranscript(rows, () => undefined);
    expect(result.messages).toEqual([
      { id: 'user:1', role: 'user', text: 'Hello there' },
      { id: 'user:3:notification:0', role: 'notification', summary: 'Done' },
      { id: 'user:3', role: 'user', text: 'Can you check the logs?' },
      { id: 'user:4', role: 'user', text: rows[3] && 'text' in rows[3] ? rows[3].text : '' },
    ]);
    expect(result.hiddenRows.map(({ key, reason }) => ({ key, reason }))).toEqual([
      { key: 'user:2', reason: 'system-context' },
    ]);
  });
});

describe('buildConversationDebugDump', () => {
  it('compacts base64 image payloads and reports pipeline counts', () => {
    const largeBase64 = 'A'.repeat(512);
    const dump = buildConversationDebugDump({
      appVersion: '0.1.8',
      platform: 'darwin',
      electronVersion: '45.3.4',
      environment: 'cloud',
      conversationId: 'conv-123',
      lastMessageAt: '2026-12-03T18:54:18.133Z',
      rawMessages: [
        {
          id: 'msg-1',
          date: '2026-12-03T18:54:18.133Z',
          message_type: 'user_message',
          content: [
            {
              type: 'image',
              source: { type: 'base64', media_type: 'image/png', data: largeBase64 },
            },
          ],
        } as never,
      ],
      transcriptRows: [],
      renderedMessages: [
        {
          id: 'u1',
          role: 'user',
          text: 'Check this',
          images: [{ name: 'shot.png', url: `data:image/png;base64,${largeBase64}` }],
        },
      ],
      hiddenRows: [
        {
          key: 'user:hidden',
          kind: 'user',
          reason: 'task-notification',
          rawPreview: '<task-notification>...',
        },
      ],
    });

    expect(dump.counts).toEqual({
      rawMessages: 1,
      transcriptRows: 0,
      renderedMessages: 1,
      hiddenRows: 1,
    });
    expect(JSON.stringify(dump)).not.toContain(largeBase64);
    expect(JSON.stringify(dump)).toContain('[base64 image/png, 512 chars]');
  });
});
