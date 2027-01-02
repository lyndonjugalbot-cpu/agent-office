/** Characters that can't be seen, or that start a new line: a name or title could pass for something else with them. */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;

/** Text from a pull request as a JSON string, so it stays one line and every hidden character in it shows. */
export const quoted = (text: string): string =>
  JSON.stringify(text).replace(new RegExp(HIDDEN.source, 'gu'), (c) => [...Array(c.length).keys()].map((i) => `\\u${c.charCodeAt(i).toString(16).padStart(4, '0')}`).join(''));

/** A name as it is, or quoted when it holds something that can't be seen. */
export const named = (name: string): string => (HIDDEN.test(name) ? quoted(name) : name);
