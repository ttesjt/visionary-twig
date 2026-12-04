import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TextResource, deriveTextContract } from '@ttesjt/text-catalog/resource';
import { createTextResourceContext } from '@ttesjt/text-catalog/resource/react';

const { TextProvider, useText } = createTextResourceContext();
const dictionary = { title: 'Ready before render' };
const resource = new TextResource({ main: deriveTextContract(dictionary) }, [
  { locale: 'en', dictionaries: [{ namespace: 'main', dictionary, version: 'v1' }] },
]);
function Heading() {
  return createElement('h1', {}, useText().getText('main', 'title'));
}
function OptionalBody() {
  return createElement('p', {}, useText().tryGetText('main', 'optional.body') ?? 'Note');
}
const html = renderToStaticMarkup(
  createElement(TextProvider, { value: resource.createView('en') }, createElement(Heading))
);
assert.equal(html, '<h1>Ready before render</h1>');
assert.equal(
  renderToStaticMarkup(
    createElement(TextProvider, { value: resource.createView('en') }, createElement(OptionalBody))
  ),
  '<p>Note</p>'
);
assert.throws(() => renderToStaticMarkup(createElement(Heading)), /Missing TextProvider/u);
console.log('Verified the published React Context and server-readable prepared view.');
