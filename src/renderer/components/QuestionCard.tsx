import { useId, useState } from 'react';
import type { Message, QuestionAnswer } from '../../shared/chat';

type QuestionMessage = Extract<Message, { role: 'question' }>;
type Draft = { choices: number[]; other: boolean; text: string };
const emptyDraft: Draft = { choices: [], other: false, text: '' };

export function QuestionCard({
  message,
  busy,
  onAnswer,
}: {
  message: QuestionMessage;
  busy: boolean;
  onAnswer: (answer: QuestionAnswer) => boolean;
}) {
  const id = useId();
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const { request, response } = message;
  const answers = Object.fromEntries(
    request.questions.map(({ question, options }, index) => {
      const draft = drafts[index] ?? emptyDraft;
      const choices = options
        .filter((_, option) => draft.choices.includes(option))
        .map(({ label }) => label);
      if (draft.other && draft.text.trim()) choices.push(draft.text.trim());
      return [question, choices.join(', ')];
    }),
  );
  const complete = request.questions.every(({ question }, index) => {
    const draft = drafts[index] ?? emptyDraft;
    return Boolean(answers[question]) && (!draft.other || Boolean(draft.text.trim()));
  });

  return (
    <form
      className="question-card"
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy && !response && complete) onAnswer({ toolCallId: request.toolCallId, answers });
      }}
    >
      {request.questions.map(({ question, options, multiSelect = false }, index) => {
        const draft = drafts[index] ?? emptyDraft;
        const name = `${id}-${index}`;
        const type = multiSelect ? 'checkbox' : 'radio';
        const update = (next: Draft) => setDrafts((current) => ({ ...current, [index]: next }));

        return (
          <fieldset key={question}>
            <legend>{question}</legend>
            {response ? (
              <p>{response.status === 'answered' ? response.answers?.[question] : 'Dismissed'}</p>
            ) : (
              <>
                {options.map(({ label, description }, option) => (
                  <label className="question-option" key={option}>
                    <input
                      type={type}
                      name={name}
                      checked={draft.choices.includes(option)}
                      onChange={(event) => {
                        const choices = multiSelect
                          ? event.target.checked
                            ? [...draft.choices, option]
                            : draft.choices.filter((choice) => choice !== option)
                          : [option];
                        update({ ...draft, choices, other: multiSelect && draft.other });
                      }}
                    />
                    <span>
                      <strong>{label}</strong>
                      <small>{description}</small>
                    </span>
                  </label>
                ))}
                <label className="question-option">
                  <input
                    type={type}
                    name={name}
                    checked={draft.other}
                    onChange={(event) =>
                      update({
                        ...draft,
                        choices: multiSelect ? draft.choices : [],
                        other: event.target.checked,
                      })
                    }
                  />
                  <span>Other</span>
                </label>
                {draft.other && (
                  <input
                    className="question-custom-answer"
                    aria-label={`Other answer for ${question}`}
                    value={draft.text}
                    maxLength={8_000}
                    onChange={(event) => update({ ...draft, text: event.target.value })}
                  />
                )}
              </>
            )}
          </fieldset>
        );
      })}
      {!response && (
        <div className="question-actions">
          {busy && <small>Answers can be submitted when this turn finishes.</small>}
          <button
            className="settings-action settings-action-primary"
            type="submit"
            disabled={!complete || busy}
          >
            Submit answers
          </button>
        </div>
      )}
    </form>
  );
}
