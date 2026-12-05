import type { en } from './en';

type Widen<T> = T extends string
  ? string
  : T extends readonly string[]
    ? readonly string[]
    : { [Key in keyof T]: Widen<T[Key]> };

export type TranslationShape = Widen<typeof en>;
