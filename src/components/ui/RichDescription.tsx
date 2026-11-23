import { Fragment } from 'react';
import { cn } from '@/lib/utils/cn';
import { parseRichText, type RichInline } from '@/lib/utils/rich-text';

export type RichDescriptionProps = {
  /** Texte simple du restaurateur : retours à la ligne, listes avec tirets, mots en gras entre astérisques. */
  text: string;
  className?: string;
};

function Inline({ parts }: { parts: readonly RichInline[] }) {
  return (
    <>
      {parts.map((part, index) =>
        part.bold ? <strong key={index}>{part.text}</strong> : <Fragment key={index}>{part.text}</Fragment>,
      )}
    </>
  );
}

/**
 * Affichage SÛR d'une description : paragraphes, listes à puces et gras, sans jamais interpréter de HTML ni de CSS. Le texte est
 * converti en structure (`parseRichText`), puis dessiné avec `<p>`, `<br>`, `<ul>`, `<li>` et `<strong>` seulement ; chaque morceau
 * de texte passe par React, qui l'échappe. Aucun `dangerouslySetInnerHTML`, aucun lien, aucun attribut venant du texte : une balise,
 * un attribut d'événement ou un lien `javascript:` écrit dans la description s'affiche comme du texte ordinaire.
 */
export function RichDescription({ text, className }: RichDescriptionProps) {
  const blocks = parseRichText(text);
  if (blocks.length === 0) return null;

  return (
    <div className={cn('flex flex-col gap-2 text-base leading-relaxed text-ink', className)}>
      {blocks.map((block, blockIndex) =>
        block.type === 'list' ? (
          <ul key={blockIndex} className="list-disc ps-6">
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex}>
                <Inline parts={item} />
              </li>
            ))}
          </ul>
        ) : (
          <p key={blockIndex}>
            {block.lines.map((line, lineIndex) => (
              <Fragment key={lineIndex}>
                {lineIndex > 0 ? <br /> : null}
                <Inline parts={line} />
              </Fragment>
            ))}
          </p>
        ),
      )}
    </div>
  );
}
