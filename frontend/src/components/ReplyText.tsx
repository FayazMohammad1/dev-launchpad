import { memo } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { normalizeMarkdown } from '../lib/chat';

export default memo(function ReplyText({ text }: { text: string }) {
  return (
    <div className="reply-text">
      <Markdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        components={{
          img: () => null,
          a: ({ href, children }) =>
            href && /^https?:\/\//i.test(href) ? (
              <a href={href} target="_blank" rel="noreferrer">
                {children}
              </a>
            ) : (
              <>{children}</>
            ),
          table: ({ children }) => (
            <div className="reply-table">
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {normalizeMarkdown(text)}
      </Markdown>
    </div>
  );
});
