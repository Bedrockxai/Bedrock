// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { byRules, isComposer, isSearch, isSecret, isUsable } from '../../src/sites/fields';
import { generic, watchFocus } from '../../src/sites/generic';
import { get, layout, page } from './dom';

beforeEach(layout);

describe('boxes that are never touched', () => {
  it.each([
    '<input id="e" type="password">',
    '<input id="e" type="email">',
    '<input id="e" type="tel">',
    '<input id="e" type="number">',
    '<input id="e" type="hidden">',
    '<input id="e" type="text" autocomplete="cc-number">',
    '<input id="e" type="text" autocomplete="section-pay billing cc-csc">',
    '<input id="e" type="text" autocomplete="one-time-code">',
    '<input id="e" type="text" autocomplete="current-password">',
    '<input id="e" type="text" autocomplete="new-password">',
    '<input id="e" type="text" name="cardnumber">',
    '<input id="e" type="text" name="card_no">',
    '<input id="e" type="text" placeholder="Credit card number">',
    '<input id="e" type="text" aria-label="CVV">',
    '<input id="e" type="text" aria-label="Your PIN">',
    '<input id="e" type="text" name="otp">',
    '<input id="e" type="text" aria-label="One-time code">',
    '<input id="e" type="text" inputmode="numeric" maxlength="6">',
    '<textarea id="e" name="passphrase"></textarea>',
    '<textarea id="e" aria-label="Security code"></textarea>',
    '<input id="e" type="text" name="user_pin">',
    '<input id="e" type="text" name="otp_code">',
    '<input id="e" type="text" name="secret_value">',
    '<input id="e" type="text" placeholder="Paste your bot token">',
    '<textarea id="e" name="ssh-key"></textarea>',
    '<textarea id="e" name="account_no"></textarea>',
    '<textarea id="e" name="pan_no"></textarea>',
    // The name stands next to the box or around it
    '<label for="e">API key</label><textarea id="e"></textarea>',
    '<label>Recovery phrase <textarea id="e"></textarea></label>',
    '<p id="n">Private key</p><div id="e" contenteditable="true" aria-labelledby="other n"></div>',
  ])('%s', (html) => {
    page(html);
    expect(isSecret(get('#e'))).toBe(true);
    expect(isUsable(get('#e'))).toBe(false);
  });

  it.each([
    '<textarea id="e" placeholder="Ask anything"></textarea>',
    '<input id="e" type="text" name="title">',
    '<input id="e">',
    '<div id="e" contenteditable="true" aria-label="Message"></div>',
    // Words that only look like the refused ones
    '<textarea id="e" placeholder="Plan a shopping trip"></textarea>',
    '<textarea id="e" aria-label="Describe your spinning class"></textarea>',
    '<textarea id="e" aria-label="Account notes"></textarea>',
    '<textarea id="e" aria-label="Business card notes"></textarea>',
    '<textarea id="e" placeholder="Which monkeys like bananas?"></textarea>',
    '<textarea id="e" aria-label="Pancake recipe"></textarea>',
    '<label for="e">Your message</label><textarea id="e"></textarea>',
    // An explanation is no name, and what is in the box does not count
    '<label for="e">Tell us about your idea. Please never write a password or an API key into this box.</label><textarea id="e"></textarea>',
    '<label>Idea <textarea id="e">an app that keeps an API key safe</textarea></label>',
  ])('%s is fine', (html) => {
    page(html);
    expect(isSecret(get('#e'))).toBe(false);
    expect(isUsable(get('#e'))).toBe(true);
  });
});

describe('boxes that cannot be used', () => {
  it.each([
    ['read only', '<textarea id="e" readonly></textarea>'],
    ['switched off', '<textarea id="e" disabled></textarea>'],
    ['not editable', '<div id="e" contenteditable="false"></div>'],
    ['switched off for screen readers', '<div id="e" contenteditable="true" aria-disabled="true"></div>'],
    ['read only editor', '<div id="e" contenteditable="true" aria-readonly="true"></div>'],
    ['no size', '<textarea id="e" data-box="0 0 0 0"></textarea>'],
    ['hidden', '<textarea id="e" style="visibility: hidden"></textarea>'],
    ['see-through', '<textarea id="e" style="opacity: 0"></textarea>'],
    ['inside something hidden', '<div hidden><textarea id="e"></textarea></div>'],
    ['inside something that cannot be reached', '<div inert><textarea id="e"></textarea></div>'],
  ])('%s', (_, html) => {
    page(html);
    expect(isUsable(get('#e'))).toBe(false);
  });
});

describe('the main box of a chat site', () => {
  it('is no search and in no dialog', () => {
    page('<div role="search"><textarea id="a"></textarea></div><dialog open><textarea id="b"></textarea></dialog><div role="dialog"><textarea id="c"></textarea></div><textarea id="d"></textarea><input id="f" type="search"><textarea id="g" placeholder="Search chats"></textarea>');
    expect(['a', 'b', 'c', 'd', 'f', 'g'].filter((id) => isComposer(get(`#${id}`)))).toEqual(['d']);
    expect(isSearch(get('#f'))).toBe(true);
  });

  it('is found by the first rule that fits, and the lowest box wins', () => {
    page('<textarea id="edit" data-box="0 100 400 60"></textarea><textarea id="main" data-box="0 600 400 60"></textarea>');
    const rule = (selector: string) => ({ description: '', selector, accept: isComposer });
    expect(byRules(document, [rule('#gone'), rule('textarea')])?.id).toBe('main');
    expect(byRules(document, [rule('#edit'), rule('textarea')])?.id).toBe('edit');
    expect(byRules(document, [rule('#gone')])).toBeNull();
  });
});

describe('any other page', () => {
  it('takes the box the person is in', () => {
    page('<textarea id="big" data-box="0 0 900 400"></textarea><textarea id="small"></textarea>');
    get('#small').focus();
    expect(generic.findField(document)?.id).toBe('small');
  });

  it('takes nothing when the person is in a password box', () => {
    page('<textarea id="big"></textarea><input id="p" type="password">');
    get('#p').focus();
    expect(generic.findField(document)).toBeNull();
  });

  it('takes the last box the person was in, then the largest', () => {
    page('<textarea id="big" data-box="0 0 900 400"></textarea><textarea id="small"></textarea><input id="line">');
    expect(generic.findField(document)?.id).toBe('big');
    const stop = watchFocus(document);
    get('#small').focus();
    get('#small').blur();
    expect(generic.findField(document)?.id).toBe('small');
    get('#small').remove();
    expect(generic.findField(document)?.id).toBe('big');
    stop();
  });

  it('takes the whole editor when the cursor is in a part of it', () => {
    page('<div id="editor" contenteditable="true"><p contenteditable="true" tabindex="0" id="part">a</p></div>');
    get('#part').focus();
    expect(generic.findField(document)?.id).toBe('editor');
  });

  it('finds the box inside a web component', () => {
    page('<x-chat id="host"></x-chat>');
    const inside = get('#host').attachShadow({ mode: 'open' });
    const box = document.createElement('textarea');
    inside.append(box);
    box.focus();
    expect(generic.findField(document)).toBe(box);
  });

  it('takes nothing where there is nothing', () => {
    page('<p>Only text</p><input id="line">');
    expect(generic.findField(document)).toBeNull();
    expect(generic.findAnchor(document.body)).toBeNull();
    expect(generic.matches(new URL('https://example.org'))).toBe(true);
  });
});
