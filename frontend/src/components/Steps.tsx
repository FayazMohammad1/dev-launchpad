import { PromptTools } from './PromptTools';
import { memo, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  Circle,
  ListChecks,
  Loader2,
  Square,
} from 'lucide-react';
import ReplyText from './ReplyText';
import { describe, discussionText, hasOpenPlan, type Message, type Mode } from '../lib/chat';

const Answer = memo(function Answer({
  content,
  mode,
  active = false,
}: {
  content: string;
  mode?: Mode;
  active?: boolean;
}) {
  const { intro, steps, files, summary, features } = describe(discussionText(content, mode));
  const proposal = mode === 'plan' || (!active && !files.length);
  const done = steps.map((step) => !proposal && (step.path ? files.includes(step.path) : !active));
  const current = done.indexOf(false);
  return (
    <article className="answer">
      <div className="row">
        <img src="/liftoff.svg" width="21" alt="" />
        <strong>Liftoff</strong>
      </div>
      {intro && <ReplyText text={intro} />}
      {!!steps.length && (
        <details open className="plan">
          <summary>
            <ListChecks /> {proposal ? 'Proposed plan' : 'Build plan'}
            {!proposal && (
              <span>
                {done.filter(Boolean).length}/{steps.length}
              </span>
            )}
            <ChevronDown className="push" />
          </summary>
          {steps.map(({ title }, i) => {
            const working = active && i === current && !proposal;
            return (
              <div key={i} className="task">
                {done[i] ? (
                  <CheckCircle2 className="success" />
                ) : working ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <Circle />
                )}
                <div className={working ? 'shimmer' : ''}>
                  <ReplyText text={title} />
                </div>
              </div>
            );
          })}
        </details>
      )}
      {active ? (
        <div role="status" className="shimmer">
          {mode === 'ask' || (intro && !steps.length)
            ? 'Composing reply…'
            : !steps.length || proposal
              ? 'Preparing plan…'
              : content.includes('</boltArtifact>')
                ? 'Summarizing changes…'
                : `Generating files · ${files.length} ready`}
        </div>
      ) : (
        !!files.length && (
          <details>
            <summary>
              <CheckCircle2 className="success" />
              {files.length} {files.length === 1 ? 'file' : 'files'} generated <ChevronDown />
            </summary>
            {files.map((path, i) => (
              <div className="fileline" key={i}>
                {path}
              </div>
            ))}
          </details>
        )
      )}
      {(summary || features.length > 0) && (
        <div className="result">
          <strong>What changed</strong>
          {summary && <ReplyText text={summary} />}
          <ul>
            {features.map((item, i) => (
              <li key={i}>
                <ReplyText text={item} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
});

interface Props {
  initialMode: Mode;
  retry: Message | null;
  owner: string;
  messages: Message[];
  pending: Message | null;
  stream: string;
  error: string | null;
  send: (text: string, mode: Mode, image?: string) => Promise<boolean>;
  stop: () => void;
}

export default function Steps({
  owner,
  initialMode,
  retry,
  messages,
  pending,
  stream,
  error,
  send,
  stop,
}: Props) {
  const [image, setImage] = useState('');
  const [tool, busy] = useState(false);
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<Mode>(initialMode);
  const [away, setAway] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const last = messages[messages.length - 1];
  const suggestions = !pending && last?.mode === 'build' ? describe(last.content).suggestions : [];
  const bottom = () => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  };
  useEffect(() => {
    if (!away) bottom();
  }, [messages, stream, pending, error, away]);
  async function submit(text = input, requested = mode, attachment = image) {
    if (tool || !text.trim() || pending) return;
    setAway(false);
    setInput('');
    setImage('');
    if (!(await send(text, requested, attachment))) {
      setImage(attachment);
      setInput(text);
    } else {
      setMode(requested);
    }
  }
  return (
    <section className="conversation">
      <div
        className="history"
        ref={list}
        onScroll={(e) => {
          const { scrollHeight, clientHeight, scrollTop } = e.currentTarget;
          setAway(scrollHeight - clientHeight - scrollTop > 50);
        }}
      >
        {messages.map((message, i) =>
          message.role === 'user' ? (
            <p className="bubble" key={i}>
              {message.image && <img src={message.image} alt="Reference screenshot" />}
              {message.content}
            </p>
          ) : (
            <Answer {...message} key={i} />
          ),
        )}
        {pending && (
          <>
            <p className="bubble">{pending.content}</p>
            <Answer active content={stream} mode={pending.mode} />
          </>
        )}
        {retry && <p className="bubble">{retry.content}</p>}

        {retry && (
          <button className="btn outline" onClick={() => submit(retry.content, retry.mode, retry.image)}>
            Retry
          </button>
        )}
        {!pending && hasOpenPlan(messages) && (
          <button
            className="btn outline"
            onClick={() => submit('Build the latest plan with my follow-up requirements.', 'build')}
          >
            Build this plan
          </button>
        )}
      </div>
      {!!suggestions.length && (
        <div className="suggestions">
          {suggestions.map((text, i) => (
            <button
              className="btn outline"
              key={i}
              onClick={() => {
                setMode('build');
                setInput((current) => [current, text].filter(Boolean).join(' '));
                box.current?.focus();
              }}
            >
              {text}
            </button>
          ))}
        </div>
      )}
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      <div className="composer">
        {away && (
          <button title="Jump to latest" onClick={bottom} className="btn jump">
            <ArrowDown />
          </button>
        )}
        <PromptTools
          value={input}
          setValue={setInput}
          image={image}
          setImage={setImage}
          owner={owner}
          disabled={!!pending || tool}
          busy={busy}
        />
        <textarea
          ref={box}
          aria-label="Message Liftoff"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={!!pending || tool}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            }
          }}
          placeholder={
            pending
              ? 'Working on your request…'
              : mode === 'build'
                ? 'What should we change?'
                : mode === 'ask'
                  ? 'Ask about this project…'
                  : 'Describe your next feature…'
          }
        />
        <div className="row">
          <select
            aria-label="Response mode"
            disabled={!!pending || tool}
            value={mode}
            onChange={(e) => setMode(e.target.value as Mode)}
          >
            <option value="build">Build</option>
            <option value="plan">Plan only</option>
            <option value="ask">Ask only</option>
          </select>
          {pending ? (
            <button className="btn push outline" title="Stop response" onClick={stop}>
              <Square />
            </button>
          ) : (
            <button
              title="Send message"
              className="btn primary push"
              disabled={tool || !input.trim()}
              onClick={() => submit()}
            >
              <ArrowUp />
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
