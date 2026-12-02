import type { messagesJa } from "./messages-ja.ts";

export type TranslationKey = keyof typeof messagesJa;
type Variables<Text extends string> = Text extends `${string}{{${infer Name}}}${infer Tail}`
  ? Name | Variables<Tail>
  : never;
export type TranslationArguments<Key extends TranslationKey> = [Variables<(typeof messagesJa)[Key]>] extends [never]
  ? []
  : [values: Record<Variables<(typeof messagesJa)[Key]>, string | number>];

export type Translate = <Key extends TranslationKey>(key: Key, ...args: TranslationArguments<Key>) => string;
