import { Link } from 'react-router';
import type { Block } from './content/types';

const LINK = /\[([^\]]+)\]\((\/[^)\s]*)\)/g;

/** Plain text in which `[label](/path)` is a link to another page of this site. */
export function RichText({ text }: { text: string }) {
  const parts = [];
  let end = 0;
  for (const match of text.matchAll(LINK)) {
    parts.push(text.slice(end, match.index));
    parts.push(
      <Link key={match.index} to={match[2]}>
        {match[1]}
      </Link>,
    );
    end = match.index + match[0].length;
  }
  return (
    <>
      {parts}
      {text.slice(end)}
    </>
  );
}

export function Blocks({ blocks }: { blocks: Block[] }) {
  return blocks.map((block, i) =>
    Array.isArray(block) ? (
      <ul key={i}>
        {block.map((point) => (
          <li key={point}>
            <RichText text={point} />
          </li>
        ))}
      </ul>
    ) : (
      <p key={i}>
        <RichText text={block} />
      </p>
    ),
  );
}
