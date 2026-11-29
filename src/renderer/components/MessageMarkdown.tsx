import { memo } from 'react';
import Markdown, { type Components } from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import { externalWebUrl } from '../../shared/external-url';

const plugins = [remarkGfm, remarkBreaks];

const components: Components = {
  a({ href, children, ...props }) {
    if (href?.startsWith('#')) {
      return (
        <a
          id={props.id}
          aria-label={props['aria-label']}
          href={href}
          onClick={(event) => {
            event.preventDefault();
            const wrapper = event.currentTarget.closest('.message-markdown');
            wrapper
              ?.querySelector(`#${CSS.escape(href.slice(1))}`)
              ?.scrollIntoView({ block: 'nearest' });
          }}
        >
          {children}
        </a>
      );
    }
    const url = href && externalWebUrl(href);
    return url ? (
      <a href={url} title={props.title} target="_blank" rel="noreferrer noopener">
        {children}
      </a>
    ) : (
      <span>{children}</span>
    );
  },
  img({ alt, src }) {
    const url = typeof src === 'string' && externalWebUrl(src);
    const label = alt || 'Open image';
    // Image links leave network requests up to the reader.
    return url ? (
      <a href={url} target="_blank" rel="noreferrer noopener">
        {label}
      </a>
    ) : (
      <span>{alt}</span>
    );
  },
  table({ children }) {
    return (
      <div className="markdown-table" tabIndex={0}>
        <table>{children}</table>
      </div>
    );
  },
};

export const MessageMarkdown = memo(function MessageMarkdown({ text }: { text: string }) {
  return (
    <div className="message-markdown">
      <Markdown skipHtml remarkPlugins={plugins} components={components}>
        {text}
      </Markdown>
    </div>
  );
});
